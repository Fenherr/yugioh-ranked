# Plan d'architecture — Duels classés Yu-Gi-Oh! en remote IRL

> Statut : **validé**.

## 1. Règles métier retenues

| Sujet | Règle |
|---|---|
| Format | **Bo3** (2 manches gagnantes), PV à 8000 au début de chaque manche |
| Ready check | Après le matchmaking, chaque joueur a **5 min** (temps de préparation) pour cliquer « Prêt ». Sinon → match **annulé**, aucun point gagné/perdu |
| Chrono | **50 min**, démarre quand les 2 joueurs sont prêts. À 0:00 → **arrêt immédiat**, passage en saisie du résultat |
| Fin du temps | Si aucun joueur n'a 2 manches gagnées → **défaite pour les deux** (même à 1-0) |
| Saisie du résultat | Le gagnant déclare sa victoire (score 2-0 / 2-1 + qui a gagné au dé). Si personne ne saisit rien en **5 min** : chrono écoulé → **défaite des deux** ; match terminé avant la fin du chrono → **annulé** |
| Caméra | Une seule caméra par joueur, filmant le terrain |
| PV | Chaque joueur modifie **uniquement ses propres PV** |
| Score | 2-0 et 2-1 comptent pareil pour la cote (pas de bonus) |
| Admin | Le propriétaire (email défini dans `ADMIN_EMAILS`) |
| Confirmation | L'adversaire a **5 min** pour confirmer ou contester. Sans réponse → résultat validé automatiquement. Contestation → **litige** tranché par un admin |
| Dé | Stat uniquement (taux de victoire en jouant 1er/2nd), aucun effet sur la cote |
| Classement | **Glicko-2** (cote + écart de fiabilité + volatilité) |
| Connexion | Email + mot de passe (avec vérification d'email), Discord, Google |

**Ajouts proposés** (pour boucher les trous du flux) :
- **Abandon** : un joueur peut concéder à tout moment → victoire immédiate de l'adversaire, sans confirmation.
- **Déconnexion** : pas de règle spéciale. Le joueur resté en ligne déclare sa victoire, et l'absent ne confirme pas dans les 5 min, donc le résultat est validé. Un rage-quit ne permet donc pas d'esquiver une défaite.
- **Ready check raté** : pas de perte de points, mais après 3 ready checks ratés en 1 h, le joueur ne peut plus entrer en file pendant 5 min (anti-abus).

## 2. Machine à états d'un match

```mermaid
stateDiagram-v2
    [*] --> READY_CHECK: adversaire trouvé
    READY_CHECK --> CANCELLED: 5 min écoulées sans les 2 « Prêt »
    READY_CHECK --> IN_PROGRESS: les 2 joueurs prêts (chrono 50 min)
    IN_PROGRESS --> AWAITING_CONFIRMATION: un joueur déclare sa victoire
    IN_PROGRESS --> COMPLETED: abandon
    IN_PROGRESS --> RESULT_ENTRY: 50 min écoulées / « Match terminé »
    RESULT_ENTRY --> AWAITING_CONFIRMATION: un joueur déclare (victoire ou « temps écoulé sans vainqueur »)
    RESULT_ENTRY --> CANCELLED: 5 min sans saisie (match fini avant le chrono)
    RESULT_ENTRY --> COMPLETED: 5 min sans saisie (chrono écoulé) → défaite des deux
    AWAITING_CONFIRMATION --> COMPLETED: confirmé ou 5 min sans réponse
    AWAITING_CONFIRMATION --> DISPUTED: contesté
    DISPUTED --> COMPLETED: décision admin
    DISPUTED --> CANCELLED: décision admin
    COMPLETED --> [*]: mise à jour Glicko-2
    CANCELLED --> [*]
```

Toutes les transitions sont exécutées **par le serveur**, jamais par le client. Elles se font dans une transaction PostgreSQL avec un verrou Redis par match, ce qui évite les courses du genre « les deux déclarent en même temps ».

## 3. Stack technique

| Couche | Choix |
|---|---|
| Monorepo | **npm workspaces** |
| Front | **Next.js 15** (App Router) + TypeScript + **Tailwind** + **shadcn/ui** |
| Serveur temps réel | **Fastify + Socket.IO** (process Node séparé) |
| Minuteurs | **BullMQ** (jobs différés dans Redis, un job par échéance, annulé à chaque transition) |
| File d'attente | **Redis** (sorted set trié par cote) |
| BDD | **PostgreSQL 16 + Prisma** |
| Auth | **Better Auth** (sessions en BDD, partagées entre Next.js et le serveur temps réel) |
| Emails | **Resend** (vérification de compte, mot de passe oublié) |
| Vidéo/audio | **WebRTC P2P natif** + **coturn** (STUN/TURN, identifiants temporaires signés HMAC) |
| Tests | **Vitest** (machine à états, Glicko-2) + **Playwright** (E2E à 2 navigateurs avec fausses webcams) |
| Prod | **Docker Compose** sur VPS + **Caddy** (HTTPS automatique, obligatoire pour accéder aux webcams) |

### Arborescence

```
yugioh-ranked/
├── apps/
│   ├── web/          # Next.js : pages, auth, API REST (profil, historique, classement, admin)
│   └── realtime/     # Fastify + Socket.IO : matchmaking, salle de match, signalisation WebRTC, workers BullMQ
├── packages/
│   ├── db/           # schéma Prisma + client
│   └── shared/       # types d'événements Socket.IO, machine à états, Glicko-2, constantes (durées, PV…)
├── docker-compose.yml        # dev : postgres, redis, coturn
└── docker-compose.prod.yml   # prod : + web, realtime, caddy
```

## 4. Modèle de données (Prisma, simplifié)

```prisma
model User {                     // + tables Better Auth : Session, Account, Verification
  id            String   @id
  email         String   @unique
  username      String   @unique   // pseudo affiché, choisi à la 1re connexion
  role          Role     @default(PLAYER)   // PLAYER | ADMIN
  rating        Float    @default(1500)
  ratingDev     Float    @default(350)
  volatility    Float    @default(0.06)
  matchesPlayed Int      @default(0)
  wins          Int      @default(0)
  losses        Int      @default(0)
  bannedUntil   DateTime?
}

model Match {
  id                String      @id @default(cuid())
  player1Id         String
  player2Id         String
  status            MatchStatus  // READY_CHECK | IN_PROGRESS | RESULT_ENTRY | AWAITING_CONFIRMATION | DISPUTED | COMPLETED | CANCELLED
  outcome           Outcome?     // P1_WIN | P2_WIN | DOUBLE_LOSS
  cancelReason      String?      // READY_TIMEOUT | NO_RESULT | ADMIN
  score             String?      // "2-0" | "2-1"
  diceWinnerId      String?
  declaredById      String?
  timeExpired       Boolean     @default(false)
  readyDeadline     DateTime
  startedAt         DateTime?
  endsAt            DateTime?    // startedAt + 50 min
  phaseDeadline     DateTime?    // échéance de RESULT_ENTRY / AWAITING_CONFIRMATION
  createdAt         DateTime    @default(now())
  ratingChanges     RatingChange[]
  events            MatchEvent[]
}

model RatingChange {   // snapshot avant/après par joueur et par match, pour l'historique et les graphiques
  matchId String; userId String
  ratingBefore Float; ratingAfter Float; devBefore Float; devAfter Float
}

model MatchEvent {     // journal horodaté : PV, manches, prêt, déclarations… sert de preuve en cas de litige
  id String @id; matchId String; userId String?; type String; payload Json; createdAt DateTime
}
```

L'état « chaud » d'un match en cours (PV, manches, sockets connectés) vit dans **Redis**. PostgreSQL reçoit les transitions et le journal d'événements.

## 5. Matchmaking

1. Le joueur clique « Chercher un duel ». Il est ajouté à `ZADD queue <rating> <userId>` avec son heure d'entrée. Impossible s'il a déjà un match actif ou s'il est en cooldown.
2. Un worker tourne **toutes les 2 s** et parcourt la file du joueur qui attend depuis le plus longtemps au plus récent. Pour chacun, il cherche le joueur le plus proche dans une **fenêtre de cote qui s'élargit** : `±100` au départ, `+50` toutes les 10 s, plafonnée à `±500`.
3. Exclusion : on évite de rematcher le même adversaire que le match précédent si une autre option existe.
4. Quand une paire est trouvée, les deux sont retirés de la file (script Lua atomique), le `Match` est créé en `READY_CHECK`, et les joueurs reçoivent `match:found` puis sont redirigés vers `/match/[id]`.

## 6. Salle de match (`/match/[id]`)

```
┌───────────────────────────────────────────────────────────┐
│  ⏱ 43:12           Manche 2 · Score 1 - 0      [Abandon]  │
├────────────────────────────┬──────────────────────────────┤
│                            │                              │
│   WEBCAM ADVERSAIRE        │   MA WEBCAM (petite, miroir) │
│   (grande, plein écran     │                              │
│    possible)               │   🎤 Muet  🔊 Volume adv.    │
│                            │   📷 Choix caméra/micro      │
├────────────────────────────┴──────────────────────────────┤
│  ADVERSAIRE  4 300 PV          MOI  6 100 PV              │
│  ███████░░░░                   ██████████░░               │
│  [-50][-100][-500][-1000]  [Saisie libre]  [½]  [Annuler] │
│  Historique : -1000 (Raigeki…) / +500 / -2400             │
├───────────────────────────────────────────────────────────┤
│  [Manche perdue]                  [Déclarer ma victoire]  │
└───────────────────────────────────────────────────────────┘
```

- **Avant le « Prêt »** : prévisualisation de sa caméra et de son micro, choix des périphériques. Le bouton « Prêt » ne s'active que si la caméra fonctionne. Un compte à rebours de 5 min est affiché.
- **PV** : modifiés via le serveur (`lp:change`), qui diffuse le nouvel état aux deux joueurs. Historique avec annulation de la dernière action. Calculatrice (saisie libre, diviser par 2).
- **Manches** : quand un joueur clique « Manche perdue » (ou que ses PV tombent à 0, confirmé par une popup), le score est mis à jour et les PV sont remis à 8000. À 2 manches, la déclaration de victoire est pré-remplie (score + question du dé).
- **Chrono** : le serveur envoie `endsAt` et le client calcule l'affichage en corrigeant le décalage d'horloge. Alerte visuelle à 5 min et à 1 min.
- **WebRTC** : signalisation (offer/answer/ICE) relayée par Socket.IO dans la room du match, avec le pattern *perfect negotiation*. Reconnexion automatique si un joueur recharge la page. Identifiants TURN valides 1 h, générés à l'entrée dans la salle.
- **Micro** : bouton muet (raccourci `M`), volume de l'adversaire réglable, indicateur visuel quand l'adversaire parle.

### Événements Socket.IO (typés dans `packages/shared`)

| Client → Serveur | Serveur → Client |
|---|---|
| `queue:join`, `queue:leave` | `queue:status`, `match:found` |
| `match:join`, `match:ready` | `match:state` (état complet, à chaque changement) |
| `lp:change`, `lp:undo`, `game:lost` | `match:lp`, `match:game` |
| `match:declare`, `match:confirm`, `match:dispute`, `match:concede`, `match:finish` | `match:result`, `match:cancelled` |
| `rtc:signal` | `rtc:signal`, `rtc:peer-status` |

## 7. Classement Glicko-2

- Joueur initial : 1500 / RD 350 / σ 0.06, τ = 0.5. **Une période de notation = un match** (pratique courante pour le jeu en ligne). Le RD remonte avec l'inactivité (recalculé à la connexion selon le nombre de jours depuis le dernier match).
- **Victoire/défaite** : mise à jour classique (score 1 / 0).
- **Défaite des deux (temps écoulé)** : chaque joueur est mis à jour séparément avec un score de **0** contre l'autre. Les deux perdent donc des points, et d'autant plus que l'adversaire était faible.
- **Placement** : « Non classé » pendant les 5 premiers matchs. Ensuite, les paliers sont calculés sur la cote : Bronze < 1300 ≤ Argent < 1500 ≤ Or < 1700 ≤ Platine < 1900 ≤ Diamant < 2100 ≤ Maître.
- Après chaque match, l'écran de fin affiche la variation (« +18 → 1 543 »).

## 8. Pages

| Route | Contenu |
|---|---|
| `/` | Accueil, bouton « Jouer », mini-classement |
| `/login`, `/register`, `/forgot-password` | Auth (email + Discord + Google) |
| `/onboarding` | Choix du pseudo à la 1re connexion |
| `/play` | File d'attente (temps d'attente, fenêtre de cote) + test caméra/micro |
| `/match/[id]` | Salle de duel |
| `/leaderboard` | Classement paginé, filtre par palier |
| `/profile/[username]` | Cote, palier, graphique d'évolution, stats (V/D, taux de victoire 1er/2nd au dé), historique |
| `/settings` | Pseudo, périphériques par défaut, comptes liés |
| `/admin` | Litiges (avec journal des événements du match), annulation de matchs, bans |

## 9. Décisions (questions ouvertes tranchées)

Toutes les questions ont été tranchées et intégrées au §1. Pas de domaine ni de VPS pour l'instant : on développe en local (`localhost` autorise l'accès aux webcams sans HTTPS).

## 10. Étapes de réalisation

| # | Étape | Livrable vérifiable |
|---|---|---|
| 1 | Socle : monorepo, Docker (Postgres/Redis/coturn), Prisma, Better Auth (3 modes), onboarding du pseudo | Inscription/connexion fonctionnelles |
| 2 | Serveur temps réel : file d'attente, création de match, machine à états, minuteurs BullMQ | Tests Vitest de tous les chemins de la machine à états (annulations, délais) |
| 3 | Salle de match : WebRTC, choix des périphériques, micro, PV, manches, chrono | 2 navigateurs se voient, s'entendent et partagent les PV |
| 4 | Résultats : déclaration, confirmation, litige, abandon, Glicko-2, écran de fin | Test E2E Playwright d'un match complet à 2 joueurs |
| 5 | Classement, profils, historique, statistiques du dé | Pages remplies avec des données de seed |
| 6 | Panneau admin, anti-abus, finitions UI | Résolution de litige de bout en bout |
| 7 | Déploiement : Dockerfiles, Caddy, coturn en prod, guide d'installation | Un `docker compose up` sur un VPS suffit à tout lancer |

## 11. Avancement

| Étape | État |
|---|---|
| 1. Socle et authentification | ✅ |
| 2. Temps réel, matchmaking, machine à états, minuteurs (+ Glicko-2) | ✅ |
| 3. Salle de match : WebRTC, micro, PV, manches | ✅ |
| 4. Résultats et tests E2E à deux navigateurs | ✅ |
| 5. Classement, profils, historique | ✅ |
| 6. Administration (litiges, bans), finitions | ✅ |
| 7. Déploiement | ✅ préparé et testé localement (en attente d'un serveur et d'un domaine) |

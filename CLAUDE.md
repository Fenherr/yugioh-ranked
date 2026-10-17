# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Duel Arena (https://duelarena.fr) : duels classés en remote IRL (webcam sur le tapis, PV, chrono, Bo3, cote Glicko-2) en **Yu-Gi-Oh!** (Standard, Genesys, Edison) et **Magic** (Standard, Pauper), une cote par format, et parties de **Magic Commander** à 2, 3 ou 4 joueurs (non classées, sans chrono). Le code, les commentaires, l'interface et les échanges avec l'utilisateur sont **en français**. Docs : [README.md](README.md) (fonctionnalités, commandes), [PLAN.md](PLAN.md) (architecture et règles), [DEPLOIEMENT.md](DEPLOIEMENT.md) (VPS Hostinger, Docker, Caddy).

## Commandes

Prérequis : Node 22+, Docker Desktop lancé. Tout se lance depuis la racine (workspaces npm) ; chaque app charge `../../.env` via `dotenv-cli`.

```bash
npm run services:up          # PostgreSQL (5433) + Redis (6380)
npm run db:migrate           # migrations Prisma (puis REDÉMARRER npm run dev : il garde l'ancien client Prisma)
npm run dev                  # web :3000 + realtime :4000
npm run lint                 # ESLint (apps/web)
npm run typecheck -w web     # idem -w realtime / -w @ygo/shared
npm run build                # build Next.js
npm test                     # unitaires (@ygo/shared) puis intégration (realtime, nécessite Docker)
npm run test:e2e             # Playwright, démarre les serveurs s'ils ne tournent pas
```

Un seul test :

```bash
npx -w @ygo/shared vitest run src/glicko2.test.ts -t "nom du test"
npm run test -w realtime -- -t "nom du test"
npm run test:e2e -- e2e/legal.spec.ts --project=duel     # ou --project=chronos
```

Outils de dev : `npm run bot -w realtime -- <email> <mdp> [--dispute] [--unranked]` (adversaire fictif), `npm run seed:demo -w realtime [-- --reset]` (joueurs `@demo.test`).

## Architecture

Monorepo : `apps/web` (Next.js 16, routes sous `app/[lang]`), `apps/realtime` (Fastify + Socket.IO), `packages/shared` (logique pure, sans I/O), `packages/db` (Prisma 7, client généré dans `packages/db/generated`, adaptateur PrismaPg). Les packages exportent directement leurs sources `.ts` (pas de build).

**Répartition des responsabilités**
- **web** : pages, auth (Better Auth : email/mot de passe, pseudo, Discord/Google, plugin admin ; admins via `ADMIN_EMAILS`), server actions (réglages, admin), lectures Prisma pour profils / classement / admin.
- **realtime** : seul détenteur de l'état des matchs. Files d'attente classée / non classée et appariement par cote (`matchmaking/queue.ts`), cycle de vie des matchs (`matches/service.ts`), minuteurs persistants BullMQ (`matches/timers.ts` : ready check, fin du chrono, saisie et confirmation du résultat), judges (`judges/service.ts`), amis et messages privés (`friends/service.ts` ; présence et défis câblés dans `app.ts`), relais de signalisation WebRTC, identifiants TURN temporaires.
- **shared** : machine à états du match (`match-machine.ts`, fonction pure `transition`), état en jeu PV / manches (`live.ts`), Glicko-2, appariement, durées, et **contrat Socket.IO typé** (`events.ts`), à modifier en même temps des deux côtés. Commander : `games.ts` (règles selon le nombre de joueurs), `commander-live.ts` (PV, poison, blessures de commandant, élimination), `commander-machine.ts` (`commanderTransition`).

**Deux jeux, plusieurs formats, une seule table `match`**
- Formats : `packages/shared/src/formats.ts` (`FORMATS` : jeu, moteur `DUEL` | `COMMANDER`, classé ou non, PV de départ, boutons de dégâts rapides). `Match.game` (`YUGIOH` | `MAGIC`) et **`Match.format`** (`YGO_STANDARD`, `YGO_GENESYS`, `YGO_EDISON`, `MTG_STANDARD`, `MTG_PAUPER`, `MTG_COMMANDER`) : tous les formats sauf Commander utilisent le moteur Yu-Gi-Oh! (Bo3, chrono, `PublicMatch`), avec les PV de départ du format (`LiveState.startingLp`, `startingLpOf`).
- Cotes **par format** : table `player_rating` (clé `userId` + `format`, plus de cote sur `user`), `ratingIn` / `displayedRating` côté realtime ; saisons et classements archivés par format (`Season` clé `format` + `number`).
- Files : `QueueMode` = `"<format>:RANKED"`, `"<format>:UNRANKED"` ou `"MTG_COMMANDER:<2|3|4>"` (`parseQueueMode`) ; `YGO_STANDARD:RANKED` garde les anciennes clés Redis.
- `Match.playerCount` et **`MatchSeat`** (un siège par joueur, 2 à 4) : source de vérité de « qui joue ce match » (présence des amis, accès à la salle, historique, chat, spectateurs). `player1Id` / `player2Id` restent remplis (sièges 0 et 1) : toute la logique Yu-Gi-Oh! est inchangée.
- `PublicMatch` (Yu-Gi-Oh!) et `CommanderMatch` forment l'union `AnyMatch`, discriminée par `game` : la salle (`match-room.tsx`) charge le match puis affiche `YugiohRoom` ou `CommanderRoom`. `MatchService.apply` route les actions communes (prêt, confirmation, minuteurs, annulation admin) vers `applyCommander` pour une partie de Commander.
- Files Commander : premier arrivé premier servi, groupes complets ; `queue:status.waiting` donne le nombre de joueurs en attente.
- Jeu et format choisis : cookies `game` / `format` (`lib/game-common.ts`, `game.ts` côté navigateur avec `useGame` / `useFormat` / `useSelectGame`, `game-server.ts` côté serveur), sélecteurs dans l'en-tête ; ils filtrent la page Jouer, les matchs en direct, l'accueil, le classement, le profil, la banlist et le format des défis entre amis. Libellés : `formatLabel(t, format)`.
- Banlists (`lib/banlists.ts`, analyse pure dans `lib/banlist-parse.ts`) : `"use cache"` + `cacheLife`, réponses brutes en `no-store` (Genesys pèse ~25 Mo). Pastille « New » : `recentChanges` (Konami pour Yu-Gi-Oh! Standard, sinon table `banlist_snapshot`).
- Rôles (`packages/shared/src/roles.ts`) : joueur < judge < modérateur < admin, `canJudge` / `canModerate` (ne plus comparer `role === "judge"`). Modérateur nommé par l'admin seulement ; il arbitre comme un judge et attribue les jeux des judges (`/moderation`, `setJudgeGamesAction`, puis `/internal/users/:id/judge-games` pour appliquer le changement aux onglets ouverts).
- Judges : `User.judgeGames` (vide = tous, attribués par la modération) ; chaque socket abonné ne reçoit que les appels de ses jeux ; alerte sonore + notification dans l'en-tête (`JudgeCallWatcher`), sauf si le judge joue lui-même un match.

**Flux clés**
- Le socket s'authentifie une fois à la connexion : realtime appelle `GET {web}/api/auth/get-session` avec les cookies du navigateur (`apps/realtime/src/auth.ts`).
- Toute action de match passe par `transition()` (shared) puis par une écriture Prisma en **verrou optimiste** (champ `version`, quelques tentatives, sinon `CONFLICT`). Cotes recalculées quand le match se termine, puis programmation du minuteur suivant et diffusion `match:state` (`PublicMatch`) à la salle.
- Les décisions d'admin (trancher un litige, annuler, suspendre) passent de web à realtime par l'API interne `/internal/*` (en-tête `x-internal-secret` = `INTERNAL_API_SECRET`, client dans `apps/web/src/lib/realtime-admin.ts`), pour suivre le même chemin qu'un match normal.
- **Langues** (`apps/web/src/i18n`) : toutes les pages sont sous `app/[lang]` (8 langues, `generateStaticParams`). Le proxy (`src/proxy.ts`) **réécrit** `/play` en `/<langue>/play` selon le cookie `locale` puis `Accept-Language` : les URL restent sans préfixe, liens et `redirect("/login")` n'ont rien à gérer. Textes : `getT()` (Server Components, via `next/root-params`), `getActionT()` (Server Actions, lit le cookie), `useT()` (Client Components) ; `translator()` pour les gestionnaires d'événements hors composant (`actionErrorMessage`, `authErrorMessage`) ; `rich()` pour les textes avec liens / mise en forme ; `t.intl` pour les dates et nombres. Pluriels : `p({ one, few, many, other })` (le polonais utilise few / many).
- Présence des amis : calculée à la demande (sockets dans la salle `user:<id>` + match en cours) ; tout changement (connexion, dernier onglet fermé, début / fin de match) envoie `friends:changed` aux amis, qui redemandent `friends:list`. Défis : clé Redis `challenge:<de>:<à>` avec TTL, acceptation atomique (`GETDEL`).
- Saisons (`apps/web/src/lib/seasons.ts`) : la fin de saison est une server action admin (pas de passage par realtime, sauf l'annulation des matchs classés en cours) ; une seule saison sans `endedAt`.
- En production, Caddy sert web et realtime sur la même origine (`/socket.io` vers realtime) ; en dev le client utilise `NEXT_PUBLIC_REALTIME_URL`.

**WebRTC** (P2P, pas de serveur média)
- `apps/web/src/lib/peer.ts` : connexion duel joueur ↔ joueur (à 3-4 joueurs en Commander : maillage, un `usePeerConnection` par adversaire, signaux adressés avec `to`, le siège le plus bas fait l'offre, débit plafonné à 1 Mb/s par adversaire). « Perfect negotiation » : player1 est l'offreur (non poli), handshake `hello`, signaux traités en série, offres renvoyées dédoublonnées par la ligne SDP `o=`, recréation de la connexion par « génération » (retour de l'adversaire, échec durable).
- `apps/web/src/lib/spectate.ts` : vidéo joueur → judges / spectateurs (canal `spectate`). Le joueur offre toujours, le spectateur répond seulement ; les signaux portent un tag `session` pour ignorer ceux d'une ancienne connexion. Avec un judge, l'audio est `sendrecv` (transceiver `recvonly` ajouté si le joueur n'a pas de micro) : le judge attache son micro dans sa réponse puis le remplace / coupe (`replaceTrack`, `track.enabled`) sans renégocier ; le joueur joue la voix via `components/judge-voice.tsx`. Spectateurs : 5 au plus, débit réduit (`SPECTATOR_MAX_BITRATE`) ; judges en pleine qualité.
- Toute modification WebRTC se valide en relançant les E2E plusieurs fois (historiquement flaky).

## Pièges

- **Next.js 16 ≠ ce que vous connaissez** (voir `apps/web/AGENTS.md`) : lire `apps/web/node_modules/next/dist/docs/` (ou celui de la racine) avant d'écrire du code Next. `cacheComponents` est activé : `await connection()` avant `new Date()` / données dynamiques dans le rendu serveur, lectures dynamiques sous `<Suspense>`, `refresh()` dans les server actions.
- Next garde les pages précédentes cachées dans le DOM : en E2E, utiliser `.filter({ visible: true })` si un locator matche deux fois.
- Un fichier `"use server"` ne peut exporter que des fonctions async (pas de constantes).
- E2E : `workers: 1` car les comptes `testeur1` / `testeur2` (`apps/web/e2e/fixtures.ts`) sont partagés. Le projet `chronos` lance une instance dédiée (ports 3100 / 4100, `MATCH_TIMINGS` raccourcis, `REDIS_PREFIX=e2e`, `NEXT_DIST_DIR=.next-e2e`). Avec `E2E_PROD_URL`, seul le projet `prod` s'exécute contre la pile Docker.
- Windows : le shell Bash est Git Bash (il mangle les chemins des commandes docker : préférer PowerShell). Les chemins contenant des parenthèses (`app/(auth)`) se manipulent mieux avec les outils fichiers qu'avec des heredocs.
- **Tout texte d'interface passe par les dictionnaires** : ajouter la clé dans `fr.ts` et les 7 autres langues (TypeScript l'exige). Les E2E tournent en français (`locale: "fr-FR"` dans Playwright) et ciblent les textes français. Restent en français : pages légales (qui font foi), administration, messages système du chat générés par le serveur temps réel, emails.
- Champs contrôlés en E2E : au démarrage à froid du serveur de dev, une page peut rester un moment non interactive (recompilations « Fast Refresh ») et ignorer la saisie ; refaire la saisie et recharger la page si besoin (`fillUntilEnabled` dans `account.spec.ts`).
- L'en-tête (`site-header.tsx`) a un flou d'arrière-plan (`backdrop-blur`), qui piège les éléments `fixed` de ses descendants : panneaux et overlays ouverts depuis l'en-tête passent par `createPortal(…, document.body)` (voir `components/friends/friends-panel.tsx`).
- L'effacement total du classement n'a **pas** de test E2E (il supprimerait les matchs de la base de dev) : il est testé dans une transaction annulée (`npm run test:unit -w web`, lancé avec `--conditions=react-server` pour `server-only`).
- Le test E2E de fin de saison remet à zéro les cotes **Yu-Gi-Oh! Standard** de la base de dev : il sauvegarde puis restaure le classement (`snapshotLadder` / `restoreLadder`) et n'est jamais lancé en mode `prod`.
- `@node-rs/argon2` est un module natif (paquet par plateforme, `serverExternalPackages`) : après une mise à jour, vérifier qu'il se charge dans l'image Docker (`docker build --target web`, puis `node -e "require('@node-rs/argon2')"` dans `/app/apps/web`). Son enum `Algorithm` est un `const enum` inutilisable avec `isolatedModules` : valeur `2` (Argon2id).
- La salle de jeu (`YugiohRoom` / `CommanderRoom`) n'est montée qu'après `match:join` : la liste des présents envoyée pendant cette jonction arriverait avant les écoutes WebRTC. D'où `useRejoinWhenListening`, qui rejoint la salle une fois les écoutes en place (sans effet de bord côté serveur).
- Tests E2E qui annulent des matchs directement en base : clôturer aussi les appels aux judges (`CLOSE_ORPHAN_CALLS` dans `e2e/helpers.ts`), sinon le tableau des judges garde des appels fantômes.
- En dev, React rejoue les effets (StrictMode) : ne pas révoquer une URL `blob:` dans le nettoyage d'un effet dont la valeur vient d'un `useMemo` (l'aperçu de la photo utilise une data URL).
- `sharp` (recadrage des photos de profil, GIF animés compris) est un module natif comme `@node-rs/argon2` : même vérification dans l'image Docker.
- Les composants de l'en-tête sont rendus hors `<Suspense>` : pas de `usePathname()` / `useSearchParams()` dans un composant toujours affiché (erreur de prérendu sur `/match/[id]`). `FriendsPanel` et `JudgeCallWatcher` n'en utilisent que parce qu'ils ne s'affichent qu'une fois la session chargée.
- E2E `chronos` : l'instance démarre à froid ; `chronos.spec.ts` précompile les pages (`beforeAll`), et son temps de préparation est de 20 s (`E2E_TIMINGS`) : à 8 s, la salle de match s'affichait parfois après l'annulation du match dans la suite complète.
- Sources externes des banlists : YGOPRODeck, Scryfall (User-Agent et Accept exigés, 100 ms entre deux pages) et la page officielle Konami (HTML analysé : `konamiCurrentListPath`, `konamiChanges`). Si Konami change sa mise en page, la pastille « New » disparaît (erreur journalisée) sans casser la banlist.
- Constantes légales (contact, âge minimum 15 ans, hébergeur) : `apps/web/src/lib/legal.ts`. La suppression de compte anonymise l'utilisateur (« Joueur supprimé ») sans supprimer ses matchs.

## État du projet (au 17 octobre 2026)

### Terminé (sur `main`, poussé sur GitHub)
- Les 7 étapes de [PLAN.md](PLAN.md) : comptes et auth, matchmaking par cote, salle de match (webcam, micro, PV, chrono 50 min), ready check, déclaration / confirmation / contestation du résultat, Glicko-2 et classement, profils, administration (litiges, suspensions), pile Docker de production.
- Mise en ligne sur https://duelarena.fr (VPS Hostinger, `/opt/duel-arena`) : HTTPS par Caddy / Let's Encrypt, redirection `www` vers le domaine principal, emails via Resend (domaine vérifié).
- Appels à un judge : rôle « judge », chat joueurs + judge, vidéo des deux terrains, outils (temps additionnel, correction PV / manches, décision).
- Mode spectateur : `/watch`, vidéo et son des joueurs, 5 spectateurs au plus, refus possible dans les Réglages.
- Pages légales et RGPD : pied de page (mentions légales, CGU, confidentialité, cookies), case « 15 ans ou plus + CGU » à l'inscription, suppression de compte dans les Réglages, mention Glicko-2 retirée de l'interface.
- Tests au moment de la dernière fusion : 45 unitaires, 35 d'intégration, 22 E2E, build OK.
- **Mode non classé** : `Match.ranked`, file séparée (appariement par cote), aucune cote ni statistique modifiée, mention « Non classé » partout.
- **Amis** : demandes par pseudo, présence (vert en ligne / orange en match / gris hors ligne), bouton « Regarder » vers le match d'un ami, messages privés persistants avec non-lus, défi en non classé.
- **Saisons** : bouton admin « Terminer la saison et réinitialiser le classement » ; classement final archivé et consultable.
- **Matchs en direct** : cote moyenne, temps restant, tri.
- **Réglages du compte** : changement de pseudo (1 fois / 30 jours, mots interdits), de mot de passe (ou ajout pour les comptes Discord / Google) ; liste de mots interdits gérée par l'admin (Administration → Mots interdits).
- **Langues** : FR, EN, DE, ES, IT, PT, NL, PL ; sélecteur dans le pied de page et les Réglages.
- **Micro du judge** : le judge qui a pris l'appel peut parler aux deux joueurs ; à la fin de son appel (clôture ou fin du match), il revient au tableau des appels.
- **Accueil** : « Créer un compte » masqué une fois connecté ; carrousel des matchs en cours (membres connectés, masqué s'il n'y en a aucun).
- **Connexion** : retour sur l'accueil (formulaire, Discord / Google ; nouveaux comptes OAuth → choix du pseudo).
- **Photo de profil** (Réglages), retirable par l'admin ; **effacement total du classement** (bouton admin, en plus de la fin de saison).

### Ajouté le 17 octobre 2026 (sur `main`, poussé sur GitHub)
- **Sons** (`lib/sounds.ts`, Web Audio) : message privé, demande de duel, match trouvé (sur toutes les pages) ; désactivables dans les Réglages (stockage local).
- **Temps de préparation (ready check) : 5 min** au lieu de 2.
- **Spectateurs** : caméras côte à côte sur toute la largeur, bouton plein écran par caméra ; **chat des spectateurs** (`apps/realtime/src/spectators/chat.ts`).
- **Salle de match pleine largeur** (jusqu'à 1 800 px) : vidéo adverse sur 2/3 de l'écran, 3/4 à partir de 1 536 px.
- **Plein écran** (vidéo de l'adversaire) : barre des PV pour gérer ses PV sans quitter le plein écran (`FullscreenLp`).
- **Réglages** : caméras de même taille (`User.equalCameraSize`), profil privé (`User.profilePrivate`), sons.
- **Mots de passe en Argon2id** (`lib/password.ts`), anciens hachages scrypt convertis à la connexion. Vérifié dans l'image Docker de production.
- Tests : 49 unitaires (shared), 12 unitaires web, 36 d'intégration, 32 E2E, build OK.

### Magic : Commander (fusionné sur `main` et poussé le 17 octobre 2026)
- **Magic : Commander** à 2, 3 ou 4 joueurs : sélecteur de jeu dans l'en-tête, files par nombre de joueurs, salle avec toutes les caméras (2 : disposition Yu-Gi-Oh! ; 3 : deux adversaires côte à côte ; 4 : grille 2 × 2), compteurs (PV, poison, blessures de chaque commandant), élimination automatique, abandon, déclaration du vainqueur ou d'une partie nulle confirmée par **tous** les autres joueurs, litige tranché par l'admin, judges (correction des compteurs, décision), spectateurs (toutes les caméras, chat), défi entre amis (partie à 2), historique et statistiques sur le profil.
- **Judges** : choix des jeux arbitrés (tableau des appels), alerte sonore et notification à chaque nouvel appel, sauf pendant leur propre match.
- **Photo de profil** : choix de la zone (glisser + zoom), GIF animés conservés (recadrage par `sharp` sur le serveur, WebP animé), envoi par `POST /api/avatars`.
- Mentions Wizards of the Coast (Politique sur le contenu de fans) dans le pied de page, les mentions légales et les CGU.
- Tests : 61 unitaires (shared), 12 unitaires web, 42 d'intégration, 35 E2E, build OK ; `sharp` et Argon2 vérifiés dans l'image Docker.

### Formats, banlists, glossaire (fusionnés sur `main` et poussés le 17 octobre 2026)
- **Formats** : Yu-Gi-Oh! Standard / Genesys / Edison, Magic Commander / Standard / Pauper ; sélecteur de format dans l'en-tête ; Magic Standard et Pauper comme Yu-Gi-Oh! (Bo3, 50 min, 20 PV) ; **cote, classement et saisons par format** (Commander jamais classé) ; profil et administration par format.
- **Banlist** par format (`/banlist`), toujours à jour, onglets « Derniers changements » / interdites / limitées / semi-limitées (ou bannies / Game Changers / points), pastille « New » et cartes redevenues illimitées (liste officielle Konami pour Yu-Gi-Oh! Standard).
- **Glossaire des mots-clés Magic** (`/glossary`, FR / EN).
- **En-tête adaptatif** : menu ☰ sous 1 024 px (liens, jeu / format, connexion / inscription), aucune barre de défilement horizontale.
- **Message privé** : cliquer sur la notification ouvre la conversation.
- Tests : 64 unitaires (shared), 18 unitaires web, 45 d'intégration, 37 E2E (chacun passé ; Commander à 4, en WebRTC maillé, reste sensible à la charge de la machine dans la suite complète), build OK.

### Modération (fusionnée sur `main` et poussée le 17 octobre 2026)
- **Rôle de modérateur** : attribué et retiré par l'admin seulement ; arbitre comme un judge ; page **Modération** pour attribuer les jeux de chaque judge (les judges ne les choisissent plus eux-mêmes), appliqués tout de suite à leurs onglets ouverts.
- Tests : 65 unitaires (shared), 18 unitaires web, 46 d'intégration, 38 E2E.

### Reste à faire
- Redéployer le serveur : la production n'a ni le rôle de modérateur, ni Magic (Commander, Standard, Pauper), ni les formats et banlists, ni les spectateurs, ni les pages légales, ni le non classé, les amis, les saisons, la liste des matchs en direct, les réglages du compte et les langues (migrations appliquées au démarrage) : `git pull` + `docker compose … up -d --build` (voir plus bas).
- Créer la boîte mail `contact@duelarena.fr` chez Hostinger (affichée sur toutes les pages légales).
- Relais TURN (`docker compose --profile turn`, `TURN_URLS` / `TURN_SECRET`) : à vérifier en production si des joueurs en 4G ou en réseau d'entreprise n'arrivent pas à se voir.
- Facultatif : faire relire les textes légaux par un juriste (modèles solides, mais non relus).

### Décisions importantes
Règles de jeu, choisies par l'utilisateur :
- **Bo3** ; chrono de 50 min lancé quand les deux joueurs sont prêts.
- **Temps écoulé sans vainqueur en deux manches → défaite des deux, même à 1-0.** Pas de départage : seul un Bo3 joué jusqu'au bout rapporte des points.
- Ready check (temps de préparation) de 5 min (2 min à l'origine, allongé à la demande de l'utilisateur) : sinon match annulé, sans points (avec temps de pénalité après plusieurs « Prêt » manqués).
- Saisie du résultat en 5 min : sinon annulation si le match a été terminé avant la fin du chrono, défaite des deux si le temps était écoulé.
- Le gagnant déclare le résultat (score et vainqueur du dé), **l'adversaire confirme ou conteste** ; une contestation va à l'admin, qui tranche d'après le journal horodaté du match. Aucun joueur ne peut ainsi s'attribuer seul une victoire.
- Chaque joueur ne modifie **que ses propres PV et manches** (un judge peut corriger).
- Le dé est une **statistique seulement** ; **pas de bonus pour un 2-0**.
- Une seule caméra, filmant le tapis de jeu.
- Admins désignés par email (`ADMIN_EMAILS`) : pas de rôle à attribuer à la main au lancement.

Choix techniques :
- **Serveur temps réel séparé de Next.js** : WebSockets persistants et minuteurs qui doivent se déclencher même si les joueurs ont fermé l'onglet (BullMQ persiste dans Redis et survit à un redémarrage).
- **Vidéo en pair-à-pair, sans serveur média** : pas de coût d'infrastructure vidéo. D'où la limite de 5 spectateurs et leur débit réduit, puisque c'est la connexion montante du joueur qui envoie un flux à chacun.
- **Spectateurs** réservés aux membres connectés, autorisés par défaut mais refusables par chaque joueur. Le chat des joueurs reste entre joueurs et judge.
- **Chat des spectateurs** (demandé par l'utilisateur) : jamais transmis aux joueurs (aucun conseil pendant le duel) ; lisible des judges / admins présents (modération) ; éphémère dans Redis (100 messages, 24 h), pas en base.
- **Profil privé** : en-tête (pseudo, photo, palier, cote, rang) toujours public, puisqu'il figure au classement ; statistiques, courbe, saisons et historique réservés au joueur, à ses amis et aux admins. Le joueur reste listé au classement.
- **Sons** : préférence de l'appareil (stockage local), pas du compte : on peut vouloir du son sur l'ordinateur et pas sur le téléphone. Sons synthétisés (Web Audio), aucun fichier audio.
- **Argon2id** (64 Mio, 3 passes, `@node-rs/argon2`, natif hors du fil principal) plutôt que le scrypt par défaut de Better Auth (32 Mio) : recommandation n° 1 OWASP / RFC 9106. Les hachages scrypt existants sont vérifiés puis remplacés à la connexion (aucune réinitialisation imposée).
- **Pas de bandeau cookies** : seuls des cookies strictement nécessaires (session, OAuth) et le stockage local des périphériques sont utilisés, ce qui en dispense selon la CNIL. Tout ajout de mesure d'audience imposera un consentement.
- **Éditeur anonyme** dans les mentions légales (particulier, LCEN art. 6-III-2), coordonnées confiées à l'hébergeur. **Âge minimum 15 ans** (âge du consentement numérique en France).
- **Suppression de compte = anonymisation** (« Joueur supprimé ») : les matchs passés restent, pour garder l'historique et les cotes des adversaires cohérents.
- **Mention « Glicko-2 » retirée de l'interface** à la demande de l'utilisateur ; l'algorithme reste utilisé.
- **Non classé** (choix de l'utilisateur : file dédiée + défi entre amis) : appariement par cote quand même, pour des matchs équilibrés ; mêmes règles et même arbitrage que le classé. Les statistiques de dé ne comptent que les matchs classés, comme les victoires / défaites.
- **Commander** (choix de l'utilisateur) : jamais classé ; une seule partie, sans chrono ; **2 joueurs : 20 PV** (comme le Duel Commander) mais avec la règle des 21 blessures de commandant ; **3-4 joueurs : 40 PV** (règles officielles) ; 10 poisons font perdre. Sélecteur de jeu global dans l'en-tête.
- **Commander, résultat** : un joueur annonce le vainqueur (le dernier en jeu est proposé) ou une partie nulle ; tous les autres confirment (validation automatique au bout de 5 min pour les absents) ; une contestation va à l'admin. Victoire automatique quand tous les autres ont **abandonné** (pas quand un compteur tombe à 0 : une erreur de saisie se corrige).
- **Modération** (choix de l'utilisateur) : rôle de modérateur donné par l'admin seulement ; seuls les modérateurs et l'admin attribuent les jeux arbitrés par les judges. Hiérarchie joueur < judge < modérateur < admin (un modérateur peut aussi arbitrer), pour éviter les rôles multiples.
- **Formats** (choix de l'utilisateur) : un classement par format (Commander exclu) ; Magic Standard et Pauper suivent les règles Yu-Gi-Oh! (Bo3, 50 min, mêmes règles de temps écoulé), 20 PV. Genesys : plafond de 100 points, Lien et Pendule interdits. Edison : liste TCG de mars 2010, figée.
- **Pastille « New »** (demandée par l'utilisateur) : pour Yu-Gi-Oh! Standard, les changements viennent de la liste officielle Konami (colonne « Remarks ») et non d'une comparaison de versions YGOPRODeck, jugée moins fiable par l'utilisateur.
- **Défi entre amis = toujours non classé** : un défi choisi ne doit pas pouvoir servir à gonfler une cote (arrangements entre amis).
- **Messages privés persistants** (choix de l'utilisateur) : historique, réception hors ligne et non-lus ; supprimés avec le compte, y compris les messages reçus. 100 amis et demandes au plus.
- **Regarder la partie d'un ami** suit les mêmes règles que les spectateurs (choix de l'utilisateur) : refus des joueurs respecté, 5 places.
- **Pseudo modifiable une fois tous les 30 jours** (choix de l'utilisateur), majuscules libres : limite l'usurpation et le changement de nom pour échapper à une mauvaise réputation. L'API Better Auth est verrouillée (`immutableUsername` + contrôle de `displayUsername`) pour que la limite ne soit pas contournable.
- **Mots interdits** (choix de l'utilisateur : insultes, haine, usurpation de rôle, Konami, liste modifiable par l'admin) : détection normalisée (leet, accents, répétitions) ; mots de moins de 5 lettres seulement en segment entier, pour éviter les faux positifs (« Conan », « Faucon »). Pas de cache, pour qu'un mot ajouté s'applique tout de suite.
- **Langues** (choix de l'utilisateur) : 8 langues européennes principales ; pages légales non traduites (le français fait foi, droit français) ; administration en français (réservée au propriétaire).
- **Reset du ladder = nouvelle saison** (choix de l'utilisateur) : classement final archivé, cotes remises à 1500 et placement à refaire, historique des matchs conservé. Litiges à trancher avant (sinon leur résolution compterait dans la nouvelle saison) ; matchs classés en cours annulés. La courbe de cote du profil ne montre que la saison en cours.

## Façon de travailler

**Mettre à jour ce fichier à la fin de chaque étape importante** (fonctionnalité terminée, fusion, déploiement, nouvelle décision) : sections « État du projet », « Décisions importantes » et « Pièges » si besoin.

Une branche par fonctionnalité ; fusion dans `main` et `git push` (remote GitHub privé `origin`) **uniquement avec l'accord explicite de l'utilisateur**. Ne jamais committer `.env` / `.env.production`. Déploiement : sur le VPS, `git pull` puis `docker compose --env-file .env.production -f docker-compose.prod.yml up -d --build` (les migrations s'appliquent au démarrage).

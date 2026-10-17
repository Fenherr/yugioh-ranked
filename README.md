# Duel Arena

Duels de cartes en remote IRL (Yu-Gi-Oh! et Magic: The Gathering) : matchmaking par rang, webcam, micro, PV et chrono, plusieurs formats par jeu. Voir [PLAN.md](PLAN.md) pour l'architecture complète et [DEPLOIEMENT.md](DEPLOIEMENT.md) pour la mise en ligne.

## Prérequis

- Node.js 22+
- Docker Desktop (lancé)

## Démarrage

```bash
npm install
cp .env.example .env        # puis compléter BETTER_AUTH_SECRET et ADMIN_EMAILS
npm run services:up         # PostgreSQL (port 5433) + Redis (port 6380)
npm run db:migrate          # crée les tables
npm run dev                 # site http://localhost:3000 + temps réel http://localhost:4000
```

Sans `RESEND_API_KEY`, les emails (confirmation, mot de passe oublié) ne sont pas envoyés : leur lien s'affiche dans la console du serveur.

## Connexion Discord / Google (optionnel)

Les boutons n'apparaissent que si les identifiants sont renseignés dans `.env`.

- **Discord** : [portail développeur](https://discord.com/developers/applications) → New Application → OAuth2. Redirect : `http://localhost:3000/api/auth/callback/discord`
- **Google** : [console Google Cloud](https://console.cloud.google.com/apis/credentials) → Identifiants OAuth (application Web). Redirect : `http://localhost:3000/api/auth/callback/google`

## Page d'accueil

« Créer un compte » n'apparaît qu'aux visiteurs non connectés. Les membres connectés voient un carrousel des matchs en cours (joueurs, manches, cote moyenne, temps restant, spectateurs, bouton « Regarder ») ; il n'est pas affiché s'il n'y a aucun match en cours.

## Jeux et formats

L'en-tête propose le **jeu** (Yu-Gi-Oh! ou Magic) et son **format** (cookies `game` et `format`, `packages/shared/src/formats.ts`) :

| Jeu | Format | Partie | Classement |
| --- | --- | --- | --- |
| Yu-Gi-Oh! | Standard (liste TCG en vigueur), Genesys (100 points, sans Lien ni Pendule), Edison (liste figée de mars 2010) | Bo3, 50 min, 8 000 PV | un par format |
| Magic | Standard, Pauper | Bo3, 50 min, 20 PV (mêmes règles de temps que Yu-Gi-Oh!) | un par format |
| Magic | Commander (2, 3 ou 4 joueurs) | une partie, sans chrono | jamais classé |

- **Cotes par format** (table `player_rating`) : chaque format a sa cote, son classement et ses saisons (l'admin termine la saison format par format). Le profil a un onglet par format.
- **Banlist** (`/banlist`) : liste de chaque format, toujours à jour. Sources : YGOPRODeck (Standard, points Genesys) et Scryfall (Magic), mises en cache (1 h ; 6 h pour Genesys) ; Edison est versionnée dans le dépôt. Onglets comme la liste officielle de Konami : **Derniers changements**, puis une section par statut ; recherche par nom.
- **Pastille « New »** (jaune, contour noir) : cartes ajoutées ou changées à la dernière mise à jour, jusqu'à la suivante. Yu-Gi-Oh! Standard : d'après la colonne « Remarks » de la [liste officielle de Konami](https://www.yugioh-card.com/en/limited/), qui donne aussi les cartes redevenues illimitées ; autres formats : comparaison avec la version précédente enregistrée (table `banlist_snapshot`, aucune pastille à la première visite d'un format).
- **Glossaire Magic** (`/glossary`, lien affiché quand Magic est choisi) : mots-clés et actions (définitions en français et en anglais ; les autres langues affichent l'anglais).
- **En-tête adaptatif** : sous 1 024 px, liens, choix du jeu / format et connexion / inscription passent dans un menu (bouton ☰).

## Magic : Commander

Choisissez Magic puis le format Commander dans l'en-tête : la page Jouer propose des parties à **2, 3 ou 4 joueurs**, jamais classées, en une seule partie et sans chrono.

- **Règles** : 20 PV à 2 joueurs, 40 PV à 3 ou 4 ; 21 blessures de combat d'un même commandant ou 10 marqueurs poison font perdre (`packages/shared/src/games.ts`).
- **Salle** : toutes les caméras (vidéo en pair-à-pair maillée, débit plafonné à 1 Mb/s par adversaire à 3-4 joueurs) ; chaque joueur tient ses compteurs (PV, poison, blessures reçues de chaque commandant), visibles de tous ; barre des compteurs en plein écran.
- **Fin de partie** : élimination automatique ; un joueur annonce le vainqueur ou une partie nulle, tous les autres confirment ; contestation → admin. Tous les autres ont abandonné → victoire automatique.
- Judges (avec correction des compteurs), spectateurs et leur chat, défi entre amis (partie à 2), historique sur le profil : comme en Yu-Gi-Oh!.
- **Judges** : les modérateurs leur attribuent les jeux qu'ils arbitrent (voir « Modération ») ; un son et une notification signalent chaque nouvel appel, sauf pendant leurs propres matchs.

## Duels non classés

Page « Jouer » : « Duel classé » ou « Duel non classé ». Le non classé utilise une file séparée (appariement par cote quand même, pour des matchs équilibrés) et suit les mêmes règles (Bo3, chronos, déclaration / confirmation), mais ne modifie ni la cote, ni les victoires / défaites, ni les statistiques de dé. Il apparaît dans l'historique du profil avec la mention « Non classé ». Bot : `--unranked`.

## Langues

Interface en 8 langues : français (langue source), anglais, allemand, espagnol, italien, portugais, néerlandais et polonais. La langue suit celle du navigateur, puis le choix fait dans le pied de page ou les Réglages (cookie `locale`). Les adresses ne changent pas (`/play` dans toutes les langues) ; `/en/play` force une langue. Les pages légales restent en français (version qui fait foi), avec un avertissement traduit. L'administration et les messages système du chat (annonces des judges) restent en français.

- Textes : `apps/web/src/i18n/messages/<langue>.ts`. Le français est la référence : TypeScript refuse une clé manquante ou en trop dans les autres langues, et `npm run test:unit -w web` vérifie que chaque traduction garde les mêmes variables `{…}` et balises.
- Ajouter un texte : la clé dans `fr.ts` puis dans les 7 autres fichiers ; `t("cle")` via `getT()` (Server Components), `getActionT()` (Server Actions) ou `useT()` (Client Components).

## Réglages du compte

- **Pseudo** : modifiable une fois tous les 30 jours (les majuscules restent libres) ; l'ancien pseudo redevient disponible. L'API Better Auth ne permet plus de le changer (`immutableUsername`) : seul le choix initial (inscription, première connexion Discord / Google) et les Réglages le fixent.
- **Mots interdits** : insultes et propos haineux (8 langues), usurpation de rôle (admin, modo, judge, officiel…) et Konami, détectés même déguisés (`c0nn4rd`, accents, lettres répétées). Liste intégrée dans `packages/shared/src/forbidden-words.ts`, complétée par l'admin (Administration → Mots interdits, avec un testeur de pseudo). Vérifiés à l'inscription, au choix et au changement de pseudo.
- **Photo de profil** : PNG, JPEG, WebP ou GIF (8 Mo au plus) ; le joueur choisit la zone à afficher (glisser, zoom), le serveur la recadre avec `sharp` en 256 × 256 WebP, **animé pour un GIF** (`POST /api/avatars`), stockée en base (table `avatar`) et servie par `/api/avatars/<id>` (adresse versionnée, mise en cache). L'admin peut retirer la photo d'un joueur (Administration → Joueurs).
- **Mot de passe** : changement (ancien mot de passe demandé, autres appareils déconnectés) ; un compte Discord / Google peut en définir un. Hachage **Argon2id** (64 Mio, 3 passes, sel aléatoire ; `apps/web/src/lib/password.ts`) ; les anciens hachages scrypt sont acceptés puis convertis à la connexion suivante.
- **Profil privé** : seuls le joueur, ses amis et les admins voient ses statistiques, sa courbe de cote, ses saisons passées et son historique ; les autres ne voient que l'en-tête (pseudo, photo, palier, cote, rang), qui figure de toute façon au classement.
- **Caméras de même taille** : en match, sa propre caméra affichée à la même taille que celle de l'adversaire (côte à côte) au lieu de la vignette à droite. Quel que soit ce réglage, la vidéo de l'adversaire en **plein écran** garde une barre des PV (PV des deux joueurs, manches, chrono, dégâts rapides, saisie, annulation, manche perdue), repliable.
- **Sons** : message privé, demande de duel, match trouvé (synthétisés avec Web Audio, `apps/web/src/lib/sounds.ts`) ; désactivables, préférence propre à l'appareil (stockage local), boutons pour les écouter.

## Amis

Bouton « Amis » dans l'en-tête (joueurs ayant choisi leur pseudo) : panneau latéral avec la liste d'amis et les demandes.

- **Ajout par pseudo**, acceptation ou refus par l'autre joueur (100 amis et demandes au plus).
- **Présence en direct** : rond vert (en ligne), orange (en match), gris (hors ligne).
- **Regarder** le match d'un ami (mêmes règles que les spectateurs : refus des joueurs, 5 places).
- **Messages privés** entre amis, conservés, avec compteur de non-lus et notification.
- **Défier** un ami connecté en duel non classé (valable 1 minute) : s'il accepte, les deux joueurs arrivent dans la salle du match.

## Administration

Les comptes dont l'email figure dans `ADMIN_EMAILS` deviennent administrateurs à l'inscription (menu utilisateur → « Administration », ou `/admin`).

- **Matchs et litiges** : litiges à trancher (victoire de l'un, défaite des deux, annulation) d'après le journal horodaté du match (PV, manches, déclarations…), avec alerte si le score saisi en jeu contredit la déclaration ; annulation d'un match bloqué.
- **Effacement total** : « Effacer complètement le classement » (même carte, confirmation « TOUT EFFACER ») supprime aussi tous les matchs classés (historique, journaux, chats, appels, variations de cote) et les saisons archivées, puis repart de la saison 1. Matchs non classés, amis et messages privés conservés. Testé dans une transaction annulée (`apps/web/src/lib/seasons.test.ts`).
- **Saisons** : « Terminer la saison et réinitialiser le classement » (en bas de l'administration, confirmation en tapant « NOUVELLE SAISON »). Le classement final est archivé (Classement → « Saison N », et « Saisons précédentes » sur les profils), toutes les cotes repartent à 1500 et les matchs de placement sont à refaire. Les matchs classés en cours sont annulés ; les litiges doivent être tranchés avant. L'historique des matchs est conservé.
- **Joueurs** : recherche par pseudo ou email, suspension (1 j, 7 j, 30 j ou définitive, avec motif) et levée. Une suspension révoque les sessions, annule les matchs en cours et déconnecte le joueur du temps réel.

Les décisions passent par l'API interne du serveur temps réel (`INTERNAL_API_SECRET`, partagé entre les deux applications) pour que les cotes et la diffusion aux joueurs suivent exactement le même chemin qu'un match normal.

## Rôles et modération

Rôles, du moins au plus étendu : **joueur < judge < modérateur < admin** ; chaque rôle a les pouvoirs des précédents (`packages/shared/src/roles.ts` : `canJudge`, `canModerate`).

- **Modérateur** : nommé et retiré par l'admin seulement (Administration → Joueurs → « Nommer modérateur ») ; arbitre comme un judge et attribue les jeux de chaque judge sur la page **Modération** (`/moderation`, menu du compte).
- Un judge ne choisit plus lui-même ses jeux : ils sont attribués par un modérateur ou l'admin.

## Judges (arbitres)

Pendant un match, chaque joueur peut **appeler un judge** (bouton dans le cadre « Judge & chat »). Un chat s'ouvre entre les deux joueurs et le judge.

- **Nommer un judge** : Administration → Joueurs → « Nommer judge ». Les modérateurs et les administrateurs sont judges d'office.
- **Jeux arbitrés** : attribués par les modérateurs et l'admin (page **Modération**), affichés en lecture seule sur le tableau des appels ; un changement s'applique tout de suite aux onglets ouverts du judge.
- **Tableau des appels** (`/judge`, lien « Judge » dans l'en-tête) : mis à jour en direct, avec notification des nouveaux appels.
- **Salle d'arbitrage** : le judge voit et entend les deux terrains en direct (sans caméra de son côté), les PV et les manches. Il peut **parler aux deux joueurs** (« Activer mon micro », coupable à tout moment) et dispose d'outils : temps additionnel (+1, +3, +5 min, 15 min au plus par match), correction des PV et des manches, perte de manche, décision sur le match (avec mise à jour des cotes), clôture de l'appel. Quand l'appel qu'il a pris se termine (clôture ou fin du match), il revient automatiquement au tableau des appels.
- Seul le judge qui a pris l'appel (ou un administrateur) peut agir ; les autres judges peuvent observer. Chaque action est annoncée dans le chat et tracée dans le journal du match (visible dans l'administration, avec la transcription du chat).

## Spectateurs

Les membres connectés peuvent regarder les matchs en cours (lien « En direct » dans l'en-tête, `/watch`) : les deux terrains, le son des joueurs, les PV, les manches et le chrono.

- **Liste** : cote moyenne de chaque affiche (avec son palier), temps restant au chrono, classé ou non ; tri par cote moyenne ou par temps restant. Les spectateurs n'ont pas de micro : les joueurs ne les entendent pas.
- **Salle** : les deux caméras côte à côte sur toute la largeur de l'écran (jusqu'à 1 800 px), chacune avec un bouton plein écran.
- **Chat des spectateurs** : entre spectateurs (les judges et admins présents le lisent aussi), **jamais transmis aux joueurs**, pour qu'aucun conseil ne leur parvienne. Éphémère : 100 derniers messages par match, gardés 24 h dans Redis, retrouvés après un rechargement de page.
- **5 spectateurs au plus** par match : la vidéo passe en pair-à-pair, chaque joueur envoie une version allégée (≈ 0,5 Mb/s) à chaque spectateur. Les judges ne comptent pas dans cette limite et reçoivent la pleine qualité.
- **Consentement** : Réglages → « Autoriser les spectateurs » (activé par défaut). Si l'un des deux joueurs refuse, le match n'apparaît pas et son adresse est refusée.
- Le **chat des joueurs reste privé** (joueurs et judge uniquement) ; les joueurs voient combien de spectateurs les regardent.

## Pages légales et RGPD

Pied de page : mentions légales (éditeur particulier anonyme, hébergeur Hostinger), conditions d'utilisation, politique de confidentialité et cookies. Les constantes (email de contact, âge minimum, hébergeur) sont dans `apps/web/src/lib/legal.ts`.

- Inscription réservée aux 15 ans et plus, avec acceptation des CGU et de la politique de confidentialité.
- Aucun bandeau cookies : seuls des cookies strictement nécessaires (session) sont utilisés, dispensés de consentement.
- Réglages → « Supprimer mon compte » : email, pseudo, avatar, connexions et messages effacés ; les matchs passés restent sous « Joueur supprimé ».

## Jouer seul en local (adversaire fictif)

Lancez une recherche de duel dans le navigateur, puis dans un autre terminal :

```bash
npm run bot -w realtime -- <email> <mot de passe>
```

Le bot se connecte avec ce compte (email confirmé), entre en file, se déclare prêt et confirme automatiquement le résultat que vous déclarez. Ajoutez `--dispute` pour qu'il conteste.

## Données de démonstration

Pour peupler le classement et les profils (30 joueurs fictifs `@demo.test`, ~400 matchs simulés avec un vrai calcul Glicko-2) :

```bash
npm run seed:demo -w realtime
```

Pour les supprimer : `npm run seed:demo -w realtime -- --reset`. Ces joueurs n'ont pas de mot de passe et ne peuvent pas se connecter.

## Tests de bout en bout (deux navigateurs, webcams simulées)

```bash
npx playwright install chromium   # une seule fois
npm run test:e2e
```

Deux comptes (`testeur1`, `testeur2`, voir `apps/web/e2e/fixtures.ts`) s'affrontent dans deux navigateurs Chromium isolés. Deux projets :

| Projet | Serveurs | Scénarios |
|---|---|---|
| `duel` | dev (3000 / 4000), durées réelles | Commander à 3 et à 4 (un navigateur par joueur, spectateur, alerte judge), sélecteur de jeu, duel complet (vidéo, micro, PV, rechargement, manches, victoire), contestation, abandon, profils et classement après un match, profil inconnu, arbitrage d'un litige, suspension, accès admin refusé, appel à un judge (trois navigateurs), spectateur (trois navigateurs, chat des spectateurs) et refus des spectateurs, caméras de même taille et PV en plein écran, profil privé, pages légales, acceptation des CGU, suppression de compte, réglages du compte (pseudo, mot de passe, mots interdits), langues, page d'accueil (bouton d'inscription, carrousel), duel non classé, fin de saison (classement sauvegardé puis restauré), amis (trois navigateurs : demande, présence, messages, défi, regarder) |
| `chronos` | instance dédiée (3100 / 4100), durées raccourcies via `MATCH_TIMINGS`, clés Redis `e2e:` | ready check manqué, temps écoulé → défaite des deux, adversaire déconnecté, match terminé sans saisie |

Les serveurs sont démarrés automatiquement s'ils ne tournent pas déjà. Un seul projet : `npm run test:e2e -- --project=chronos`.

**Contre la pile de production** (images Docker + Caddy, ex. sur `https://localhost`) : définir `E2E_PROD_URL`, ainsi que `DATABASE_URL` pointant vers sa base (les tests y préparent leurs comptes) et `NODE_TLS_REJECT_UNAUTHORIZED=0` pour le certificat local. Les connexions y sont limitées par IP (3 / 10 s) : les tests attendent le délai indiqué par le serveur.

## WebRTC en production (TURN)

En local, la connexion vidéo est directe. En production, certains réseaux (4G, entreprises) bloquent les connexions directes : un relais TURN est alors nécessaire. Sur le serveur Linux :

```bash
docker compose --profile turn up -d
```

puis renseigner `TURN_URLS` (ex. `turn:votre-domaine:3478`) et `TURN_SECRET` dans `.env`. Les identifiants TURN donnés aux joueurs sont temporaires (6 h).

## Structure

```
apps/web          Next.js 16 : pages, auth (Better Auth), salle de match
apps/realtime     Fastify + Socket.IO : matchmaking, machine à états des matchs, minuteurs BullMQ
packages/shared   Code partagé : durées, machine à états, Glicko-2, appariement, contrat Socket.IO
packages/db       Schéma Prisma 7 + client partagé
```

## Commandes utiles

| Commande | Rôle |
|---|---|
| `npm run dev` | Site + serveur temps réel |
| `npm test` | Tests unitaires (shared) et d'intégration (realtime, nécessite Docker) |
| `npm run test:e2e` | Duel complet à deux navigateurs (Playwright) |
| `npm run build` | Build de production |
| `npm run lint` | ESLint |
| `npm run db:migrate` | Applique / crée les migrations (puis **redémarrer `npm run dev`** : le serveur de dev garde sinon l'ancien client Prisma en mémoire) |
| `npm run db:studio` | Explorateur de la base (Prisma Studio) |

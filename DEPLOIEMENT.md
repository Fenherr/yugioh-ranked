# Mise en ligne

Tout le site tourne sur **un seul serveur** avec Docker : le site, le serveur temps réel, PostgreSQL, Redis, le proxy HTTPS (Caddy, certificat Let's Encrypt automatique) et, en option, le relais vidéo TURN.

```
Internet ──443──▶ Caddy ──┬─ /socket.io ─▶ realtime (Socket.IO, minuteurs)
                          └─ le reste ───▶ web (Next.js)
                 PostgreSQL et Redis : réseau interne uniquement
          ──3478 + 49160-49200/udp──▶ coturn (relais vidéo, optionnel)
```

## 1. Ce qu'il faut

- **Un serveur** (VPS) sous **Ubuntu 24.04** : 2 vCPU et **4 Go de RAM** conseillés (la construction des images Next.js est gourmande ; 2 Go fonctionnent pour faire tourner le site mais la construction peut échouer). Ex. Hetzner CX22, OVH VPS-1 : 5 à 10 €/mois.
- **Un nom de domaine** (ou un sous-domaine, ex. `duel.mondomaine.fr`). Le HTTPS est **obligatoire** : sans lui, les navigateurs refusent l'accès à la webcam.

## 2. Pointer le domaine vers le serveur

Chez votre registrar, créez un enregistrement **A** (et **AAAA** si le serveur a une IPv6) :

| Type | Nom | Valeur |
|---|---|---|
| A | `@` (domaine nu, ex. `duelarena.fr`) | IP du serveur |
| CNAME | `www` | le domaine nu (ex. `duelarena.fr.`) |

**Supprimez tout autre enregistrement A / AAAA** pour `@` et `www` (beaucoup de registrars créent par défaut un enregistrement vers leur page de « parking ») : Let's Encrypt pourrait sinon contacter cette autre adresse et refuser le certificat.

Vérifiez avant de lancer le site, depuis votre PC : `nslookup mondomaine.fr 8.8.8.8` doit renvoyer **uniquement** l'IP du serveur. Après une modification DNS, attendez la durée du TTL (souvent 5 à 60 min) avant le premier lancement.

## 3. Préparer le serveur

Connecté en SSH :

```bash
# Docker
curl -fsSL https://get.docker.com | sh

# Pare-feu : SSH, HTTPS, et le relais vidéo TURN
sudo ufw allow 22/tcp
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw allow 443/udp
sudo ufw allow 3478
sudo ufw allow 49160:49200/udp
sudo ufw enable
```

## 4. Récupérer le code

Le code est sur le dépôt privé GitHub `Fenherr/yugioh-ranked`. Le serveur y accède avec une **clé de déploiement** (lecture seule, limitée à ce dépôt) :

```bash
# Sur le serveur : créer la clé et afficher sa partie publique
ssh-keygen -t ed25519 -N "" -f ~/.ssh/duel_arena_deploy -C "deploy duel-arena"
cat ~/.ssh/duel_arena_deploy.pub
```

Sur GitHub : dépôt → **Settings → Deploy keys → Add deploy key**, collez la clé publique (laissez « Allow write access » décoché). Puis, sur le serveur :

```bash
cat >> ~/.ssh/config <<'EOF'
Host github-duel-arena
  HostName github.com
  IdentityFile ~/.ssh/duel_arena_deploy
EOF

sudo mkdir -p /opt/duel-arena && sudo chown $USER /opt/duel-arena
git clone git@github-duel-arena:Fenherr/yugioh-ranked.git /opt/duel-arena
cd /opt/duel-arena
```

Le fichier `.env` de développement n'est pas dans le dépôt (et ne doit pas l'être) : la production a sa propre configuration, créée à l'étape suivante.

## 5. Configurer

```bash
sh deploy/init-env.sh duel.mondomaine.fr vous@email.fr
```

Le script crée `.env.production` avec des secrets aléatoires (base de données, sessions, API interne, TURN). L'email indiqué devient administrateur à l'inscription. Complétez ensuite si besoin (`nano .env.production`) :

- **Emails** (vérification de compte, mot de passe oublié) : créez un compte [Resend](https://resend.com), ajoutez votre domaine (Resend donne 3 enregistrements DNS à créer), puis renseignez `RESEND_API_KEY` et `EMAIL_FROM`. Sans clé, les liens de vérification apparaissent seulement dans les logs (voir §7).
- **Connexion Discord / Google** (optionnel) : URL de redirection à déclarer chez eux :
  `https://duel.mondomaine.fr/api/auth/callback/discord` et `.../callback/google`.

## 6. Lancer

```bash
docker compose --env-file .env.production -f docker-compose.prod.yml --profile turn up -d --build
```

La première fois, la construction prend quelques minutes. Les migrations de la base s'appliquent automatiquement, puis le site démarre. Caddy obtient le certificat HTTPS au premier accès : ouvrez `https://duel.mondomaine.fr`.

Sans relais TURN, retirez `--profile turn` et videz `TURN_URLS` dans `.env.production`.

## 7. Créer le compte administrateur

Inscrivez-vous sur le site avec l'email indiqué à l'étape 5. Si Resend n'est pas configuré, récupérez le lien de confirmation dans les logs :

```bash
docker compose --env-file .env.production -f docker-compose.prod.yml logs web | grep verify-email
```

Le menu utilisateur affiche alors « Administration ».

## 8. Au quotidien

| Action | Commande (depuis `/opt/duel-arena`) |
|---|---|
| Voir l'état | `docker compose --env-file .env.production -f docker-compose.prod.yml ps` |
| Logs en direct | `... logs -f web realtime` |
| Mettre à jour | `git pull` puis la commande du §6 (migrations automatiques) |
| Redémarrer | `... restart web realtime` |
| Sauvegarder la base | `sh deploy/backup.sh` (dans `backups/`, conservé 14 jours) |

Pour une sauvegarde quotidienne automatique : `crontab -e` puis
`0 4 * * * cd /opt/duel-arena && sh deploy/backup.sh`.
Pensez à copier régulièrement `backups/` ailleurs que sur le serveur.

**Restaurer** une sauvegarde :

```bash
gunzip -c backups/duel-AAAAMMJJ-HHMMSS.sql.gz | \
  docker compose --env-file .env.production -f docker-compose.prod.yml exec -T postgres psql -U duel duel
```

## 9. En cas de problème

- **Pas de certificat HTTPS** (`ERR_SSL_PROTOCOL_ERROR`) : le domaine doit pointer **uniquement** vers le serveur et les ports 80/443 être ouverts. `logs caddy` indique la cause : si l'erreur cite une autre IP que celle du serveur, un ancien enregistrement DNS (parking) traîne encore — corrigez-le, attendez le TTL, puis `restart caddy` pour relancer la demande de certificat.
- **La webcam de l'adversaire ne s'affiche pas** chez certains joueurs (4G, réseaux d'entreprise) : c'est le cas que résout le relais TURN — vérifiez qu'il tourne (`ps`, service `coturn`) et que `TURN_URLS` est rempli. Test : [Trickle ICE](https://webrtc.github.io/samples/src/content/peerconnection/trickle-ice/) doit afficher des candidats `relay`.
- **Erreur au démarrage de `web` ou `realtime`** : `logs migrate` (base inaccessible ?) puis `logs web realtime`.

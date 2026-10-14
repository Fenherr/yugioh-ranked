#!/usr/bin/env sh
# Crée .env.production avec des secrets aléatoires.
# Usage : sh deploy/init-env.sh <domaine> <email-admin> [email-letsencrypt]
set -eu

DOMAIN="${1:?Usage : sh deploy/init-env.sh <domaine> <email-admin> [email-letsencrypt]}"
ADMIN="${2:?Indiquez l'email du compte administrateur}"
ACME="${3:-$ADMIN}"
FILE=".env.production"

if [ -e "$FILE" ]; then
  echo "$FILE existe déjà : supprimez-le d'abord si vous voulez le régénérer." >&2
  exit 1
fi

secret() { openssl rand -hex 32; }

cat > "$FILE" <<CONF
# Généré par deploy/init-env.sh le $(date -u +%Y-%m-%d). Ne jamais versionner ce fichier.
SITE_DOMAIN=$DOMAIN
ACME_EMAIL=$ACME
ADMIN_EMAILS=$ADMIN

POSTGRES_PASSWORD=$(secret)
BETTER_AUTH_SECRET=$(secret)
INTERNAL_API_SECRET=$(secret)

# Relais TURN (activer avec --profile turn) : identifiants temporaires signés avec ce secret.
TURN_SECRET=$(secret)
TURN_URLS=turn:$DOMAIN:3478?transport=udp,turn:$DOMAIN:3478?transport=tcp

# Connexion Discord / Google (optionnel) — URL de redirection : https://$DOMAIN/api/auth/callback/<discord|google>
DISCORD_CLIENT_ID=
DISCORD_CLIENT_SECRET=
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=

# Emails (vérification de compte, mot de passe oublié) via Resend — domaine d'envoi à vérifier chez Resend.
RESEND_API_KEY=
EMAIL_FROM=Duel Arena <noreply@$DOMAIN>
CONF
chmod 600 "$FILE"
echo "✔ $FILE créé pour https://$DOMAIN (administrateur : $ADMIN)."

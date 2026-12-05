#!/usr/bin/env bash
set -euo pipefail

DOMAIN="${1:-}"
if [[ -z "$DOMAIN" ]]; then
  echo "Usage: sudo bash deploy/setup-vps.sh yourdomain.com [your@email.com]"
  exit 1
fi
SSL_EMAIL="${2:-gtsudip937@gmail.com}"
APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

echo "==> Installing Node.js 22, Nginx, and Certbot for $DOMAIN"
apt-get update -y
apt-get install -y curl nginx certbot python3-certbot-nginx ca-certificates gnupg
if ! command -v node >/dev/null 2>&1 || [[ "$(node -v | sed 's/v//' | cut -d. -f1)" -lt 20 ]]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi

cd "$APP_DIR"
if [[ ! -f .env ]]; then
  cp .env.example .env
fi

sed -i "s|^APP_URL=.*|APP_URL=https://${DOMAIN}|" .env || true
sed -i "s|^PUBLIC_URL=.*|PUBLIC_URL=https://${DOMAIN}|" .env || true
sed -i "s|^CUSTOM_DOMAIN=.*|CUSTOM_DOMAIN=${DOMAIN}|" .env || true
sed -i "s|^ALLOWED_ORIGINS=.*|ALLOWED_ORIGINS=https://${DOMAIN},https://www.${DOMAIN}|" .env || true

echo "==> Installing dependencies & building standalone production server"
npm ci
npm run build:standalone

echo "==> Installing systemd auto-start service"
cp deploy/vibetribe.service /etc/systemd/system/vibetribe.service
sed -i "s|/opt/vibetribe|${APP_DIR}|g" /etc/systemd/system/vibetribe.service
systemctl daemon-reload
systemctl enable --now vibetribe

echo "==> Configuring Nginx for $DOMAIN"
cp deploy/nginx-domain.conf /etc/nginx/sites-available/vibetribe
sed -i "s|yourdomain.com|${DOMAIN}|g" /etc/nginx/sites-available/vibetribe
ln -sf /etc/nginx/sites-available/vibetribe /etc/nginx/sites-enabled/vibetribe
rm -f /etc/nginx/sites-enabled/default
nginx -t && systemctl reload nginx

echo "==> Issuing free Let's Encrypt HTTPS certificate for $DOMAIN"
certbot --nginx -d "$DOMAIN" -d "www.$DOMAIN" --non-interactive --agree-tos -m "$SSL_EMAIL" --redirect || \
  certbot --nginx -d "$DOMAIN" --non-interactive --agree-tos -m "$SSL_EMAIL" --redirect

echo "DONE! VIBE TRIBE standalone server is now live at https://${DOMAIN} and restarts automatically."

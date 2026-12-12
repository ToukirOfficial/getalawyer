#!/usr/bin/env bash
# Deploy Get A Lawyer (Next.js web + NestJS API) to the VPS as a new release run by PM2.
# Builds here (never on the server), ships only apps/web and apps/api, keeps the last 5 releases.
#   ./deploy.sh            deploy for real
#   ./deploy.sh --dry-run  build and show what would happen; touches nothing on the server
#
# Server layout (one CloudPanel Node.js site, user $SITE_USER):
#   $APP/releases/<UTC time>/   one folder per deploy
#   $APP/current -> releases/…  what PM2 runs
#   $APP/shared/.env            production env for both apps (linked into every release)
#   $APP/shared/storage/        private uploads (STORAGE_DIR), never inside a release
#   $APP/backups/               database dumps taken before migrations (last 5 kept)
set -euo pipefail

# ── Fill these in at the first deploy (set up the site first and agree domain + ports) ─────────
HOST=vps
DOMAIN=CHANGE_ME                                # e.g. getalawyer.co.uk
SITE_USER=CHANGE_ME                             # CloudPanel site user
APP=/home/$SITE_USER/app
NODE_BIN=/home/$SITE_USER/.nvm/versions/node/v24.24.0/bin   # Node 24 the site's PM2 runs on
WEB_PORT=CHANGE_ME                              # nginx proxies the domain to 127.0.0.1:$WEB_PORT
API_PORT=CHANGE_ME                              # nginx sends /socket.io to 127.0.0.1:$API_PORT
URL=https://$DOMAIN
KEEP=5

DRY=0
[[ "${1:-}" == "--dry-run" ]] && DRY=1
cd "$(dirname "$0")"
ROOT=$(pwd)

if [[ "$DOMAIN$SITE_USER$WEB_PORT$API_PORT" == *CHANGE_ME* ]]; then
  echo "deploy.sh is not set up yet: fill in DOMAIN, SITE_USER, WEB_PORT and API_PORT at the top." >&2
  exit 1
fi

# nvm from ~/.nvm (Mac, WSL), then Homebrew's nvm, otherwise the Node already on PATH (Homebrew).
export NVM_DIR="$HOME/.nvm"; set +u
if [[ -s "$NVM_DIR/nvm.sh" ]]; then . "$NVM_DIR/nvm.sh"; nvm use -s 24 >/dev/null || nvm use -s default >/dev/null
elif [[ -s /opt/homebrew/opt/nvm/nvm.sh ]]; then . /opt/homebrew/opt/nvm/nvm.sh; nvm use -s 24 >/dev/null || true
fi; set -u
command -v node >/dev/null || { echo "Node not found: install Node 24 (nvm or Homebrew)." >&2; exit 1; }
command -v pnpm >/dev/null || { echo "pnpm not found: corepack enable" >&2; exit 1; }

if [[ $DRY -eq 0 ]]; then
  [[ -z "$(git status --porcelain)" ]] || { echo "Uncommitted changes; commit them first." >&2; exit 1; }
  git fetch -q origin
  [[ "$(git rev-parse HEAD)" == "$(git rev-parse '@{u}')" ]] || { echo "HEAD is not pushed; push first." >&2; exit 1; }
fi
SHA=$(git rev-parse --short HEAD)
RELEASE=$(date -u +%Y%m%d-%H%M%S)
R="$APP/releases/$RELEASE"

as_site() { ssh "$HOST" "sudo -iu $SITE_USER bash -lc $(printf %q "export PATH=$NODE_BIN:\$PATH; $1")"; }
env_value() { ssh "$HOST" "sudo grep -E '^$1=' $APP/shared/.env | head -1 | cut -d= -f2- | tr -d '\"'"; }

# ── 1. Build here with the production values that end up in the browser bundle ──────────────
echo "== Building ${SHA} =="
TURNSTILE_SITE_KEY=$(env_value NEXT_PUBLIC_TURNSTILE_SITE_KEY)
[[ -n "$TURNSTILE_SITE_KEY" ]] || { echo "NEXT_PUBLIC_TURNSTILE_SITE_KEY missing in $APP/shared/.env" >&2; exit 1; }
pnpm install --frozen-lockfile >/dev/null
NODE_ENV=production API_URL="http://127.0.0.1:$API_PORT" NEXT_PUBLIC_TURNSTILE_SITE_KEY="$TURNSTILE_SITE_KEY" \
  pnpm build >/dev/null
pnpm typecheck >/dev/null

# ── 2. Stage only what runs: the web standalone server and the built API ─────────────────────
STAGE=$(mktemp -d); trap 'rm -rf "$STAGE"' EXIT
# Web: Next.js standalone output, plus its static files and public folder.
mkdir -p "$STAGE/web"
cp -R apps/web/.next/standalone/. "$STAGE/web/"
cp -R apps/web/.next/static "$STAGE/web/apps/web/.next/static"
cp -R apps/web/public "$STAGE/web/apps/web/public"
# API: built code, Prisma schema and migrations, and the workspace manifests the server installs from.
mkdir -p "$STAGE/apps/api" "$STAGE/apps/web" "$STAGE/packages/shared"
cp package.json pnpm-lock.yaml pnpm-workspace.yaml .nvmrc "$STAGE/"
cp -R apps/api/dist apps/api/prisma apps/api/package.json apps/api/prisma.config.ts "$STAGE/apps/api/"
cp apps/web/package.json "$STAGE/apps/web/"               # manifest only, so the lockfile matches
cp -R packages/shared/dist packages/shared/package.json "$STAGE/packages/shared/"
cat > "$STAGE/ecosystem.config.cjs" <<EOF
// Written by deploy.sh. Both apps listen on 127.0.0.1 only.
module.exports = {
  apps: [
    {
      name: "getalawyer-api",
      cwd: "$APP/current/apps/api",
      script: "dist/main.js",
      instances: 1, // holds Socket.IO, the BullMQ workers and the schedules
      env: { NODE_ENV: "production", API_PORT: "$API_PORT" },
      max_memory_restart: "600M",
    },
    {
      name: "getalawyer-web",
      cwd: "$APP/current/web/apps/web",
      script: "server.js",
      env: {
        NODE_ENV: "production",
        PORT: "$WEB_PORT",
        HOSTNAME: "127.0.0.1",
        API_URL: "http://127.0.0.1:$API_PORT",
      },
      max_memory_restart: "500M",
    },
  ],
};
EOF
echo "$SHA" > "$STAGE/REVISION"

# Migrations in this build that the live database has not applied yet.
DATABASE_URL_LIVE=$(env_value DATABASE_URL)
APPLIED=$(ssh "$HOST" "psql $(printf %q "$DATABASE_URL_LIVE") -Atc 'select migration_name from _prisma_migrations where finished_at is not null' 2>/dev/null" || true)
PENDING=$(comm -23 <(ls apps/api/prisma/migrations | grep -E '^[0-9]' | sort) <(echo "$APPLIED" | sort))
LIVE=$(ssh "$HOST" "cat $APP/current/REVISION 2>/dev/null" || echo none)

if [[ $DRY -eq 1 ]]; then
  echo "== Live: ${LIVE}   This build: ${SHA}"
  echo "== Pending migrations:"; echo "${PENDING:-(none)}"
  echo "== Bundle: $(du -sh "$STAGE" | cut -f1) (web standalone + api dist)"
  echo "Would: rsync to $R, link shared .env, pnpm install --prod for the API, dump the DB if migrations are"
  echo "pending, prisma migrate deploy, switch current, restart PM2, check $URL and $URL/api/health,"
  echo "and switch back to the previous release if either check fails."
  echo "Dry run: nothing was changed on the server."
  exit 0
fi

# ── 3. Upload into a new release folder ─────────────────────────────────────────────────────
echo "== Uploading release $RELEASE =="
ssh "$HOST" "sudo -u $SITE_USER mkdir -p $R $APP/shared/storage $APP/backups"
rsync -az --delete --exclude '.env' --exclude 'storage/' --exclude 'mobile/' --exclude '.dev-logs/' \
  --rsync-path="sudo -u $SITE_USER rsync" "$STAGE/" "$HOST:$R/"
ssh "$HOST" "sudo -u $SITE_USER ln -sfn $APP/shared/.env $R/.env"

# ── 4. Install the API's production dependencies on the server (native modules build for Linux) ─
echo "== Installing API dependencies =="
as_site "cd $R && pnpm install --prod --frozen-lockfile --filter '@gal/api...' >/dev/null"

# ── 5. Database: dump first, then migrate ───────────────────────────────────────────────────
if [[ -n "$PENDING" ]]; then
  echo "== Dumping the database before migrations =="
  as_site "cd $APP/backups && pg_dump \"\$(grep -E '^DATABASE_URL=' $APP/shared/.env | cut -d= -f2- | tr -d '\"')\" -Fc --no-owner --no-acl > getalawyer-$RELEASE.dump && ls -1t getalawyer-*.dump | tail -n +$((KEEP + 1)) | xargs -r rm -f"
  echo "== Migrations: $(echo $PENDING) =="
  as_site "cd $R/apps/api && pnpm exec prisma migrate deploy"
fi

# ── 6. Switch and restart ───────────────────────────────────────────────────────────────────
PREVIOUS=$(ssh "$HOST" "readlink $APP/current 2>/dev/null" || true)
switch_to() {
  ssh "$HOST" "sudo -u $SITE_USER ln -sfn $1 $APP/current.new && sudo -u $SITE_USER mv -T $APP/current.new $APP/current"
  # A fresh start rather than "pm2 reload": reload keeps each process's old release folder.
  as_site "cd $APP/current && (pm2 delete getalawyer-api getalawyer-web >/dev/null 2>&1 || true) && pm2 start ecosystem.config.cjs >/dev/null && pm2 save >/dev/null"
}
echo "== Switching to $RELEASE =="
switch_to "$R"

# ── 7. Check, or roll back ──────────────────────────────────────────────────────────────────
ok=0
for _ in $(seq 1 20); do
  site=$(curl -s -o /dev/null -w '%{http_code}' "$URL/")
  health=$(curl -s -o /dev/null -w '%{http_code}' "$URL/api/health")
  [[ "$site" == 200 && "$health" == 200 ]] && { ok=1; break; }
  sleep 3
done
if [[ $ok -ne 1 ]]; then
  echo "Check failed (site $site, health $health)." >&2
  if [[ -n "$PREVIOUS" ]]; then
    echo "Switching back to $(basename "$PREVIOUS")." >&2
    switch_to "$PREVIOUS"
  fi
  exit 1
fi

ssh "$HOST" "cd $APP/releases && ls -1 | sort | head -n -$KEEP | xargs -r sudo -u $SITE_USER rm -rf"
echo "$URL -> 200, /api/health -> 200 (${SHA}, release $RELEASE)"

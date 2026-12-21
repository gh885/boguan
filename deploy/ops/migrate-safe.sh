#!/usr/bin/env bash
set -euo pipefail
source "$(dirname -- "${BASH_SOURCE[0]}")/lib.sh"
DB=${1:-${BOGUAN_DB:-$APP/data/boguan.db}}
SOURCE_DIR=${2:-$APP}
BACKUP_DIR=${BOGUAN_BACKUP_DIR:-/var/backups/boguan}/pre-migration
mkdir -p "$APP/.ops" "$BACKUP_DIR"
chmod 700 "$APP/.ops" "$BACKUP_DIR"
TEMP_DB=$(mktemp "$APP/.ops/pre-migration-XXXXXX.db")
STAGE=$(mktemp "$APP/.ops/migration-check-XXXXXX.db")
BACKUP=''
DATABASE_CHANGED=0
cleanup_migration() {
  local status=$?
  trap - EXIT
  if (( status != 0 && DATABASE_CHANGED == 1 )); then
    log "CRITICAL: migration failed; restoring verified backup $BACKUP"
    local restore
    restore=$(mktemp "$APP/.ops/migration-restore-XXXXXX.db")
    if gzip -dc "$BACKUP" > "$restore" && verify_database "$restore" \
      && sudo -n /usr/bin/systemctl stop boguan-web \
      && rm -f -- "$DB-wal" "$DB-shm" \
      && sqlite3 -cmd '.timeout 10000' "$restore" ".backup '$DB'" \
      && rm -f -- "$restore-wal" "$restore-shm" \
      && sudo -n /usr/bin/systemctl reset-failed boguan-web \
      && sudo -n /usr/bin/systemctl start boguan-web \
      && wait_ready && verify_database "$DB"; then
      log "verified database restore complete; snapshot retained at $BACKUP"
    else
      log "CRITICAL: automatic database restore failed; stop services and restore manually from $BACKUP"
    fi
    rm -f -- "$restore"
  fi
  rm -f -- "$TEMP_DB" "$TEMP_DB-wal" "$TEMP_DB-shm" "$STAGE" "$STAGE-wal" "$STAGE-shm"
  exit "$status"
}
trap cleanup_migration EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

sqlite3 -cmd '.timeout 10000' "$DB" ".backup '$TEMP_DB'"
verify_database "$TEMP_DB"
BACKUP=$(mktemp --suffix=.db.gz "$BACKUP_DIR/boguan-pre-migration-$(date +%Y%m%d-%H%M%S)-XXXXXX")
gzip -c "$TEMP_DB" > "$BACKUP"
chmod 600 "$BACKUP"
sha256sum "$BACKUP" > "$BACKUP.sha256"
chmod 600 "$BACKUP.sha256"
sha256sum --check "$BACKUP.sha256"
log "pre-migration backup verified: $BACKUP"
cp -- "$TEMP_DB" "$STAGE"
export BOGUAN_DB="$STAGE"
log 'migration preflight: apply on isolated database copy'
bun "$SOURCE_DIR/apps/ops/src/commands/init.ts"
verify_database "$STAGE"
bun "$SOURCE_DIR/apps/ops/src/commands/init.ts"
verify_database "$STAGE"
export BOGUAN_DB="$DB"
log 'migration preflight passed; applying to production database'
DATABASE_CHANGED=1
bun "$SOURCE_DIR/apps/ops/src/commands/init.ts"
verify_database "$DB"
if ! probe_site "$LOCAL_URL"; then
  log 'current release is incompatible with migrated database'
  exit 1
fi
DATABASE_CHANGED=0
log 'migration applied and verified; previous application compatibility confirmed'

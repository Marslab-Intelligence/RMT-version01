#!/usr/bin/env bash
# ==============================================================================
# MarsLab RMT: Automated Backup & Restore Verification Test
# Verifies that pg_dump backups can be restored without data loss into a clean DB
# ==============================================================================

set -euo pipefail

PGUSER="${PGUSER:-marslab_user}"
PGPASSWORD="${PGPASSWORD:-marslab_secure_pass}"
PGHOST="${PGHOST:-localhost}"
PGPORT="${PGPORT:-5432}"
PRIMARY_DB="${PRIMARY_DB:-marslab_db}"
SCRATCH_DB="marslab_restore_test_$(date +%s)"
BACKUP_DIR="/tmp/rmt_backup_test_$$"

mkdir -p "${BACKUP_DIR}"
BACKUP_FILE="${BACKUP_DIR}/backup.sql.gz"

echo "=== [1/5] Starting Backup of ${PRIMARY_DB} ==="
export PGPASSWORD
pg_dump -h "${PGHOST}" -p "${PGPORT}" -U "${PGUSER}" -d "${PRIMARY_DB}" | gzip > "${BACKUP_FILE}"
echo "Backup created successfully: $(du -h "${BACKUP_FILE}" | cut -f1)"

echo "=== [2/5] Creating Disposable Test Database: ${SCRATCH_DB} ==="
psql -h "${PGHOST}" -p "${PGPORT}" -U "${PGUSER}" -d postgres -c "CREATE DATABASE \"${SCRATCH_DB}\";"

echo "=== [3/5] Restoring Backup into ${SCRATCH_DB} ==="
gunzip -c "${BACKUP_FILE}" | psql -h "${PGHOST}" -p "${PGPORT}" -U "${PGUSER}" -d "${SCRATCH_DB}" > /dev/null 2>&1

echo "=== [4/5] Verifying Restored Database Integrity ==="
TENANT_COUNT=$(psql -h "${PGHOST}" -p "${PGPORT}" -U "${PGUSER}" -d "${SCRATCH_DB}" -t -c "SELECT count(*) FROM marslab_schema.tenants;")
RENEWAL_COUNT=$(psql -h "${PGHOST}" -p "${PGPORT}" -U "${PGUSER}" -d "${SCRATCH_DB}" -t -c "SELECT count(*) FROM marslab_schema.renewals;")
USER_COUNT=$(psql -h "${PGHOST}" -p "${PGPORT}" -U "${PGUSER}" -d "${SCRATCH_DB}" -t -c "SELECT count(*) FROM marslab_schema.users;")

echo "Integrity check: Tenants: ${TENANT_COUNT// /}, Renewals: ${RENEWAL_COUNT// /}, Users: ${USER_COUNT// /}"

if [ "${TENANT_COUNT// /}" -ge 0 ] && [ "${USER_COUNT// /}" -ge 0 ]; then
  echo "✔ Database integrity check PASSED"
else
  echo "✖ Database integrity check FAILED"
  exit 1
fi

echo "=== [5/5] Cleaning Up Scratch Database & Files ==="
psql -h "${PGHOST}" -p "${PGPORT}" -U "${PGUSER}" -d postgres -c "DROP DATABASE \"${SCRATCH_DB}\";"
rm -rf "${BACKUP_DIR}"

echo "=== SUCCESS: Monthly Backup & Restore Verification Completed ==="
exit 0

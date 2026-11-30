#!/usr/bin/env bash
# One-time setup for the lifecycle job p6vc-system-lifecycle (UC-ADMIN-06 / UC-ADMIN-07, VC-ADR-068 B4). Run in Cloud
# Shell as a project owner:   bash lifecycle-setup.sh
# Creates the job's OWN service account and grants exactly what the job needs (nothing for the API service):
#   - Firestore read/write (datastore.user) and whole-database export in real use (datastore.importExportAdmin);
#     the export itself is written into the backup bucket by the Firestore service agent (system-init-setup.sh set that)
#   - read the two secrets it mounts by name: the media-bridge secret (Drive trash) and the auth pepper (demo passwords)
#   - write its JOB report to Cloud Logging
#   - the GitHub deployer may deploy the job AS this account (iam.serviceAccountUser on this account only)
# The backup bucket must exist (system-init-setup.sh). Idempotent. Prints names and roles only — never a secret value.
set -euo pipefail
PROJECT_ID=mt-iam-core-2026
SA_NAME=p6vc-lifecycle-job
SA=${SA_NAME}@${PROJECT_ID}.iam.gserviceaccount.com
BUCKET=p6vc-init-backup-${PROJECT_ID}
DEPLOYER=p6vc-github-deployer@${PROJECT_ID}.iam.gserviceaccount.com

gcloud storage buckets describe "gs://${BUCKET}" --project "$PROJECT_ID" >/dev/null 2>&1 \
  || { echo "bucket gs://${BUCKET} is missing — run system-init-setup.sh first"; exit 1; }

if gcloud iam service-accounts describe "$SA" --project "$PROJECT_ID" >/dev/null 2>&1; then
  echo "service account ${SA_NAME}: exists"
else
  gcloud iam service-accounts create "$SA_NAME" --project "$PROJECT_ID" \
    --display-name "P6VC lifecycle job (UC-ADMIN-06/07)" --quiet
  echo "service account ${SA_NAME}: created"
  sleep 10 # IAM propagation before the bindings below
fi

for ROLE in roles/datastore.user roles/datastore.importExportAdmin roles/logging.logWriter; do
  gcloud projects add-iam-policy-binding "$PROJECT_ID" --member "serviceAccount:${SA}" \
    --role "$ROLE" --condition=None --quiet >/dev/null
  echo "${SA_NAME}: ${ROLE}"
done
for SECRET in p6vc-media-bridge-secret p6vc-auth-pepper; do
  gcloud secrets add-iam-policy-binding "$SECRET" --project "$PROJECT_ID" --member "serviceAccount:${SA}" \
    --role roles/secretmanager.secretAccessor --quiet >/dev/null
  echo "${SA_NAME}: secretAccessor on ${SECRET}"
done
gcloud iam service-accounts add-iam-policy-binding "$SA" --project "$PROJECT_ID" \
  --member "serviceAccount:${DEPLOYER}" --role roles/iam.serviceAccountUser --quiet >/dev/null
echo "deployer: serviceAccountUser on ${SA_NAME}"

# read back
gcloud projects get-iam-policy "$PROJECT_ID" --flatten='bindings[].members' \
  --filter="bindings.members:serviceAccount:${SA}" --format='value(bindings.role)'
echo "SETUP_DONE ${SA_NAME}"

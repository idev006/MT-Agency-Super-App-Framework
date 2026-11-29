#!/usr/bin/env bash
# One-time setup for UC-ADMIN-05 system init (VC-ADR-062 PR 3). Run in Cloud Shell as a project owner:
#   bash system-init-setup.sh
# Creates the PRIVATE backup bucket (Bangkok, uniform access, public access blocked, objects deleted after 90 days) and
# grants exactly what the init workflow needs:
#   - the GitHub deployer SA: start Firestore exports (datastore.importExportAdmin), list the backup bucket and read the
#     job report from Cloud Logging (logging.viewer; the APPLY read-back needs it)
#   - the Firestore service agent: write the export into the bucket
# Idempotent: re-running changes nothing that is already set. Prints names and states only.
set -euo pipefail
PROJECT_ID=mt-iam-core-2026
PROJECT_NUMBER=46858005337
REGION=asia-southeast3
BUCKET=p6vc-init-backup-${PROJECT_ID}
LIFETIME_DAYS=90
DEPLOYER=p6vc-github-deployer@${PROJECT_ID}.iam.gserviceaccount.com
FIRESTORE_AGENT=service-${PROJECT_NUMBER}@gcp-sa-firestore.iam.gserviceaccount.com

if gcloud storage buckets describe "gs://${BUCKET}" --project "$PROJECT_ID" >/dev/null 2>&1; then
  echo "bucket gs://${BUCKET}: exists"
else
  gcloud storage buckets create "gs://${BUCKET}" --project "$PROJECT_ID" --location "$REGION" \
    --uniform-bucket-level-access --public-access-prevention --quiet
  echo "bucket gs://${BUCKET}: created"
fi
LIFE=$(mktemp)
printf '{"rule":[{"action":{"type":"Delete"},"condition":{"age":%s}}]}' "$LIFETIME_DAYS" > "$LIFE"
gcloud storage buckets update "gs://${BUCKET}" --lifecycle-file="$LIFE" --quiet >/dev/null
echo "lifecycle: delete after ${LIFETIME_DAYS} days"

# the Firestore service agent exists once the API is used; make sure it is provisioned
gcloud beta services identity create --service=firestore.googleapis.com --project "$PROJECT_ID" >/dev/null 2>&1 || true

gcloud projects add-iam-policy-binding "$PROJECT_ID" --member "serviceAccount:${DEPLOYER}" \
  --role roles/datastore.importExportAdmin --condition=None --quiet >/dev/null
echo "deployer: roles/datastore.importExportAdmin"
gcloud projects add-iam-policy-binding "$PROJECT_ID" --member "serviceAccount:${DEPLOYER}" \
  --role roles/logging.viewer --condition=None --quiet >/dev/null
echo "deployer: roles/logging.viewer"
gcloud storage buckets add-iam-policy-binding "gs://${BUCKET}" --member "serviceAccount:${DEPLOYER}" \
  --role roles/storage.objectViewer --quiet >/dev/null
echo "deployer: roles/storage.objectViewer on the bucket"
gcloud storage buckets add-iam-policy-binding "gs://${BUCKET}" --member "serviceAccount:${FIRESTORE_AGENT}" \
  --role roles/storage.admin --quiet >/dev/null
echo "firestore agent: roles/storage.admin on the bucket"

# read back
gcloud storage buckets describe "gs://${BUCKET}" --project "$PROJECT_ID" \
  --format='value(location,uniform_bucket_level_access,public_access_prevention,lifecycle_config.rule[0].condition.age)'
echo "SETUP_DONE gs://${BUCKET}"

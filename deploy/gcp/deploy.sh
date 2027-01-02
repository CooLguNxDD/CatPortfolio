#!/usr/bin/env bash
# Puts the site and its backend on Google Cloud Run, or updates them. Safe to run again.
#
#   bash deploy/gcp/deploy.sh <project-id>            deploy
#   bash deploy/gcp/deploy.sh <project-id> --dry-run  print the commands that would change something
#
# Needs: gcloud, signed in (Google Cloud Shell has both), and a project with billing on.
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
root="$(cd "$here/../.." && pwd)"
# shellcheck source=settings.sh
source "$here/settings.sh"

project="${1:-}"
dry="${2:-}"
if [[ ! "$project" =~ ^[a-z][a-z0-9-]{4,28}[a-z0-9]$ || ( -n "$dry" && "$dry" != "--dry-run" ) ]]; then
  echo "usage: bash deploy/gcp/deploy.sh <project-id> [--dry-run]" >&2
  exit 2
fi

say() { printf '\n== %s\n' "$1"; }
g() { gcloud --project="$project" --quiet "$@"; }
# change: a command that changes the project. Printed, not run, on a dry run.
change() {
  if [[ -n "$dry" ]]; then printf '  gcloud'; printf ' %q' "$@"; printf '\n'; return; fi
  g "$@"
}
# grant: like change, tried again because a new identity takes a moment to exist everywhere.
grant() {
  if [[ -n "$dry" ]]; then change "$@"; return; fi
  local try
  for try in 1 2 3 4 5 6; do
    if g "$@" >/dev/null 2>"$errors"; then return; fi
    sleep $((try * 3))
  done
  cat "$errors" >&2
  return 1
}
exists() { g "$@" >/dev/null 2>&1; }
errors="$(mktemp)"
trap 'rm -f "$errors"' EXIT

run_id="$SERVICE-run@$project.iam.gserviceaccount.com"
build_id="$SERVICE-build@$project.iam.gserviceaccount.com"
content="$project-$SERVICE-content"
visitor="$project-$SERVICE-visitor"
image="$REGION-docker.pkg.dev/$project/$SERVICE/site:$(date -u +%Y%m%d-%H%M%S)"

if [[ -z "$dry" ]]; then
  g projects describe "$project" >/dev/null || { echo "Cannot open project $project. Run: gcloud auth login" >&2; exit 1; }
fi

say "Turning on the services it uses"
change services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com \
  aiplatform.googleapis.com storage.googleapis.com iam.googleapis.com

say "Two identities: one to run, one to build"
for name in run build; do
  exists iam service-accounts describe "$SERVICE-$name@$project.iam.gserviceaccount.com" ||
    change iam service-accounts create "$SERVICE-$name" --display-name="$SERVICE $name"
done

say "Image storage"
exists artifacts repositories describe "$SERVICE" --location="$REGION" ||
  change artifacts repositories create "$SERVICE" --location="$REGION" --repository-format=docker
policy="$(mktemp)"; lifecycle="$(mktemp)"
trap 'rm -f "$errors" "$policy" "$lifecycle"' EXIT
printf '[{"name":"old","action":{"type":"Delete"},"condition":{"tagState":"any","olderThan":"1d"}},{"name":"recent","action":{"type":"Keep"},"mostRecentVersions":{"keepCount":%d}}]' "$KEEP_IMAGES" >"$policy"
change artifacts repositories set-cleanup-policies "$SERVICE" --location="$REGION" --policy="$policy" --no-dry-run

say "Two private buckets: what you publish, and what visitors make"
for bucket in "$content" "$visitor"; do
  exists storage buckets describe "gs://$bucket" ||
    change storage buckets create "gs://$bucket" --location="$REGION" --uniform-bucket-level-access --public-access-prevention
done
printf '{"rule":[{"action":{"type":"Delete"},"condition":{"age":%d}}]}' "$VISITOR_VIEW_DAYS" >"$lifecycle"
change storage buckets update "gs://$visitor" --lifecycle-file="$lifecycle"

say "Permissions: the site can read your bucket, write the visitor one and call the model, nothing else"
grant storage buckets add-iam-policy-binding "gs://$content" --member="serviceAccount:$run_id" --role=roles/storage.objectViewer
grant storage buckets add-iam-policy-binding "gs://$visitor" --member="serviceAccount:$run_id" --role=roles/storage.objectUser
if [[ "$LLM_PROVIDER" == vertex ]]; then
  grant projects add-iam-policy-binding "$project" --member="serviceAccount:$run_id" --role=roles/aiplatform.user --condition=None
fi
grant projects add-iam-policy-binding "$project" --member="serviceAccount:$build_id" --role=roles/run.builder --condition=None

say "Building the image (a few minutes)"
build() { change builds submit "$root" --config="$here/cloudbuild.yaml" --substitutions="_IMAGE=$image" \
  --ignore-file="$root/.gcloudignore" --service-account="projects/$project/serviceAccounts/$build_id"; }
build || { echo "The new build identity may not be ready yet. Trying once more in a minute." >&2; sleep 60; build; }

say "Starting the site"
# The image runs as user 65532, so the mounted buckets must belong to it. implicit-dirs: an uploaded
# layouts/x.json has no folder object, and without this the site would not see it.
mount="implicit-dirs=true;uid=65532;gid=65532"
# The daily counts live in the visitor bucket. Two instances overlap while a new version starts, and the
# default cache would let one read a count that is a minute old.
visitor_mount="$mount;metadata-cache-ttl-secs=0"
change run deploy "$SERVICE" --image="$image" --region="$REGION" --service-account="$run_id" \
  --allow-unauthenticated --execution-environment=gen2 --port=8080 \
  --cpu="$CPU" --memory="$MEMORY" --concurrency="$CONCURRENCY" --timeout="$TIMEOUT" \
  --min-instances=0 --max-instances="$MAX_INSTANCES" --cpu-boost \
  --startup-probe="httpGet.path=/api/health,periodSeconds=2,failureThreshold=30,timeoutSeconds=1" \
  --clear-volumes \
  --add-volume="mount-path=/data/content,type=cloud-storage,bucket=$content,readonly=true,mount-options=$mount" \
  --add-volume="mount-path=/data/visitor,type=cloud-storage,bucket=$visitor,mount-options=$visitor_mount" \
  --update-env-vars="TRUSTED_PROXY_HOPS=1,GOOGLE_CLOUD_PROJECT=$project,CONTENT_DIR=/data/content,VISITOR_DIR=/data/visitor,LLM_PROVIDER=$LLM_PROVIDER,LLM_MODEL=$LLM_MODEL,LLM_DAILY_CALLS=$LLM_DAILY_CALLS"
[[ -n "$dry" ]] && exit 0

url="$(g run services describe "$SERVICE" --region="$REGION" --format='value(status.url)')"
say "Checking it"
bash "$here/check.sh" "$url"
cat <<DONE

Your site: $url/CatPortfolio/
Publish a tailored layout:  CONTENT_BUCKET=$content npm run publish:layout -- <id> <file.json>
Next steps: deploy/gcp/README.md
DONE

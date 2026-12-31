# shellcheck shell=bash
# Deployment settings, read by deploy.sh. Set a value in your shell to override it for one run,
# for example: REGION=us-central1 bash deploy/gcp/deploy.sh my-project
: "${REGION:=us-west1}"                       # a low price region that has the Cloud Run free tier
: "${SERVICE:=catportfolio}"
: "${MAX_INSTANCES:=1}"                       # one instance keeps the in-memory limits exact and caps the bill
: "${CONCURRENCY:=80}"
: "${CPU:=1}"
: "${MEMORY:=512Mi}"
: "${TIMEOUT:=60}"                            # seconds per request; http.write_timeout_s is the same
: "${LLM_PROVIDER:=vertex}"                   # vertex, or off to answer from the data alone
: "${LLM_MODEL:=gemini-3.5-flash-lite}"
: "${LLM_DAILY_CALLS:=200}"                   # paid model calls a day; after that answers come from the data
: "${VISITOR_VIEW_DAYS:=30}"                  # visitor-made views are deleted after this many days
: "${KEEP_IMAGES:=3}"

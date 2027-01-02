# Put the site on Google Cloud

One command builds one image and runs it on Cloud Run. Nothing at home has to be reachable any more.

## First time

1. Make a project in the [Google Cloud console](https://console.cloud.google.com/projectcreate) and turn on
   billing for it. A new project keeps this apart from anything else you run.
2. Open [Cloud Shell](https://shell.cloud.google.com/) (a terminal in the browser, already signed in) and run:

   ```bash
   git clone https://github.com/CooLguNxDD/CatPortfolio
   bash CatPortfolio/deploy/gcp/deploy.sh <project-id>
   ```

The script ends by checking the live site and printing its address. Run it again to update. Add `--dry-run`
to see the commands first. Region, size and limits are in [settings.sh](settings.sh).

## What it makes

| Thing | Why |
|---|---|
| Cloud Run service `catportfolio` | the site, the API and the chat. Sleeps when nobody visits, at most one copy |
| Bucket `<project>-catportfolio-content` | layouts you publish. The site can only read it |
| Bucket `<project>-catportfolio-visitor` | views visitors make. Deleted after 30 days |
| Identity `catportfolio-run` | may use those two buckets and call Gemini, nothing else |
| Identity `catportfolio-build` | builds the image |

There are no keys to store: the site signs in to Google as its own identity. Both buckets are private.

## Move your tailored links

Links like `?j=acme_ab12cd34ef` live in the home backend until you copy them. On the home computer, signed in
with `gcloud auth login`:

```bash
export CONTENT_BUCKET=<project>-catportfolio-content
export OCT_URL=<address of the home backend>
npm run publish:layout -- --from-oct <id> <id> ...     # copy existing links
npm run publish:layout -- <id> layout.json             # publish a new one
```

For the "agent status" pill, copy a file `{"activity": {"job_id": "...", "status": "...", "updated_at": "..."}}`
to `gs://$CONTENT_BUCKET/status/agent-status.json`. Without it the pill stays hidden.

## Switch the public site over

The GitHub Pages address can stay as it is; only the backend behind it changes.

1. Copy the links you have sent out (above) and open one on the new address.
2. In the GitHub repository, set the Actions secret `OCT_BASE_URL` to the new address (no path).
3. Check the line under the chat box (`ask.footnote` in `design/visuals.yaml`, then `npm run compile:visuals`).
   It says questions are not stored. That is true of this backend and not of the home one, so do not publish a
   release before step 2 is done.
4. Publish a release, or run the `release-deploy` workflow by hand. Try the chat on the public site.
5. Keep the old way in for a few days. Once you are happy, close it: turn off the tunnel or port forward to the
   home backend, delete the Cloudflare Worker, and replace the old API key.

To go back before step 5, restore the secret, change the line under the chat box to say questions are stored, and
deploy Pages again. After step 5 you would also have to open the tunnel, deploy the Worker
(`npm run worker:deploy`) and give it a new key.

## Cost

Cloud Run has a monthly free allowance that a portfolio should stay inside. Two things can cost money: model
answers, which `LLM_DAILY_CALLS` (200) caps for the day before answers come from the project data, and
downloads, which are limited per visitor but not in total. There is no hard stop on a Google Cloud bill, so set a
[budget alert](https://console.cloud.google.com/billing/budgets) for the project.

## If something fails

| Message | Do this |
|---|---|
| billing must be enabled | link a billing account to the project, run the script again |
| `FAIL backend is up` with a 403 page | your organisation blocks public services; allow `allUsers` for this project |
| Chat answers but `by_model` is false in the logs | `model_error` on the same log line says why |

Remove everything: delete the project, or the service, the two buckets, the repository and the identities.

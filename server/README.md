# CatPortfolio backend

One small Go program that serves the site, its public API and its chat. It needs no database, no home
network and no other service. To put it on Google Cloud, see [deploy/gcp](../deploy/gcp/README.md).

```text
browser ──► Cloud Run: server ──► /CatPortfolio/              the built site
                          │  └──► /api/portfolio/public/...    published layouts, agent status
                          │  └──► /mcp (tool run_graph)        the chat
                          ├─────► Gemini on Vertex AI          drafts answers (optional)
                          └─────► two private buckets          your layouts (read), visitors' views (write)
home computer ──► bucket      publish:layout pushes out; nothing connects in
```

## Run it

```bash
npm run server:dev                                               # API only, needs Go
docker compose --profile cloud up --build catportfolio-cloud     # the whole site, port 11002
npm run server:test
```

Without a model it answers from the project data alone. For model answers on your computer, set
`LLM_PROVIDER=gemini-api` and `GEMINI_API_KEY` (a key from AI Studio).

## How an answer is made

1. The question and the page outline are read from the chat message.
2. `config/default.json` `ask.intents` picks a handler: answer, show or add fish, or a view tailored to a job.
3. The model drafts text and picks projects. If it is off, slow, down or over its daily limit, the best
   matching project answers in its own words.
4. Every project the draft names is looked up. Unknown ones are dropped, so the model cannot invent work.
5. A tailored view is saved for visitors to share. It holds only your own content and the cleaned job name.

## Change it

| To change | Edit |
|---|---|
| Limits, wording, synonyms, intents, model provider | `config/default.json` |
| What the model is told | `config/ask.prompt.md` |
| Projects outside the default tank | `content/catalog.json` |
| Projects in the tank, facts | the site's own `design/layout.yaml` and `public/profile-pieces/` |

| Environment | Meaning |
|---|---|
| `PORT` | default 8080 |
| `LLM_PROVIDER` | `off`, `vertex` (Google identity, no key) or `gemini-api` |
| `LLM_MODEL`, `LLM_LOCATION`, `LLM_DAILY_CALLS` | model, its location, paid calls a day |
| `GOOGLE_CLOUD_PROJECT` / `GEMINI_API_KEY` | needed by `vertex` / `gemini-api` |
| `TRUSTED_PROXY_HOPS` | proxies in front that add to `X-Forwarded-For`: 1 on Cloud Run (`deploy.sh` sets it), 0 when callers connect directly |
| `CONTENT_DIR`, `VISITOR_DIR` | folders with `layouts/<id>.json`; empty turns that half off |
| `STATIC_DIR` | the built site; empty serves the API only |
| `SITE_DIR` | folder that holds `src/content/layout.json` |
| `EXTRA_ORIGINS` | more sites that may call the API, besides `cors.origins` |

Daily counts for everyone (model calls, saved views) are kept in the visitor folder, so they survive a
restart. They are exact with one instance, which is the default; two instances taking at the same moment can
pass the cap by a call each. The limits per visitor live in memory and are approximate: a restart, or a full
table that drops a visitor who still had some left, starts their day over.

// Sends tailored layouts from this computer to the site's bucket on Google Cloud. The site never calls
// home: this is the only link between the two, and it goes out.
//
//   npm run publish:layout -- <id> <file.json>      one layout file
//   npm run publish:layout -- --from-oct <id>...    copy existing ?j= links from the home backend (OCT_URL)
//
// CONTENT_BUCKET names the bucket (deploy.sh prints it). Needs gcloud, signed in.
import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { isValidJobId } from "../src/lib/jobId.js"
import { LayoutSchema } from "../src/content/schema.js"
import serverConfig from "../server/config/default.json" with { type: "json" }

/** The JSON to store: checked by the site's own schema, kept as it came (bare or `{layout, ...}`). */
export function checkedLayout(id: string, text: string): string {
  if (!isValidJobId(id)) throw new Error(`"${id}" cannot be a link id: use a-z, 0-9 and _ only`)
  const value: unknown = JSON.parse(text)
  const inner = value && typeof value === "object" && "layout" in value ? value.layout : value
  const parsed = LayoutSchema.safeParse(inner)
  if (!parsed.success) {
    const first = parsed.error.issues[0]
    throw new Error(`${id} is not a valid layout: ${first?.path.join(".")} ${first?.message}`)
  }
  const body = JSON.stringify(value)
  const max = serverConfig.store.max_layout_bytes // the server refuses to read a larger file
  if (Buffer.byteLength(body) > max) throw new Error(`${id} is too large: the limit is ${max} bytes`)
  return body
}

async function fromHome(id: string): Promise<string> {
  const base = process.env.OCT_URL
  if (!base) throw new Error("Set OCT_URL to the home backend")
  const res = await fetch(`${base.replace(/\/$/, "")}/api/portfolio/public/layout/${encodeURIComponent(id)}`)
  if (!res.ok) throw new Error(`the home backend answered ${res.status} for ${id}`)
  return res.text()
}

async function main(args: string[]) {
  const bucket = process.env.CONTENT_BUCKET
  if (!bucket) throw new Error("Set CONTENT_BUCKET to the bucket that deploy.sh printed")
  const home = args[0] === "--from-oct"
  const ids = home ? args.slice(1) : args.slice(0, 1)
  if (!ids.length || (!home && args.length !== 2)) throw new Error("Usage: publish:layout -- <id> <file.json> | --from-oct <id>...")
  let failed = 0
  for (const id of ids) {
    try {
      const body = checkedLayout(id, home ? await fromHome(id) : readFileSync(args[1]!, "utf8"))
      execFileSync("gcloud", ["storage", "cp", "-", `gs://${bucket}/layouts/${id}.json`, "--content-type=application/json"], {
        input: body, stdio: ["pipe", "ignore", "inherit"], shell: process.platform === "win32",
      })
      process.stdout.write(`✓ ${id}: /CatPortfolio/?j=${id}\n`)
    } catch (error) {
      failed += 1
      console.error(`✗ ${error instanceof Error ? error.message : id}`)
    }
  }
  if (failed) process.exitCode = 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : "Publishing failed")
    process.exitCode = 1
  })
}

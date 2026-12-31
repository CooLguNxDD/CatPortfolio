import { describe, expect, it } from "vitest"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { wrapMessage } from "@/api/instructions"
import { extractBakeMeta, extractBlockPatch, extractCarryLayout, extractFocusSlug, extractRecommendations } from "@/api/harness"
import { askDirective, buildAskContext } from "@/components/chat/ChatPanel"
import { LayoutSchema } from "@/content/schema"
import { serializeLayoutSchema } from "../gen-layout-schema"

/**
 * The seam between the browser and the Go backend (server/). The Go tests read
 * the same files, so a change on either side fails on both.
 */
const contract = (name: string) => resolve(import.meta.dirname, "../../server/contract", name)
const golden = (name: string) => JSON.parse(readFileSync(contract(name), "utf8"))

describe("backend contract", () => {
  it("layout.schema.json matches the Zod schema (npm run gen:layout-schema)", () => {
    expect(readFileSync(contract("layout.schema.json"), "utf8").replace(/\r\n/g, "\n")).toBe(serializeLayoutSchema())
  })

  it("ask-message.txt is what the chat panel really sends (vitest -u to accept)", async () => {
    // page.json is a fixed page, not layout.json: a content edit must not change the contract files.
    const page = LayoutSchema.parse(golden("page.json"))
    const ctx = { ...buildAskContext(page, "tank"), addSlugs: ["whiskers-agent"], visitorSessionId: "s-1" }
    await expect(wrapMessage(`What did you build with MCP?${askDirective(ctx)}`)).toMatchFileSnapshot(contract("ask-message.txt"))
  })

  // Written by `go test ./... -update` in server/; read here with the real browser parsers.
  it("an add answer patches the tank and focuses the new fish", () => {
    const raw = golden("answer-add.json")
    const patch = extractBlockPatch(raw)
    expect(patch?.dropped).toBe(0)
    expect(patch?.blocks.map((b) => b.type)).toEqual(["fishTank"])
    expect(extractFocusSlug(raw)).toBe("whiskers-agent")
  })

  it("an ask answer never patches the page and offers next steps", () => {
    const raw = golden("answer-ask.json")
    expect(extractBlockPatch(raw)).toBeNull()
    expect(extractCarryLayout(raw)).toBeNull()
    expect(extractFocusSlug(raw)).toBe("weltel-devops")
    expect(extractRecommendations(raw).length).toBeGreaterThan(0)
  })

  it("a bake answer carries a whole valid layout and its share id", () => {
    const raw = golden("answer-bake.json")
    expect(extractBlockPatch(raw)).toBeNull()
    expect(LayoutSchema.parse(raw.layout).meta.jobCompany).toBe("DummyAI Labs")
    expect(extractCarryLayout(raw)).not.toBeNull()
    expect(extractBakeMeta(raw)?.shortId).toMatch(/^[a-z0-9_]{1,80}$/)
  })
})

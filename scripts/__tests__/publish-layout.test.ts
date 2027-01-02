import { describe, expect, it } from "vitest"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { checkedLayout } from "../publish-layout"

const layout = readFileSync(resolve(import.meta.dirname, "../../src/content/layout.json"), "utf8")

describe("checkedLayout", () => {
  it.each([
    ["a bare layout", "acme_ab12cd34ef", layout],
    ["an envelope", "acme_ab12cd34ef", `{"audience":"recruiter","layout":${layout}}`],
  ])("accepts %s", (_name, id, text) => {
    expect(JSON.parse(checkedLayout(id, text))).toEqual(JSON.parse(text))
  })

  it.each([
    ["an id that is a path", "../acme", layout, /cannot be a link id/],
    ["text that is not JSON", "acme", "<html>", /JSON/],
    ["more than the server reads", "acme", JSON.stringify({ layout: JSON.parse(layout), note: "é".repeat(600_000) }), /too large/],
    ["an unknown block", "acme", '{"version":1,"meta":{"generatedAt":"x"},"blocks":[{"type":"nope","id":"a"}]}', /not a valid layout/],
  ])("rejects %s", (_name, id, text, message) => {
    expect(() => checkedLayout(id, text)).toThrow(message)
  })
})

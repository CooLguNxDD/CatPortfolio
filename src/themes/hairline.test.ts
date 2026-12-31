import { describe, expect, it } from "vitest"

import latte from "./latte.theme.json"

describe("light theme hairline", () => {
  it("latte hairline is darker than the card so borders stay visible", () => {
    const cardL = Number(latte.vars.card.match(/oklch\(([0-9.]+)/)?.[1])
    const lineL = Number(latte.vars.hairline.match(/oklch\(([0-9.]+)/)?.[1])
    expect(lineL).toBeLessThan(cardL)
  })
})

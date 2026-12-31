import { test, expect } from "@playwright/test"

// The story (`?v=text`): one opening picture, then a station per project. No WebGL.
test.beforeEach(async ({ page }) => {
  await page.route("**/profile-pieces/index.json", (route) => route.fulfill({ json: { pieces: [] } }))
})

test("a fish in the opening leads to its project, opened, and the link is shareable", async ({ page }) => {
  await page.goto("./?v=text")
  await expect(page.locator(".station")).toHaveCount(4)
  await expect(page.locator("canvas")).toHaveCount(0)
  await page.getByRole("list", { name: "Projects" }).locator('a[href="#project-weltel-mobile"]').click()
  const station = page.locator("#project-weltel-mobile")
  await expect(station).toBeInViewport()
  await expect(station.getByRole("button", { name: "Show less" })).toHaveAttribute("aria-expanded", "true")
  await expect(page).toHaveURL(/f=weltel-mobile/)
  await page.reload()
  await expect(station.getByRole("button", { name: "Show less" })).toBeInViewport()
  // The same fish again, from the top, goes there again.
  await page.evaluate(() => scrollTo(0, 0))
  await page.getByRole("list", { name: "Projects" }).locator('a[href="#project-weltel-mobile"]').click()
  await expect(station).toBeInViewport({ ratio: 0.5 })
})

test("search and field narrow the projects, and an empty result offers the way back", async ({ page }) => {
  await page.goto("./?v=text")
  await page.getByRole("group", { name: "Filter by field" }).getByRole("button").nth(1).click()
  await expect(page.locator(".station")).toHaveCount(1)
  await page.getByRole("searchbox", { name: "Filter projects" }).fill("no such thing")
  await expect(page.locator(".station")).toHaveCount(0)
  await page.getByRole("button", { name: "Show all projects" }).click()
  await expect(page.locator(".station")).toHaveCount(4)
})

for (const width of [390, 1440]) {
  test(`no sideways scroll at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 })
    for (const path of ["./?v=text", "./pipeline"]) {
      await page.goto(path)
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible()
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), path).toBeLessThanOrEqual(0)
    }
  })
}

test("reduced motion shows every picture finished and runs no animation", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto("./?v=text")
  await expect(page.locator(".station")).toHaveCount(4)
  await expect(page.locator('.story [data-play]:not([data-play="still"])')).toHaveCount(0)
  const endless = await page.evaluate(() => document.getAnimations()
    .filter((a) => a.effect?.getComputedTiming().iterations === Infinity).length)
  expect(endless).toBe(0)
})

test("a chat link opens the block it names, folded or skipped", async ({ page }) => {
  for (const id of ["card-ai", "pr1", "fa1"]) {
    await page.goto(`./?v=text&scrollTo=${id}`)
    await expect(page.locator(`[data-block-id="${id}"]`), id).toBeInViewport()
    await expect(page).not.toHaveURL(/scrollTo/)
  }
})

test("Ask takes the keyboard and gives it back", async ({ page }) => {
  await page.goto("./?v=text")
  const ask = page.getByRole("button", { name: "Ask", exact: true })
  await ask.click()
  const panel = page.getByRole("complementary", { name: "Ask Agent" })
  await expect.poll(() => panel.evaluate((el) => el.contains(document.activeElement))).toBe(true)
  await page.keyboard.press("Escape")
  await expect(panel).toHaveCount(0)
  await expect(ask).toBeFocused()
})

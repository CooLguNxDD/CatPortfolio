import { test, expect, devices, type Page } from "@playwright/test"
import { skipTankTutorial } from "./fixtures/tutorial"

const tank = (page: Page) => page.locator('canvas[aria-label="Interactive portfolio fish tank"]')
/** Software GL grows a reef slowly. */
const GROWN = { timeout: 60_000 }

// Four baked specimens only: a drop-in profile piece must not change these counts.
test.beforeEach(async ({ page }) => {
  await skipTankTutorial(page)
  await page.route("**/profile-pieces/index.json", (route) => route.fulfill({ json: { pieces: [] } }))
})

/** Downloads of 3D files or pictures of them. The tank is made of code, so there are none. */
function watchModelRequests(page: Page): string[] {
  const seen: string[] = []
  page.on("request", (req) => {
    if (/\.(glb|gltf|fbx|bin|ktx2)(\?|$)|\/models\//.test(req.url())) seen.push(req.url())
  })
  return seen
}

test.describe("Fish tank 3D", () => {
  test.skip(({ browserName }) => browserName !== "chromium")
  // Without a graphics card one full-quality frame takes about a second.
  test.describe.configure({ timeout: 120_000 })

  test("desktop builds the whole tank from code", async ({ page }) => {
    const models = watchModelRequests(page)
    await page.goto("./")
    const canvas = tank(page)
    await expect(canvas).toHaveAttribute("data-tank-tier", "high", { timeout: 20_000 })
    await expect(canvas).toHaveAttribute("data-tank-ready", "true", GROWN)
    await expect(canvas).toHaveAttribute("data-tank-heroes", "4", GROWN)
    await expect(canvas).toHaveAttribute("data-tank-scenery", "ready", GROWN)
    await expect(canvas).toHaveAttribute("data-tank-cat", "ready", GROWN)
    expect(models).toEqual([])
    await canvas.screenshot({ path: "test-results/tank-desktop-high.png" })
  })

  test("the visitor can swap the environment, and it stays after a reload", async ({ page }) => {
    await page.goto("./?f=weltel-ai")
    const canvas = tank(page)
    await expect(canvas).toHaveAttribute("data-tank-env", "reef", { timeout: 20_000 })
    await page.getByRole("button", { name: /controls/i }).first().click()
    await page.getByTestId("environment-picker").getByRole("radio", { name: /kelp/i }).click()
    await expect(canvas).toHaveAttribute("data-tank-env", "kelp", GROWN)
    await expect(canvas).toHaveAttribute("data-tank-heroes", "4", GROWN)
    await page.reload()
    await expect(canvas).toHaveAttribute("data-tank-env", "kelp", GROWN)
  })

  test("a project's tag opens up when pointed at, and a click opens the project", async ({ page }) => {
    await page.setViewportSize({ width: 1000, height: 700 })
    await page.goto("./")
    await expect(tank(page)).toHaveAttribute("data-tank-heroes", "4", GROWN)
    await page.getByRole("button", { name: /dive/i }).first().click()
    // The fish keep swimming, so follow a tag with the pointer and read it in one go.
    const follow = () =>
      page.evaluate(() => {
        const tag = document.querySelector('.ft-tag[data-level="3"]') ?? document.querySelector('.ft-tag[data-level="2"]')
        const r = tag?.querySelector(".ft-tag-box")?.getBoundingClientRect()
        return tag && r ? { slug: tag.getAttribute("data-slug"), x: r.x + r.width / 2, y: r.y + 13, open: tag.getAttribute("data-level") === "3", words: tag.querySelector(".ft-tag-words")?.textContent } : null
      })
    await expect(async () => {
      const at = await follow()
      if (at) await page.mouse.move(at.x, at.y)
      expect(at).toMatchObject({ open: true, words: expect.stringMatching(/[a-z].*\d/i) })
    }).toPass(GROWN)
    await expect(async () => {
      const at = await follow()
      expect(at).not.toBeNull()
      await page.mouse.click(at!.x, at!.y)
      await expect(page).toHaveURL((url) => url.searchParams.get("f") === at!.slug, { timeout: 5_000 })
    }).toPass(GROWN)
  })

  test("text view then tank remounts without WebGL errors", async ({ page }) => {
    const errors: string[] = []
    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push(msg.text())
    })
    await page.goto("./")
    await expect(tank(page)).toHaveAttribute("data-tank-ready", "true", GROWN)
    await page.goto("./?v=text")
    await expect(page.getByRole("heading", { name: "Projects", exact: true })).toBeVisible({ timeout: 15_000 })
    await page.goto("./")
    await expect(tank(page)).toHaveAttribute("data-tank-ready", "true", GROWN)
    expect(errors.filter((t) => /WebGL|context lost|THREE\.|shader/i.test(t))).toEqual([])
  })
})

test.describe("Fish tank low tier (mobile)", () => {
  test.skip(({ browserName }) => browserName !== "chromium")
  // Without a graphics card one full-quality frame takes about a second.
  test.describe.configure({ timeout: 120_000 })
  test.use({
    viewport: devices["iPhone 12"].viewport,
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: devices["iPhone 12"].deviceScaleFactor,
  })

  test("phones get the light build, also without downloads", async ({ page }) => {
    const models = watchModelRequests(page)
    await page.goto("./")
    // Portrait phone: answer the landscape gate first (see landscapeGate.spec.ts).
    await page.getByRole("button", { name: "Continue in portrait" }).click()
    const canvas = tank(page)
    await expect(canvas).toHaveAttribute("data-tank-tier", "low", { timeout: 20_000 })
    await expect(canvas).toHaveAttribute("data-tank-ready", "true", GROWN)
    await expect(canvas).toHaveAttribute("data-tank-heroes", "4", GROWN)
    expect(models).toEqual([])
    await canvas.screenshot({ path: "test-results/tank-mobile-low.png" })
  })
})

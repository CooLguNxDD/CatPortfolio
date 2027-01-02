# CatPortfolio — Project Index

## Summary

- Personal portfolio SPA: **React 19 · Vite 8 · TypeScript 6 · Tailwind v4 · TanStack Router/Query · Zustand · Zod v3 · three.js · Recharts 3**.
- **Self-rendering:** the page is data. A Zod-validated layout spec (`src/content/layout.json`) flows through a whitelisted block registry (`src/render/registry.ts`). Layout grows; component code doesn't change. Unknown block type = skipped, never crashes.
- **One front door on `/`:**
  - **Fish tank (default)** — a WebGL aquarium where each fish is a project/track. Falls back to the text layout when WebGL2 is missing, `prefers-reduced-motion` is set (unless the URL says `?v=tank` explicitly — an opt-in to motion: shader clocks stay frozen, fish and camera still move), no tank is authored and no fish exist, or `?v=text`. The default bake authors four WelTel specimens (`weltel-ai`, `weltel-devops`, `weltel-mobile`, `weltel-platform`). An authored `fishTank` with `fish: []` still opens an empty aquarium.
  - **Landscape gate (portrait phones)** — when the tank would open on a touch device held upright (`PHONE_PORTRAIT_QUERY` in `routes/viewMode.ts`), `HomePage` renders `components/fish/LandscapeGate.tsx` *instead of* `FishTankStage`, so no WebGL or three chunk loads. Rotating opens the tank; buttons offer "Continue in portrait" or the text view. The answer is `fishTankSlice.orientationAck` (non-persisted, outside `DEFAULTS` so a stage reset keeps it); landscape once seen also counts, so rotating back never re-gates. A reload asks again. E2E: `e2e/landscapeGate.spec.ts`.
  - **Fallback notice** — when the visitor did not ask for `?v=text` but the tank was skipped, the story says why (`data-testid="tank-fallback-notice"`) in place of the tank button. Reduced motion also offers "Open the 3D tank anyway" (`?v=tank`, the explicit opt-in above); missing WebGL2 has no override.
  - **Story (`?v=text`)** — one opening picture, a station per project with a moving picture, then the layout blocks ("Under the hood", long reads folded). Ask is a corner button. See "Story, pictures and motion". Ask questions are stored in `portfolio_ask_turns` (length-capped; that is not consent). Canonical/OG URL is the absolute `?v=text` link.
- **`/ask`** — kept as a `beforeLoad` redirect to `/` (same search params) so old links still resolve. Bare `/ask` now opens the tank, matching the single front door.
- Layout source of truth is `design/layout.yaml` → `npm run compile:layout` → `src/content/layout.json`. CI verifies sync (`check:layout`), never generates.
- Two backends speak the same browser contract: the **standalone Go backend** in `server/` (one Google Cloud Run service that also serves the site; no home network involved, see "Standalone Backend") and **OpenCat Tunnel (OCT)**, the older MCP + REST server at home. All calls degrade to the baked snapshot — the site never hard-fails on a backend outage (it backs a public HR-facing link).
- Deployed to GitHub Pages (`base: "/CatPortfolio/"`); also runs under local Docker/nginx on the configured local server.

## Dev Rules

1. Update this file after every structural change (routes, components, deps, contracts).
2. New component → add to Project Structure. New dependency → add to Tech Stack.
3. `@/` alias for cross-directory imports; relative within a directory.
4. Gate before commit: `npm run check:layout && npm run lint && npm run test && npm run build`. Theme JSON is synced from OCT with `npm run gen:themes` when palettes change (manual, like `gen:fragments`).
5. **Never edit `src/content/layout.json` directly** — edit `design/layout.yaml`, run `npm run compile:layout`.
6. **New block type checklist:** Zod member in `schema.ts` → reviewed component in `src/blocks/` → barrel export → registry entry → tests → Python mirror sync (or a `design/pending-mirror/<date>-<type>.md` note). Enforced by `scripts/__tests__/mirror-drift.test.ts` against `design/mirror-manifest.json`.
7. Generated/agent changes go through a PR on `portfolio-gen/<date>-<slug>`. Never push `main`, never touch `.github/workflows/deploy.yml`.
8. **State ownership** (see `.claude/skills/react-app-guide`): shareable state → URL search params; server payloads → TanStack Query; device prefs → persisted Zustand; transient UI → non-persisted Zustand. Do not duplicate across layers.
9. `graphify-out/` and `test-results/` are generated local artifacts; both are gitignored and excluded from Docker build context.
10. - **test**: test should run on docker container unless it is a worktree

## Pipeline Walkthrough & Public Safety

- `/pipeline` is a lazy route (`routes/PipelinePage.tsx`), linked from the shared navigation and text home view. It preserves demo search state without invoking the shell's home-only `?j=` repair. `/` and the `/ask` redirect remain unchanged.
- Page content is **not a layout block**: `design/pipeline.yaml` → `scripts/compile-pipeline.ts` → committed `src/content/pipeline.json`, validated by `src/content/pipelineSchema.ts`. Never hand-edit the JSON. `compile:pipeline` writes it; `check:pipeline` fails on drift and is chained into `check:layout`. No Python mirror change.
- Layout: each act is a list of icon rows (`src/pipeline/icons.ts`, one row per stop id) beside a sticky picture (`src/pipeline/pictures.tsx`): `PackPicture` fills with each Tailor stage, `RoutePicture` moves the request along the Serve hops. Both are pure drawings of (content, step); no step means finished. Then one recorded run (fit score, lit and dimmed fish) and the checks. LLM badge: "AI" / "Part AI" / none. All colours are `color-mix` of theme tokens.
- Act 1 is ten ordered stages with LLM labels, local quality gates, human review, and one anonymised recorded bake. The specimen fish (`visuals/parts.tsx`) highlight the AI/platform tracks without importing three. Act 2 is a role-only service overview. Text never depends on motion.
- **Request-token motion (`src/pipeline/`).** Every stage and hop carries a stable content `id` (kebab case, unique, first hop `browser`; schema-enforced) rendered as `data-stop-id` on its `li`. `timeline.ts` is pure (no DOM/UI imports): `buildStops(content)` = Act 1 stages, hops out, hops reversed back to `browser`; `createTimeline(stops)` gives `actBoundary`, `indexAt`/`stopAt(progress)` (clamped, NaN = 0, monotonic, first 0 / last 1), `progressFor`, `nextStop`/`prevStop` (hold at the ends), `indexOfId`. `PipelineMotion.tsx` is `React.lazy`-loaded by `PipelinePage` into its own chunk (`Suspense fallback={null}` + a boundary that renders nothing on chunk failure) and receives the parsed content as a prop, so neither `pipeline.json` nor the page markup lands in the motion chunk. It draws a sticky bar: `pipeline-play` (one stop per `motion.flow`, scrolls the stop into view, stops when the visitor scrolls or presses a key), a rail with the token `data-testid="pipeline-token"` (`data-stop`, `data-act` `tailor|serve`, `data-leg` `stage|out|back`), `pipeline-step-prev`/`pipeline-step-next` buttons (`aria-disabled` at the ends, focus kept, never scroll), the stop name in a polite live region (off while playing), and `pipeline-motion-caption` ("the request you just saw") at the act boundary. It reports its stop through `onStop`; the page owns that state and sets `aria-current="step"` and both pictures. Scroll drives it through an IntersectionObserver centre band (10% of viewport height as a pixel `rootMargin`, rebuilt on resize, never a percentage margin since those can resolve against width; nearest item wins; a return-leg stop is kept while its hop is in view). CSS transitions only, theme variables only (no colour literals in `src/pipeline/` or `styles/pipeline*.css`), no three.
- **Reduced motion:** `prefers-reduced-motion: reduce` or `pageMotion: false` renders only a hidden `pipeline-motion-static` marker: no token, no controls, no reserved bar height, no `aria-current`, finished pictures. The bar space (`--bar`) and sticky slot are reserved only when motion is on, so the lazy load does not shift layout. Tests: `src/pipeline/__tests__/timeline.test.ts`, `e2e/pipeline.spec.ts` (token path, scroll into Act 2, reduced motion `getAnimations()`, chunk failure).
- Browser tests use a dedicated strict Vite server (or explicit `E2E_ORIGIN`) rather than silently reusing another checkout; local concurrency is capped for GPU/timer stability. Existing Ask/tank suites pin an empty runtime profile-piece index so their four-specimen fixtures stay deterministic; runtime piece merging is covered by its own unit suite.
- The only live request is `fetchAgentStatus` via a page-owned Query, bounded timeout and no retries. Failure, null, and timeout read **offline (snapshot)**; neither status nor applicant data is displayed. Static content always renders.
- `scripts/check-public-safety.mjs` (Node, no added dependencies) scans tracked text and `dist/`; `--files <path>...` narrows input. Findings are `path:line: rule` without matched values. It rejects IPv4, endpoint literals, unapproved hosts and common secret shapes. Tests: `scripts/__tests__/check-public-safety.test.ts`, `scripts/__tests__/compile-pipeline.test.ts`, `e2e/pipeline.spec.ts`.
- Security: page copy contains service roles only, never network coordinates, applicant PII or credential names/values. The Cloudflare edge holds the API key as a secret; the browser should receive no key. Scanner host allowlists, exact development exceptions, syntax disambiguation and vendor/binary exclusions are commented in the script. Minified JS uses scheme-anchored hostname detection, supplemented by the rendered-DOM E2E scan. The scanner covers `cloudflare-worker/**` (source, config, tests and docs) with no whole-file dev exemption; only the exact local CORS origin in Worker source is excepted. `UPSTREAM_HOST` comes only from Worker secrets/dashboard vars, never a tracked default: missing/blank host returns 500 before any upstream fetch; malformed hosts also fail closed, and 502 bodies never echo upstream errors. Set the host before the next Worker deploy. Account selection uses the logged-in account or private `CLOUDFLARE_ACCOUNT_ID`. The ready-to-paste gitleaks + tracked-source/build scanner CI job is in `docs/ci-safety.md`; the session applies it, never edit protected workflows here.

## Routes & URL State

`src/router.tsx` — code-based tree, `basepath = import.meta.env.BASE_URL`. Home, legacy redirect and pipeline share `demoSearchSchema`:

| Route | Component / behavior |
|-------|----------------------|
| `/` | `HomePage`, tank or text portfolio |
| `/ask` | Redirect to `/`, preserving search |
| `/pipeline` | Lazy `PipelinePage`, Tailor + Serve text walkthrough |


| Param | Meaning |
|-------|---------|
| `j`   | Job bake short id (`{slug}_{≥10 alnum}`), minted by the OCT "bake & send" pipeline. Fetches `GET /api/portfolio/public/layout/{j}`; falls back to baked snapshot on any failure. |
| `v`   | `tank` \| `text` view mode. Absent → tank when capable. |
| `f`   | Focused fish slug (deep-linkable specimen). |
| `scrollTo` | One-shot block id for text/matrix `scrollIntoView` (cleared after the target is in the DOM). |

- `/` → `routes/HomePage.tsx` — `usePageLayout` resolves demo (`?j=`), live default, or a patched working copy. Tank mode renders `FishTankStage` (Ask dock + chrome); text mode renders `StoryView`. `components/ViewSwitch.tsx` is the one control between them. Picking a project navigates with `resetScroll: false`; without it the router jumps to the top.
- `/ask` → `beforeLoad` redirect onto `/` with the same search params. No page component.
- `App.tsx` shell — nav, one "Appearance" popover (radix `Popover`: mode, accent, theme; portaled with `data-accent` spread so it follows the accent), demo chip. The dev-only Cat companion is no longer mounted from the shell (its header toggle was removed); never statically import the `@/object3D/Cat` barrel into the shell, or every page modulepreloads three. Re-bakes `?j=` into the URL if the session store has a short id but the URL lost it, preserving `v`/`f`/`scrollTo` via `lib/demoSearch.ts` (`mergeDemoSearch` / `clearDemoSearch`). `data-accent` lives on this shell `<div>`, not `<html>` (ThemeProvider's inline theme vars on `documentElement` would beat an attribute selector there). Accent tokens are mode-aware: `html[data-light="true"]` in `index.css` tunes `--accent-*` for light themes that don't declare their own (only `paper` today). The fish tank's 3D scene reads CSS tokens from that same `[data-accent]` shell (`fishTankTokens.ts::accentScopeElement`), not `<html>`; its controls take their colours from the environment instead (see Fish Tank).

## Story, pictures and motion

- **Source of truth:** `design/visuals.yaml` → `npm run compile:visuals` → `src/content/visuals.json` + `src/styles/motion.css` (never hand-edit; `check:visuals` is chained into `check:layout`). It owns the motion tokens (`--mo-*`), the story's and tank's few words, the tour cards and one scene per project slug. It is page content, not a layout block: no Python mirror.
- **A picture never retypes a fact.** A scene names a metric by its label; `visuals/resolve.ts` reads the value from the fish. When a tailored bake drops that metric, or a project has no scene, `ProjectScene` draws the plain fish. `visuals/__tests__/visuals.test.ts` fails when a baked or `profile-pieces` project has no scene or a scene names a missing metric.
- **New project:** add its scene under `scenes:` (an existing `kind`), compile. **New kind:** schema member in `content/visualsSchema.ts`, drawing in `visuals/kinds.tsx`, row in `visuals/registry.ts` (`satisfies` proves completeness).
- **Playing:** `visuals/usePlay.ts` gives `still | armed | live | resting`; CSS keys on `[data-play]`. The still state is the finished drawing, so reduced motion, print and the "Animate pages" switch (preference `pageMotion`, `data-motion` on the app root) all show complete pictures. Loops run only on screen.
- **Story:** `components/story/` (`StoryView`, `StoryOpening`, `ProjectStation`, `DepthRail`, `RimCat`, `school.ts`). `?f=` opens a project. `render/dagLevels.ts` decides which layout blocks the story already tells (`absorbs`) and which wait under the fold (`folds`); a block that chat patched or a `?scrollTo=` link asked for stays shown for the session (`layoutSlice.shownBlockIds`).
- **One project text:** `components/project/ProjectWords.tsx` is used by the story and by the tank's `FishDossier`.
- **Tank HUD:** `styles/tank-hud.css` holds the welcome, corner pills and project panel; `tank-console.css` the environment colours, bar, console and year gauge; `fish-tank.css` the stage, sonar and gate.
- E2E: `e2e/story.spec.ts`, `e2e/pipeline.spec.ts`.

## Fish Tank

Ported from the Open Design `tank3d.html` prototype. See `design/fish/README.md` for the ownership table.

| Concern | Module |
|---|---|
| Specimens from a `fishTank` block, or derived from any layout | `fish/sceneFromLayout.ts`, `blocks/fishFromLayout.ts` |
| Filter / lit / dim math (pure) | `fish/matchFish.ts` |
| Domain → animal (`ai→manta`, `devops→white_shark`, `mobile→clownfish`, `platform→green_turtle`) | `fish/heroSpecies.ts` |
| Asset data: 39 props, 15 species, the cat | `fish/gen/props.json`, `fish/gen/creatures/species.json`, `fish/gen/cat/cat.json` (Zod: `fish/gen/schemas.ts`) |
| Asset generators (pure, no three): fields → surface nets, lofted bodies, painted skins, low poly folding | `fish/gen/{field,nets,surface,mesh,facet,textures}.ts`, `gen/generators/`, `gen/creatures/`, `gen/cat/build.ts` |
| Building off the main thread | `fish/gen/jobs.ts` (job table), `worker.ts`, `client.ts` (`assetFactory`: pool, cache, inline fallback) |
| Environments as data (reef, kelp, river, ruins, abyss) | `fish/env/environments.json` + `schema.ts`, `environments.ts` (`resolveTankEnvironment`), `terrain.ts`, `scatter.ts` |
| Drawing an environment | `fish/scene/world.ts` (swap, growth), `scenery.ts` (`PropBatch`: culling + two detail levels), `schools.ts`, `schoolMotion.ts` (pure), `shell.ts` (surface, glass, backdrop), `particles.ts` (specks, bubbles), `motes.ts` (glowing balls) |
| Water light shared by every material | `fish/scene/water.ts` (`patchWater`, `WaterUniforms`), `ambientLight.ts` |
| Project animals and the cat | `fish/scene/hero.ts`, `fish/scene/tankCat.ts` (flat facets, shader eyes, cat tower; a round kitten with its front paws over the glass edge on purpose, the owner asked for both) |
| Swim + camera math (pure, testable) | `blocks/fishTankLayout.ts` |
| Boids steering + cursor intent (pure) | `fish/fishBoids.ts`, `fish/cursorIntent.ts` |
| Per-fish behaviour states + integrated swim body (pure) | `fish/fishBehavior.ts`, `fish/fishLocomotion.ts` |
| Theme tokens, quality tiers, day/night phase | `blocks/fishTankTokens.ts` (`resolveCircadianPhase`, `resolveTankThemePalette(phase)`) |
| Numeric tuning: camera, picking, project tags, cat | `blocks/fishTankConfig.ts` |
| Post chain (water → bloom → wobble → output) | `fish/postprocessing/waterPass.ts` (scene + depth, light beams, distance blur), `tankComposer.ts` |
| Stepping down on slow machines (pure) | `fish/renderScale.ts` |
| Project tags: what each may say so none overlap (pure) · the tag itself | `fish/labelLayout.ts` (`pickLevels`) · `components/fish/FishTags.tsx`, `styles/fish-tags.css` |
| Spatial audio (HRTF panner, waterline filter) + its math | `fish/fishAudio.ts`, `fish/audioMath.ts` |
| Sonar / bathymetry projection (pure) | `fish/sonarProjection.ts`, `fish/bathymetry.ts` |
| Transient UI: scene, chrome, query, domain, bake dim, depth lock, sonar | `store/fishTankSlice.ts` (non-persisted; rAF smoothstep dive/surface) |
| Colours of the controls from the environment (pure) | `fish/env/hud.ts`, `hooks/useTankHud.ts` |
| Console: text aquarium and command words (pure) | `fish/console/{scene,commands}.ts` |
| Controller & hotkeys composing all of the above | `hooks/{useFishTank,useTankHotkeys}.ts` |
| Views (DOM) | `components/FishTankStage.tsx`, `components/fish/{FishTankChrome,FishDossier,SonarMiniMap,DepthScrubber,ShortcutsModal,LandscapeGate,SceneControls,ConsoleScene,ConsolePrompt,EnvironmentPicker,FishTags,TankTutorial}.tsx` |
| Reusable swipe deck | `components/ui/scroll-cards.tsx` (`ScrollCards`: scroll-snap cards, dots, arrow keys, `renderActions`, controlled or not) |
| Touch gestures (pure): pinch radius, double-tap | `fish/touchGestures.ts` (wired in `FishTankCanvas` pointer handlers) |
| Pure species names (no three) | `fish/modelInfo.ts` (`getModelInfo(domain)`). DOM views import this, never `fish/scene/*`, or three lands in the entry chunk. |
| WebGL only — with `fish/scene/*` and `fish/postprocessing/*` the only importers of `three` in the tank | `blocks/FishTankCanvas.tsx` (lazy chunk; `manualChunks` splits `three` out of index) |
| Registry block | `blocks/FishTank.tsx` → registry `fishTank` |

- Contract: `props.fish[]` ≤ 40 specimens, `species: DomainId` (`ai|devops|mobile|platform`), bounded `size/depth/speed/glow` ∈ [0,1], `school` 0..15. Theme by `tankTheme` id — **never raw colours**.
- Scene states: `surface` (cat on the rim) ↔ `tank` (submerged), lerped by `stageProgress`. "Browse projects" and the view switch leave for the story (`?v=text`); there is no second flat index inside the tank.
- `highlightSlugs` / `curationLabel` drive bake dimming — non-highlighted fish fade when a job bake is active.
- Failures isolate via `components/FishTankErrorBoundary.tsx`; per-block throws via `render/BlockErrorBoundary.tsx`.
- **Everything is generated.** No model files, no asset build step: JSON + seed → meshes in a worker pool at page load. Never add a downloaded model; add a row. The approach (SDF fields, surface nets, colour and occlusion baked into vertices) follows agent-engine's `ae-propgen`, in TypeScript so the tank needs no native or WASM build. The old LayerLab GLB pack and the Blender cat are in git history before this change.
- **Animals and the cat are low poly on purpose** (the owner prefers it; the seabed, plants and water stay detailed). `gen/facet.ts` folds a fine generated mesh into a few flat facets; the count is data: `facets` in `species.json` (`[light, detailed]`) and per part in `cat.json`, where ears and nose are hand-placed `polys`. Materials use `flatShading`, so facets stay flat while the vertex shader bends the body.
- **Environments** are rows: water colour and clarity per channel, sun, fog, seabed relief, planting rules, schools, particles, day and night moods. Switching happens in place, props grow in, the canvas never remounts. Order of choice: visitor's pick (`tankEnv`, persisted) → layout `fishTank.tankTheme` → `reef`. `resolveTankEnvironment` ignores unknown ids.
- **Night lights.** A `scatter` row with a `lamp` (`count` per tier, `colors`, `reach`, `at`, `paints`) makes its copies give light; `scatter.ts` yields them, `TankWorld` writes them to the shared uniforms `uLamp`/`uLampColor`, and every lit material gets `lampLight()` from `patchWater`, while `WaterPass` adds the lit water around them (`lampHaze`, closed form, skipped in "plain"). At most `MAX_LAMPS` per environment (tested). `paints: true` = the prop's glowing parts take the lamp's colour and go dark with it (stone lanterns, pearl clams; generators in `gen/generators/lamps.ts`). `motes` are glowing balls with their own halo that flare near the big fish (`uShade`). The moods' `lamps` and `motes` (0..1) turn both on at night, and partly by day in the abyss.
- **Optics.** `patchWater()` gives every material the same water: per-channel absorption by distance and depth, moving caustics, fish shadows, day/night. `WaterPass` keeps its own depth texture for light beams and the lens (reading the depth of the target being written is a WebGL feedback loop). The surface writes depth only when seen from below, so the lens measures to it and not to the cat tower behind it.
- **Quality.** `tier: "high"` → detailed meshes up close, shadows, 22-step beams, lens, bloom, wobble. `tier: "low"` (coarse pointer / dense small screens) → light meshes, fewer steps, no bloom, lens or wobble; same shapes and environments. On top of that `renderScale` watches frame time and steps resolution down, last step "plain" (no beams, glow or close-up detail); it never steps back up, and a software renderer starts there. `timeScale: 0` (reduced motion) freezes shader clocks only; the inline block shell drops the tank for reduced-motion users; the immersive stage defers to `resolveViewMode`, where `?v=tank` is an explicit opt-in to motion.
- **Playwright seam:** canvas `data-tank-tier`, `-env`, `-scenery` (`growing|ready`), `-cat` (`growing|ready`), `-heroes` (count), `-ready`, `-scale`.
- **Project animals keep their natural colours.** What a fish stands for lives in its species, not in a tint; focus and highlight read through brightness and scale only. They swim in the vertex shader (body wave, wing stroke, fin flutter) driven by locomotion speed; +Z is forward.
- **Fish are swimmers, not path samples.** `computeFishPose` is a *target*; `fish/fishLocomotion.ts` owns each fish position, velocity and heading. It matches the target velocity as well as chasing its position (so a fish arrives *on* its path at path speed instead of braking onto it), and it only ever reads steering as a heading and a throttle — the body makes way along its own facing and can never slide, stall or pivot in place. Every input goes through it: boids output is a velocity bias, never a displaced target, because a separation term flips sign as two fish pass and a flipping target spins the fish. Shoal bias gain is 0.18 x cruise, measured: above ~0.2 the shoal term beats the path and fish wag.
- **Feeding is a state machine.** `fish/fishBehavior.ts`: `cruise → hunt → feed → sated → cruise`, with `focused` outranking all of them. Sense 28 / release 34 gives hysteresis on a sinking pellet; a 6 s hunt timeout covers pellets resting below the swim band; the 2.5 s sated cooldown stops one pellet holding the whole shoal. Behaviour decides *what a fish wants*; locomotion decides how fast it can get there.
- **Controls wear the environment.** Everything over the tank (bar, pills, name tags, console, Ask dock, fish panel) takes its colours from the active environment and light, not from the site accent or theme: `hooks/useTankHud.ts` → pure `fish/env/hud.ts::hudPalette` (WCAG contrast pushed, tested for every environment and phase) → `--hud-*` set inline on `.ft-stage`, which remaps the theme tokens below it. The variables are registered with `@property`, so a swap fades.
- **Underwater bar + console.** The submerged toolbar is a search prompt with fish filters (desktop only) over three primary actions: **Browse projects** (`view:chrome` "flat" → the story), **Ask**, **Controls**. Controls opens the console, `SceneControls` (dialog "Scene controls"; bus `controls:toggle` / `controls:close`): a live text-art aquarium (`ConsoleScene` paints the pure `fish/console/scene.ts`), environment portholes, light switch, animated tiles (sound, sonar, feed, job highlight, tutorial, shortcuts), the year gauge and, with a mouse, a command line (`ConsolePrompt`; words and Tab completion in `fish/console/commands.ts`, handlers in `RUN`). Tiles and typed commands share the same handlers. Little text by design: names live in `aria-label` / `title`. `data-still` on the stage (reduced motion or the site switch, `hooks/useStill.ts`) stops all of its motion. `FishTankStage` keeps one panel open at a time (Controls closes Ask/shortcuts and, under 960px, releases the dossier; Ask, fish pick and shortcuts close Controls); Escape order is shortcuts → controls → ask → dossier → surface. Phones show only the three buttons, start with sonar hidden and have no command line. `DepthScrubber` is the year gauge: a floating strip under the corner pills on desktop, inline in the console everywhere. E2E: `e2e/tankControls.spec.ts`; unit: `fish/__tests__/console.test.ts`.
- **Project tags.** Each fish carries its animal in the domain colour, the scene's `short` name and its `headline` metric (`visuals/resolve.ts`, so a tag never retypes a fact). `data-level` 0..3 = hidden, animal, name, name and number. React owns the words; the canvas moves the tags and sets the level each frame: room, distance, the controls around them (`LABEL_CONFIG.controls`) and the pointer decide. Pointing at a tag or fish opens it, clicking either opens the project. A new project needs a `short` in `design/visuals.yaml` or its full title is shown, cut to 24 characters.
- **First-run tutorial.** `TankTutorial` (four `ScrollCards`, touch or mouse wording) opens once per device when the 3D stage mounts, after the landscape gate; `?f=` deep links skip it. Seen = persisted preference `tankTutorialSeen` (any close counts). Scene controls → "Show tutorial" (bus `tutorial:open`) reopens it; it is first in the Escape order and pauses tank hotkeys. E2E suites that exercise other tank features call `e2e/fixtures/tutorial.ts::skipTankTutorial`; the tour itself is `e2e/tankTutorial.spec.ts`.
- **Surface wheel.** At the surface the canvas wheel handler zooms (and stops propagation) only when the pointer ray hits the cat's hit box; anywhere else it lets the event bubble to `FishTankStage`, which dives on a scroll down. Underwater the canvas owns the wheel for zoom. E2E: `e2e/surfaceWheel.spec.ts`.
- **Short touch screens (phone landscape, `max-height: 500px` + coarse pointer).** The surface hero swaps its button row (Dive / Ask) for a `.ft-swipe-hint` "Swipe up to dive"; the row is visually hidden but stays in the accessibility tree. Swipe up anywhere on the stage dives (`FishTankStage` touch handler). E2E helper: `e2e/fixtures/swipe.ts::swipeUp`.
- **Touch.** The canvas sets `touch-action: none`; one finger orbits, two fingers pinch-zoom (same gate and clamps as the wheel), a double-tap feeds (a synthesised `dblclick` within 600 ms is ignored), and a tap aims the raycast at the finger (taps fire no `pointermove`). `pointercancel` clears tracked touches.
- **HUD observations.** Sonar contacts ride the bus at ~10Hz (`tank:sonar`), the dossier anchor and dive progress at 60fps; all three are written to DOM refs, never React state. `tank:depth` (bathymetry) and `view:sonar` are commands, handled in `useFishTank`.
- **Depth is the timeline.** `fish/bathymetry.ts` maps the existing `depth` ∈ [0,1] to year bands — no per-fish year field, so the layout schema and its Python mirror are untouched.
- **Audio.** Positional cues pass `at` on `audio:fx` and route through an HRTF `PannerNode`; the listener tracks the camera at ~15Hz and `setImmersion` sweeps a lowpass 20kHz → 450Hz across the waterline. Still gated behind the user's sound toggle (autoplay policy).

## Profile Pieces (runtime drop-in fish)

`src/content/profilePieces.ts` — `ProfilePieceSchema` (`{version: 1, id, title, fish: FishSpecimen[1..40], timeline?: TimelineItem[]}`), `loadProfilePieces()` and pure `mergeProfilePieces(layout, pieces)`.

- Fetches `${BASE_URL}profile-pieces/index.json` (`{"pieces": ["<file>.json", …]}`, plain file names only) then each piece, `cache: "no-store"`. Missing index, SPA-fallback HTML or an invalid piece = `console.warn`, layout unchanged.
- `usePageLayout` loads pieces once via Query key `["profile-pieces"]` and merges on top of whichever layout wins (baked, live, demo or working copy). Fish: same slug → piece wins, new fish append up to the 40 cap; an authored `timeSpan` widens to cover piece years. Timeline rows are prepended to the first `timeline` block, skipping rows already present (idempotent).
- Pieces live in `public/profile-pieces/` (default `d3-security.json`; tested by `src/content/__tests__/profilePieces.test.ts`). They are runtime content, not `layout.yaml`, so `check:layout` does not see them.
- **Deploy:** Docker prod bind-mounts `./public/profile-pieces` read-only over `/usr/share/nginx/html/profile-pieces` — copy the file into the checkout folder, add it to `index.json`, reload. Static builds: `dist/profile-pieces/`. `.json` is outside the nginx immutable-cache regex, so no extra nginx location is needed. Only the loader itself needed an image rebuild.

## Modular 3D Cat Subsystem (`src/object3D/Cat/`)

Extensible 2D/3D skeletal rigging and procedural animation framework:

| Concern | Module | Description |
|---|---|---|
| Linear Transformations & Math | `math/LinearTransform.ts` | 4x4 Affine matrices, shear matrices, continuous arcsin look-at Euler angles, smoothstep FOV attention attenuation, hard $\pm 90^\circ$ angular limits. |
| Harmonic Oscillators | `math/SpringDamper.ts` | 1D & 3D spring damper physics for natural biological smoothing and impulse reactions. |
| Skeletal Tree & Bone Hierarchy | `rig/RigBone.ts`, `rig/CatRig.ts` | Forward kinematics bone nodes with anatomical rotation/translation clamps. |
| Layered Animation Engine | `animations/CatAnimationEngine.ts` | Extensible orchestrator running frame ticks across enabled weighted layers. |
| Gaze Tracking Layer | `animations/GazeTrackingLayer.ts` | Pointer/target tracking with spring-damped head yaw/pitch and eye socket translations. |
| Stochastic Blinking Layer | `animations/BlinkLayer.ts` | Poisson-distributed stochastic eyelid blinks with double-blink probability. |
| Purr Reaction Layer | `animations/PurrReactionLayer.ts` | Click-reactive 26Hz purr resonance, amplitude decay, and haptic feedback. |
| Idle Breathing & Tail Wave | `animations/BreathingLayer.ts` | Harmonic chest expansion and 7-segment fluid sinusoidal tail travelling wave. |
| Stylized Low-Poly Geometry | `mesh/CatMeshBuilder.ts` | Procedural Three.js Cat geometry bound to bones with glowing golden eyes. |
| Giant Perched Mascot | `mesh/catGiantMesh.ts` | Joints and behaviour only (`buildGiantCatRig`, `stepCatAnimation`: gaze, blink, hunt, swat, tail). The body comes from `fish/gen/cat/cat.json` (the pivots too) and is dressed in `fish/scene/tankCat.ts`. |
| React & DOM Views | `components/Cat3DView.tsx`, `components/CatDOMCompanion.tsx` | Isolated WebGL canvas view & draggable companion widget. The companion is not mounted anywhere today (header toggle removed); kept for reuse. |

- **Zero-Discontinuity Look-At**: Eliminates atan2 branch cuts along negative axes via forward-hemisphere projection and $\arcsin$ vector normalization.
- **Rear Attention Attenuation**: When targets move behind the cat ($\Delta z < 0$), a cosine-based smoothstep falloff smoothly relaxes the head to neutral forward gaze, preventing singularity jitter when orbiting the camera around to the cat's back.
- **Continuous Camera Unprojection**: `FishTankCanvas.tsx` continuously recalculates 3D cursor unprojection on camera orbit/pan/dive.

## Layout Contract

`src/content/schema.ts` is the single Zod source. Block union (19 types, all registered):

`hero · projectGrid · statStrip · starStory · archDiagram · codeSnippet · prose · chart · timeline · flowAnim · kpiGrid · comparison · quickActions · card · mcpSandbox · costSim · composite · scene2d · fishTank`

`chart` renders via lazy Recharts (`blocks/charts/RechartsBody`, kind registry). Colors are `--chart-1..5` aliases of theme chroma. Schema is still `kind` + `series[]`. Kind dispatch uses `CHART_KINDS.includes` (not `in` — prototype walk). `seriesKey` always folds the series index so duplicate names stay distinct; cartesian labels come from the longest series and missing points are `null` (gap), not `0`. Do not put `role="img"` on `ChartContainer` when the child uses `accessibilityLayer`.

- `composite` — recursive container DSL (`grid|stack|split|cards`), depth ≤ 3, ≤ 40 nodes, typed leaves (`LEAF_KINDS`).
- `scene2d` — declarative canvas-2D presets (`orbit|pulse-grid|particle-field`), not a drawing DSL.
- `meta` carries `audience`, `theme`, `accent`, allowlisted `themeOverrides` (`THEME_VAR_ALLOWLIST`, sanitized), `sources`, `mode`, `dag`, and job-bake framing (`jobCompany`, `jobRole`, `tailored`, `contentFingerprint`, `recipeId`, …).
- Mirrored server-side in `OpenCat-Mcp-Full/plugins/portfolio_plugin/schema/ui_layout_schema.py` (canonical mirror). `design/mirror-manifest.json` is canonical for the drift test; a vendored copy lives in OCT's test fixtures and must be updated in the same PR.
- Pending sync today: `design/pending-mirror/2026-08-10-fishTank.md` (BE `fish_tank_enabled` flag, default off).

## Backend Integration (OCT)

`src/config/runtimeConfig.ts` fetches unhashed `public/config.json` before first render (`octBaseUrl`, `askTimeoutMs`, default 600000). Patchable post-deploy without a rebuild — GitHub Pages has no build-time env injection. `octBaseUrl` is origin-allowlisted (same-origin or `VITE_OCT_URL`); `mcpApiKey` is never read from config.json (warn + ignore) — Docker leaves it empty (nginx injects Authorization) and GitHub Pages uses `VITE_OCT_API_KEY` baked into the bundle. Falls back to `VITE_OCT_URL` / `VITE_OCT_API_KEY` / `VITE_ASK_TIMEOUT_MS`, then safe defaults. Docker injects backend URL + key via `docker-entrypoint.sh` (`OCT_BASE_URL`, `OCT_API_KEY`, `OCT_ASK_TIMEOUT_MS`) into nginx only.

Loaders in `src/content/loadLayout.ts` — every one falls back to `loadBaked()`:

| Function | Call |
|---|---|
| `loadBaked()` | Committed `layout.json` singleton |
| `loadLiveWithStatus(audience)` | `GET {octBaseUrl}/api/portfolio/public/layout?audience=&tank=1` (`getOctBaseUrl()` from runtime config; snapshot on any failure) |
| `loadLayoutForQuery(text)` | `GET /api/portfolio/public/layout-for-query` — fast REST, server-side audience inference |
| `composeLayoutLive(body)` | `POST /api/portfolio/public/compose` — fragment compose, no MCP auth |
| `loadJobLayout(jobId)` | `GET /api/portfolio/public/layout/{jobId}` — accepts bare layout or `{layout, …}` envelope |

- **Chat-driven re-render:** `ChatPanel` fires `loadLayoutForQuery` alongside (not blocking) each turn, then `store/applyLayout.ts::applyLayoutToCache` dual-writes into the Query cache (`demoLayoutQueryKey(shortId)` or `["layout","default"]`) and the demo session store — no invalidate/refetch. Agentic path Zod-validates `response.carry.layout`; a registered `meta.theme` is applied through the preferences store.
- **MCP:** `api/octClient.ts` uses `StreamableHTTPClientTransport`. `callTool` passes SDK `RequestOptions` (`timeout`, `resetTimeoutOnProgress: true`, `onprogress`) — **not** a bare `Promise.race`. Without `onprogress` the client sends no `progressToken`, the server skips keepalives, and long agent turns die at the 60s SDK default.
- **One-shot CLI agent:** when OCT's core LLM is `claude-cli`/`agy-cli`, `askOct` still calls `run_graph` once; the server short-circuits to a headless CLI spawn and returns `meta.cli`. `extractCliMeta` renders a `one-shot cli · claude|agy` pill. Layout carry is best-effort there — REST `loadLayoutForQuery` stays the fallback.
- **Ask panel (`components/chat/ChatPanel.tsx`):** fills whatever dock hosts it (tank: `.ft-ask-dock`; story: `.story-ask`), with title and close in one row and the composer pinned. Status reads "Ask ready / Ask unavailable" — scoped to the MCP tool list, so it can't contradict `AgentStatusPill`. Offline shows an honest no-send notice + "Browse projects instead" (tank: `view:chrome` flat; text: scrolls to `[data-fishtank-flat]`) and hides the footnote (`ask.footnote` in `design/visuals.yaml`; it must stay true of the backend in use). Composer auto-grows to 140px; scroll areas use `.chat-scroll` (thin themed bar, no OS arrows). `.ft-stage .ft-ask-dock` must out-specify `.ft-stage .glass` (60%) or the HUD bleeds through; `data-ask-open` on the stage hides `.ft-waterline` (and sonar + 3D tags ≤640px).
- **Agent status:** `api/agentStatus.ts` polls public `GET /api/portfolio/public/agent-status` (`{job_id, status, updated_at}` only — never applicant PII), rendered by `AgentStatusPill` at `refetchInterval: 8000`. Polling by design; no SSE.
- **nginx (`nginx.conf`, `nginx.ngrok.conf`):** serves the SPA under `/CatPortfolio/` and reverse-proxies `/api/` and `/mcp` to the private runtime-configured upstream so the browser stays same-origin. 600s read/send timeouts; Authorization forwarded on `/mcp`.

## Standalone Backend (`server/`, `deploy/gcp/`)

One Go binary: the built site, `/api/portfolio/public/{layout,layout/{id},agent-status}`, `/api/health` and `/mcp` (tool `run_graph`, stateless Streamable HTTP via the official Go SDK). Guides: `server/README.md`, `deploy/gcp/README.md`.

- **Declared data:** `server/config/default.json` (limits, CORS, headers, cache rules, model providers, intents, synonyms, wording), `ask.prompt.md`, `draft.schema.json`. The environment names that may override it are the table in `internal/config/config.go`.
- **Packages:** `inventory` (projects from `layout.json`, profile pieces and `server/content/catalog.json`), `ask` (pure: message → intent → draft → envelope), `llm` (only outbound caller; Gemini by Google identity or API key), `store` (published and visitor layouts as folders, schema-checked), `limit`, `httpapi` (wiring). Allowed imports are the table in `server/main_test.go`.
- **The model only drafts.** Its slugs are checked against the inventory, a failure or the daily limit falls back to an answer from the data, and a saved visitor view never holds model text.
- **Contract with the browser** (`server/contract/`): `layout.schema.json` is generated from `src/content/schema.ts` (`npm run gen:layout-schema`); `ask-message.txt` is what `ChatPanel` sends; `answer-*.json` are real answers (`go test ./internal/ask -update`). All are made from `page.json`, a fixed page, so editing the site's content never changes them. `scripts/__tests__/backend-contract.test.ts` reads all of them with the real browser parsers. After changing the schema, `instructions.ts` or `askDirective`, regenerate and run both suites.
- **Nothing calls home.** `npm run publish:layout` pushes tailored layouts from the home computer to a private bucket.
- Not served here: `layout-for-query` and `compose` (no caller in the app), `get_context_discovery` (answers never queue a job).

## Project Structure

```
CatPortfolio/
├── src/
│   ├── main.tsx                # Root: runtime config gate → ThemeProvider > QueryClient > Router
│   ├── router.tsx              # Route / + /ask→/ redirect + lazy /pipeline, demoSearchSchema (j / v / f)
│   ├── App.tsx                 # Shell: nav, Appearance popover (mode/accent/theme), demo chip, Outlet
│   ├── index.css               # Tailwind v4 CSS-first config + OKLCH tokens + shadcn bridge
│   ├── config/runtimeConfig.ts # public/config.json fetch (octBaseUrl, askTimeoutMs; mcpApiKey from env only)
│   ├── content/
│   │   ├── pipelineSchema.ts   # Strict page-content contract, not a layout block
│   │   ├── pipeline.json       # Generated from design/pipeline.yaml (never hand-edit)
│   │   ├── schema.ts           # Zod LayoutSchema — 19-block union + meta
│   │   ├── layout.json         # Compiled, committed, gated (never hand-edit)
│   │   ├── loadLayout.ts       # baked / live / for-query / compose / job loaders
│   │   └── profilePieces.ts    # runtime drop-in pieces (public/profile-pieces/) schema + loader + merge
│   ├── render/
│   │   ├── registry.ts         # type → component whitelist (`satisfies` completeness)
│   │   ├── LayoutRenderer.tsx  # Matrix bands when meta.dag; else stagger + span grid
│   │   ├── BlockErrorBoundary.tsx
│   │   └── LazyChunkBoundary.tsx  # retryable Suspense isolate for lazy charts in Composite
│   ├── blocks/                 # Whitelisted block components + barrel (index.ts)
│   │   ├── Hero Card ProjectGrid StatStrip StarStory KpiGrid Timeline Comparison
│   │   ├── Chart (+ charts/: toChartData, kinds registry, lazy RechartsBody) FlowAnim ArchDiagram MermaidDiagram (lazy) Prose CodeSnippet
│   │   ├── QuickActions Composite McpSandbox CostSimulator
│   │   ├── Scene2d + Scene2dCanvas + scene2dLayout.ts
│   │   ├── FishTank + FishTankCanvas + fishTankLayout.ts fishTankTokens.ts fishTankConfig.ts fishFromLayout.ts
│   │   └── primitives/         # Metric Quote Sparkline MarkdownText Divider Progress IconTile BadgeCloud
│   ├── object3D/               # 3D character avatars & forward kinematics rigs
│   │   └── Cat/                # Modular 2D/3D Cat Rig & Animation Engine
│   │       ├── math/           # LinearTransform.ts (affine, continuous arcsin look-at, FOV falloff, ±90° clamp) · SpringDamper.ts
│   │       ├── rig/            # RigBone.ts · CatRig.ts · types.ts (bone hierarchy, anatomical constraints)
│   │       ├── animations/     # AnimationLayer.ts · GazeTrackingLayer.ts · BlinkLayer.ts · PurrReactionLayer.ts · BreathingLayer.ts · CatAnimationEngine.ts
│   │       ├── mesh/           # CatMeshBuilder.ts · catGiantMesh.ts (giant mascot rig and behaviour)
│   │       ├── components/     # Cat3DView.tsx · CatDOMCompanion.tsx (floating companion, currently unmounted)
│   │       └── index.ts        # Module export barrel
│   ├── fish/                   # sceneFromLayout matchFish heroSpecies modelInfo renderScale labelLayout
│   │                           # fishBoids fishBehavior fishLocomotion cursorIntent audioMath sonarProjection bathymetry
│   │   ├── gen/                # Asset data + generators + worker (pure): props.json creatures/ cat/ generators/
│   │   ├── env/                # environments.json, schema, terrain, scatter, hud (pure)
│   │   ├── console/            # text aquarium, command words (pure)
│   │   ├── scene/              # three.js: world water schools hero tankCat shell scenery particles motes
│   │   ├── postprocessing/     # waterPass tankComposer
│   │   ├── shaders/            # noiseCommon underwaterPass
│   │   └── components/         # HoloReticle ArchHologram
│   ├── routes/                 # HomePage viewMode.ts PipelinePage (lazy; lazy PipelineMotion slot)
│   ├── pipeline/               # timeline.ts (pure stop math) · icons.ts · pictures.tsx (SVG) · PipelineMotion.tsx (lazy transport bar)
│   ├── visuals/                # kinds.tsx registry.ts resolve.ts metric.ts geometry.ts parts.tsx usePlay CountUp ProjectScene tour.tsx
│   ├── components/
│   │   ├── FishTankStage.tsx FishTankErrorBoundary.tsx
│   │   ├── story/              # StoryView StoryOpening ProjectStation DepthRail RimCat school.ts
│   │   ├── project/            # ProjectWords (few words per project, story + tank panel)
│   │   ├── ViewSwitch.tsx      # 3D tank / Story
│   │   ├── fish/               # FishTankChrome FishDossier SonarMiniMap DepthScrubber LandscapeGate SceneControls ConsoleScene ConsolePrompt EnvironmentPicker FishTags TankTutorial
│   │   ├── chat/               # ChatPanel ChatMessage
│   │   ├── ThemeProvider.tsx AgenticHeader.tsx SourceCitations.tsx AgentStatusPill.tsx
│   │   └── ui/                 # shadcn: button card chart (Recharts ChartContainer) · scroll-cards (ScrollCards deck)
│   ├── store/                  # index.ts + preferences (persisted) / layout / fishTank / chat slices, applyLayout.ts
│   ├── hooks/                  # useFishTank useTankHud useStill useDemoLayout usePageLayout useLayoutTheme usePhonePortrait
│   │                           # useThemeRegistry useThemeTokens useLayoutSessionHydrated
│   ├── api/                    # octClient harness instructions agentStatus
│   ├── themes/                 # cozy / neon / paper + Catppuccin; globbed by registry.ts (isLight from --bg)
│   ├── styles/                 # matrix.css (level bands, fold) · motion.css (generated tokens) · fish-tank.css · tank-hud.css · tank-console.css · fish-tags.css · pipeline.css
│   ├── lib/                    # utils.ts (cn) · demoSearch.ts
│   └── types/three.d.ts
├── design/                     # Generation source of truth (human/agent editable)
│   ├── pipeline.yaml           # Walkthrough source → pipeline.json
│   ├── visuals.yaml            # Motion tokens, story words, one scene per project → visuals.json + motion.css
│   ├── layout.yaml             # Matrix + fish tank source → layout.json
│   ├── design.md               # Design contract: tokens, voice, audience, block + matrix rules
│   ├── fragments.json          # Cached OCT fragment catalog (gen:fragments; includes themes: ids)
│   ├── sources.yaml            # External context sources (Zod-checked in tests)
│   ├── mirror-manifest.json    # Canonical mirror guard data
│   ├── pending-mirror/         # Block types awaiting OCT-side Pydantic sync
│   ├── fish/                   # tank3d extraction notes (README, body/css/js)
│   ├── prototypes/             # Layout drafts + HTML prototypes
│   └── sampleDesign/
├── server/                     # Standalone Go backend + Dockerfile for the one-image deploy
├── deploy/gcp/                 # deploy.sh (Cloud Run), settings.sh, check.sh, cloudbuild.yaml, guide
├── docs/ci-safety.md            # Session-applied CI safety job + local gitleaks/scanner commands
├── scripts/                    # compile-layout · compile-pipeline · compile-visuals · check-public-safety · gen-layout · gen-fragments · gen-themes · asset-sheet/ (dev page: look at one generated shape)
├── .claude/skills/             # react-app-guide · react_generator · agy-tdd-pipeline
├── .github/workflows/          # ci.yml · deploy.yml · portfolio-gen.yml · pullfrog*.yml
├── .github/pullfrog/           # Local Pullfrog agent config + plan/build/review instructions
├── cloudflare-worker/        # Edge reverse proxy for GitHub Pages (hides OCT_API_KEY)
│   ├── src/index.ts            # CORS, env-only upstream, safe errors, SSE pass-through, auth injection
│   ├── __tests__/worker.test.ts # Node Vitest with stubbed fetch (no live upstream or Worker runtime)
│   ├── wrangler.jsonc          # Cloudflare Worker config, no upstream/account values
│   └── README.md               # Setup and deployment instructions
├── Dockerfile docker-compose.yml docker-entrypoint.sh nginx.conf nginx.ngrok.conf
├── RELEASE.md                  # meow-<semver> release guide (Pages deploy on publish)
└── vite.config.ts              # base /CatPortfolio/, @ alias, dev port, three manualChunk
```

## Essential Commands

```bash
npm run dev              # Vite dev server (configured in vite.config.ts)
npm run build            # tsc -b + production build
npm run preview          # Preview the build (port from vite.config.ts)
npm run test             # Vitest (content, registry, fish, store, scripts)
npm run lint             # oxlint
npm run compile:layout   # design/layout.yaml → Zod validate → src/content/layout.json
npm run compile:visuals  # design/visuals.yaml → visuals.json + motion.css
npm run check:layout     # Fail if layout.json, pipeline.json, visuals.json or motion.css is stale (CI)
npm run compile:pipeline # design/pipeline.yaml → strict Zod validation → pipeline.json
npm run check:pipeline   # Fail if the page-content snapshot is stale
node scripts/check-public-safety.mjs # Scan tracked text + dist, no matched values printed
npm run gen:layout [-- --audience=recruiter|hiring-manager|peer|default]
                         # Seed layout.yaml from local OCT, then compile. Never in CI
npm run gen:fragments    # Refresh design/fragments.json from OCT (manual only)
npm run gen:themes       # Pull theme JSON from OCT design-context theme_defs (manual only)
npm run check:themes     # Diff on-disk src/themes vs live OCT (needs OCT_URL; not CI)
npm run test:e2e         # Playwright (starts Vite unless E2E_ORIGIN is set)
npm run server:dev       # Standalone Go backend, API only, on its default port
npm run server:test      # Its tests
npm run gen:layout-schema # src/content/schema.ts → server/contract/layout.schema.json
npm run publish:layout   # Push tailored layouts to the cloud bucket (deploy/gcp/README.md)
npm run worker:dev       # Test Cloudflare Worker locally (Wrangler default port)
npm run worker:deploy    # Deploy Cloudflare Worker to edge
```

**Docker:** `docker compose up --build` → `/CatPortfolio/` on the configured local server. After editing `design/layout.yaml`, run `compile:layout` **and rebuild the image** — the bind mount will not update an nginx root baked at build time.

## Tech Stack

| Layer | Tool |
|-------|------|
| Framework | React 19 |
| Build | Vite 8 (`base: /CatPortfolio/`) |
| Language | TypeScript 6 (strict, verbatimModuleSyntax) |
| Routing | TanStack Router (code-based) |
| Server state | TanStack Query v5 |
| Client state | Zustand (persisted prefs + transient slices) |
| Validation | Zod v3 — fail loud on layout |
| 3D | three.js (lazy `three` chunk, fish tank only) |
| MCP client | `@modelcontextprotocol/sdk` |
| Styling | Tailwind v4 CSS-first + shadcn/ui + radix-ui + OKLCH tokens |
| Animation | motion (`motion/react`), respects reduced motion |
| Markdown | react-markdown + remark-gfm |
| Diagrams | mermaid (lazy chunk) |
| Icons / fonts | lucide-react · `@fontsource-variable/geist` |
| Tests | Vitest |
| Linter | oxlint |
| Layout pipeline | `yaml` + tsx scripts · `zod-to-json-schema` (schema for `server/`) |
| Cloud backend | Go 1.27 (`server/`): `modelcontextprotocol/go-sdk`, `google/jsonschema-go`, `x/oauth2`; Cloud Run |
| Deploy | GitHub Pages via Actions (SPA 404 fallback) |

## Generation Pipeline (headless agent)

Two modes, one contract — both end in a PR, never a push to `main`:

- **Local:** `claude plugin marketplace add C:\OpenCat\Secret\OpenCat-Mcp-Full`, then `claude plugin install portfolio-gen@opencat-oct`, then `/portfolio-gen "<brief>"`. The agent edits `design/layout.yaml` (and may add block types via the checklist above), runs the full gate, branches, opens a PR with `gh`. With OCT running it pulls live context (`get_design_context`, `get_projects`, `get_star_stories`); otherwise it uses committed `design/` files.
- **Pipeline:** `gh workflow run portfolio-gen.yml -f brief="..." -f audience=recruiter`. Uses `anthropics/claude-code-action@v1` with the plugin sparse-checked-out from OpenCat-Mcp-Full. Needs repo secrets `ANTHROPIC_API_KEY` and `OCT_REPO_TOKEN`.
- `ci.yml` must pass on the PR (layout sync, lint, tests, build, mirror-drift). Branch protection on `main` recommended.
- **Pullfrog agent CI** (local, no pullfrog.com dashboard): reusable `pullfrog.yml` plus `pullfrog-review.yml` / `pullfrog-triggers.yml` / `pullfrog-issues.yml` / `pullfrog-address-reviews.yml` / `pullfrog-ci-fix.yml`. Config and instruction manuals live in `.github/pullfrog/`. Setup: `.github/pullfrog/ENV_SETUP.md`. Never let Pullfrog edit `deploy.yml` or push `main`.

**External context sources:** declared in `design/sources.yaml` (Zod-validated in tests), resolved via OCT `fetch_external_context` / `get_project_context`. With OCT offline, CI falls back to `gh api` for GitHub repos, `WebFetch` for URLs/GDocs, and skips notion/search. Never block generation on an unreachable source — note skipped sources in the PR body.

## Content Streams (do not mix)

- **D3 Security job work** (current employer; DevOps — runtime profile piece `public/profile-pieces/d3-security.json`, sourced only from `../myProfile/d3_projects/D3_DevOps_contribution.md` Shipped items)
- **WelTel job work** (employer; AI / DevOps / Mobile / Platform tracks — the default tank school, sourced from employer contribution reports)
- **OpenCat Tunnel** (personal OSS backend/MCP platform)
- **CatPortfolio** (this SPA)

## Deployment Notes

- One-time: GitHub → Settings → Pages → Source = **GitHub Actions**.
- The Action only builds; layout generation stays behind the commit gate, never in CI.
- **Deploy trigger:** A published GitHub Release (`release: [published]`) deploys Pages. Tag pushes deploy only when the tag matches `v*`. Portfolio cuts use `meow-<semver>` (package `version` is the semver half; first tag `meow-1.0.1`). A `meow-*` tag does not match `v*`, so publish the Release — that is the deploy, and it does not double-fire with the tag push. Manual `workflow_dispatch` remains. Pushes to `main` do not deploy. The `github-pages` environment allow list must include branch `main` and tag patterns `meow-*` and `v*`, or the deploy job is rejected before it starts. Steps: [`RELEASE.md`](./RELEASE.md).
- Deep links work via `cp dist/index.html dist/404.html` in the workflow. Static routes (`/pipeline`, `/ask`) also get a real `dist/<route>/index.html` from `postbuild` (`scripts/static-routes.mjs`), so Pages answers 200 instead of the 404 fallback; add new static paths to `STATIC_ROUTES` (a test checks it against `src/router.tsx`).
- The Cloudflare Worker is a separate deploy (`npm run worker:deploy`), only when `cloudflare-worker/` changes.

@.fleet-rules.md

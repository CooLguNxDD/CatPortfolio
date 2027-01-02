# Fish tank — modular architecture

Ported from Open Design **CatPortfolio Fish Tank** (`tank3d.html` + `schema.md` + `fish.json`).

## Ownership (react-app-guide)

| Concern | Where |
|---|---|
| Specimens + scene props | Layout `fishTank` block / `fishFromLayout` adapter · `fish/sceneFromLayout` |
| Filter / lit math | Pure `fish/matchFish` |
| Domain → animal | `fish/heroSpecies` (`ai→manta`, `devops→white_shark`, `mobile→clownfish`, `platform→green_turtle`) |
| Shapes, skins and the cat, as data | `fish/gen/props.json` · `fish/gen/creatures/species.json` · `fish/gen/cat/cat.json` |
| Data → meshes | `fish/gen/generators`, `fish/gen/creatures`, `fish/gen/cat` through `fish/gen/jobs` (worker pool, inline fallback) |
| Environments | `fish/env/environments.json` (water, light, seabed, plants, schools for day and night) |
| Drawing | `fish/scene/world` (environment), `scene/hero` (project animals), `scene/tankCat` (cat), `postprocessing/tankComposer` |
| Colours of the controls | `fish/env/hud` (environment + phase → `--hud-*`, contrast guaranteed) through `hooks/useTankHud` |
| Console | `fish/console` (text aquarium, command words) · `components/fish/{SceneControls,ConsoleScene,ConsolePrompt}` · `styles/tank-console.css` |
| Project tags | `fish/labelLayout` (who may say how much) · `components/fish/FishTags` · `styles/fish-tags.css` |
| Slow machines | `fish/renderScale` (steps the picture down, never up) |
| Transient UI (scene, chrome, query, bake) | Zustand `store/fishTankSlice` (non-persisted) |
| Shareable focus / text view | URL `?f=` / `?v=` via TanStack Router |
| Server / bake layout | TanStack Query (`useDemoLayout`) |
| Controller | `hooks/useFishTank` |
| Views | `components/FishTankStage` + `components/fish/*` |
| WebGL only | `blocks/FishTankCanvas` (lazy; never imported by chrome) |
| GenUI registry block | `blocks/FishTank` → `render/registry` `fishTank` |

## Changing how it looks

Nothing is downloaded and there is no asset build step: edit JSON, reload.

- **New environment:** add a row to `environments.json`. The picker, the schema test and the saved preference pick it up. Its `hud` row gives the controls their accent and the console its text pictures (plants, fish facing right, floor pattern; every plant row equally wide). A layout can open one by default with `fishTank.tankTheme: <id>`; the visitor's own pick wins.
- **New plant, rock or coral:** add a row to `props.json` (generator, seed, variants, params per `gen/schemas.ts`), then name it in an environment's `scatter`.
- **New night light:** give a `scatter` row a `lamp` (how many copies shine per tier, colours, reach, height). The shaders read at most 8 per environment. Brightness by day and night is `lamps` in the two moods; the drifting glowing balls are `motes` (count, size, colours) and the mood's `motes`.
- **New animal:** add a row to `species.json` (body plan `fish`, `ray`, `turtle` or `jelly`), then name it in `schools`.
- **New console command:** add its word and choices to `console/commands.ts` and its handler to `RUN` in `SceneControls.tsx`.
- **More or fewer facets:** animals and the cat are low poly. Change `facets` in `species.json` or per part in `cat.json`.
- **Look at one shape:** `npm run dev`, then open `scripts/asset-sheet/index.html` on the dev server.
- **Check:** `npx vitest run src/fish` builds every shape and environment and checks it.

`prop.count`, `cells` and species `facets` pairs are `[light, detailed]`: light is drawn by the hundred, detailed only close to the camera.

## Default WelTel school

Authored in `design/layout.yaml` as `fish-tank-1` from employer contribution reports:

| slug | domain |
|---|---|
| `weltel-ai` | AI |
| `weltel-devops` | DevOps |
| `weltel-mobile` | Mobile |
| `weltel-platform` | Platform |

Compile: `npm run compile:layout`.

## URLs

- Tank (default when WebGL + fish): `/CatPortfolio/`
- Text matrix: `?v=text`
- Focus specimen: `?f=weltel-ai`
- Flat chrome: use header **Flat** (store `chrome`, not URL)

## Open Design prototype

- Project: `catportfolio-fishtank`
- Entry: `tank3d.html` (full interaction contract)
- Mirror extract: `design/fish/tank3d-extract.{js,css}` (reference only)

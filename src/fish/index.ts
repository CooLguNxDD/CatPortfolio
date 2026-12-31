/**
 * Fish tank models — pure helpers (no React / three).
 * Views import from components/; the canvas imports scene/.
 */

export {
  sceneFromLayout,
  findFishBySlug,
  fishIndexOf,
  type FishSceneConfig,
} from "./sceneFromLayout"
export {
  matchesFish,
  filterFish,
  fishLitFactor,
  domainsInSchool,
  normalizeQuery,
  type FishFilter,
} from "./matchFish"

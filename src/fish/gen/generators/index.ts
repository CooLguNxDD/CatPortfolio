/** Generator registry: id → builder. A new generator is one row here and one in PROP_SCHEMAS. */
import type { MeshData } from "../mesh"
import type { GeneratorId, Params, PropSpec } from "../schemas"
import { blades, fan, kelp, rosette, shell, stem, tentacles } from "./plants"
import { clam, lantern } from "./lamps"
import { arch, brain, branch, chimney, column, plate, rock, star, tubes, type Tier } from "./solids"

export type { Tier }

const GENERATORS: { [K in GeneratorId]: (params: Params<K>, seed: number, tier: Tier) => MeshData } = {
  rock,
  branch,
  plate,
  brain,
  tubes,
  column,
  arch,
  chimney,
  lantern,
  clam,
  star,
  blades,
  kelp,
  rosette,
  stem,
  fan,
  tentacles,
  shell,
}

export const GENERATOR_IDS = Object.keys(GENERATORS) as GeneratorId[]

/** Prime step between variant seeds, so neighbours in a spec list never share one. */
const VARIANT_STEP = 104729

/** Every variant of one prop. */
export function buildProp(spec: PropSpec, tier: Tier): MeshData[] {
  const build = GENERATORS[spec.generator] as (params: unknown, seed: number, tier: Tier) => MeshData
  return Array.from({ length: spec.variants }, (_, v) => build(spec.params, spec.seed + v * VARIANT_STEP, tier))
}

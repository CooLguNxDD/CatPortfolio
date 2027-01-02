/** Every heavy build the tank asks for. Runs in a worker, or inline where there is none. */
import { buildCat, type CatMeshes } from "./cat/build"
import type { CreatureMesh } from "./creatures/bodies"
import { buildCreature } from "./creatures/bodies"
import { paintSkin, type SkinData } from "./creatures/skin"
import SPECIES from "./creatures/species.json"
import { buildProp, type Tier } from "./generators"
import { meshBuffers, type MeshData } from "./mesh"
import PROPS from "./props.json"
import type { CreatureSpec, PropSpec } from "./schemas"
import { causticTexture, grainTexture, type TextureData } from "./textures"

export const SPECIES_SPECS = SPECIES as unknown as Readonly<Record<string, CreatureSpec>>
export const PROP_SPECS = PROPS as unknown as Readonly<Record<string, PropSpec>>

export interface JobTypes {
  prop: { args: { id: string; tier: Tier }; result: MeshData[] }
  creature: { args: { id: string; tier: Tier; skin: [number, number] }; result: { mesh: CreatureMesh; skin: SkinData } }
  cat: { args: Record<string, never>; result: CatMeshes }
  textures: { args: { caustic: number }; result: { caustic: TextureData; grain: TextureData } }
}
export type JobKind = keyof JobTypes
export type JobArgs<K extends JobKind> = JobTypes[K]["args"]
export type JobResult<K extends JobKind> = JobTypes[K]["result"]

/** What a visitor waits for is built first: light, the cat and the projects' animals, then the seabed. */
export const JOB_RANK: Record<JobKind, number> = { textures: 0, cat: 1, creature: 1, prop: 2 }

const JOBS: { [K in JobKind]: { run: (a: JobArgs<K>) => JobResult<K>; buffers: (r: JobResult<K>) => ArrayBuffer[] } } = {
  prop: {
    run: ({ id, tier }) => buildProp(PROP_SPECS[id]!, tier),
    buffers: (r) => r.flatMap(meshBuffers),
  },
  creature: {
    run: ({ id, tier, skin }) => {
      const spec = SPECIES_SPECS[id]!
      return { mesh: buildCreature(spec, tier), skin: paintSkin(id, spec, skin[0], skin[1]) }
    },
    buffers: (r) => [...meshBuffers(r.mesh.body), ...meshBuffers(r.mesh.fins), r.skin.rgba.buffer as ArrayBuffer],
  },
  cat: {
    run: () => buildCat(),
    buffers: (r) => Object.values(r).flatMap(meshBuffers),
  },
  textures: {
    run: ({ caustic }) => ({ caustic: causticTexture(caustic, 7), grain: grainTexture(256, 3) }),
    buffers: (r) => [r.caustic, r.grain].map((t) => t.data.buffer as ArrayBuffer),
  },
}

export function runJob<K extends JobKind>(kind: K, args: JobArgs<K>): { result: JobResult<K>; buffers: ArrayBuffer[] } {
  const job = JOBS[kind]
  const result = job.run(args)
  return { result, buffers: job.buffers(result) }
}

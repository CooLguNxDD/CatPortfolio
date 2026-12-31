/** Who the animal behind a project is. No `three` here: DOM views import it. */
import SPECIES from "./gen/creatures/species.json"
import { heroSpecies } from "./heroSpecies"

export interface ModelInfo {
  modelId: string
  displayName: string
  latin: string
  family: string
}

/** Facts about the animal that stands for a portfolio domain. */
export function getModelInfo(domain: string): ModelInfo {
  const modelId = heroSpecies(domain)
  const { name, latin, family } = SPECIES[modelId as keyof typeof SPECIES]
  return { modelId, displayName: name, latin, family }
}

/** Which generated animal stands for which portfolio domain. No `three` here. */
import type { DomainIdType } from "@/content/schema"

export const HERO_SPECIES: Readonly<Record<DomainIdType, string>> = {
  ai: "manta",
  devops: "white_shark",
  mobile: "clownfish",
  platform: "green_turtle",
}

const FALLBACK = "clownfish"

export function heroSpecies(domain: string): string {
  return Object.hasOwn(HERO_SPECIES, domain) ? HERO_SPECIES[domain as DomainIdType] : FALLBACK
}

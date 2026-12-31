/** Scene kind → drawing. `satisfies` proves every kind in the schema has one. */

import type { ComponentType } from "react"
import type { SceneKind } from "@/content/visualsSchema"
import {
  AutoscaleScene, ChatScene, CutScene, FunnelScene, GateScene, HubScene, MigrateScene, SwitchboardScene,
  type KindProps,
} from "./kinds"

export const SCENES = {
  hub: HubScene,
  cut: CutScene,
  chat: ChatScene,
  switchboard: SwitchboardScene,
  migrate: MigrateScene,
  autoscale: AutoscaleScene,
  funnel: FunnelScene,
  gate: GateScene,
} satisfies { [K in SceneKind]: ComponentType<KindProps<K>> }

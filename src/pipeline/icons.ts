/** Icon per stop id of design/pipeline.yaml. A stop without a row gets the server icon. */

import {
  AppWindow, Cat, ClipboardCheck, Cloud, Cpu, FileCheck2, FileDown, FileUser, Fish, Gauge, Globe,
  HeartPulse, Link2, Mail, Router, ScanSearch, Server, ShieldCheck, type LucideIcon,
} from "lucide-react"

const ICONS: Record<string, LucideIcon> = {
  ingest: FileDown,
  signals: ScanSearch,
  liveness: HeartPulse,
  fit: Gauge,
  bake: Fish,
  links: Link2,
  resume: FileUser,
  "resume-pdf": FileCheck2,
  cover: Mail,
  track: ClipboardCheck,
  browser: AppWindow,
  "github-pages": Globe,
  "cloudflare-worker": ShieldCheck,
  "home-router": Router,
  "cloud-run": Cloud,
  "agent-server": Cat,
  model: Cpu,
}

export function stopIcon(id: string): LucideIcon {
  return Object.hasOwn(ICONS, id) ? ICONS[id] : Server
}

/** The two ways to see the same projects: 3D tank or story. */

import { BookOpen, Fish } from "lucide-react"

const VIEWS = [
  { id: "tank", label: "3D tank", Icon: Fish },
  { id: "text", label: "Story", Icon: BookOpen },
] as const

export type ViewId = (typeof VIEWS)[number]["id"]

export function ViewSwitch({ current, onChange }: { current: ViewId; onChange: (view: ViewId) => void }) {
  return (
    <div className="view-switch" role="group" aria-label="View">
      {VIEWS.map(({ id, label, Icon }) => (
        <button key={id} type="button" aria-pressed={id === current} onClick={() => id !== current && onChange(id)}>
          <Icon aria-hidden="true" />
          {label}
        </button>
      ))}
    </div>
  )
}

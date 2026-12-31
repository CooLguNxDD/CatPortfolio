/** The console's command line: ghost completion with Tab, arrow keys for earlier lines. */
import { useRef, useState } from "react"
import { complete } from "@/fish/console/commands"

export function ConsolePrompt({ example, onRun }: { /** Shown while the line is empty; Tab takes it. */ example: string; onRun: (line: string) => void }) {
  const [line, setLine] = useState("")
  const past = useRef<string[]>([])
  const at = useRef(0)
  const rest = line ? complete(line) : example

  const recall = (step: number) => {
    at.current = Math.max(0, Math.min(past.current.length, at.current + step))
    setLine(past.current[at.current] ?? "")
  }
  const keys: Record<string, () => boolean> = {
    Enter: () => {
      if (!line.trim()) return true
      past.current.push(line)
      at.current = past.current.length
      onRun(line)
      setLine("")
      return true
    },
    // Tab only completes; with nothing to complete it moves on as usual.
    Tab: () => {
      if (!rest) return false
      setLine(line + rest)
      return true
    },
    ArrowUp: () => (recall(-1), true),
    ArrowDown: () => (recall(1), true),
  }

  return (
    <div className="ft-prompt">
      <span className="ft-prompt-sign" aria-hidden="true">❯</span>
      <div className="ft-prompt-line">
        <span className="ft-prompt-ghost" aria-hidden="true"><i>{line}</i>{rest}</span>
        <input
          type="text"
          value={line}
          spellCheck={false}
          autoComplete="off"
          autoCapitalize="off"
          aria-label="Type a command, for example env kelp"
          onChange={(e) => setLine(e.target.value)}
          onKeyDown={(e) => {
            if (!e.shiftKey && Object.hasOwn(keys, e.key) && keys[e.key]!()) e.preventDefault()
          }}
        />
      </div>
    </div>
  )
}

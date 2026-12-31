import type { PropsOf } from "@/render/registry";
import { fishBus } from "@/fish/fishBus";
import { useChatStore } from "@/store/chatSlice";

/** Ready-made questions: seeds the chat with a prompt and opens it. */
export function QuickActions(props: PropsOf<"quickActions">) {
  const setPendingPrompt = useChatStore((s) => s.setPendingPrompt);
  const actions = props.actions ?? [];

  return (
    <section className="rounded-[var(--radius-lg)] bg-(--card) p-[var(--pad-card)]">
      <p className="mb-3">{props.prompt || "Ask about the work"}</p>
      <div className="flex flex-wrap gap-2">
        {actions.map((a) => (
          <button
            key={a.label}
            type="button"
            onClick={() => {
              setPendingPrompt(a.prompt);
              fishBus.emit("ask:open", { prompt: a.prompt });
            }}
            className="rounded-full border border-(--border) bg-(--bg-elevated) min-h-11 px-4 py-1.5 text-(--fg) transition hover:border-(--amber) hover:text-(--amber) focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--amber)"
          >
            {a.icon ? <span className="mr-1.5 opacity-80">{a.icon}</span> : null}
            {a.label}
          </button>
        ))}
      </div>
    </section>
  );
}

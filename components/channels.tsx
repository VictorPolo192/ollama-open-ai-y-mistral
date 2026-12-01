"use client"

import { useState } from "react"
import { Chat } from "@/components/chat"
import { Debate } from "@/components/debate"
import { AIS } from "@/lib/chat"
import { cn } from "@/lib/utils"

type Channel = "ollama" | "openai" | "debate"

const CHANNELS: { id: Channel; title: string; subtitle: string }[] = [
  { id: "ollama", title: AIS.ollama.name, subtitle: AIS.ollama.label },
  { id: "openai", title: AIS.openai.name, subtitle: AIS.openai.label },
  { id: "debate", title: "Debate", subtitle: "OpenAI · Mistral · DeepSeek" },
]

/** Pestañas: chat individual con cada IA y el canal de debate conjunto. */
export function Channels() {
  const [active, setActive] = useState<Channel>("ollama")

  return (
    <>
      <nav className="mb-5 flex gap-3" role="tablist">
        {CHANNELS.map((c) => (
          <button
            key={c.id}
            type="button"
            role="tab"
            aria-selected={active === c.id}
            onClick={() => setActive(c.id)}
            className={cn(
              "flex flex-1 flex-col items-center rounded-2xl px-3 py-2 text-sm transition-all",
              active === c.id ? "neu-inset text-foreground" : "neu-raised-sm text-muted-foreground hover:text-foreground"
            )}
          >
            <span className="font-semibold">{c.title}</span>
            <span className="text-xs text-muted-foreground">{c.subtitle}</span>
          </button>
        ))}
      </nav>

      {/* Todos los canales se mantienen montados para no perder la conversación al cambiar de pestaña. */}
      {CHANNELS.map((c) => (
        <div key={c.id} role="tabpanel" hidden={active !== c.id} className="flex min-h-0 flex-1 flex-col">
          {c.id === "debate" ? <Debate /> : <Chat provider={c.id} />}
        </div>
      ))}
    </>
  )
}

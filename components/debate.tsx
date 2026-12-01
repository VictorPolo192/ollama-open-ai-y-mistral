"use client"

import { useEffect, useRef, useState } from "react"
import { ChatInput } from "@/components/chat-input"
import { streamAI } from "@/lib/client-stream"
import {
  AIS,
  DEBATE_ORDER,
  MODERATOR,
  TURNS_PER_SPEAKER,
  type AIRequest,
  type DebateEntry,
  type Speaker,
} from "@/lib/debate"
import { cn } from "@/lib/utils"

/** `turn`: 1..5 para los debatientes; "open" / "close" para la moderadora. */
type ShownEntry = DebateEntry & { turn: number | "open" | "close" }

function entryLabel(e: ShownEntry): string {
  if (e.turn === "open") return "Apertura"
  if (e.turn === "close") return "Veredicto"
  return e.turn === TURNS_PER_SPEAKER ? "Conclusión" : `${e.turn}/${TURNS_PER_SPEAKER}`
}

export function Debate() {
  const [topic, setTopic] = useState<string | null>(null)
  const [entries, setEntries] = useState<ShownEntry[]>([])
  const [running, setRunning] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const bottomRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" })
  }, [entries])

  useEffect(() => () => abortRef.current?.abort(), [])

  async function startDebate(newTopic: string) {
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller

    setTopic(newTopic)
    setEntries([])
    setError(null)
    setRunning(true)

    const transcript: ShownEntry[] = []
    const plain = () => transcript.map(({ speaker, content }) => ({ speaker, content }))

    async function speak(speaker: Speaker, turn: ShownEntry["turn"], request: AIRequest) {
      const index = transcript.length
      setEntries([...transcript, { speaker, turn, content: "" }])
      const content = await streamAI(speaker, request, controller.signal, (text) =>
        setEntries((prev) => prev.map((e, i) => (i === index ? { ...e, content: text } : e)))
      )
      transcript.push({ speaker, turn, content })
      setEntries([...transcript])
    }

    try {
      await speak(MODERATOR, "open", { kind: "moderate", topic: newTopic, transcript: plain(), phase: "open" })
      for (let turn = 1; turn <= TURNS_PER_SPEAKER; turn++) {
        for (const speaker of DEBATE_ORDER) {
          await speak(speaker, turn, { kind: "debate", topic: newTopic, transcript: plain(), turn })
        }
      }
      await speak(MODERATOR, "close", { kind: "moderate", topic: newTopic, transcript: plain(), phase: "close" })
    } catch (err) {
      if (!controller.signal.aborted) {
        setError(err instanceof Error ? err.message : "Error desconocido")
      }
      setEntries([...transcript])
    } finally {
      if (abortRef.current === controller) setRunning(false)
    }
  }

  function stop() {
    abortRef.current?.abort()
    setRunning(false)
  }

  const [left, right] = DEBATE_ORDER

  return (
    <>
      <header className="grid grid-cols-3 items-center gap-4 pb-4">
        <div className="flex flex-col">
          <span className="font-semibold text-foreground">{AIS[left].name}</span>
          <span className="text-xs text-muted-foreground">{AIS[left].label}</span>
        </div>
        <div className="flex flex-col items-center text-center">
          <span className="font-semibold text-foreground">{AIS[MODERATOR].name}</span>
          <span className="text-xs text-muted-foreground">Moderadora · {AIS[MODERATOR].label}</span>
        </div>
        <div className="flex flex-col items-end text-right">
          <span className="font-semibold text-foreground">{AIS[right].name}</span>
          <span className="text-xs text-muted-foreground">{AIS[right].label}</span>
        </div>
      </header>

      <div className="-mx-2 flex flex-1 flex-col gap-4 overflow-y-auto px-2 py-2">
        {!topic && (
          <p className="m-auto max-w-xs text-center text-sm text-muted-foreground">
            Plantea una pregunta u opinión: {AIS[MODERATOR].name} moderará, y {AIS[left].name} y {AIS[right].name} la
            debatirán en {TURNS_PER_SPEAKER} intervenciones cada una.
          </p>
        )}

        {topic && (
          <div className="neu-inset self-center rounded-2xl px-5 py-3 text-center text-sm text-foreground">
            <span className="block text-xs text-muted-foreground">Tema</span>
            {topic}
          </div>
        )}

        {entries.map((e, i) => (
          <div
            key={i}
            className={cn(
              "neu-raised-sm flex flex-col gap-1 rounded-2xl px-5 py-3 text-sm text-foreground",
              e.speaker === MODERATOR
                ? "max-w-[90%] self-center text-center"
                : e.speaker === left
                  ? "max-w-[85%] self-start rounded-tl-sm"
                  : "max-w-[85%] self-end rounded-tr-sm"
            )}
          >
            <span className="text-xs font-medium text-muted-foreground">
              {AIS[e.speaker].name} · {entryLabel(e)}
            </span>
            <span className="whitespace-pre-wrap">
              {e.content || <span className="animate-pulse text-muted-foreground">Pensando…</span>}
            </span>
          </div>
        ))}

        {error && <p className="self-center text-center text-sm text-destructive">{error}</p>}
        <div ref={bottomRef} />
      </div>

      <div className="flex flex-col gap-3 pt-4">
        {running && (
          <button
            type="button"
            onClick={stop}
            className="neu-raised-sm self-center rounded-full px-5 py-2 text-xs text-muted-foreground hover:text-foreground"
          >
            Detener debate
          </button>
        )}
        <ChatInput
          onSend={startDebate}
          disabled={running}
          placeholder="Plantea una pregunta u opinión para debatir…"
        />
      </div>
    </>
  )
}

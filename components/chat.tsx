"use client"

import { useEffect, useRef, useState } from "react"
import { AiAvatar, type AvatarState } from "@/components/ai-avatar"
import { ChatInput } from "@/components/chat-input"
import { AIS, type ChatMessage, type Provider } from "@/lib/chat"
import { streamAI } from "@/lib/client-stream"
import { cn } from "@/lib/utils"

/** Chat individual, uno a uno, con una sola IA. */
export function Chat({ provider }: { provider: Provider }) {
  const ai = AIS[provider]
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [running, setRunning] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const last = messages[messages.length - 1]
  const status: AvatarState = running
    ? last?.role === "assistant" && last.content
      ? "speaking"
      : "thinking"
    : error
      ? "error"
      : last?.role === "assistant"
        ? "done"
        : "idle"
  const bottomRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" })
  }, [messages])

  useEffect(() => () => abortRef.current?.abort(), [])

  async function send(text: string) {
    const controller = new AbortController()
    abortRef.current = controller

    const history: ChatMessage[] = [
      ...messages,
      { role: "user", content: text },
    ]
    setMessages([...history, { role: "assistant", content: "" }])
    setError(null)
    setRunning(true)

    try {
      const reply = await streamAI(
        provider,
        { messages: history },
        controller.signal,
        (partial) =>
          setMessages([...history, { role: "assistant", content: partial }])
      )
      setMessages([...history, { role: "assistant", content: reply }])
    } catch (err) {
      if (!controller.signal.aborted)
        setError(err instanceof Error ? err.message : "Error desconocido")
      // Quita la burbuja vacía si no llegó a responder nada.
      setMessages((prev) =>
        prev.filter((m, i) => i < history.length || m.content.trim())
      )
    } finally {
      if (abortRef.current === controller) setRunning(false)
    }
  }

  function stop() {
    abortRef.current?.abort()
    setRunning(false)
  }

  function clear() {
    abortRef.current?.abort()
    setMessages([])
    setError(null)
    setRunning(false)
  }

  return (
    <>
      <header className="flex items-center justify-between gap-4 pb-4">
        <div className="flex items-center gap-3">
          <AiAvatar provider={provider} state={status} size={52} />
          <div className="flex flex-col">
            <span className="font-semibold text-foreground">{ai.name}</span>
            <span className="text-xs text-muted-foreground">{ai.label}</span>
          </div>
        </div>
        {messages.length > 0 && (
          <button
            type="button"
            onClick={clear}
            className="neu-raised-sm rounded-full px-4 py-2 text-xs text-muted-foreground hover:text-foreground"
          >
            Nueva conversación
          </button>
        )}
      </header>

      <div className="-mx-2 flex flex-1 flex-col gap-4 overflow-y-auto px-2 py-2">
        {messages.length === 0 && (
          <p className="m-auto max-w-xs text-center text-sm text-muted-foreground">
            Habla directamente con {ai.name} ({ai.label}).
          </p>
        )}

        {messages.map((m, i) => (
          <div
            key={i}
            className={cn(
              "flex max-w-[92%] items-end gap-2",
              m.role === "user" ? "self-end" : "self-start"
            )}
          >
            {m.role === "assistant" && (
              <AiAvatar
                provider={provider}
                state={i === messages.length - 1 ? status : "idle"}
              />
            )}
            <div
              className={cn(
                "flex min-w-0 flex-col gap-1 rounded-2xl px-5 py-3 text-sm text-foreground",
                m.role === "user"
                  ? "neu-inset rounded-tr-sm"
                  : "neu-raised-sm rounded-bl-sm"
              )}
            >
              {m.role === "assistant" && (
                <span className="text-xs font-medium text-muted-foreground">
                  {ai.name}
                </span>
              )}
              <span className="whitespace-pre-wrap">
                {m.content || (
                  <span className="animate-pulse text-muted-foreground">
                    Pensando…
                  </span>
                )}
              </span>
            </div>
          </div>
        ))}

        {error && (
          <p className="self-center text-center text-sm text-destructive">
            {error}
          </p>
        )}
        <div ref={bottomRef} />
      </div>

      <div className="flex flex-col gap-3 pt-4">
        {running && (
          <button
            type="button"
            onClick={stop}
            className="neu-raised-sm self-center rounded-full px-5 py-2 text-xs text-muted-foreground hover:text-foreground"
          >
            Detener respuesta
          </button>
        )}
        <ChatInput
          onSend={send}
          disabled={running}
          placeholder={`Escribe a ${ai.name}…`}
        />
      </div>
    </>
  )
}

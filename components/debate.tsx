"use client"

import { useEffect, useRef, useState } from "react"
import { AiAvatar, type AvatarState } from "@/components/ai-avatar"
import { ChatInput } from "@/components/chat-input"
import {
  DEBATER_LABEL,
  DEBATERS,
  MAX_ROUNDS,
  MODERATOR_LABEL,
  type Debater,
  type DebateErrorBody,
  type DebateResponse,
} from "@/lib/debate"
import { PROFILE_IDS, PROFILES, type ProfileId } from "@/lib/profiles"
import { cn } from "@/lib/utils"

const PART_LABEL: Record<string, string> = {
  validacion: "Validación",
  openai: "OpenAI",
  mistral: "Mistral",
  ollama: "Ollama (DeepSeek)",
  servidor: "Servidor",
}

/** Canal de debate: OpenAI vs Mistral, moderado por DeepSeek (Ollama). Lo coordina POST /api/debate. */
export function Debate() {
  const [perfiles, setPerfiles] = useState<Record<Debater, ProfileId>>({
    openai: "optimista",
    mistral: "esceptico",
  })
  const [pregunta, setPregunta] = useState<string | null>(null)
  const [result, setResult] = useState<DebateResponse | null>(null)
  const [running, setRunning] = useState(false)
  const [error, setError] = useState<DebateErrorBody["error"] | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const bottomRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" })
  }, [result, error, running])

  useEffect(() => () => abortRef.current?.abort(), [])

  async function startDebate(text: string) {
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller

    setPregunta(text)
    setResult(null)
    setError(null)
    setRunning(true)

    try {
      const res = await fetch("/api/debate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pregunta: text, perfiles, rondas: MAX_ROUNDS }),
        signal: controller.signal,
      })
      const data = await res.json().catch(() => null)
      if (!res.ok) {
        setError(
          (data as DebateErrorBody | null)?.error ?? {
            parte: "servidor",
            tipo: `http_${res.status}`,
            mensaje: `El servidor respondió ${res.status}.`,
          }
        )
      } else {
        setResult(data as DebateResponse)
      }
    } catch {
      if (!controller.signal.aborted)
        setError({
          parte: "servidor",
          tipo: "sin_conexion",
          mensaje: "No se pudo contactar con el servidor.",
        })
    } finally {
      if (abortRef.current === controller) setRunning(false)
    }
  }

  function avatarState(ai: Debater | "ollama"): AvatarState {
    if (running) return "thinking"
    if (error?.parte === ai) return "error"
    return result ? "done" : "idle"
  }

  function stop() {
    abortRef.current?.abort()
    setRunning(false)
  }

  return (
    <>
      <header className="grid grid-cols-3 items-start gap-3 pb-4">
        {DEBATERS.map((d, i) => (
          <label
            key={d}
            className={cn(
              "flex flex-col gap-1",
              i === 1 && "order-3 items-end text-right"
            )}
          >
            <AiAvatar provider={d} state={avatarState(d)} size={52} />
            <span className="font-semibold text-foreground">
              {DEBATER_LABEL[d]}
            </span>
            <select
              value={perfiles[d]}
              disabled={running}
              onChange={(e) =>
                setPerfiles((p) => ({ ...p, [d]: e.target.value as ProfileId }))
              }
              title={PROFILES[perfiles[d]].description}
              className="neu-inset max-w-full rounded-full bg-transparent px-3 py-1.5 text-xs text-foreground outline-none disabled:opacity-60"
            >
              {PROFILE_IDS.map((id) => (
                <option key={id} value={id}>
                  {PROFILES[id].name}
                </option>
              ))}
            </select>
          </label>
        ))}
        <div className="order-2 flex flex-col items-center text-center">
          <AiAvatar provider="ollama" state={avatarState("ollama")} size={52} />
          <span className="mt-1 font-semibold text-foreground">
            {MODERATOR_LABEL}
          </span>
          <span className="text-xs text-muted-foreground">
            Moderadora · Ollama
          </span>
        </div>
      </header>

      <div className="-mx-2 flex flex-1 flex-col gap-4 overflow-y-auto px-2 py-2">
        {!pregunta && (
          <p className="m-auto max-w-sm text-center text-sm text-muted-foreground">
            Elige un perfil para cada participante y plantea una pregunta.
            OpenAI y Mistral debatirán en {MAX_ROUNDS} intervenciones cada uno
            (la última es su conclusión) y {MODERATOR_LABEL} sacará acuerdos,
            desacuerdos y una cuestión abierta.
          </p>
        )}

        {pregunta && (
          <div className="neu-inset self-center rounded-2xl px-5 py-3 text-center text-sm text-foreground">
            <span className="block text-xs text-muted-foreground">
              Pregunta
            </span>
            {pregunta}
          </div>
        )}

        {running && (
          <p className="animate-pulse self-center text-center text-sm text-muted-foreground">
            Debatiendo… OpenAI y Mistral intervienen por turnos y después modera{" "}
            {MODERATOR_LABEL}. Puede tardar un par de minutos.
          </p>
        )}

        {result?.turnos.map((t, i) => (
          <div
            key={i}
            className={cn(
              "flex max-w-[92%] items-end gap-2",
              t.habla === "openai" ? "self-start" : "flex-row-reverse self-end"
            )}
          >
            <AiAvatar provider={t.habla} speakOnce />
            <div
              className={cn(
                "neu-raised-sm flex min-w-0 flex-col gap-1 rounded-2xl px-5 py-3 text-sm text-foreground",
                t.habla === "openai" ? "rounded-bl-sm" : "rounded-br-sm"
              )}
            >
              <span className="text-xs font-medium text-muted-foreground">
                {DEBATER_LABEL[t.habla]} · {PROFILES[t.perfil].name} ·{" "}
                {t.ronda === result.turnos.length / 2
                  ? "Conclusión"
                  : `${t.ronda}/${result.turnos.length / 2}`}
              </span>
              <span className="whitespace-pre-wrap">{t.texto}</span>
            </div>
          </div>
        ))}

        {result && (
          <section className="neu-inset flex flex-col gap-3 rounded-2xl px-5 py-4 text-sm text-foreground">
            <span className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
              <AiAvatar provider="ollama" speakOnce />
              <span>
                Síntesis de la moderadora · {MODERATOR_LABEL} (
                {result.moderacion.modelo}) ·{" "}
                {(result.duracionMs / 1000).toFixed(1)} s
              </span>
            </span>
            <div>
              <h3 className="font-semibold">Acuerdos</h3>
              <ul className="list-disc pl-5">
                {result.moderacion.acuerdos.map((a, i) => (
                  <li key={i}>{a}</li>
                ))}
              </ul>
            </div>
            <div>
              <h3 className="font-semibold">Desacuerdos</h3>
              <ul className="list-disc pl-5">
                {result.moderacion.desacuerdos.map((a, i) => (
                  <li key={i}>{a}</li>
                ))}
              </ul>
            </div>
            <div>
              <h3 className="font-semibold">Cuestión abierta</h3>
              <p>{result.moderacion.cuestionAbierta}</p>
            </div>
          </section>
        )}

        {error && (
          <div className="self-center text-center text-sm text-destructive">
            <p className="font-medium">
              Falló: {PART_LABEL[error.parte] ?? error.parte} ({error.tipo})
            </p>
            <p>{error.mensaje}</p>
            {error.detalles?.map((d, i) => (
              <p key={i}>{d}</p>
            ))}
          </div>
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
            Cancelar debate
          </button>
        )}
        <ChatInput
          onSend={startDebate}
          disabled={running}
          placeholder="Plantea una pregunta para debatir…"
        />
      </div>
    </>
  )
}

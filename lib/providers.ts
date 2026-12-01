/**
 * Integración con los tres proveedores. SOLO SERVIDOR: aquí se leen las claves de API desde el entorno
 * (.env.local en local, variables de entorno en Vercel). Este módulo solo lo importan las rutas /api,
 * así que las claves nunca llegan al código que recibe el navegador.
 */
import { AIS, chatSystemPrompt, parseChatRequest, type ChatMessage, type Provider } from "@/lib/chat"
import { lineStreamToText, TEXT_STREAM_HEADERS } from "@/lib/stream"

const env = process.env

const OLLAMA_URL = env.OLLAMA_URL ?? "http://localhost:11434"
const OPENAI_API_KEY = env.OPENAI_API_KEY ?? env.openai_api_key
const MISTRAL_API_KEY = env.MISTRAL_API_KEY ?? env.mistral_api_key

export const MODELS: Record<Provider, string> = {
  ollama: env.OLLAMA_MODEL ?? "deepseek-r1:8b",
  openai: env.OPENAI_MODEL ?? "gpt-5.4-mini",
  mistral: env.MISTRAL_MODEL ?? "mistral-small-latest",
}

/** Tiempo máximo por llamada. DeepSeek en local es más lento, así que tiene más margen. */
const TIMEOUT_MS: Record<Provider, number> = {
  openai: Number(env.OPENAI_TIMEOUT_MS ?? 45_000),
  mistral: Number(env.MISTRAL_TIMEOUT_MS ?? 45_000),
  ollama: Number(env.OLLAMA_TIMEOUT_MS ?? 120_000),
}

/* ---------- Errores controlados ---------- */

export type ProviderErrorKind =
  | "no_configurado" // falta la clave en el entorno
  | "no_disponible" // no se pudo conectar (p. ej. Ollama apagado)
  | "tiempo_agotado" // superó TIMEOUT_MS
  | "error_http" // el proveedor respondió con un estado de error
  | "respuesta_invalida" // respondió, pero sin el contenido esperado
  | "cancelado" // el cliente cerró la conexión

export class ProviderError extends Error {
  constructor(
    readonly provider: Provider,
    readonly kind: ProviderErrorKind,
    message: string,
    readonly upstreamStatus?: number
  ) {
    super(message)
    this.name = "ProviderError"
  }

  /** Estado HTTP que devuelve nuestro servicio para este fallo. */
  get httpStatus(): number {
    if (this.kind === "tiempo_agotado") return 504
    if (this.kind === "no_disponible") return 503
    if (this.kind === "no_configurado") return 500
    if (this.kind === "cancelado") return 499
    return 502
  }
}

/** Quita cualquier cosa que parezca una credencial antes de registrar o devolver un texto. */
export function redact(text: string): string {
  return text
    .replace(/(sk|key|api)[-_][A-Za-z0-9_\-]{8,}/gi, "$1-***")
    .replace(/Bearer\s+\S+/gi, "Bearer ***")
    .slice(0, 300)
}

/* ---------- Configuración de cada proveedor ---------- */

type ProviderConfig = {
  label: string
  apiKey?: () => string | undefined
  url: string
  /** Cabeceras HTTP. La clave solo se añade aquí, nunca se registra. */
  headers: () => Record<string, string>
  body: (messages: ChatMessage[], opts: { stream: boolean; json?: object }) => unknown
  /** Texto de una línea del stream. */
  streamText: (line: string) => string | undefined
  /** Texto de una respuesta completa (no stream). */
  completeText: (data: any) => string | undefined // eslint-disable-line @typescript-eslint/no-explicit-any
}

/** OpenAI y Mistral devuelven SSE: líneas "data: {...}" y al final "data: [DONE]". */
function sseText(line: string): string | undefined {
  if (!line.startsWith("data:")) return
  const payload = line.slice(5).trim()
  if (payload === "[DONE]") return
  return JSON.parse(payload).choices?.[0]?.delta?.content
}

const PROVIDERS: Record<Provider, ProviderConfig> = {
  ollama: {
    label: "Ollama",
    url: `${OLLAMA_URL}/api/chat`,
    headers: () => ({ "Content-Type": "application/json" }),
    // `format` con un esquema JSON obliga a DeepSeek a devolver JSON válido (structured outputs).
    body: (messages, { stream, json }) => ({
      model: MODELS.ollama,
      messages,
      stream,
      think: false,
      ...(json && { format: json }),
    }),
    streamText: (line) => {
      const data = JSON.parse(line)
      if (data.error) throw new Error(data.error)
      return data.message?.content
    },
    completeText: (data) => data?.message?.content,
  },
  openai: {
    label: "OpenAI",
    apiKey: () => OPENAI_API_KEY,
    url: "https://api.openai.com/v1/chat/completions",
    headers: () => ({ "Content-Type": "application/json", Authorization: `Bearer ${OPENAI_API_KEY}` }),
    body: (messages, { stream }) => ({ model: MODELS.openai, messages, stream, reasoning_effort: "low" }),
    streamText: sseText,
    completeText: (data) => data?.choices?.[0]?.message?.content,
  },
  mistral: {
    label: "Mistral",
    apiKey: () => MISTRAL_API_KEY,
    url: "https://api.mistral.ai/v1/chat/completions",
    headers: () => ({ "Content-Type": "application/json", Authorization: `Bearer ${MISTRAL_API_KEY}` }),
    body: (messages, { stream }) => ({ model: MODELS.mistral, messages, stream }),
    streamText: sseText,
    completeText: (data) => data?.choices?.[0]?.message?.content,
  },
}

/* ---------- Llamada base con timeout y clasificación de errores ---------- */

async function callProvider(
  provider: Provider,
  messages: ChatMessage[],
  opts: { stream: boolean; json?: object; signal?: AbortSignal }
): Promise<Response> {
  const cfg = PROVIDERS[provider]
  if (cfg.apiKey && !cfg.apiKey()) {
    throw new ProviderError(provider, "no_configurado", `Falta la clave de ${cfg.label} en el entorno del servidor.`)
  }

  const timeout = AbortSignal.timeout(TIMEOUT_MS[provider])
  const signal = opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout

  let res: Response
  try {
    res = await fetch(cfg.url, {
      method: "POST",
      headers: cfg.headers(),
      body: JSON.stringify(cfg.body(messages, opts)),
      signal,
    })
  } catch (err) {
    if (timeout.aborted)
      throw new ProviderError(provider, "tiempo_agotado", `${cfg.label} no respondió en ${TIMEOUT_MS[provider] / 1000} s.`)
    if (opts.signal?.aborted) throw new ProviderError(provider, "cancelado", "Petición cancelada por el cliente.")
    const cause = (err as { cause?: { code?: string } })?.cause?.code
    throw new ProviderError(
      provider,
      "no_disponible",
      provider === "ollama"
        ? `Ollama no está disponible en ${OLLAMA_URL}${cause ? ` (${cause})` : ""}. ¿Está arrancado?`
        : `No se pudo conectar con ${cfg.label}${cause ? ` (${cause})` : ""}.`
    )
  }

  if (!res.ok) {
    const detail = redact(await res.text().catch(() => ""))
    throw new ProviderError(provider, "error_http", `${cfg.label} respondió ${res.status}: ${detail}`, res.status)
  }
  return res
}

/* ---------- Llamada completa (la usa el debate) ---------- */

export type CallLog = (line: string) => void

/**
 * Pide una respuesta completa a `provider`. Registra el inicio y el final de la llamada
 * (proveedor, modelo, duración, tamaño) sin credenciales.
 */
export async function complete(
  provider: Provider,
  messages: ChatMessage[],
  opts: { step: string; log: CallLog; json?: object; signal?: AbortSignal }
): Promise<{ text: string; model: string }> {
  const cfg = PROVIDERS[provider]
  const model = MODELS[provider]
  const t0 = Date.now()
  opts.log(`→ ${provider} (${model}) ${opts.step} · ${messages.length} mensajes`)

  try {
    const res = await callProvider(provider, messages, { stream: false, json: opts.json, signal: opts.signal })

    let data: unknown
    try {
      data = await res.json()
    } catch {
      if (opts.signal?.aborted) throw new ProviderError(provider, "cancelado", "Petición cancelada por el cliente.")
      throw new ProviderError(provider, "respuesta_invalida", `${cfg.label} devolvió una respuesta que no es JSON.`)
    }
    const text = cfg.completeText(data)?.trim()
    if (!text) throw new ProviderError(provider, "respuesta_invalida", `${cfg.label} devolvió una respuesta vacía.`)

    opts.log(`← ${provider} OK ${Date.now() - t0} ms · ${text.length} caracteres`)
    return { text, model }
  } catch (err) {
    const e =
      err instanceof ProviderError
        ? err
        : new ProviderError(provider, "respuesta_invalida", redact(err instanceof Error ? err.message : String(err)))
    opts.log(`✗ ${provider} ${e.kind} ${Date.now() - t0} ms · ${redact(e.message)}`)
    throw e
  }
}

/* ---------- Chat individual en streaming (/api/ollama, /api/openai, /api/mistral) ---------- */

export function chatRoute(provider: Provider) {
  const cfg = PROVIDERS[provider]

  return async function POST(req: Request): Promise<Response> {
    const history = parseChatRequest(await req.json().catch(() => null))
    if (!history) return Response.json({ error: "Petición de chat no válida" }, { status: 400 })

    const messages: ChatMessage[] = [{ role: "system", content: chatSystemPrompt(provider) }, ...history]
    const t0 = Date.now()
    console.log(`[chat] → ${provider} (${MODELS[provider]}) · ${messages.length} mensajes`)

    try {
      const res = await callProvider(provider, messages, { stream: true, signal: req.signal })
      if (!res.body) throw new ProviderError(provider, "respuesta_invalida", `${cfg.label} no devolvió contenido.`)
      console.log(`[chat] ← ${provider} stream abierto ${Date.now() - t0} ms`)
      return new Response(lineStreamToText(res.body, cfg.streamText), { headers: TEXT_STREAM_HEADERS })
    } catch (err) {
      const e = err instanceof ProviderError ? err : null
      console.log(`[chat] ✗ ${provider} ${e?.kind ?? "error"} · ${redact(String((err as Error)?.message ?? err))}`)
      return Response.json(
        { error: e?.message ?? `Error con ${AIS[provider].label}` },
        { status: e?.httpStatus ?? 502 }
      )
    }
  }
}

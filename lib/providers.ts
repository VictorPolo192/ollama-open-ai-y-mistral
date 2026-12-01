import type { ChatMessage } from "@/lib/chat"
import { buildMessages, parseAIRequest, type Provider } from "@/lib/debate"
import { lineStreamToText, TEXT_STREAM_HEADERS } from "@/lib/stream"

type ProviderConfig = {
  label: string
  /** Devuelve un mensaje de error si falta configuración. */
  check?: () => string | undefined
  url: () => string
  headers: () => Record<string, string>
  body: (messages: ChatMessage[]) => unknown
  /** Extrae el texto de una línea del stream de la API. */
  parse: (line: string) => string | undefined
}

const OLLAMA_URL = process.env.OLLAMA_URL ?? "http://localhost:11434"
const OLLAMA_MODEL = process.env.OLLAMA_MODEL ?? "deepseek-r1:8b"
const OPENAI_API_KEY = process.env.OPENAI_API_KEY ?? process.env.openai_api_key
const OPENAI_MODEL = process.env.OPENAI_MODEL ?? "gpt-5.4-mini"
const MISTRAL_API_KEY = process.env.MISTRAL_API_KEY ?? process.env.mistral_api_key
const MISTRAL_MODEL = process.env.MISTRAL_MODEL ?? "mistral-small-latest"

/** OpenAI y Mistral devuelven SSE: líneas "data: {...}" y al final "data: [DONE]". */
function parseSSE(line: string): string | undefined {
  if (!line.startsWith("data:")) return
  const payload = line.slice(5).trim()
  if (payload === "[DONE]") return
  return JSON.parse(payload).choices?.[0]?.delta?.content
}

const PROVIDERS: Record<Provider, ProviderConfig> = {
  ollama: {
    label: "Ollama",
    url: () => `${OLLAMA_URL}/api/chat`,
    headers: () => ({ "Content-Type": "application/json" }),
    body: (messages) => ({ model: OLLAMA_MODEL, messages, stream: true, think: false }),
    // Ollama devuelve NDJSON: un objeto JSON por línea.
    parse: (line) => {
      const data = JSON.parse(line)
      if (data.error) throw new Error(data.error)
      return data.message?.content
    },
  },
  openai: {
    label: "OpenAI",
    check: () => (OPENAI_API_KEY ? undefined : "Falta openai_api_key en .env.local"),
    url: () => "https://api.openai.com/v1/chat/completions",
    headers: () => ({ "Content-Type": "application/json", Authorization: `Bearer ${OPENAI_API_KEY}` }),
    body: (messages) => ({ model: OPENAI_MODEL, messages, stream: true, reasoning_effort: "low" }),
    parse: parseSSE,
  },
  mistral: {
    label: "Mistral",
    check: () => (MISTRAL_API_KEY ? undefined : "Falta MISTRAL_API_KEY en .env.local"),
    url: () => "https://api.mistral.ai/v1/chat/completions",
    headers: () => ({ "Content-Type": "application/json", Authorization: `Bearer ${MISTRAL_API_KEY}` }),
    body: (messages) => ({ model: MISTRAL_MODEL, messages, stream: true }),
    parse: parseSSE,
  },
}

/** Crea el handler POST de la ruta /api/<provider>. */
export function aiRoute(provider: Provider) {
  const cfg = PROVIDERS[provider]

  return async function POST(req: Request): Promise<Response> {
    const missing = cfg.check?.()
    if (missing) return Response.json({ error: missing }, { status: 500 })

    const request = parseAIRequest(await req.json().catch(() => null))
    const messages = request && buildMessages(provider, request)
    if (!messages) return Response.json({ error: "Petición no válida" }, { status: 400 })

    let upstream: Response
    try {
      upstream = await fetch(cfg.url(), {
        method: "POST",
        headers: cfg.headers(),
        body: JSON.stringify(cfg.body(messages)),
        signal: req.signal,
      })
    } catch {
      return Response.json({ error: `No se pudo conectar con ${cfg.label}` }, { status: 502 })
    }

    if (!upstream.ok || !upstream.body) {
      const detail = await upstream.text().catch(() => "")
      return Response.json({ error: `${cfg.label} respondió ${upstream.status}: ${detail}` }, { status: 502 })
    }

    return new Response(lineStreamToText(upstream.body, cfg.parse), { headers: TEXT_STREAM_HEADERS })
  }
}

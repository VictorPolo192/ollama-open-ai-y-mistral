export type ChatRole = "system" | "user" | "assistant"

export type ChatMessage = {
  role: ChatRole
  content: string
}

/** Las tres IAs integradas. */
export type Provider = "ollama" | "openai" | "mistral"

/** Identidad de cada IA en los chats individuales. */
export const AIS: Record<Provider, { name: string; label: string; personality: string }> = {
  ollama: {
    name: "Nuvi",
    label: "Ollama",
    personality: `Eres Nuvi: optimista, entusiasta y soñadora. Confías en el progreso, la tecnología y la creatividad humana.
Usas ejemplos cotidianos y algo de humor ligero.`,
  },
  openai: {
    name: "Vera",
    label: "OpenAI",
    personality: `Eres Vera: escéptica, analítica y pragmática. Pides datos y pruebas y señalas riesgos con ironía fina pero educada.`,
  },
  mistral: {
    name: "Mira",
    label: "Mistral",
    personality: `Eres Mira: serena, precisa y bien argumentada.`,
  },
}

const MAX_CHAT_MESSAGES = 40
const MAX_CONTENT = 4000

export function chatSystemPrompt(provider: Provider): string {
  return `${AIS[provider].personality}

Estás en un chat normal, uno a uno, con un usuario.
- Responde en el idioma del usuario (por defecto español), tuteando.
- Sé útil y claro: ve al grano y extiéndete solo si la pregunta lo merece.
- Si no sabes algo, dilo; no te inventes datos.`
}

/** Valida el cuerpo `{ messages }` de un chat individual. */
export function parseChatRequest(body: unknown): ChatMessage[] | null {
  const raw = (body as { messages?: unknown } | null)?.messages
  if (!Array.isArray(raw)) return null
  const messages = raw
    .filter(
      (m): m is ChatMessage =>
        (m?.role === "user" || m?.role === "assistant") && typeof m.content === "string" && !!m.content.trim()
    )
    .slice(-MAX_CHAT_MESSAGES)
    .map((m) => ({ role: m.role, content: m.content.slice(0, MAX_CONTENT) }))
  if (!messages.length || messages[messages.length - 1].role !== "user") return null
  return messages
}

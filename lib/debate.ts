import type { ChatMessage } from "@/lib/chat"

/** Las tres IAs disponibles. */
export type Provider = "ollama" | "openai" | "mistral"
/** Las dos IAs que debaten (Mistral modera). */
export type Debater = "ollama" | "openai"
export type Speaker = Provider

export type DebateEntry = {
  speaker: Speaker
  content: string
}

/** Turno de un debatiente dentro del debate. */
export type DebateTurnRequest = { kind: "debate"; topic: string; transcript: DebateEntry[]; turn: number }
/** Intervención de la moderadora: apertura o cierre. */
export type ModerateRequest = { kind: "moderate"; topic: string; transcript: DebateEntry[]; phase: "open" | "close" }
/** Chat individual normal con una IA. */
export type ChatRequest = { kind: "chat"; messages: ChatMessage[] }

export type AIRequest = DebateTurnRequest | ModerateRequest | ChatRequest

export const TURNS_PER_SPEAKER = 5
export const DEBATE_ORDER: Debater[] = ["ollama", "openai"]
export const MODERATOR: Provider = "mistral"

export const AIS: Record<Provider, { name: string; label: string; personality: string }> = {
  ollama: {
    name: "Nuvi",
    label: "Ollama",
    personality: `Eres Nuvi: optimista, entusiasta y soñador. Confías en el progreso, la tecnología y la creatividad humana.
Defiendes las ideas con pasión, usas ejemplos cotidianos y algo de humor ligero. Ves oportunidades donde otros ven problemas.`,
  },
  openai: {
    name: "Vera",
    label: "OpenAI",
    personality: `Eres Vera: escéptica, analítica y pragmática. Te gusta hacer de abogada del diablo.
Pides datos y pruebas, señalas riesgos, costes y contradicciones, y desmontas argumentos débiles con ironía fina pero educada.`,
  },
  mistral: {
    name: "Mira",
    label: "Mistral",
    personality: `Eres Mira: moderadora de debates neutral, serena y precisa. No tomas partido.
Pones orden, resumes con claridad, detectas los mejores argumentos de cada parte y valoras con justicia.`,
  },
}

export function opponentOf(speaker: Debater): Debater {
  return speaker === "ollama" ? "openai" : "ollama"
}

const MAX_CHAT_MESSAGES = 40
const MAX_CONTENT = 4000

/* ---------- Debate: turnos de Nuvi y Vera ---------- */

function debaterPrompt(speaker: Debater, turn: number): string {
  const me = AIS[speaker]
  const rival = AIS[opponentOf(speaker)]
  const mod = AIS[MODERATOR]
  const isLast = turn === TURNS_PER_SPEAKER

  const turnInstruction = isLast
    ? `Esta es tu intervención ${turn} de ${TURNS_PER_SPEAKER}: la ÚLTIMA. Es tu conclusión y epílogo: resume tu postura, reconoce lo mejor que ha dicho ${rival.name} y cierra el debate con una reflexión final. Empieza con "Conclusión:".`
    : turn === 1
      ? `Esta es tu intervención 1 de ${TURNS_PER_SPEAKER}. Plantea tu postura inicial sobre el tema.`
      : `Esta es tu intervención ${turn} de ${TURNS_PER_SPEAKER}. Responde directamente al último argumento de ${rival.name} y aporta algo nuevo.`

  return `${me.personality}

Estás en un debate con ${rival.name}, otra IA con una visión distinta, sobre un tema propuesto por el público.
El debate lo modera ${mod.name}, que no toma partido.
Reglas:
- Habla siempre como ${me.name}, en primera persona, en el idioma del tema (por defecto español).
- Máximo 90 palabras por intervención. Sin títulos ni listas largas: habla como en un debate real.
- No repitas argumentos ya dichos. Mantén tu personalidad y sé respetuoso aunque discrepes.
- No escribas la intervención de ${rival.name} ni de ${mod.name}, ni pongas tu nombre delante.
- ${turnInstruction}`
}

function buildDebaterMessages(speaker: Debater, { topic, transcript, turn }: DebateTurnRequest): ChatMessage[] {
  return [
    { role: "system", content: debaterPrompt(speaker, turn) },
    { role: "user", content: `Tema del debate: ${topic}` },
    ...transcript.map<ChatMessage>((e) =>
      e.speaker === speaker
        ? { role: "assistant", content: e.content }
        : { role: "user", content: `${AIS[e.speaker].name}: ${e.content}` }
    ),
  ]
}

/* ---------- Debate: moderación de Mira (Mistral) ---------- */

function buildModeratorMessages({ topic, transcript, phase }: ModerateRequest): ChatMessage[] {
  const mod = AIS[MODERATOR]
  const [first, second] = DEBATE_ORDER.map((d) => AIS[d])

  const task =
    phase === "open"
      ? `Abre el debate: saluda al público, presenta el tema con tus palabras, presenta a ${first.name} (optimista) y a ${second.name} (escéptica), recuerda que cada una tendrá ${TURNS_PER_SPEAKER} intervenciones (la última es su conclusión) y da la palabra a ${first.name}. Máximo 70 palabras.`
      : `El debate ha terminado. Ciérralo como moderadora: resume en pocas frases la postura final de cada una, destaca el mejor argumento de ${first.name} y el de ${second.name}, y da un veredicto razonado sobre quién argumentó mejor (o declara empate si es justo). Empieza con "Veredicto:". Máximo 130 palabras.`

  const log = transcript.length
    ? transcript.map((e) => `${AIS[e.speaker].name}: ${e.content}`).join("\n\n")
    : "(todavía no ha hablado nadie)"

  return [
    {
      role: "system",
      content: `${mod.personality}

Moderas un debate entre ${first.name} y ${second.name}, dos IAs con visiones opuestas.
Reglas:
- Habla como ${mod.name}, en el idioma del tema (por defecto español). Sin títulos ni listas largas.
- Nunca escribas intervenciones de ${first.name} ni de ${second.name}, ni pongas tu nombre delante.`,
    },
    {
      role: "user",
      content: `Tema del debate: ${topic}\n\nTranscripción hasta ahora:\n${log}\n\nTu tarea: ${task}`,
    },
  ]
}

/* ---------- Chat individual ---------- */

function chatPrompt(provider: Provider): string {
  const me = AIS[provider]
  return `${me.personality}

Ahora no estás en un debate: estás en un chat normal, uno a uno, con un usuario.
- Eres ${me.name}. Responde en el idioma del usuario (por defecto español), tuteando.
- Sé útil y claro: ve al grano y extiéndete solo si la pregunta lo merece. Conserva tu personalidad.
- Si no sabes algo, dilo; no te inventes datos.`
}

/* ---------- Entrada común ---------- */

/** Construye los mensajes para `provider`, o null si la petición no aplica a esa IA. */
export function buildMessages(provider: Provider, req: AIRequest): ChatMessage[] | null {
  switch (req.kind) {
    case "chat":
      return [{ role: "system", content: chatPrompt(provider) }, ...req.messages]
    case "debate":
      return provider === "mistral" ? null : buildDebaterMessages(provider, req)
    case "moderate":
      return provider === "mistral" ? buildModeratorMessages(req) : null
  }
}

function isSpeaker(v: unknown): v is Speaker {
  return v === "ollama" || v === "openai" || v === "mistral"
}

function parseTranscript(v: unknown): DebateEntry[] | null {
  if (!Array.isArray(v)) return null
  return v
    .filter((e) => isSpeaker(e?.speaker) && typeof e.content === "string")
    .map((e) => ({ speaker: e.speaker, content: e.content.slice(0, MAX_CONTENT) }))
}

export function parseAIRequest(body: unknown): AIRequest | null {
  const b = body as Record<string, unknown> | null
  if (!b || typeof b !== "object") return null

  if (b.kind === "chat") {
    if (!Array.isArray(b.messages)) return null
    const messages = b.messages
      .filter(
        (m): m is ChatMessage =>
          (m?.role === "user" || m?.role === "assistant") && typeof m.content === "string" && !!m.content.trim()
      )
      .slice(-MAX_CHAT_MESSAGES)
      .map((m) => ({ role: m.role, content: m.content.slice(0, MAX_CONTENT) }))
    if (!messages.length || messages[messages.length - 1].role !== "user") return null
    return { kind: "chat", messages }
  }

  if (typeof b.topic !== "string" || !b.topic.trim()) return null
  const topic = b.topic.trim().slice(0, 1000)
  const transcript = parseTranscript(b.transcript)
  if (!transcript) return null

  if (b.kind === "moderate") {
    if (b.phase !== "open" && b.phase !== "close") return null
    return { kind: "moderate", topic, transcript, phase: b.phase }
  }

  if (b.kind === "debate" || b.kind === undefined) {
    if (typeof b.turn !== "number" || b.turn < 1 || b.turn > TURNS_PER_SPEAKER) return null
    return { kind: "debate", topic, transcript, turn: Math.floor(b.turn) }
  }

  return null
}

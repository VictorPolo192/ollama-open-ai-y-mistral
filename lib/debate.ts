import type { ChatMessage } from "@/lib/chat"
import { isProfileId, PROFILE_IDS, PROFILES, type ProfileId } from "@/lib/profiles"

/** Participantes que debaten (APIs remotas) y moderadora (DeepSeek en local vía Ollama). */
export type Debater = "openai" | "mistral"
export const DEBATERS: Debater[] = ["openai", "mistral"]

export const DEBATER_LABEL: Record<Debater, string> = { openai: "OpenAI", mistral: "Mistral" }
export const MODERATOR_LABEL = "DeepSeek"

export const MAX_ROUNDS = 5
export const MAX_QUESTION_LENGTH = 1000

/* ---------- Contrato del endpoint POST /api/debate ---------- */

export type DebateConfig = {
  pregunta: string
  perfiles: Record<Debater, ProfileId>
  /** Rondas de intervenciones (cada participante habla una vez por ronda). La última es la conclusión. */
  rondas: number
}

export type DebateTurn = {
  ronda: number
  habla: Debater
  modelo: string
  perfil: ProfileId
  texto: string
}

export type Moderation = {
  habla: "ollama"
  modelo: string
  acuerdos: string[]
  desacuerdos: string[]
  cuestionAbierta: string
}

export type DebateResponse = {
  pregunta: string
  perfiles: Record<Debater, { id: ProfileId; nombre: string }>
  turnos: DebateTurn[]
  moderacion: Moderation
  duracionMs: number
}

/** Parte del sistema que ha fallado. */
export type FailedPart = "validacion" | Debater | "ollama" | "servidor"

export type DebateErrorBody = {
  error: { parte: FailedPart; tipo: string; mensaje: string; detalles?: string[] }
}

/* ---------- Validación ---------- */

/**
 * Valida el cuerpo de la petición. Devuelve la configuración normalizada o la lista de errores.
 * Se ejecuta ANTES de contactar con ningún modelo.
 */
export function validateDebateConfig(body: unknown): { ok: true; config: DebateConfig } | { ok: false; errors: string[] } {
  const errors: string[] = []
  const b = body && typeof body === "object" ? (body as Record<string, unknown>) : null
  if (!b) return { ok: false, errors: ["El cuerpo debe ser un objeto JSON."] }

  const pregunta = typeof b.pregunta === "string" ? b.pregunta.trim() : ""
  if (typeof b.pregunta !== "string") errors.push("Falta 'pregunta' (texto).")
  else if (!pregunta) errors.push("La 'pregunta' no puede estar vacía.")
  else if (pregunta.length > MAX_QUESTION_LENGTH) errors.push(`La 'pregunta' supera ${MAX_QUESTION_LENGTH} caracteres.`)

  const perfiles = b.perfiles && typeof b.perfiles === "object" ? (b.perfiles as Record<string, unknown>) : null
  if (!perfiles) {
    errors.push("Falta 'perfiles' con un perfil para 'openai' y otro para 'mistral'.")
  } else {
    for (const d of DEBATERS) {
      const p = perfiles[d]
      if (p === undefined) errors.push(`Falta el perfil de '${d}'.`)
      else if (!isProfileId(p))
        errors.push(`Perfil desconocido para '${d}': ${JSON.stringify(p)}. Válidos: ${PROFILE_IDS.join(", ")}.`)
    }
    for (const key of Object.keys(perfiles)) {
      if (!DEBATERS.includes(key as Debater)) errors.push(`Participante desconocido en 'perfiles': '${key}'.`)
    }
  }

  let rondas = MAX_ROUNDS
  if (b.rondas !== undefined) {
    if (typeof b.rondas !== "number" || !Number.isInteger(b.rondas) || b.rondas < 1 || b.rondas > MAX_ROUNDS)
      errors.push(`'rondas' debe ser un entero entre 1 y ${MAX_ROUNDS}.`)
    else rondas = b.rondas
  }

  if (errors.length) return { ok: false, errors }
  return {
    ok: true,
    config: {
      pregunta,
      perfiles: { openai: perfiles!.openai as ProfileId, mistral: perfiles!.mistral as ProfileId },
      rondas,
    },
  }
}

/* ---------- Instrucciones para los participantes ---------- */

export function rivalOf(d: Debater): Debater {
  return d === "openai" ? "mistral" : "openai"
}

function debaterSystemPrompt(speaker: Debater, config: DebateConfig, ronda: number): string {
  const rival = rivalOf(speaker)
  const myProfile = PROFILES[config.perfiles[speaker]]
  const rivalProfile = PROFILES[config.perfiles[rival]]
  const isLast = ronda === config.rondas

  const turnInstruction = isLast
    ? `Esta es tu intervención ${ronda} de ${config.rondas}: la ÚLTIMA. Es tu conclusión: resume tu postura, reconoce lo mejor que ha dicho ${DEBATER_LABEL[rival]} y cierra con una reflexión final. Empieza con "Conclusión:".`
    : ronda === 1
      ? `Esta es tu intervención 1 de ${config.rondas}. Plantea tu postura inicial sobre la pregunta.`
      : `Esta es tu intervención ${ronda} de ${config.rondas}. Responde directamente al último argumento de ${DEBATER_LABEL[rival]} y aporta algo nuevo.`

  return `Eres ${DEBATER_LABEL[speaker]} y participas en un debate contra ${DEBATER_LABEL[rival]} (perfil: ${rivalProfile.name.toLowerCase()}).

${myProfile.instructions}

Reglas:
- Habla siempre en primera persona y en el idioma de la pregunta (por defecto español).
- Máximo 90 palabras por intervención. Sin títulos ni listas: habla como en un debate real.
- Mantén tu perfil de principio a fin. No repitas argumentos ya dichos. Sé respetuoso aunque discrepes.
- No escribas la intervención de ${DEBATER_LABEL[rival]} ni pongas tu nombre delante.
- ${turnInstruction}`
}

/** Une mensajes consecutivos del mismo rol (algunas APIs exigen alternancia). */
function mergeConsecutive(messages: ChatMessage[]): ChatMessage[] {
  const out: ChatMessage[] = []
  for (const m of messages) {
    const last = out[out.length - 1]
    if (last && last.role === m.role && m.role !== "system") last.content += `\n\n${m.content}`
    else out.push({ ...m })
  }
  return out
}

/**
 * Mensajes para el turno de `speaker`: sus instrucciones de perfil + la pregunta + el diálogo previo,
 * donde sus intervenciones van como "assistant" y las del rival como "user".
 */
export function buildDebaterMessages(
  speaker: Debater,
  config: DebateConfig,
  turnos: DebateTurn[],
  ronda: number
): ChatMessage[] {
  return mergeConsecutive([
    { role: "system", content: debaterSystemPrompt(speaker, config, ronda) },
    { role: "user", content: `Pregunta del debate: ${config.pregunta}` },
    ...turnos.map<ChatMessage>((t) =>
      t.habla === speaker
        ? { role: "assistant", content: t.texto }
        : { role: "user", content: `${DEBATER_LABEL[t.habla]}: ${t.texto}` }
    ),
  ])
}

/* ---------- Instrucciones para la moderadora ---------- */

/** Esquema JSON que se pide a DeepSeek (Ollama "structured outputs"). */
export const MODERATION_SCHEMA = {
  type: "object",
  properties: {
    acuerdos: { type: "array", items: { type: "string" } },
    desacuerdos: { type: "array", items: { type: "string" } },
    cuestion_abierta: { type: "string" },
  },
  required: ["acuerdos", "desacuerdos", "cuestion_abierta"],
} as const

export function buildModeratorMessages(config: DebateConfig, turnos: DebateTurn[]): ChatMessage[] {
  const dialogo = turnos
    .map((t) => `[Ronda ${t.ronda}] ${DEBATER_LABEL[t.habla]} (${PROFILES[t.perfil].name}): ${t.texto}`)
    .join("\n\n")

  return [
    {
      role: "system",
      content: `Eres la moderadora neutral de un debate entre OpenAI y Mistral. No tomas partido.
Analiza ÚNICAMENTE las intervenciones que se te dan y devuelve un objeto JSON con:
- "acuerdos": puntos en los que ambos participantes coinciden (frases breves, entre 1 y 4).
- "desacuerdos": puntos en los que discrepan, indicando la postura de cada uno (frases breves, entre 1 y 4).
- "cuestion_abierta": una única pregunta que el debate deja sin resolver, para seguir reflexionando.
Responde en el idioma del debate (por defecto español) y solo con el JSON, sin texto adicional.`,
    },
    {
      role: "user",
      content: `Pregunta del debate: ${config.pregunta}\n\nIntervenciones:\n\n${dialogo}`,
    },
  ]
}

/** Convierte la respuesta de DeepSeek en la síntesis; null si no tiene el formato esperado. */
export function parseModeration(raw: string): Omit<Moderation, "habla" | "modelo"> | null {
  // DeepSeek-R1 puede anteponer su razonamiento entre <think>…</think>: lo quitamos.
  const cleaned = raw.replace(/<think>[\s\S]*?<\/think>/g, "").trim()
  const start = cleaned.indexOf("{")
  const end = cleaned.lastIndexOf("}")
  if (start === -1 || end <= start) return null
  try {
    const data = JSON.parse(cleaned.slice(start, end + 1))
    const strings = (v: unknown) =>
      Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && !!x.trim()).map((x) => x.trim()) : null
    const acuerdos = strings(data.acuerdos)
    const desacuerdos = strings(data.desacuerdos)
    const cuestion = data.cuestion_abierta ?? data.cuestionAbierta
    if (!acuerdos || !desacuerdos || typeof cuestion !== "string" || !cuestion.trim()) return null
    return { acuerdos, desacuerdos, cuestionAbierta: cuestion.trim() }
  } catch {
    return null
  }
}

/** Servicio que coordina el debate en el servidor. SOLO SERVIDOR. */
import {
  buildDebaterMessages,
  buildModeratorMessages,
  DEBATERS,
  MODERATION_SCHEMA,
  parseModeration,
  type DebateConfig,
  type DebateResponse,
  type DebateTurn,
} from "@/lib/debate"
import { PROFILES } from "@/lib/profiles"
import { complete, ProviderError, type CallLog } from "@/lib/providers"

/**
 * 1. OpenAI y Mistral intervienen por turnos (`config.rondas` cada uno; la última es la conclusión).
 *    Cada uno recibe las instrucciones de SU perfil y el diálogo previo para responder al otro.
 * 2. Al terminar, el diálogo completo se envía a DeepSeek (Ollama), que devuelve acuerdos,
 *    desacuerdos y una cuestión abierta en JSON.
 */
export async function runDebate(config: DebateConfig, log: CallLog, signal?: AbortSignal): Promise<DebateResponse> {
  const t0 = Date.now()
  const turnos: DebateTurn[] = []

  for (let ronda = 1; ronda <= config.rondas; ronda++) {
    for (const habla of DEBATERS) {
      const messages = buildDebaterMessages(habla, config, turnos, ronda)
      const { text, model } = await complete(habla, messages, {
        step: `ronda ${ronda}/${config.rondas} · perfil ${config.perfiles[habla]}`,
        log,
        signal,
      })
      turnos.push({ ronda, habla, modelo: model, perfil: config.perfiles[habla], texto: text })
    }
  }

  const { text, model } = await complete("ollama", buildModeratorMessages(config, turnos), {
    step: "moderación (síntesis)",
    log,
    json: MODERATION_SCHEMA,
    signal,
  })
  const sintesis = parseModeration(text)
  if (!sintesis) {
    log(`✗ ollama respuesta_invalida · la síntesis no tiene el formato JSON esperado`)
    throw new ProviderError("ollama", "respuesta_invalida", "DeepSeek devolvió una síntesis sin el formato esperado.")
  }

  return {
    pregunta: config.pregunta,
    perfiles: {
      openai: { id: config.perfiles.openai, nombre: PROFILES[config.perfiles.openai].name },
      mistral: { id: config.perfiles.mistral, nombre: PROFILES[config.perfiles.mistral].name },
    },
    turnos,
    moderacion: { habla: "ollama", modelo: model, ...sintesis },
    duracionMs: Date.now() - t0,
  }
}

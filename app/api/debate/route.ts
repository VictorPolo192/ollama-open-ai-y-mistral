import { validateDebateConfig, type DebateErrorBody } from "@/lib/debate"
import { runDebate } from "@/lib/debate-service"
import { PROFILE_IDS, PROFILES } from "@/lib/profiles"
import { ProviderError, redact } from "@/lib/providers"

// Un debate completo son hasta 11 llamadas encadenadas: damos margen en Vercel.
export const maxDuration = 300

/** GET /api/debate → catálogo de perfiles válidos. */
export function GET() {
  return Response.json({
    participantes: ["openai", "mistral"],
    moderadora: "ollama (DeepSeek)",
    perfiles: PROFILE_IDS.map((id) => ({ id, nombre: PROFILES[id].name, descripcion: PROFILES[id].description })),
  })
}

/**
 * POST /api/debate
 * Cuerpo: { "pregunta": string, "perfiles": { "openai": PerfilId, "mistral": PerfilId }, "rondas"?: 1..5 }
 * Respuesta 200: { pregunta, perfiles, turnos: [{ ronda, habla, modelo, perfil, texto }], moderacion: {...}, duracionMs }
 * Errores: { error: { parte, tipo, mensaje, detalles? } }
 */
export async function POST(req: Request) {
  const id = Math.random().toString(36).slice(2, 8)
  const log = (line: string) => console.log(`[debate ${id}] ${line}`)

  const body = await req.json().catch(() => undefined)
  const validation = validateDebateConfig(body)
  if (!validation.ok) {
    log(`✗ entrada rechazada (400) sin contactar con ningún modelo: ${validation.errors.join(" | ")}`)
    return Response.json(
      {
        error: {
          parte: "validacion",
          tipo: "entrada_invalida",
          mensaje: "La petición no es válida.",
          detalles: validation.errors,
        },
      } satisfies DebateErrorBody,
      { status: 400 }
    )
  }

  const { config } = validation
  log(
    `inicio · pregunta="${config.pregunta.slice(0, 80)}" · perfiles openai=${config.perfiles.openai} mistral=${config.perfiles.mistral} · rondas=${config.rondas}`
  )

  try {
    const result = await runDebate(config, log, req.signal)
    log(`fin OK · ${result.turnos.length} turnos + síntesis · ${result.duracionMs} ms`)
    return Response.json(result)
  } catch (err) {
    if (err instanceof ProviderError) {
      log(`fin con error · parte=${err.provider} tipo=${err.kind} → HTTP ${err.httpStatus}`)
      return Response.json(
        { error: { parte: err.provider, tipo: err.kind, mensaje: err.message } } satisfies DebateErrorBody,
        { status: err.httpStatus }
      )
    }
    log(`fin con error inesperado · ${redact(String(err))}`)
    return Response.json(
      { error: { parte: "servidor", tipo: "error_interno", mensaje: "Error interno del servidor." } } satisfies DebateErrorBody,
      { status: 500 }
    )
  }
}

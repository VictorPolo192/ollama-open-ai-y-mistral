"use client"

import {
  useEffect,
  useRef,
  type DetailedHTMLProps,
  type HTMLAttributes,
} from "react"
import type { BoopFace } from "boopface/lite"
import type { Provider } from "@/lib/chat"

declare module "react" {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace JSX {
    interface IntrinsicElements {
      "boop-face": DetailedHTMLProps<HTMLAttributes<BoopFace>, BoopFace> & {
        size?: number
        color?: string
        "eye-color"?: string
      }
    }
  }
}

export type AvatarState = "idle" | "thinking" | "speaking" | "done" | "error"

/** Cara de cada IA: color, ojos, redondez de la cabeza y forma de pensar. */
const LOOKS: Record<
  Provider,
  {
    color: string
    eyes: string
    roundness: number
    thinking: "bloom" | "wrap" | "wave"
  }
> = {
  ollama: {
    color: "#7c5cff",
    eyes: "#fff3b0",
    roundness: 100,
    thinking: "bloom",
  },
  openai: {
    color: "#0f9f7a",
    eyes: "#ffffff",
    roundness: 45,
    thinking: "wrap",
  },
  mistral: {
    color: "#f97316",
    eyes: "#2b1204",
    roundness: 70,
    thinking: "wave",
  },
}

/** Tiempo que "habla" un avatar cuyo mensaje llega entero, sin streaming. */
const SPEAK_ONCE_MS = 4000

/** Robotito BoopFace de una IA. Decorativo: el nombre siempre aparece al lado. */
export function AiAvatar({
  provider,
  state = "idle",
  size = 40,
  speakOnce = false,
}: {
  provider: Provider
  state?: AvatarState
  size?: number
  speakOnce?: boolean
}) {
  const ref = useRef<BoopFace>(null)
  const look = LOOKS[provider]

  useEffect(() => {
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | undefined

    // El componente usa APIs del navegador: se carga solo en cliente.
    import("boopface/lite")
      .then(() => {
        const face = ref.current
        if (cancelled || !face) return
        face.setHeadRoundness(look.roundness)
        if (state === "thinking")
          void face.startWaiting({ variant: look.thinking })
        else if (state === "speaking" || speakOnce) {
          void face.startSpeaking()
          if (state !== "speaking")
            timer = setTimeout(() => face.reset(), SPEAK_ONCE_MS)
        } else if (state === "done") void face.play("success")
        else if (state === "error") void face.play("failure")
        else face.reset()
      })
      .catch((err) => console.warn("No se pudo cargar el avatar", err))

    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [state, speakOnce, look])

  return (
    <span
      aria-hidden="true"
      className="inline-flex shrink-0"
      style={{ width: size, height: size }}
    >
      <boop-face
        ref={ref}
        suppressHydrationWarning
        size={size}
        color={look.color}
        eye-color={look.eyes}
        // Permite desplazar el chat con el dedo aunque se empiece sobre el avatar.
        style={
          {
            touchAction: "pan-y pinch-zoom",
            "--face-size": `${size}px`,
          } as React.CSSProperties
        }
      />
    </span>
  )
}

"use client"

import { useState } from "react"
import { SendHorizontal } from "lucide-react"

type ChatInputProps = {
  onSend?: (message: string) => void
  placeholder?: string
  disabled?: boolean
}

export function ChatInput({ onSend, placeholder = "Escribe un mensaje...", disabled = false }: ChatInputProps) {
  const [value, setValue] = useState("")

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const message = value.trim()
    if (!message || disabled) return
    onSend?.(message)
    setValue("")
  }

  return (
    <form onSubmit={handleSubmit} className="flex items-center gap-4">
      <input
        type="text"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder={placeholder}
        aria-label="Mensaje"
        className="neu-inset h-14 flex-1 rounded-full px-6 text-foreground placeholder:text-muted-foreground outline-none"
      />
      <button
        type="submit"
        aria-label="Enviar"
        disabled={disabled || !value.trim()}
        className="neu-raised-sm flex size-14 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-all hover:text-foreground disabled:opacity-50"
      >
        <SendHorizontal className="size-5" />
      </button>
    </form>
  )
}

import { AIS, type ChatMessage, type Provider } from "@/lib/chat"

/** Llama a /api/<provider> y va entregando el texto acumulado por `onText`. */
export async function streamAI(
  provider: Provider,
  body: { messages: ChatMessage[] },
  signal: AbortSignal,
  onText: (text: string) => void
): Promise<string> {
  const res = await fetch(`/api/${provider}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  })
  if (!res.ok || !res.body) {
    const data = await res.json().catch(() => null)
    throw new Error(data?.error ?? `${AIS[provider].label}: error ${res.status}`)
  }
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let text = ""
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    text += decoder.decode(value, { stream: true })
    onText(text)
  }
  return text.trim()
}

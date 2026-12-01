/**
 * Convierte un stream línea a línea (NDJSON o SSE) en un stream de texto plano,
 * usando `extract` para sacar el texto de cada línea.
 */
export function lineStreamToText(
  body: ReadableStream<Uint8Array>,
  extract: (line: string) => string | undefined
): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder()
  const decoder = new TextDecoder()
  let buffer = ""

  return body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        buffer += decoder.decode(chunk, { stream: true })
        const lines = buffer.split("\n")
        buffer = lines.pop() ?? ""
        for (const line of lines) {
          if (!line.trim()) continue
          const text = extract(line)
          if (text) controller.enqueue(encoder.encode(text))
        }
      },
    })
  )
}

export const TEXT_STREAM_HEADERS = {
  "Content-Type": "text/plain; charset=utf-8",
  "Cache-Control": "no-cache",
}

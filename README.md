# Mesa de debate IA: OpenAI, Mistral y DeepSeek (Ollama)

Aplicación Next.js con tres canales:

- **Nuvi (Ollama)** y **Vera (OpenAI)**: chats individuales, uno a uno, con cada IA.
- **Debate**: OpenAI y Mistral debaten una pregunta con el perfil elegido para cada uno, durante 5 intervenciones cada uno (la última es su conclusión). Después **DeepSeek, en local mediante Ollama**, modera y devuelve los acuerdos, los desacuerdos y una cuestión abierta.

El debate lo coordina el **servidor** en `POST /api/debate`, que devuelve el resultado completo en JSON.

## Puesta en marcha

```bash
npm install
cp .env.example .env.local   # y rellena las claves
ollama pull deepseek-r1:8b   # modelo de la moderadora
ollama serve                 # si Ollama no está ya arrancado
npm run dev                  # http://localhost:3000
```

### Variables de entorno (`.env.local`, nunca se sube al repositorio)

| Variable | Uso | Por defecto |
|---|---|---|
| `OPENAI_API_KEY` (o `openai_api_key`) | Clave de OpenAI | — (obligatoria) |
| `MISTRAL_API_KEY` | Clave de Mistral | — (obligatoria) |
| `OPENAI_MODEL` | Modelo de OpenAI | `gpt-5.4-mini` |
| `MISTRAL_MODEL` | Modelo de Mistral | `mistral-small-latest` |
| `OLLAMA_URL` | Dirección de Ollama | `http://localhost:11434` |
| `OLLAMA_MODEL` | Modelo de la moderadora | `deepseek-r1:8b` |
| `OPENAI_TIMEOUT_MS` / `MISTRAL_TIMEOUT_MS` / `OLLAMA_TIMEOUT_MS` | Tiempo máximo por llamada | 45000 / 45000 / 120000 |

Las claves solo se leen en [lib/providers.ts](lib/providers.ts), que únicamente importan las rutas `/api`. Por eso nunca llegan al código que recibe el navegador, y `.env*` está en `.gitignore`.

## API

### `GET /api/debate`
Devuelve el catálogo de perfiles válidos: `optimista`, `esceptico`, `filosofo`, `cientifico`, `pragmatico` y `provocador`.

### `POST /api/debate`

```json
{
  "pregunta": "¿Deberían prohibirse los móviles en los institutos?",
  "perfiles": { "openai": "optimista", "mistral": "esceptico" },
  "rondas": 5
}
```

`rondas` es opcional (de 1 a 5; por defecto, 5).

**Respuesta 200**

```json
{
  "pregunta": "...",
  "perfiles": { "openai": { "id": "optimista", "nombre": "Optimista" }, "mistral": { "id": "esceptico", "nombre": "Escéptico" } },
  "turnos": [
    { "ronda": 1, "habla": "openai", "modelo": "gpt-5.4-mini", "perfil": "optimista", "texto": "..." },
    { "ronda": 1, "habla": "mistral", "modelo": "mistral-small-latest", "perfil": "esceptico", "texto": "..." }
  ],
  "moderacion": {
    "habla": "ollama",
    "modelo": "deepseek-r1:8b",
    "acuerdos": ["..."],
    "desacuerdos": ["..."],
    "cuestionAbierta": "..."
  },
  "duracionMs": 41234
}
```

**Errores controlados**: siempre `{ "error": { "parte", "tipo", "mensaje", "detalles"? } }`

| Situación | HTTP | `parte` | `tipo` |
|---|---|---|---|
| Pregunta vacía, perfil o participante desconocido | 400 | `validacion` | `entrada_invalida` (no se llama a ningún modelo) |
| Falta una clave en el entorno | 500 | `openai` / `mistral` | `no_configurado` |
| Ollama apagado o sin conexión | 503 | `ollama` (o el proveedor afectado) | `no_disponible` |
| Se supera el tiempo de espera | 504 | proveedor afectado | `tiempo_agotado` |
| El proveedor responde con un error | 502 | proveedor afectado | `error_http` |
| Respuesta vacía o síntesis sin el formato esperado | 502 | proveedor afectado | `respuesta_invalida` |

## Cómo llega el perfil al modelo

1. El cliente envía `perfiles.openai` y `perfiles.mistral`.
2. `validateDebateConfig` ([lib/debate.ts](lib/debate.ts)) comprueba que ambos existan en el catálogo de [lib/profiles.ts](lib/profiles.ts). Si no, responde 400 sin llamar a ningún modelo.
3. En cada turno, `buildDebaterMessages` crea el mensaje `system` del participante con las `instructions` de **su** perfil, la pregunta y el diálogo previo. Sus intervenciones van como `assistant` y las del rival como `user`, para que responda al otro.
4. `runDebate` ([lib/debate-service.ts](lib/debate-service.ts)) alterna OpenAI → Mistral en cada ronda y al final envía el diálogo a DeepSeek con un esquema JSON (structured outputs de Ollama).

## Registro del servidor

Cada debate se identifica con un id y registra cada llamada en la terminal, sin credenciales:

```
[debate yuk1cw] inicio · pregunta="..." · perfiles openai=optimista mistral=esceptico · rondas=5
[debate yuk1cw] → openai (gpt-5.4-mini) ronda 1/5 · perfil optimista · 2 mensajes
[debate yuk1cw] ← openai OK 2243 ms · 517 caracteres
[debate yuk1cw] → mistral (mistral-small-latest) ronda 1/5 · perfil esceptico · 2 mensajes
[debate yuk1cw] ← mistral OK 1715 ms · 430 caracteres
...
[debate yuk1cw] → ollama (deepseek-r1:8b) moderación (síntesis) · 2 mensajes
[debate yuk1cw] ← ollama OK 9120 ms · 640 caracteres
[debate yuk1cw] fin OK · 10 turnos + síntesis · 41234 ms
```

## Pruebas

Los cuerpos de las peticiones están en [pruebas/](pruebas/). Con el servidor arrancado (`npm run dev`), los comandos funcionan igual en PowerShell y en Git Bash:

```bash
# 1. Debate completo (OpenAI + Mistral + síntesis de DeepSeek). Mira el registro en la terminal de npm run dev.
curl.exe -s -X POST http://localhost:3000/api/debate -H "Content-Type: application/json" --data-binary "@pruebas/debate-completo.json"

# 2. Personalidades: misma pregunta; solo cambia el perfil de Mistral (esceptico → filosofo)
curl.exe -s -X POST http://localhost:3000/api/debate -H "Content-Type: application/json" --data-binary "@pruebas/perfil-a.json"
curl.exe -s -X POST http://localhost:3000/api/debate -H "Content-Type: application/json" --data-binary "@pruebas/perfil-b.json"

# 3. Entrada inválida: 400 y en el registro "entrada rechazada (400) sin contactar con ningún modelo"
curl.exe -s -i -X POST http://localhost:3000/api/debate -H "Content-Type: application/json" --data-binary "@pruebas/pregunta-vacia.json"
curl.exe -s -i -X POST http://localhost:3000/api/debate -H "Content-Type: application/json" --data-binary "@pruebas/perfil-desconocido.json"

# 4. Ollama no disponible: cierra Ollama (icono de la bandeja → Quit), repite la prueba 1 → 503 con parte "ollama".
#    Vuelve a abrir Ollama y repite la prueba 1 → 200 con la síntesis.
```

## Despliegue en Vercel

Configura `OPENAI_API_KEY`, `MISTRAL_API_KEY` (y opcionalmente los modelos) en *Project → Settings → Environment Variables*.
Vercel no puede acceder a `localhost` de tu ordenador: para que la moderación funcione en producción, `OLLAMA_URL` debe apuntar a un Ollama accesible desde Internet (por ejemplo, mediante un túnel). Si no, el debate devuelve el error controlado `503 · parte: ollama · no_disponible`.

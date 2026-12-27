# AI-E Web Front Door

Public-facing AI-E surface: Next.js, TypeScript, Tailwind.

The homepage is the **hosted live sample**: one dark-mode chatbot that runs bounded planning, safety hooks, session memory, cited retrieval, MCP mock tools, and a two-worker team. On Vercel, `/analyze`, `/result`, `/upgrade`, and `/studio` redirect home. Locally, `/studio` remains the Pro Studio Workstation and uses the design tokens in `design-system/`. See `docs/design-system.md`. Local GPU, Ollama, watch folders, bot teams, and Constant Production are in `docs/local-backend.md`.

## Local run

```bash
npm ci
npm run dev
```

Open `http://127.0.0.1:3000`. Demo mode needs no API keys.

```bash
npm test
npm run lint
npm run build
```

## Demo vs live chat

- No `OPENAI_API_KEY`: local planner tool only
- `OPENAI_API_KEY` set: a model may call that same tool
- `AIE_FORCE_DEMO=1`: stay on the local path even if a key exists

See `web/.env.example`.

## Deploy

Vercel Root Directory = `web`; Install/Build = defaults (`npm ci` / `next build`). Dockerfiles live at `web/Dockerfile` and the repository root. Full steps are in the root README.

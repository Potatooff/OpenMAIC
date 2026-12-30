# Poet: a lean, self-hosted fork of OpenMAIC

Poet is this fork's name. It trims OpenMAIC down to what one self-hosted learning
app needs. It follows upstream OpenMAIC (`THU-MAIC/OpenMAIC`), and each change is on its own
branch so it can be read, tested or dropped on its own.

## What changed

Branch `self-host-trim` carries all of the commits below, in this order, on top
of upstream `main`:

| Commit | Change |
| --- | --- |
| `chore: remove unused components…` | 69 unused files and about 30 unused packages removed (`trim-unused`). |
| `chore(pi): upgrade…` and `fix(pi): …` | Pi (`pi-agent-core`, `pi-ai`) from 0.80.3 to 1.12.0. The parts of the 0.80 agent harness that 1.0 dropped (sessions, compaction, skills) are kept in `lib/pi-harness/`. |
| `feat(agents): add an agent debug suite…` | Model-call traces (`OPENMAIC_AGENT_TRACE`), replay (`OPENMAIC_AGENT_REPLAY`), an offline viewer (`pnpm agent:trace`) and per-agent tests (`pnpm test:agents`). See `lib/agent/debug/README.md`. |
| `feat!: remove AI image and video generation` | Slides use uploaded images and images from the course materials. No image or video providers, slots or agent tools. |
| `feat!: remove the one-way legacy browser import` | Saves from before 1.2.0 need an older release to open first. |
| `feat!: remove the Legacy classroom child runtime` | The old JSON-in-text classroom agents are gone; laser and video playback run as Native tools. |
| `feat: run the agent loop's chat on pi-ai…` and `feat: send every chat call…` | Every chat call goes through pi-ai. Local-server quirks are `compat` settings on a provider in `openmaic.yml`. |
| `feat!: send chat only to OpenAI-compatible endpoints…` | Chat goes to `openai`, `openrouter`, `ollama`, `lemonade` or `openai-compatible` only. Other vendors' models are used through OpenRouter. No token plans or plan sign-ins. Runtime contract 0.37.0 (the plans resource is gone). |
| `feat!: replace the AI SDK with an in-repo model-call layer on pi-ai` | The `ai` and `@ai-sdk/*` packages are removed. `lib/ai/core` keeps the same names (`generateText`, `streamText`, `tool`, …) on pi-ai. |
| `feat!: drop support code for old settings` | No compatibility with old setups: a removed preset or slot in `openmaic.yml` or a workspace stops startup or a save with its position, old provider variables and `server-providers.yml` are not read, and nothing is logged about them. |
| `feat(skills): Pi 1.12 skill rules…` | The skill loader follows Pi 1.12's rules. Two skills from Anthropic's collection (`frontend-design`, `theme-factory`, Apache 2.0) are added under `skills/agent-runtime/`. |
| `feat!(skills): cut unused built-in skills…` | Seven built-in skills are removed (`vocational`, `k12-core-literacy-planning`, `social-emotional-learning`, `understanding-by-design`, `teacher-style-clone`, `papercraft-genui`, and the external `skills/openmaic` setup skill with its ClawHub publishing). `spiral-curriculum` is folded into `curriculum-planner`. `page-clone` and `style-clone` take pictures from materials instead of image generation, `pptx-import` writes narration with `patch_stage`, `frontend-design` is reworded for lesson pages, and every description is shorter, so the Workbench's skill list costs about 1,300 tokens per call instead of about 3,500. |

## What stays

Speech (text to speech and transcription), web search and page reading, the
document readers, the code sandbox and every course feature. DeepSeek and Kimi
keep web search and page reading with their own key.

## Upgrading an older deployment

This fork does not migrate old settings for you. Before starting it:

- Move providers and slots into `openmaic.yml` (see
  `packages/docs/content/docs/configuration.mdx`), with chat on an
  OpenAI-compatible preset.
- Remove `image` and `video` slots and presets, and any token plan or vendor
  chat preset.
- Replace `server-providers.yml` `enabled: false` entries with the
  `<CAP>_<VENDOR>_ENABLED=false` variables, then delete the file.

## Checks

On `self-host-trim`: type-check and lint are clean, the vitest suite passes
apart from six tests that also fail on upstream `main` in a container without
some local services (`local-parser`, `llm-transport` redirects, `settings-route`,
`service-calls/kinds`, `legacy-classroom-import` ×2), `pnpm test:agents` passes
and `pnpm build` passes. Run the vitest suite in chunks: one single run can hang
on the local-parser child process.

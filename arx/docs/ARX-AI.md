# ARX AI: structure and sources

ARX AI is one product with two parts in this repository: the app for coding agents (`apps/`) and the ARX screens with their models and assistant (`arx/`).

```
ARX AI app (threads, git worktrees, terminal, browser, approvals)
 ├─ agents        Codex · Claude Code · OpenCode · ACP
 ├─ tools         MCP servers and skills, installed from Settings, Tools
 │   └─ ARX       arx/plugins/arx-os/server.mjs
 └─ ARX page      ARX screens at /?module=<id>&embed=1

ARX screens (arx/, 127.0.0.1:38773, started by the desktop app)
 ├─ modules/      self-contained screens; anatomy is the first
 ├─ /api/agent    commands from agents to the open window
 ├─ /api/v1       OpenAI-compatible gateway over all providers
 └─ lib/providers order, fallback, local-only switch, keys in ~/.arx
      OmniRoute · 9Router · Ollama · LM Studio · llama.cpp
      Claude · OpenAI · Gemini · OpenRouter · Groq · DeepSeek · custom
```

The screens also run alone with `npm run start`; the app only needs the MCP server and the page address.

## Sources

Licences were read from each repository on 2026-12-21. "Reuse" means code may be copied with its notice kept.

| Project | Licence | Use |
| --- | --- | --- |
| [pingdotgg/t3code](https://github.com/pingdotgg/t3code) | MIT, name and logo excluded | Base for the launcher. A public fork must use its own name, logo and icons |
| [munimtechnologies/mtcode](https://github.com/munimtechnologies/mtcode) | Apache-2.0 | Reference for computer use in a launcher |
| [munimtechnologies/munim-computer-use](https://github.com/munimtechnologies/munim-computer-use) | Apache-2.0 | Mouse and keyboard control |
| [opensymph/open-computer-use](https://github.com/opensymph/open-computer-use) | MIT | Alternative for mouse and keyboard; last change 2026-10-17 |
| [anomalyco/opencode](https://github.com/anomalyco/opencode) | MIT | Coding agent |
| [OpenHands/OpenHands](https://github.com/OpenHands/OpenHands) | MIT | Web agent workspace |
| [cheaper-inference/OmniRoute](https://github.com/cheaper-inference/OmniRoute) | MIT | Model router, runs beside ARX |
| [decolua/9router](https://github.com/decolua/9router) | MIT | Model router, runs beside ARX |
| [bilawalsidhu/gods-eye-view](https://github.com/bilawalsidhu/gods-eye-view) | MIT, name is a trademark | Globe layers: satellites, ships, cameras. The product cannot be called God's Eye View |
| [simplifaisoul/osiris](https://github.com/simplifaisoul/osiris) | MIT | OSINT dashboard layers |
| [koala73/worldmonitor](https://github.com/koala73/worldmonitor) | AGPL-3.0 | Connect through its MCP server only. Copying its code would put ARX under the AGPL |
| [ashemag/human-atlas](https://github.com/ashemag/human-atlas) | MIT | 2,234 separately selectable BodyParts3D meshes: next step for the anatomy module |
| [FreedomIntelligence/BodyVista](https://github.com/FreedomIntelligence/BodyVista) | MIT | Anatomy teaching ideas |
| [isair/jarvis](https://github.com/isair/jarvis), [ethanplusai/jarvis](https://github.com/ethanplusai/jarvis) | Non-commercial | Ideas only, no code |
| [kishanrajput23/Jarvis-Desktop-Voice-Assistant](https://github.com/kishanrajput23/Jarvis-Desktop-Voice-Assistant) | MIT | Voice command reference |

The anatomy model is derived from BodyParts3D under CC BY-SA 2.1 JP. Its credit stays visible in the module and in `public/media/anatomy/ATTRIBUTION.txt`.

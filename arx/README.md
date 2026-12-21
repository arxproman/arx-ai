# ARX screens

**A camera-first workspace for anatomy, drawing, engineering and live world data. Part of ARX AI.**
**محیط فارسی برای آناتومی، طراحی، کنترل با دست و نگاه و بررسی پروازها روی کرهٔ زمین**

The ARX AI desktop app ships these screens and starts them on `127.0.0.1:38773`. Open them from the ARX button in the sidebar. This folder is their source.

## First session

1. Allow camera access, or use the mouse to explore the board.
2. Open **کنترل دست و نگاه** on the left rail. Start with **اشاره با دست**. Hold one hand open, point with the index finger, then pinch and release to click. Keep the pinch closed to drag.
3. For gaze input, hold your head still while following nine calibration targets and two accuracy checks. Use **نگاه و پینچ** for manual confirmation or **فقط نگاه** for dwell input. Press **Esc** to stop.
4. Open **ساخت اشکال** to add a shape, then drag it on the board. Turn off the global pointer to use the board's independent two-hand gestures.
5. Open **نقشه زنده جهان → کرهٔ زنده**. Filter flights, earthquakes or natural events. Select a flight to inspect the latest report and start a session trail.

Gesture control and the clipboard operate inside ARX. Accuracy depends on lighting, camera placement and calibration. The anatomy view is an educational visualization, not a medical scan.

### Models

Open settings and turn on a local model (Ollama, LM Studio, llama.cpp), a router (OmniRoute, 9Router) or an API (Claude, OpenAI, Gemini, OpenRouter, Groq, DeepSeek or your own server). ARX tries them from top to bottom and moves on when one fails. Keys are stored in `~/.arx/providers.json`, readable only by your user, and are never sent to the page.

### Agents

[plugins/arx-os](plugins/arx-os/README.md) lets Codex, Claude Code, OpenCode and other MCP hosts open ARX screens, point at body parts and use the connected models. [docs/ARX-AI.md](docs/ARX-AI.md) describes how the screens fit into ARX AI.

## Architecture

```mermaid
flowchart LR
  Camera --> Vision[Local MediaPipe]
  Vision --> Input[Hand and gaze input]
  Input --> Board[Three.js board]
  Input --> Map[Globe and event layers]
  Input --> Studio[Engineering workspace]
  Desktop[ARX AI desktop app] --> Server[Next.js on loopback]
  Server --> Chat[Model routing]
  Server --> Feeds[OpenSky / ADS-B / USGS / NASA]
```

## Configuration and privacy

Vision models and WASM are bundled. Hand and eye tracking run on device. Map providers receive network requests. Chat messages go to the configured backend. Speech recognition may use browser vendor services. Avoid confidential content until you have checked your provider settings.

| Setting | Purpose |
| --- | --- |
| ARX_OLLAMA_URL, ARX_OLLAMA_MODEL | Local chat service and model |
| NINEROUTER_URL, NINEROUTER_KEY, NINEROUTER_MODEL | Optional primary compatible router |
| OMNIROUTE_URL, OMNIROUTE_KEY, OMNIROUTE_MODEL | Optional alternate router |
| FR24_API_TOKEN | Optional paid regional flight feed. Requests may consume credits |
| NEXT_PUBLIC_GOOGLE_MAPS_KEY | Build-time browser key for Google overlays. Restrict its allowed APIs and origins |

Keep server secrets in the runtime environment. Never bundle .env files. OpenSky and ADS-B coverage can be incomplete or delayed. Check the timestamp before relying on a position. Optional Linux studio tools such as Blender require separate installation.

## Development

Use Node.js 22 and npm. This folder has its own `package-lock.json` and is not part of the pnpm workspace.

```sh
npm ci
node --test tests/*.test.cjs
npm run build
npm run start -- --hostname 127.0.0.1 --port 38773
```

`sh scripts/pack-bundle.sh` builds the archive that the desktop app ships. For hot reload use `npm run dev`. Browser tests require Playwright and Chrome. Run `ARX_URL=http://127.0.0.1:38773 node tests/air-smoke.cjs` to exercise simulated landmarks. This is separate from physical camera validation.

## Live avatar preview

Open **آواتار زنده** on the left rail and confirm participation for your own face and voice. Keep one face in view for 30 seconds of usable video. Speak naturally for a pitch estimate. Denying microphone access still allows a visual scan.

ARX maps the best frame to a textured facial surface. Small head movements and jaw animation are simulated. The system voice uses a pitch adjustment when supported. This preview cannot reproduce a full head, an individual voice or precise lip movements.

Frames and pitch samples stay in memory. Closing the dialog releases the avatar and its microphone. The main camera remains available to the workspace. Optional browser dictation may send audio to the browser provider. Review the transcript before sending it to the configured ARX chat backend.

## Licence

MIT, Copyright (c) 2026 arxproman, see [LICENSE](LICENSE). The anatomy model is derived from BodyParts3D under CC BY-SA 2.1 JP; its credit is in `public/media/anatomy/ATTRIBUTION.txt`.

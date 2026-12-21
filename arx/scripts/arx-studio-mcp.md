# ARX Studio MCP

This local stdio gateway needs Node.js 20+ and an existing absolute directory for project files. It starts one headless engine per requested app and keeps its current document in memory for the duration of the connection. Save edits before ending the session. All apps share the same workspace, so an export from one can be opened by another.

## Register in Codex

Replace both paths with the installed script and a dedicated workspace. The directory selected here grants every supported engine read and write access to its contents.

```sh
codex mcp add arx-studio -- /usr/bin/node /absolute/path/scripts/arx-studio-mcp.mjs --workspace /absolute/path/CraftProjects
```

After connecting, use these three tools.

1. Call `studio_apps` with `{}` to see executable availability, active sessions and the canonical workspace path. An installed binary can still fail to start. Discovery performs the MCP handshake.
2. Call `studio_tools` with `{"app":"solidcraft","search":"measure","offset":0,"limit":5}`. Search is optional and case insensitive. Each item includes the original input schema. Pass the returned `nextOffset` with the same search until it is null. Pages default to eight tools and accept up to 25.
3. Call `studio_call` with `{"app":"solidcraft","tool":"<returned name>","arguments":{}}`. Supply arguments matching that tool's schema. Use paths under the workspace. Native text, images, structured data and tool errors are returned to the client.

## Scope

The fixed allowlist covers AniCraft, PhotoCraft, DesignCraft, TextureCraft, VectorCraft, FigCraft, SoundCraft, SolidCraft, EffectCraft, PDFCraft, DeckCraft and MaterialCraft. Engines run directly from `/usr/bin` with their own file roots. SolidCraft uses its required path allowlist. VectorCraft runs in safe mode. No desktop bridge, external server grant, command-line execution grant or automatic approval is enabled. The gateway relies on the installed apps to enforce their roots. It does not install plugins or modify system permissions.

FilmCraft and LightCraft are omitted because their installed CLI help does not document root restrictions for headless MCP. Craft Anything has its own separate integration.

Requests run in order. The gateway accepts 4 MiB client messages, 16 MiB native messages and 8 MiB native tool results. Large previews should be exported to workspace files. Discovery and initialization each allow 30 seconds per native request. Tool execution allows 120 seconds. A broken or timed-out session closes and is recreated on the next request. Check output files before repeating an interrupted change, as unsaved session edits can be lost. Closing the client releases all engines.


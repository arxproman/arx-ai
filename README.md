# ARX AI

One window for coding agents, local models and the ARX screens.

ARX AI runs the agents installed on your computer (Claude Code, Codex, OpenCode and any ACP agent), keeps their threads, diffs, terminals and approvals together, and works in a browser or as a desktop app. The ARX app plugs into it: agents can open its anatomy, globe, blueprint and science screens and point at things while you talk.

## Run it

You need Node 26.14 and pnpm 12, plus a built copy of ARX next to this folder.

```sh
pnpm install
pnpm exec vp run build:desktop
node scripts/arx/start.mjs
```

The start script registers ARX as an MCP server, starts ARX on port 38773 and prints the ARX AI address. Set `ARX_DIR` if ARX is not in `../arx-v1`. Data lives in `~/.arx-ai`.

The ARX button at the bottom of the sidebar opens every ARX screen. Models and API keys for ARX itself are set in the ARX settings.

## Differences from upstream

- Its own name, icons, app ids and data folder
- Usage analytics are off, with no key built in
- An ARX page, command and MCP server

`node scripts/arx/rebrand.mjs` applies the naming again after merging a new upstream version.

## Plugins

Settings → Tools lists plugins from [arx-plugins](https://github.com/maddixmhn/arx-plugins) and installs them with one click. They need Node.js 22 or newer.

## Privacy

ARX AI sends no usage data. Your prompts go to the agents and models you connect, under their terms. The app downloads its model list and plugin list from GitHub.

## Licence

MIT. ARX AI is an unofficial fork based on the T3 Code source code. It is not affiliated with, endorsed by or maintained by T3 Tools, Inc. The original copyright notice is in [LICENSE](LICENSE), third-party notices are in [third-party-licenses](third-party-licenses).

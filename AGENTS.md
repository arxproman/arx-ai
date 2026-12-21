# ARX AI

A desktop and web app for running coding agents, with ARX screens and plugins. It is an unofficial fork of T3 Code; `scripts/arx/UPSTREAM` names the upstream commit it is based on.

- `apps/server` runs agents and serves the web app, `apps/web` is the interface, `apps/desktop` is the Electron shell.
- `arx/` holds the ARX screens (Next.js, own npm project, not in the pnpm workspace). `arx/scripts/pack-bundle.sh` packs them for the installer.
- `packages/contracts` holds the wire types shared by all of them.
- `scripts/arx` holds what is specific to this fork. Run `node scripts/arx/rebrand.mjs` after taking upstream changes.
- Internal names such as `T3CODE_HOME` and `@t3tools/*` stay as they are so upstream changes still apply. Text people can see says ARX AI.
- After changing interface text, run `pnpm run i18n:generate` in `apps/web` or `apps/desktop`, then translate the new keys.
- Installers are built by the Build workflow on GitHub.
- Architecture notes are in `docs/internals`; `docs/operations/00_development.md` covers local setup.

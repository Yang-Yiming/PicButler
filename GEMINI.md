# Gemini instructions for PicButler

This document provides context and guidelines for Gemini when working on the PicButler Obsidian plugin.

## Project overview

- Target: Obsidian Community Plugin (TypeScript → bundled JavaScript).
- Entry point: `src/main.ts` compiled to `main.js` and loaded by Obsidian.
- Required release artifacts: `main.js`, `manifest.json`, and optional `styles.css`.

## Environment & tooling

- Node.js: use current LTS (Node 18+ recommended).
- **Package manager: bun** (Highly preferred for this project).
- **Bundler: esbuild** (Configured in `esbuild.config.mjs`).
- Types: `obsidian` type definitions.

### Install

```bash
bun install
```

### Dev (watch)

```bash
bun run dev
```

### Production build

```bash
bun run build
```

## Linting

- Use `bun run lint` to run the linter.
- Configuration is in `eslint.config.mts`.

## File & folder conventions

- **Organize code into multiple files**: Split functionality across separate modules.
- Source lives in `src/`. Keep `main.ts` small and focused on plugin lifecycle.
- **Current file structure**:
  ```
  src/
    main.ts           # Plugin entry point
    settings.ts       # Settings interface and defaults
    ui/               # UI components
      folder-suggest.ts
    utils/            # Utility functions
      image-processor.ts
      organizer.ts
  tests/              # Vitest tests
    mocks.ts
    organizer.test.ts
  ```
- **Do not commit build artifacts**: Never commit `node_modules/`, `main.js`, or other generated files.
- Release artifacts must end up at the top level of the plugin folder (`main.js`, `manifest.json`, `styles.css`).

## Manifest rules (`manifest.json`)

- Must include `id`, `name`, `version`, `minAppVersion`, `description`.
- Never change `id` after release.
- Keep `minAppVersion` accurate.

## Testing

- Unit tests use **Vitest**. Run them with `bun test`.
- Manual testing: copy `main.js`, `manifest.json`, `styles.css` to `<Vault>/.obsidian/plugins/PicButler/`.

## Commands & settings

- Add user-facing commands via `this.addCommand(...)`.
- Provide a settings tab and sensible defaults.
- Persist settings using `this.loadData()` / `this.saveData()`.

## Versioning & releases

- Bump `version` in `manifest.json` and update `versions.json`.
- Tag must match `version` exactly (no leading `v`).
- Use `version-bump.mjs` for automated versioning.

## Security, privacy, and compliance

- Default to local/offline operation.
- No hidden telemetry.
- Never execute remote code.
- Minimize scope: access only what's necessary inside the vault.
- Register and clean up all listeners using `this.register*` helpers.

## UX & copy guidelines

- Prefer sentence case.
- Use action-oriented imperatives.
- Use **bold** for literal UI labels.
- Use arrow notation: **Settings → Community plugins**.

## Performance

- Keep startup light.
- Avoid long-running tasks during `onload`.
- Batch disk access and debounce expensive operations.

## Coding conventions

- TypeScript with `"strict": true`.
- **Keep `main.ts` minimal**.
- **Split large files**: If any file exceeds ~200-300 lines, break it down.
- Handle errors gracefully.

## Agent do/don't

**Do**
- Add commands with stable IDs.
- Provide defaults and validation in settings.
- Use `this.register*` helpers for everything that needs cleanup.
- Write unit tests for new logic in `tests/`.

**Don't**
- Introduce network calls without explicit user-facing reason.
- Store or transmit vault contents.

## Common tasks

### Add a command

```ts
this.addCommand({
  id: "your-command-id",
  name: "Do the thing",
  callback: () => this.doTheThing(),
});
```

### Register listeners safely

```ts
this.registerEvent(this.app.workspace.on("file-open", f => { /* ... */ }));
this.registerDomEvent(window, "resize", () => { /* ... */ });
this.registerInterval(window.setInterval(() => { /* ... */ }, 1000));
```

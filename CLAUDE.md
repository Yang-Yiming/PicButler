# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

PicButler is an Obsidian plugin for automatic image organization and renaming. It automatically processes pasted images, renames them based on configurable rules, moves them to a designated "image bed" folder, and updates all references in notes.

## Build and Development Commands

### Development
```bash
npm run dev          # Watch mode with esbuild, includes source maps
npm run build        # Production build (type-check + bundle + minify)
npm run lint         # Run ESLint
npm test             # Run Vitest tests
```

### Build System
- Uses esbuild for bundling (see `esbuild.config.mjs`)
- Entry point: `src/main.ts` → outputs to `main.js`
- Dev mode: watch mode with inline source maps
- Production: minified, no source maps, includes type checking

### Testing
- Framework: Vitest
- Test files: `tests/*.test.ts`
- Mocks: `tests/mocks.ts` provides mock Obsidian API objects
- Run single test: `npx vitest run tests/organizer.test.ts`

## Architecture

### Core Components

**main.ts (PicButlerPlugin)**
- Plugin entry point and lifecycle management
- Registers commands, event handlers, and UI components
- Manages settings and the FileOrganizer instance
- Key event: `vault.on("create")` - auto-processes newly pasted images after 600ms delay

**utils/organizer.ts (FileOrganizer)**
- Core business logic for file organization
- `organizeFile()`: Renames and moves a single file, updates links in editor
- `organizeFiles()`: Batch processes multiple files with single editor update
- `clearUnusedFiles()`: Finds and deletes unused files from image bed
- `reorganizeAllFiles()`: Batch renames all files in image bed to match current naming rules
- Safety: 60-second buffer prevents deletion of recently created files

**utils/image-processor.ts**
- `generateNewName()`: Applies naming rules with placeholders ({{date}}, {{time}}, {{originalname}}, {{notename}}, {{rand}})
- `getUpdatedContent()`: Updates file links in note content (handles WikiLinks, Markdown links, HTML tags)
- `getAllLinksInText()`: Extracts all resource links from text, ignoring code blocks
- `LINK_REGEX`: Matches WikiLinks, Markdown links, and HTML src/href/data-src attributes

**utils/editor-utils.ts**
- `applySurgicalUpdate()`: Updates editor content while preserving cursor position and scroll state
- Critical for maintaining user experience during rapid typing

**utils/file-utils.ts**
- `getUniquePath()`: Handles filename collisions by appending _1, _2, etc.
- `ensureFolderExists()`: Recursively creates folder structure
- `isExtensionAllowed()`: Checks if file extension is in allowed list

**ui/image-bed-view.ts (ImageBedView)**
- Custom view for browsing and managing files in the image bed
- Lazy-loaded when GUI is enabled

**settings.ts**
- Plugin settings interface and UI
- Default image bed path: "PicButler"
- Default naming rule: "{{date}}_{{originalname}}"

### Key Design Patterns

**Link Replacement Strategy**
The plugin handles three link formats:
1. WikiLinks: `![[image.png]]` or `[[image.png]]`
2. Markdown links: `![](image.png)` or `[](image.png)`
3. HTML tags: `<img src="image.png">`, `<a href="...">`, `<img data-src="...">`

Link replacement uses exact basename matching to avoid false positives. When `oldPath` is provided, it matches full paths for disambiguation.

**Surgical Editor Updates**
Instead of replacing entire editor content, `applySurgicalUpdate()` computes minimal diffs to preserve:
- Cursor position
- Scroll state
- Undo history
- User typing in progress

This is critical for the auto-process feature which runs while users are actively editing.

**Batch Processing**
`organizeFiles()` processes multiple files but only updates the editor once at the end, improving performance and reducing flicker.

### Important Implementation Details

**Auto-Process Timing**
- 600ms delay after file creation before processing
- Allows Obsidian to finish creating links
- Checks if file is referenced in active note before processing
- Skips files already in image bed

**Path Handling**
- All paths normalized with `normalizePath()` (forward slashes)
- Naming rules can include `/` for subfolders
- Illegal characters (`:*?"<>|`) replaced with `_`
- Backslashes converted to forward slashes

**Safety Mechanisms**
- 60-second buffer in `clearUnusedFiles()` prevents deletion of recently modified files
- Root image bed folder never deleted during cleanup
- Files must exist before organizing (checked via `vault.getAbstractFileByPath()`)
- Graceful error handling with user notifications

**Link Detection**
- Uses both `metadataCache.resolvedLinks` and regex-based scanning
- Strips code blocks before link extraction to avoid false positives
- Handles URL-encoded filenames
- Supports spaces and special characters in filenames

## Common Patterns

### Adding a New Placeholder
1. Add to `placeholders` object in `generateNewName()` (image-processor.ts:58)
2. Update settings description (settings.ts:62)
3. Add test case in `tests/organizer.test.ts`

### Modifying Link Replacement
1. Update regex patterns in `image-processor.ts` (LINK_REGEX or replacement functions)
2. Add test cases in `getUpdatedContent` test suite (tests/organizer.test.ts:185)
3. Test with WikiLinks, Markdown links, and HTML tags

### Adding a New Command
1. Register in `main.ts` using `addCommand()`
2. Add logic to `FileOrganizer` if it involves file operations
3. Consider whether it needs active file/editor context

## TypeScript Configuration

- Strict mode enabled (noImplicitAny, strictNullChecks, etc.)
- Base URL: `src` for imports
- Target: ES6, Module: ESNext
- Inline source maps for debugging

## Testing Strategy

Tests focus on:
- Link extraction and replacement (all formats)
- Naming rule placeholders and sanitization
- Path collision handling
- Folder creation
- Safety checks (path traversal, file existence)
- Edge cases (spaces, special characters, encoded URLs)

Mock objects simulate Obsidian API without requiring full Obsidian environment.

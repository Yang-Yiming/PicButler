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

### File Structure
```
src/
  main.ts                  # Plugin entry point, lifecycle management
  settings.ts              # Settings interface, defaults, and settings tab UI
  utils/
    organizer.ts           # Core file organization logic (FileOrganizer class)
    image-processor.ts     # Link regex, naming rules, content updates
    editor-utils.ts        # Surgical editor updates preserving cursor/scroll
    file-utils.ts          # Path collision, folder creation, extension checks
    logger.ts              # Configurable log levels with [PicButler] prefix
    validation.ts          # Security validation (path traversal, absolute paths)
    path-matcher.ts        # Glob pattern matching for exclude patterns
  ui/
    image-bed-view.ts      # Image bed GUI panel (searchable grid, context menu)
    confirmation-modal.ts  # Reusable confirmation dialog
    folder-suggest.ts      # Folder autocomplete for settings inputs
tests/
  mocks.ts                 # Mock Obsidian API objects (TFile, Editor, App, etc.)
  organizer.test.ts        # Core functionality tests (~45 tests)
  safety.test.ts           # Security validation tests (~15 tests)
```

### Core Components

**main.ts (PicButlerPlugin)**
- Plugin entry point and lifecycle management
- Registers 9 commands, event handlers, and UI components
- Manages settings loading/saving with validation
- Key event: `vault.on("create")` — auto-processes newly pasted images after 600ms delay
- Lazy-loads GUI view when `enableGui` setting is true

**utils/organizer.ts (FileOrganizer)**
- Core business logic for all file operations
- `organizeFile()`: Renames and moves a single file, updates links in editor
- `organizeFiles()`: Batch processes multiple files with single editor update
- `getAttachmentsInNote()`: Finds all attachments referenced in a note (metadata cache + regex)
- `clearUnusedFiles()`: Finds and deletes unused files from image bed (supports dry-run)
- `reorganizeAllFiles()`: Batch renames all files to match current naming rules (supports dry-run)
- `findDuplicates()`: Groups files by size, then compares content byte-by-byte
- `showStatistics()`: Reports file count, total size, type breakdown, unused files
- Safety: configurable buffer (default 1 min) prevents deletion of recently created files

**utils/image-processor.ts**
- `LINK_REGEX`: Matches WikiLinks, Markdown links, and HTML src/href/data-src attributes
- `generateNewName()`: Applies naming rules with placeholders (`{{date}}`, `{{time}}`, `{{originalname}}`, `{{notename}}`, `{{rand}}`)
- `getUpdatedContent()`: Updates file links in note content (handles all three link formats)
- `getAllLinksInText()`: Extracts all resource links from text, stripping code blocks first
- `stripCodeBlocks()`: Removes fenced and inline code blocks to prevent false positives

**utils/editor-utils.ts**
- `applySurgicalUpdate()`: Updates editor content while preserving cursor position, scroll state, and undo history
- Uses line-level diffing when line count unchanged; full range replacement otherwise
- Critical for the auto-process feature which runs while users are actively editing

**utils/file-utils.ts**
- `getUniquePath()`: Handles filename collisions by appending `_1`, `_2`, etc.
- `ensureFolderExists()`: Recursively creates folder structure
- `isExtensionAllowed()`: Case-insensitive extension check using Set for O(1) lookup

**utils/logger.ts**
- Log levels: DEBUG, INFO, WARN, ERROR, NONE
- All messages prefixed with `[PicButler]`
- Configurable via settings; prints at configured level and above

**utils/validation.ts**
- `validateImageBedPath()`: Blocks path traversal (`..`) and absolute paths; falls back to "PicButler"
- `validateNamingRule()`: Blocks path traversal in naming rules; falls back to default rule

**utils/path-matcher.ts**
- `matchesPattern()`: Converts glob patterns to regex (`**`, `*`, `?`)
- `matchesAnyPattern()`: Returns true if a file path matches any exclude pattern

**ui/image-bed-view.ts (ImageBedView)**
- Custom Obsidian ItemView with searchable image grid
- Lazy image loading, hover delete button, right-click context menu (copy link, delete)
- Auto-refreshes on vault changes (create, delete, rename)
- Sorted newest-first by modification time

**ui/confirmation-modal.ts**
- Reusable confirmation dialog with confirm/cancel callbacks

**ui/folder-suggest.ts**
- Autocomplete suggestor for folder path inputs in settings

**settings.ts**
- Settings interface, defaults, and settings tab UI
- Default image bed path: `"PicButler"`
- Default naming rule: `"{{date}}_{{originalname}}"`
- Default allowed extensions: png, jpg, jpeg, gif, svg, webp, mp3, wav, ogg, mp4, webm, pdf

### Plugin Commands (9 total)

| Command ID | Name | Description |
|---|---|---|
| `open-image-bed` | Open image bed | Opens the GUI panel |
| `organize-active-file` | Organize current file | Rename and move the active file |
| `organize-all-attachments-in-note` | Organize all attachments | Process all attachments in the active note |
| `clear-unused-files` | Clear unused files | Delete unused files from image bed |
| `preview-clear-unused-files` | Preview unused files | Dry-run showing what would be deleted |
| `reorganize-all-files` | Reorganize all files | Batch rename all files by current naming rules |
| `preview-reorganize-all-files` | Preview reorganization | Dry-run showing what would be renamed |
| `show-statistics` | Show statistics | Display image bed file counts and sizes |
| `find-duplicates` | Find duplicates | Detect duplicate files by content comparison |

### Plugin Settings

| Setting | Type | Default | Description |
|---|---|---|---|
| `enableGui` | boolean | `true` | Show/hide image bed sidebar panel |
| `imageBedPath` | string | `"PicButler"` | Folder for organized files |
| `namingRule` | string | `"{{date}}_{{originalname}}"` | Naming pattern with placeholders |
| `autoProcessPasted` | boolean | `true` | Auto rename/move on paste |
| `allowedExtensions` | string[] | images, audio, video, pdf | File types to handle |
| `safetyBufferMinutes` | number | `1` | Minutes before allowing file deletion (0-60) |
| `logLevel` | LogLevel | `WARN` | Console output verbosity |
| `excludePatterns` | string[] | `[]` | Glob patterns to skip auto-organization |

### Key Design Patterns

**Link Replacement Strategy**
The plugin handles three link formats:
1. WikiLinks: `![[image.png]]` or `[[image.png]]`
2. Markdown links: `![](image.png)` or `[](image.png)`
3. HTML tags: `<img src="image.png">`, `<a href="...">`, `<img data-src="...">`

Link replacement uses exact basename matching to avoid false positives. When `oldPath` is provided, it matches full paths for disambiguation.

**Surgical Editor Updates**
Instead of replacing entire editor content, `applySurgicalUpdate()` computes minimal diffs to preserve cursor position, scroll state, undo history, and in-progress typing. This is critical for the auto-process feature.

**Batch Processing**
`organizeFiles()` processes multiple files but only updates the editor once at the end, improving performance and reducing flicker.

**Dual-Mode Operations**
`clearUnusedFiles()` and `reorganizeAllFiles()` both support a `dryRun` parameter for preview before execution.

**Lazy GUI Loading**
The image bed view is only imported and registered when `enableGui` is true, reducing overhead when the feature is disabled.

### Important Implementation Details

**Auto-Process Timing**
- 600ms delay after file creation before processing
- Allows Obsidian to finish creating links
- Checks if file is referenced in active note before processing
- Skips files already in image bed
- Verifies plugin is still loaded before executing

**Path Handling**
- All paths normalized with `normalizePath()` (forward slashes)
- Naming rules can include `/` for subfolders
- Illegal characters (`:*?"<>|`) replaced with `_`
- Backslashes converted to forward slashes

**Safety Mechanisms**
- Configurable safety buffer (default 1 min) in `clearUnusedFiles()` prevents deletion of recently modified files
- Root image bed folder never deleted during cleanup
- Files must exist before organizing (checked via `vault.getAbstractFileByPath()`)
- Path traversal and absolute path validation on settings load and change
- Exclude patterns checked before auto-processing
- Graceful error handling with user notifications

**Link Detection**
- Uses both `metadataCache.resolvedLinks` and regex-based scanning for comprehensive coverage
- Strips code blocks before link extraction to avoid false positives
- Handles URL-encoded filenames via `decodeURIComponent`
- Supports spaces and special characters in filenames

## Common Patterns

### Adding a New Placeholder
1. Add to `placeholders` object in `generateNewName()` in `src/utils/image-processor.ts`
2. Update settings description in `src/settings.ts`
3. Add test case in `tests/organizer.test.ts`

### Modifying Link Replacement
1. Update regex patterns in `src/utils/image-processor.ts` (LINK_REGEX or replacement functions)
2. Add test cases in the `getUpdatedContent` test suite in `tests/organizer.test.ts`
3. Test with WikiLinks, Markdown links, and HTML tags

### Adding a New Command
1. Register in `src/main.ts` using `addCommand()`
2. Add logic to `FileOrganizer` if it involves file operations
3. Consider whether it needs active file/editor context

### Adding a New Setting
1. Add field to `PicButlerSettings` interface in `src/settings.ts`
2. Add default value to `DEFAULT_SETTINGS`
3. Add UI control in `PicButlerSettingTab.display()`
4. Use in relevant code, accessing via `plugin.settings.<field>`

## TypeScript Configuration

- Strict mode enabled (noImplicitAny, strictNullChecks, noImplicitReturns, etc.)
- Base URL: `src` for imports
- Target: ES6, Module: ESNext
- Inline source maps for debugging
- External: obsidian, electron, codemirror modules

## Testing Strategy

Tests focus on:
- Link extraction and replacement (all three formats)
- Naming rule placeholders and sanitization
- Path collision handling
- Folder creation (recursive, existing check)
- Security validation (path traversal, absolute paths)
- Edge cases (spaces, special characters, encoded URLs, multi-line HTML)
- Batch file processing

Mock objects in `tests/mocks.ts` simulate the Obsidian API (`TFile`, `TFolder`, `Editor`, `App`, `Plugin`) without requiring the full Obsidian environment. Vitest aliases `obsidian` imports to the mock module.

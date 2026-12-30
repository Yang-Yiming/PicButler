# PicButler

A local media and image-bed management plugin for Obsidian.

## Features

- **Auto-Rename & Move**: Automatically renames pasted or dropped media based on configurable templates (`{{date}}`, `{{time}}`, `{{originalname}}`, `{{notename}}`, `{{rand}}`) and routes them into your image bed.
- **Sub-imagebeds & Routing Rules**: Route attachments into multiple folders by note path, file path, filename regex, and media type, with a built-in routing simulator in settings.
- **Surgical Link Updates**: Updates WikiLinks, Markdown links, and HTML `<img>` / `<a>` tags without losing cursor position, scroll state, or undo history, while preserving code blocks, subpaths, and aliases.
- **Image Bed Browser**: Browse media in a tab or sidebar with folder stacks, search, media-type & backlink-aware unused filters, multi-select, drag-to-insert, rename, move across image beds, and a zoomable Quick Look preview.
- **Maintenance Tools**: Preview and clear unused files (scanning Markdown, HTML tags, frontmatter links, and Canvas), reorganize files safely, inspect storage statistics, and merge duplicate files while automatically redirecting links.

## Usage

1. Configure your **Image bed path**, **Naming rule**, and optional **Sub-imagebeds** in **Settings → PicButler**.
2. Paste or drag-and-drop media into any note to organize it automatically.
3. Click the PicButler ribbon icon (or run **Open image bed** / **Open image bed in sidebar**) to browse, insert, rename, or clean up media.
4. Open the Command Palette (`Ctrl/Cmd+P`) and search for `PicButler` to access statistics, duplicate merging, cleanup, and batch reorganization.

## Credits

- Cleanup logic inspired by [oz-clear-unused-images-obsidian](https://github.com/ozntel/oz-clear-unused-images-obsidian).
- Auto-rename logic inspired by [obsidian-paste-image-rename](https://github.com/reorx/obsidian-paste-image-rename).

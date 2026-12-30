import { App, TFile } from "obsidian";
import { getAllLinksInText } from "./image-processor";
import { Logger } from "./logger";

interface LinkEntry {
	link: string;
}

interface CachedFileLinks {
	embeds?: LinkEntry[];
	links?: LinkEntry[];
	frontmatterLinks?: LinkEntry[];
}

interface CanvasNode {
	file?: string;
	text?: string;
}

interface CanvasData {
	nodes?: CanvasNode[];
}

function addReference(index: Map<string, Set<string>>, targetPath: string, sourcePath: string): void {
	let sources = index.get(targetPath);
	if (!sources) {
		sources = new Set<string>();
		index.set(targetPath, sources);
	}
	sources.add(sourcePath);
}

function resolveAndAdd(
	app: App,
	index: Map<string, Set<string>>,
	linkPath: string,
	sourcePath: string
): void {
	const dest = app.metadataCache.getFirstLinkpathDest(linkPath, sourcePath);
	if (dest) {
		addReference(index, dest.path, sourcePath);
		return;
	}
	const direct = app.vault.getAbstractFileByPath(linkPath);
	if (direct instanceof TFile) {
		addReference(index, direct.path, sourcePath);
	}
}

function addCachedEntries(
	app: App,
	index: Map<string, Set<string>>,
	sourceFile: TFile,
	entries?: LinkEntry[]
): void {
	for (const entry of entries ?? []) {
		if (entry.link) {
			resolveAndAdd(app, index, entry.link, sourceFile.path);
		}
	}
}

function finalizeIndex(raw: Map<string, Set<string>>): Map<string, string[]> {
	const result = new Map<string, string[]>();
	for (const [targetPath, sources] of raw.entries()) {
		const sorted = Array.from(sources).sort((a, b) =>
			a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" })
		);
		result.set(targetPath, sorted);
	}
	return result;
}

/**
 * Synchronous reverse index built from Obsidian's metadataCache (resolvedLinks + file cache).
 * Useful for instant initial UI renders before the full async scan (HTML tags + Canvas) completes.
 */
export function buildSyncBacklinkIndex(app: App): Map<string, string[]> {
	const raw = new Map<string, Set<string>>();
	const resolvedLinks = app.metadataCache.resolvedLinks;

	if (resolvedLinks) {
		for (const [sourcePath, targets] of Object.entries(resolvedLinks)) {
			if (!targets) {
				continue;
			}
			for (const [linkPath, count] of Object.entries(targets)) {
				if (count <= 0) {
					continue;
				}
				const dest = app.metadataCache.getFirstLinkpathDest(linkPath, sourcePath);
				addReference(raw, dest ? dest.path : linkPath, sourcePath);
			}
		}
	}

	for (const mdFile of app.vault.getMarkdownFiles()) {
		const cache = app.metadataCache.getFileCache?.(mdFile) as CachedFileLinks | null | undefined;
		if (!cache) {
			continue;
		}
		addCachedEntries(app, raw, mdFile, cache.embeds);
		addCachedEntries(app, raw, mdFile, cache.links);
		addCachedEntries(app, raw, mdFile, cache.frontmatterLinks);
	}

	return finalizeIndex(raw);
}

/**
 * Full reverse reference index across the vault:
 * - metadataCache.resolvedLinks & file caches (embeds, links, frontmatterLinks)
 * - raw Markdown scan (HTML <img>, <a href>, data-src, etc.)
 * - Canvas files (both file nodes and links inside text nodes)
 */
export async function collectVaultBacklinks(app: App): Promise<Map<string, string[]>> {
	const raw = new Map<string, Set<string>>();
	const resolvedLinks = app.metadataCache.resolvedLinks;

	if (resolvedLinks) {
		for (const [sourcePath, targets] of Object.entries(resolvedLinks)) {
			if (!targets) {
				continue;
			}
			for (const [linkPath, count] of Object.entries(targets)) {
				if (count <= 0) {
					continue;
				}
				const dest = app.metadataCache.getFirstLinkpathDest(linkPath, sourcePath);
				addReference(raw, dest ? dest.path : linkPath, sourcePath);
			}
		}
	}

	for (const mdFile of app.vault.getMarkdownFiles()) {
		const cache = app.metadataCache.getFileCache?.(mdFile) as CachedFileLinks | null | undefined;
		if (cache) {
			addCachedEntries(app, raw, mdFile, cache.embeds);
			addCachedEntries(app, raw, mdFile, cache.links);
			addCachedEntries(app, raw, mdFile, cache.frontmatterLinks);
		}

		try {
			const content = await app.vault.cachedRead(mdFile);
			for (const linkPath of getAllLinksInText(content)) {
				const dest = app.metadataCache.getFirstLinkpathDest(linkPath, mdFile.path);
				if (dest) {
					addReference(raw, dest.path, mdFile.path);
				}
			}
		} catch (error) {
			Logger.debug(`Failed to read Markdown file for reference scan: ${mdFile.path}`, error);
		}
	}

	const canvasFiles = app.vault.getFiles().filter((file) => file.extension.toLowerCase() === "canvas");
	for (const canvasFile of canvasFiles) {
		try {
			const content = await app.vault.cachedRead(canvasFile);
			const data = JSON.parse(content) as CanvasData;
			if (!Array.isArray(data.nodes)) {
				continue;
			}

			for (const node of data.nodes) {
				if (typeof node.file === "string" && node.file.trim().length > 0) {
					resolveAndAdd(app, raw, node.file, canvasFile.path);
				}
				if (typeof node.text === "string" && node.text.trim().length > 0) {
					for (const linkPath of getAllLinksInText(node.text)) {
						resolveAndAdd(app, raw, linkPath, canvasFile.path);
					}
				}
			}
		} catch {
			Logger.debug(`Failed to parse canvas file: ${canvasFile.path}`);
		}
	}

	return finalizeIndex(raw);
}

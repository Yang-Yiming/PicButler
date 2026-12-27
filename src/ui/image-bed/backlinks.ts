import type { TFile } from "obsidian";
import { getMediaKind } from "./media";

export type MediaFilter = "all" | "images" | "av" | "documents" | "unused";

/**
 * Builds a reverse lookup map from target file path -> sorted referencing note paths
 * using Obsidian's `metadataCache.resolvedLinks`.
 */
export function buildBacklinkIndex(
	resolvedLinks: Record<string, Record<string, number>> | undefined
): Map<string, string[]> {
	const index = new Map<string, string[]>();
	if (!resolvedLinks) {
		return index;
	}

	for (const [sourcePath, targets] of Object.entries(resolvedLinks)) {
		if (!targets) {
			continue;
		}
		for (const [targetPath, count] of Object.entries(targets)) {
			if (count <= 0) {
				continue;
			}
			const list = index.get(targetPath);
			if (list) {
				list.push(sourcePath);
			} else {
				index.set(targetPath, [sourcePath]);
			}
		}
	}

	for (const list of index.values()) {
		list.sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }));
	}
	return index;
}

export function getReferencingNotes(
	backlinks: Map<string, string[]>,
	filePath: string
): string[] {
	return backlinks.get(filePath) ?? [];
}

export function matchesMediaFilter(
	file: Pick<TFile, "path" | "extension">,
	filter: MediaFilter,
	backlinks: Map<string, string[]>
): boolean {
	if (filter === "all") {
		return true;
	}
	if (filter === "unused") {
		return getReferencingNotes(backlinks, file.path).length === 0;
	}
	const kind = getMediaKind(file.extension);
	if (filter === "images") {
		return kind === "image";
	}
	if (filter === "av") {
		return kind === "video" || kind === "audio";
	}
	return kind === "other";
}

export function countUnusedFiles(
	files: Array<Pick<TFile, "path">>,
	backlinks: Map<string, string[]>
): number {
	let count = 0;
	for (const file of files) {
		if (getReferencingNotes(backlinks, file.path).length === 0) {
			count++;
		}
	}
	return count;
}

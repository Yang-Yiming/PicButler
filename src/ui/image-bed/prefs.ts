import type { ImageBedViewMode, MediaSortBy } from "./media";

export type TileSize = "small" | "medium" | "large";
export type ThumbnailFit = "cover" | "contain";
export type BrowserSectionId = "stacks" | "loose";

export interface BrowserPrefs {
	viewMode: ImageBedViewMode;
	tileSize: TileSize;
	thumbnailFit: ThumbnailFit;
	sortBy: MediaSortBy;
	collapsedSections: BrowserSectionId[];
}

export const TILE_SIZES: readonly TileSize[] = ["small", "medium", "large"];

export const DEFAULT_BROWSER_PREFS: BrowserPrefs = {
	viewMode: "stacks",
	tileSize: "medium",
	thumbnailFit: "cover",
	sortBy: "recent",
	collapsedSections: [],
};

function pick<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
	return typeof value === "string" && (allowed as readonly string[]).includes(value)
		? (value as T)
		: fallback;
}

export function normalizeBrowserPrefs(value: unknown): BrowserPrefs {
	const raw = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
	const collapsed = Array.isArray(raw.collapsedSections) ? raw.collapsedSections : [];
	return {
		viewMode: pick(raw.viewMode, ["stacks", "files"] as const, DEFAULT_BROWSER_PREFS.viewMode),
		tileSize: pick(raw.tileSize, TILE_SIZES, DEFAULT_BROWSER_PREFS.tileSize),
		thumbnailFit: pick(raw.thumbnailFit, ["cover", "contain"] as const, DEFAULT_BROWSER_PREFS.thumbnailFit),
		sortBy: pick(raw.sortBy, ["recent", "name", "size"] as const, DEFAULT_BROWSER_PREFS.sortBy),
		collapsedSections: collapsed.filter(
			(item): item is BrowserSectionId => item === "stacks" || item === "loose"
		),
	};
}

export function stepTileSize(size: TileSize, delta: number): TileSize {
	const index = TILE_SIZES.indexOf(size);
	const next = Math.max(0, Math.min(TILE_SIZES.length - 1, index + Math.sign(delta)));
	return TILE_SIZES[next] ?? size;
}

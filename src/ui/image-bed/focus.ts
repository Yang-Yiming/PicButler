import { getGridColumnCount, getGridNavigationIndex } from "./layout";

/** Visible tiles that are direct children of a grid (skips the inline stack panel). */
function gridTiles(grid: Element): HTMLElement[] {
	return Array.from(grid.children).filter(
		(child): child is HTMLElement =>
			child instanceof HTMLElement && child.hasClass("picbutler-tile") && !child.hidden
	);
}

/** Roving tabindex: one tab stop per grid, arrow keys move inside it. */
export function initRovingFocus(root: HTMLElement | null): void {
	for (const grid of Array.from(root?.querySelectorAll("[data-scope]") ?? [])) {
		const tiles = gridTiles(grid);
		for (const tile of tiles) {
			tile.tabIndex = -1;
		}
		const first = tiles[0];
		if (first) {
			first.tabIndex = 0;
		}
	}
}

export function setRovingTile(tile: HTMLElement): void {
	const grid = tile.parentElement;
	if (!grid) {
		return;
	}
	for (const other of gridTiles(grid)) {
		other.tabIndex = other === tile ? 0 : -1;
	}
}

/** Moves focus for arrow/Home/End keys. Returns true when the key was consumed. */
export function moveGridFocus(tile: HTMLElement, key: string): boolean {
	const grid = tile.parentElement;
	if (!grid) {
		return false;
	}
	const tiles = gridTiles(grid);
	const nextIndex = getGridNavigationIndex(tiles.indexOf(tile), key, getGridColumnCount(grid), tiles.length);
	if (nextIndex === null) {
		return key.startsWith("Arrow") || key === "Home" || key === "End";
	}
	const next = tiles[nextIndex];
	if (!next) {
		return false;
	}
	next.focus();
	next.scrollIntoView({ block: "nearest" });
	return true;
}

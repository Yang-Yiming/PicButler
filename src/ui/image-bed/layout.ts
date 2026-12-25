/** Maps a pointer x offset inside a cover to the image index it should show. */
export function getScrubIndex(offsetX: number, width: number, count: number): number {
	if (count <= 1 || width <= 0) {
		return 0;
	}
	const ratio = Math.max(0, Math.min(0.9999, offsetX / width));
	return Math.floor(ratio * count);
}

/** Index of the last tile in the visual row that contains `index`. */
export function getRowEndIndex(index: number, columns: number, total: number): number {
	if (total <= 0) {
		return -1;
	}
	const safeColumns = Math.max(1, Math.floor(columns));
	const safeIndex = Math.max(0, Math.min(total - 1, Math.floor(index)));
	const rowEnd = Math.floor(safeIndex / safeColumns) * safeColumns + safeColumns - 1;
	return Math.min(total - 1, rowEnd);
}

/** How many tiles to show in a capped panel, reserving the last slot for a "+N" tile when needed. */
export function getPanelVisibleCount(total: number, columns: number, maxRows: number): number {
	const capacity = Math.max(1, Math.floor(columns)) * Math.max(1, Math.floor(maxRows));
	return total <= capacity ? total : Math.max(1, capacity - 1);
}

/** Target index for arrow-key navigation inside a grid. Returns null when the move leaves the grid. */
export function getGridNavigationIndex(
	index: number,
	key: string,
	columns: number,
	total: number
): number | null {
	if (total <= 0) {
		return null;
	}
	const safeColumns = Math.max(1, columns);
	let next: number;
	switch (key) {
		case "ArrowLeft":
			next = index - 1;
			break;
		case "ArrowRight":
			next = index + 1;
			break;
		case "ArrowUp":
			next = index - safeColumns;
			break;
		case "ArrowDown":
			next = index + safeColumns;
			if (next >= total && Math.floor(index / safeColumns) < Math.floor((total - 1) / safeColumns)) {
				next = total - 1;
			}
			break;
		case "Home":
			next = 0;
			break;
		case "End":
			next = total - 1;
			break;
		default:
			return null;
	}
	return next >= 0 && next < total ? next : null;
}

export function getGridColumnCount(gridEl: HTMLElement): number {
	const columns = window.getComputedStyle(gridEl).gridTemplateColumns.trim();
	if (!columns || columns === "none") {
		return 1;
	}
	return Math.max(1, columns.split(/\s+/).length);
}

export function prefersReducedMotion(): boolean {
	return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

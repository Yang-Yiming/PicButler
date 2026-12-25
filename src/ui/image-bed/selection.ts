export type SelectionClickMode = "toggle" | "range";

export interface SelectionResult {
	selected: Set<string>;
	anchor: string | null;
}

/**
 * Pure selection rules shared by mouse and keyboard:
 * - toggle: flip one item and make it the new anchor.
 * - range: add every item between the anchor and the target (inclusive), in visual order.
 *   Falls back to toggle when the anchor is not part of the same ordered scope.
 */
export function applySelectionClick(
	selected: ReadonlySet<string>,
	ordered: readonly string[],
	target: string,
	anchor: string | null,
	mode: SelectionClickMode
): SelectionResult {
	const next = new Set(selected);
	const targetIndex = ordered.indexOf(target);
	const anchorIndex = anchor === null ? -1 : ordered.indexOf(anchor);

	if (mode === "range" && targetIndex >= 0 && anchorIndex >= 0) {
		const [start, end] = anchorIndex <= targetIndex
			? [anchorIndex, targetIndex]
			: [targetIndex, anchorIndex];
		for (const path of ordered.slice(start, end + 1)) {
			next.add(path);
		}
		return { selected: next, anchor };
	}

	if (next.has(target)) {
		next.delete(target);
	} else {
		next.add(target);
	}
	return { selected: next, anchor: target };
}

export type GroupCheckState = "none" | "some" | "all";

export function getGroupCheckState(selected: ReadonlySet<string>, paths: readonly string[]): GroupCheckState {
	if (paths.length === 0) {
		return "none";
	}
	let count = 0;
	for (const path of paths) {
		if (selected.has(path)) {
			count += 1;
		}
	}
	if (count === 0) {
		return "none";
	}
	return count === paths.length ? "all" : "some";
}

/** Selecting a group selects all of it unless everything is already selected. */
export function toggleGroupSelection(selected: ReadonlySet<string>, paths: readonly string[]): Set<string> {
	const next = new Set(selected);
	if (getGroupCheckState(selected, paths) === "all") {
		for (const path of paths) {
			next.delete(path);
		}
	} else {
		for (const path of paths) {
			next.add(path);
		}
	}
	return next;
}

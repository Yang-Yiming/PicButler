import { describe, expect, it } from "vitest";
import {
	getGridNavigationIndex,
	getPanelVisibleCount,
	getRowEndIndex,
	getScrubIndex,
} from "../src/ui/image-bed/layout";
import { normalizeBrowserPrefs, stepTileSize } from "../src/ui/image-bed/prefs";
import {
	applySelectionClick,
	getGroupCheckState,
	toggleGroupSelection,
} from "../src/ui/image-bed/selection";

describe("browser layout helpers", () => {
	it("maps pointer position across the cover to an image index", () => {
		expect(getScrubIndex(0, 100, 4)).toBe(0);
		expect(getScrubIndex(49, 100, 4)).toBe(1);
		expect(getScrubIndex(100, 100, 4)).toBe(3);
		expect(getScrubIndex(-20, 100, 4)).toBe(0);
		expect(getScrubIndex(50, 100, 1)).toBe(0);
	});

	it("finds the end of the row that contains a tile", () => {
		expect(getRowEndIndex(0, 3, 7)).toBe(2);
		expect(getRowEndIndex(4, 3, 7)).toBe(5);
		expect(getRowEndIndex(6, 3, 7)).toBe(6);
		expect(getRowEndIndex(0, 3, 0)).toBe(-1);
	});

	it("reserves a slot for the +N tile when the panel overflows", () => {
		expect(getPanelVisibleCount(5, 4, 2)).toBe(5);
		expect(getPanelVisibleCount(8, 4, 2)).toBe(8);
		expect(getPanelVisibleCount(9, 4, 2)).toBe(7);
	});

	it("navigates a grid with arrow keys", () => {
		expect(getGridNavigationIndex(1, "ArrowLeft", 3, 7)).toBe(0);
		expect(getGridNavigationIndex(0, "ArrowLeft", 3, 7)).toBeNull();
		expect(getGridNavigationIndex(1, "ArrowDown", 3, 7)).toBe(4);
		// Moving down into a shorter last row lands on its last tile.
		expect(getGridNavigationIndex(5, "ArrowDown", 3, 7)).toBe(6);
		expect(getGridNavigationIndex(6, "ArrowDown", 3, 7)).toBeNull();
		expect(getGridNavigationIndex(4, "End", 3, 7)).toBe(6);
	});
});

describe("selection rules", () => {
	const ordered = ["a", "b", "c", "d", "e"];

	it("toggles a single item and moves the anchor", () => {
		const first = applySelectionClick(new Set(), ordered, "b", null, "toggle");
		expect([...first.selected]).toEqual(["b"]);
		expect(first.anchor).toBe("b");
		const second = applySelectionClick(first.selected, ordered, "b", first.anchor, "toggle");
		expect(second.selected.size).toBe(0);
	});

	it("selects a range in either direction and keeps the anchor", () => {
		const down = applySelectionClick(new Set(["b"]), ordered, "d", "b", "range");
		expect([...down.selected].sort()).toEqual(["b", "c", "d"]);
		expect(down.anchor).toBe("b");
		const up = applySelectionClick(new Set(), ordered, "a", "c", "range");
		expect([...up.selected].sort()).toEqual(["a", "b", "c"]);
	});

	it("falls back to toggle when the anchor is in another scope", () => {
		const result = applySelectionClick(new Set(), ordered, "c", "zzz", "range");
		expect([...result.selected]).toEqual(["c"]);
		expect(result.anchor).toBe("c");
	});

	it("reports and toggles group state", () => {
		expect(getGroupCheckState(new Set(), ["a", "b"])).toBe("none");
		expect(getGroupCheckState(new Set(["a"]), ["a", "b"])).toBe("some");
		expect(getGroupCheckState(new Set(["a", "b"]), ["a", "b"])).toBe("all");
		expect([...toggleGroupSelection(new Set(["a"]), ["a", "b"])].sort()).toEqual(["a", "b"]);
		expect(toggleGroupSelection(new Set(["a", "b", "x"]), ["a", "b"])).toEqual(new Set(["x"]));
	});
});

describe("browser prefs", () => {
	it("normalizes unknown values to defaults", () => {
		expect(normalizeBrowserPrefs({ tileSize: "huge", sortBy: "name", collapsedSections: ["loose", "nope"] }))
			.toEqual({
				viewMode: "stacks",
				tileSize: "medium",
				thumbnailFit: "cover",
				sortBy: "name",
				collapsedSections: ["loose"],
			});
		expect(normalizeBrowserPrefs(undefined).viewMode).toBe("stacks");
	});

	it("steps tile size within bounds", () => {
		expect(stepTileSize("medium", 1)).toBe("large");
		expect(stepTileSize("large", 1)).toBe("large");
		expect(stepTileSize("small", -1)).toBe("small");
	});
});

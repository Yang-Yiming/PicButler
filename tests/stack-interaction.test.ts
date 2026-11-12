import { describe, expect, it } from "vitest";
import {
	getExpandedStackSpan,
	getStackPreviewPlacements,
	resolveStackToggle,
} from "../src/ui/image-bed/stack-interaction";

describe("stack interaction", () => {
	it("uses two grid columns for a two-file stack", () => {
		expect(getExpandedStackSpan(2)).toBe(2);
		expect(getExpandedStackSpan(3)).toBe(3);
		expect(getExpandedStackSpan(8)).toBe(3);
	});

	it("centers two previews instead of reusing the leftmost positions", () => {
		const placements = getStackPreviewPlacements(2);

		expect(placements).toHaveLength(2);
		expect(placements[0]?.left).toBeGreaterThan(20);
		expect(placements[1]?.left).toBeLessThan(80);
		expect(placements[0]?.left + placements[1]?.left).toBe(100);
	});

	it("reopens a stack when toggled again while it is closing", () => {
		expect(resolveStackToggle("notes", "notes", "notes")).toEqual({
			action: "reopen",
			activeStackId: "notes",
			closingStackId: null,
		});
	});
});

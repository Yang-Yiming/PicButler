import { describe, expect, it } from "vitest";
import {
	getPushStackPlacement,
	getStackHandPositions,
} from "../src/ui/image-bed/stack-interaction";

describe("stack interaction", () => {
	it("keeps the focused card at the stack center", () => {
		const positions = getStackHandPositions(5, 2);

		expect(positions[2]?.x).toBe(0);
		expect(positions[1]?.x).toBeLessThan(0);
		expect(positions[3]?.x).toBeGreaterThan(0);
	});

	it("moves immediate neighbors outward from their base spacing", () => {
		const positions = getStackHandPositions(5, 2);

		expect(Math.abs(positions[1]?.x ?? 0)).toBeGreaterThan(42);
		expect(Math.abs(positions[3]?.x ?? 0)).toBeGreaterThan(42);
		expect(positions[0]?.x).toBeLessThan(positions[1]?.x ?? 0);
		expect(positions[4]?.x).toBeGreaterThan(positions[3]?.x ?? 0);
	});

	it("anchors the focused card to the original stack column in push mode", () => {
		expect(getPushStackPlacement(0, 4)).toEqual({
			startColumn: 1,
			row: 1,
			anchorPercent: 25,
		});
		expect(getPushStackPlacement(3, 4)).toEqual({
			startColumn: 3,
			row: 1,
			anchorPercent: 75,
		});
		expect(getPushStackPlacement(4, 4)).toEqual({
			startColumn: 1,
			row: 2,
			anchorPercent: 25,
		});
	});
});

import { describe, expect, it } from "vitest";
import {
	getPushStackPlacement,
	getStackFanHorizontalSpan,
	getStackHandShift,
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

	it("leaves a hand that already fits inside the pane untouched", () => {
		expect(getStackHandShift(200, 370, 60, 1000)).toBe(0);
	});

	it("nudges a hand back inside the pane when it would be clipped", () => {
		expect(getStackHandShift(-30, 370, 60, 1000)).toBe(102);
		expect(getStackHandShift(700, 370, 60, 1000)).toBe(-82);
	});

	it("centers a hand when the pane is narrower than the hand plus inset", () => {
		expect(getStackHandShift(0, 370, 60, 400)).toBe(45);
	});

	it("measures the visible fan beyond the resting hand box", () => {
		const span = getStackFanHorizontalSpan(4, 0, 144, 102);

		expect(span.minX).toBeCloseTo(-76.32, 2);
		expect(span.maxX).toBeCloseTo(214.14, 2);
	});

	it("mirrors the visible fan when the active card moves across the stack", () => {
		const leftActive = getStackFanHorizontalSpan(4, 0, 144, 102);
		const rightActive = getStackFanHorizontalSpan(4, 3, 144, 102);

		expect(leftActive.minX).toBeCloseTo(-rightActive.maxX, 5);
		expect(leftActive.maxX).toBeCloseTo(-rightActive.minX, 5);
	});
});

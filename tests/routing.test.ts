import { describe, expect, it } from "vitest";
import { TFile } from "./mocks";
import {
	getManagedImageBedPaths,
	isManagedImageBedPath,
	parseRouteRules,
	resolveRouteDecision,
} from "../src/utils/routing";
import { compileSubImageBedRouteRules } from "../src/utils/sub-imagebeds";

describe("routing", () => {
	it("parses note, path, and name rules", () => {
		const parsed = parseRouteRules(
			[
				"# comments are ignored",
				"note:Papers/** -> Papers/_assets",
				"path:Templates/** -> ignore",
				"name:^paper-.* -> Papers/_assets",
			].join("\n")
		);

		expect(parsed.errors).toEqual([]);
		expect(parsed.rules).toHaveLength(3);
		expect(parsed.rules[0]?.match.type).toBe("notePathGlob");
		expect(parsed.rules[1]?.action.type).toBe("ignore");
		expect(parsed.rules[2]?.match.type).toBe("fileNameRegex");
	});

	it("routes by note path before falling back to the default image bed", () => {
		const parsed = parseRouteRules("note:Papers/** -> Papers/_assets");
		const file = new TFile("assets/pasted.png");

		const decision = resolveRouteDecision(
			{ file, activeNotePath: "Papers/Reading note.md" },
			{ imageBedPath: "PicButler", excludePatterns: [] },
			parsed.rules,
			getManagedImageBedPaths({ imageBedPath: "PicButler" }, parsed.rules)
		);

		expect(decision).toEqual({
			type: "route",
			imageBedPath: "Papers/_assets",
			source: "rule",
		});
	});

	it("ignores files that already live inside any managed image bed", () => {
		const parsed = parseRouteRules("note:Papers/** -> Papers/_assets");
		const managedImageBedPaths = getManagedImageBedPaths({ imageBedPath: "PicButler" }, parsed.rules);
		const file = new TFile("Papers/_assets/pasted.png");

		expect(isManagedImageBedPath(file.path, managedImageBedPaths)).toBe(true);
		expect(
			resolveRouteDecision(
				{ file, activeNotePath: "Papers/Reading note.md" },
				{ imageBedPath: "PicButler", excludePatterns: [] },
				parsed.rules,
				managedImageBedPaths
			)
		).toEqual({
			type: "ignore",
			source: "managed-image-bed",
		});
	});

	it("supports regex-based file name routing", () => {
		const parsed = parseRouteRules("name:^paper-.* -> Papers/_assets");
		const file = new TFile("inbox/paper-figure.png");

		const decision = resolveRouteDecision(
			{ file, activeNotePath: null },
			{ imageBedPath: "PicButler", excludePatterns: [] },
			parsed.rules,
			getManagedImageBedPaths({ imageBedPath: "PicButler" }, parsed.rules)
		);

		expect(decision).toEqual({
			type: "route",
			imageBedPath: "Papers/_assets",
			source: "rule",
		});
	});

	it("compiles sub-imagebeds into routing rules", () => {
		const routeRulesText = compileSubImageBedRouteRules([
			{
				id: "papers",
				name: "Papers",
				path: "Papers/_assets",
				enabled: true,
				collectionRules: [
					{ type: "note", pattern: "Papers/**" },
					{ type: "name", pattern: "^paper-.*" },
				],
				protectedPatterns: ["Papers/Templates/**"],
			},
		]);
		const parsed = parseRouteRules(routeRulesText);

		expect(parsed.errors).toEqual([]);
		expect(parsed.rules).toHaveLength(3);
		expect(parsed.rules[0]?.action.type).toBe("ignore");

		const decision = resolveRouteDecision(
			{ file: new TFile("Inbox/pasted.png"), activeNotePath: "Papers/Reading.md" },
			{ imageBedPath: "PicButler", excludePatterns: [] },
			parsed.rules,
			getManagedImageBedPaths({ imageBedPath: "PicButler" }, parsed.rules)
		);

		expect(decision).toEqual({
			type: "route",
			imageBedPath: "Papers/_assets",
			source: "rule",
		});
	});
});

import { describe, expect, it } from "vitest";
import type { PicButlerSettings } from "../src/settings";
import { LogLevel } from "../src/utils/logger";
import {
	parseAllowedExtensions,
	previewNamingRule,
	simulateRoute,
	validateRegexPattern,
} from "../src/utils/settings-helpers";

function makeSettings(overrides: Partial<PicButlerSettings> = {}): PicButlerSettings {
	return {
		imageBedPath: "PicButler",
		namingRule: "{{date}}_{{originalname}}",
		autoProcessPasted: true,
		allowedExtensions: ["png", "jpg", "jpeg", "gif", "svg", "webp", "mp4", "webm", "ogg", "mp3", "wav", "pdf"],
		enableGui: true,
		browserPrefs: {
			viewMode: "stacks",
			sortBy: "recent",
			tileSize: "medium",
			thumbnailFit: "cover",
			collapsedSections: [],
		},
		logLevel: LogLevel.WARN,
		safetyBufferMinutes: 1,
		excludePatterns: [],
		routeRulesText: "",
		subImageBeds: [],
		selectedImageBedId: null,
		...overrides,
	};
}

describe("settings-helpers", () => {
	describe("previewNamingRule", () => {
		it("renders placeholders into a normalized vault path", () => {
			const result = previewNamingRule("{{notename}}/{{date}}_{{time}}_{{originalname}}_{{rand}}", "PicButler", {
				date: "2026-12-27",
				time: "130500",
				originalName: "diagram",
				noteName: "Paper notes",
				rand: "abc12",
				ext: "png",
			});

			expect(result).toBe("PicButler/Paper notes/2026-12-27_130500_diagram_abc12.png");
		});

		it("falls back safely when path or rule contains traversal", () => {
			const result = previewNamingRule("../bad", "../escape", {
				date: "2026-12-27",
				originalName: "diagram",
			});

			expect(result).toBe("PicButler/2026-12-27_diagram.png");
		});
	});

	describe("parseAllowedExtensions", () => {
		it("normalizes, deduplicates, and reports invalid tokens", () => {
			const parsed = parseAllowedExtensions(".PNG, jpg, png, bad!ext, webp, ..");
			expect(parsed.extensions).toEqual(["png", "jpg", "webp"]);
			expect(parsed.invalid).toEqual(["bad!ext", ".."]);
		});
	});

	describe("validateRegexPattern", () => {
		it("accepts valid regex and empty strings", () => {
			expect(validateRegexPattern("")).toBeNull();
			expect(validateRegexPattern("^paper-.*")).toBeNull();
		});

		it("returns an error message for invalid regex", () => {
			expect(validateRegexPattern("[unclosed")).not.toBeNull();
		});
	});

	describe("simulateRoute", () => {
		it("routes matching files to an enabled sub-imagebed", () => {
			const settings = makeSettings({
				subImageBeds: [
					{
						id: "papers",
						name: "Papers",
						path: "Papers/_assets",
						enabled: true,
						collectionRules: [{ type: "note", pattern: "Papers/**", mediaScope: "images", extensions: [] }],
						protectedPatterns: [],
					},
				],
			});

			const result = simulateRoute(settings, {
				filePath: "Inbox/figure.png",
				activeNotePath: "Papers/Reading.md",
			});

			expect(result.status).toBe("route");
			expect(result.targetPath).toBe("Papers/_assets");
			expect(result.reason).toContain("Papers");
		});

		it("reports ignored files from protected patterns and managed beds", () => {
			const settings = makeSettings({
				excludePatterns: ["Templates/**"],
			});

			const protectedRes = simulateRoute(settings, { filePath: "Templates/logo.png" });
			expect(protectedRes.status).toBe("ignore");

			const managedRes = simulateRoute(settings, { filePath: "PicButler/existing.png" });
			expect(managedRes.status).toBe("ignore");
		});

		it("skips disallowed extensions", () => {
			const settings = makeSettings({ allowedExtensions: ["png"] });
			const result = simulateRoute(settings, { filePath: "Inbox/archive.zip" });
			expect(result.status).toBe("skipped");
		});
	});
});

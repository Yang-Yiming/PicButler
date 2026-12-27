import { moment, normalizePath } from "obsidian";
import type { PicButlerSettings } from "../settings";
import {
	getManagedImageBedPaths,
	parseRouteRules,
	resolveRouteDecision,
	RouteDecision,
} from "./routing";
import { compileSubImageBedRouteRules } from "./sub-imagebeds";
import { validateImageBedPath, validateNamingRule } from "./validation";

export interface NamingPreviewSample {
	date?: string;
	time?: string;
	originalName?: string;
	noteName?: string;
	rand?: string;
	ext?: string;
}

export interface ParsedExtensionsResult {
	extensions: string[];
	invalid: string[];
}

export interface RouteSimulationInput {
	filePath: string;
	activeNotePath?: string;
}

export interface RouteSimulationResult {
	status: "route" | "ignore" | "skipped";
	targetPath?: string;
	reason: string;
	decision?: RouteDecision;
	parseErrors: string[];
}

const VALID_EXTENSION_REGEX = /^[a-z0-9]{1,10}$/;

/**
 * Generates a live example destination path for a naming rule and image bed folder.
 */
export function previewNamingRule(
	namingRule: string,
	imageBedPath: string,
	sample: NamingPreviewSample = {}
): string {
	const safeBed = validateImageBedPath(imageBedPath);
	const safeRule = validateNamingRule(namingRule);
	const now = moment();

	const placeholders: Record<string, string> = {
		"{{date}}": sample.date ?? now.format("YYYY-MM-DD"),
		"{{time}}": sample.time ?? now.format("HHmmss"),
		"{{originalname}}": sample.originalName ?? "diagram",
		"{{notename}}": sample.noteName ?? "Meeting notes",
		"{{rand}}": sample.rand ?? "a7f3k",
	};

	let rendered = safeRule;
	for (const [placeholder, value] of Object.entries(placeholders)) {
		rendered = rendered.split(placeholder).join(value);
	}

	rendered = rendered.replace(/\\/g, "/").replace(/[:*?"<>|]/g, "_");
	const ext = (sample.ext ?? "png").replace(/^\./, "");
	return normalizePath(`${safeBed}/${rendered}.${ext}`);
}

/**
 * Validates a comma-separated extension list, returning normalized valid extensions
 * and any invalid tokens so the UI can show inline feedback.
 */
export function parseAllowedExtensions(raw: string): ParsedExtensionsResult {
	const extensions: string[] = [];
	const invalid: string[] = [];
	const seen = new Set<string>();

	for (const segment of raw.split(",")) {
		const trimmed = segment.trim();
		if (!trimmed) {
			continue;
		}
		const normalized = trimmed.replace(/^\./, "").toLowerCase();
		if (VALID_EXTENSION_REGEX.test(normalized)) {
			if (!seen.has(normalized)) {
				seen.add(normalized);
				extensions.push(normalized);
			}
		} else {
			invalid.push(trimmed);
		}
	}

	return { extensions, invalid };
}

/**
 * Validates a regex pattern used by `name` matchers. Returns an error message or null.
 */
export function validateRegexPattern(pattern: string): string | null {
	const trimmed = pattern.trim();
	if (!trimmed) {
		return null;
	}
	try {
		new RegExp(trimmed);
		return null;
	} catch (error) {
		return error instanceof Error ? error.message : "Invalid regular expression.";
	}
}

/**
 * Simulates how PicButler would route a hypothetical file path and active note path
 * under the current settings, using the same routing pipeline as runtime.
 */
export function simulateRoute(
	settings: PicButlerSettings,
	input: RouteSimulationInput
): RouteSimulationResult {
	const parsedAdvanced = parseRouteRules(settings.routeRulesText);
	const rawFilePath = input.filePath.trim();
	if (!rawFilePath) {
		return {
			status: "skipped",
			reason: "Enter a file path to test routing.",
			parseErrors: parsedAdvanced.errors,
		};
	}

	const normalizedFilePath = normalizePath(rawFilePath);
	const fileName = normalizedFilePath.split("/").pop() ?? normalizedFilePath;
	const dotIndex = fileName.lastIndexOf(".");
	const extension = dotIndex > 0 && dotIndex < fileName.length - 1
		? fileName.slice(dotIndex + 1).toLowerCase()
		: "";
	const allowedSet = new Set(settings.allowedExtensions.map((ext) => ext.toLowerCase()));
	if (!extension || !allowedSet.has(extension)) {
		return {
			status: "skipped",
			reason: extension
				? `Extension ".${extension}" is not in allowed extensions.`
				: "File has no extension matching allowed extensions.",
			parseErrors: parsedAdvanced.errors,
		};
	}

	const subImageBedRules = compileSubImageBedRouteRules(settings.subImageBeds);
	const allRules = [...subImageBedRules, ...parsedAdvanced.rules];
	const managedPaths = getManagedImageBedPaths(settings, allRules);

	const mockFile = {
		path: normalizedFilePath,
		name: fileName,
		extension,
	};

	const activeNotePath = input.activeNotePath?.trim()
		? normalizePath(input.activeNotePath.trim())
		: null;

	const decision = resolveRouteDecision(
		{ file: mockFile, activeNotePath },
		settings,
		allRules,
		managedPaths
	);

	if (decision.type === "ignore") {
		if (decision.source === "managed-image-bed") {
			return {
				status: "ignore",
				reason: "Ignored — already inside a managed image bed folder.",
				decision,
				parseErrors: parsedAdvanced.errors,
			};
		}
		if (decision.source === "legacy-exclude") {
			return {
				status: "ignore",
				reason: "Ignored — matched a global protected file pattern.",
				decision,
				parseErrors: parsedAdvanced.errors,
			};
		}
		return {
			status: "ignore",
			reason: "Ignored — matched a sub-imagebed protection pattern or an advanced ignore rule.",
			decision,
			parseErrors: parsedAdvanced.errors,
		};
	}

	if (decision.source === "default") {
		return {
			status: "route",
			targetPath: decision.imageBedPath,
			reason: "Routed to the main image bed (default fallback).",
			decision,
			parseErrors: parsedAdvanced.errors,
		};
	}

	const matchedSub = settings.subImageBeds.find(
		(bed) => bed.enabled && normalizePath(validateImageBedPath(bed.path)) === decision.imageBedPath
	);
	const reason = matchedSub
		? `Routed to sub-imagebed "${matchedSub.name || matchedSub.path}".`
		: "Routed by an advanced routing rule.";

	return {
		status: "route",
		targetPath: decision.imageBedPath,
		reason,
		decision,
		parseErrors: parsedAdvanced.errors,
	};
}

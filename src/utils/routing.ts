import { normalizePath, TFile } from "obsidian";
import type { PicButlerSettings } from "../settings";
import { validateImageBedPath } from "./validation";
import { matchesPattern } from "./path-matcher";

export type RouteMatch =
	| { type: "notePathGlob"; pattern: string }
	| { type: "filePathGlob"; pattern: string }
	| { type: "fileNameRegex"; pattern: string };

export type RouteMediaScope =
	| { type: "images" }
	| { type: "all-supported" }
	| { type: "extensions"; extensions: string[] };

export type RouteAction =
	| { type: "route"; imageBedPath: string }
	| { type: "ignore" };

export interface ImageRouteRule {
	id: string;
	match: RouteMatch;
	action: RouteAction;
	mediaScope?: RouteMediaScope;
}

export interface ParsedRouteRules {
	rules: ImageRouteRule[];
	errors: string[];
}

export interface RouteContext {
	file: Pick<TFile, "path" | "name" | "extension">;
	activeNotePath?: string | null;
}

export type RouteDecision =
	| { type: "route"; imageBedPath: string; source: "default" | "rule" }
	| { type: "ignore"; source: "rule" | "legacy-exclude" | "managed-image-bed" };

const ROUTE_RULE_PATTERN =
	/^(note|path|name)\s*:\s*(.+?)\s*->\s*(ignore|(?:.+))$/i;

export function parseRouteRules(routeRulesText: string): ParsedRouteRules {
	const rules: ImageRouteRule[] = [];
	const errors: string[] = [];

	for (const [index, rawLine] of routeRulesText.split("\n").entries()) {
		const line = rawLine.trim();
		if (line.length === 0 || line.startsWith("#")) {
			continue;
		}

		const match = line.match(ROUTE_RULE_PATTERN);
		if (!match) {
			errors.push(`Line ${index + 1}: "${line}" is not a valid routing rule.`);
			continue;
		}

		const rawType = match[1];
		const rawPattern = match[2];
		const rawTarget = match[3];
		if (!rawType || !rawPattern || !rawTarget) {
			errors.push(`Line ${index + 1}: "${line}" could not be parsed.`);
			continue;
		}
		const matcherType = rawType.toLowerCase();
		const pattern = rawPattern.trim();
		const target = rawTarget.trim();

		if (pattern.length === 0) {
			errors.push(`Line ${index + 1}: matcher pattern cannot be empty.`);
			continue;
		}

		const routeMatch =
			matcherType === "note"
				? { type: "notePathGlob" as const, pattern }
				: matcherType === "path"
					? { type: "filePathGlob" as const, pattern }
					: { type: "fileNameRegex" as const, pattern };

		let action: RouteAction;
		if (target.toLowerCase() === "ignore") {
			action = { type: "ignore" };
		} else {
			action = { type: "route", imageBedPath: validateImageBedPath(target) };
		}

		rules.push({
			id: `route-${index + 1}`,
			match: routeMatch,
			action,
		});
	}

	return { rules, errors };
}

export function getManagedImageBedPaths(
	settings: Pick<PicButlerSettings, "imageBedPath">,
	rules: ImageRouteRule[]
): string[] {
	const paths = new Set<string>([normalizePath(settings.imageBedPath)]);

	for (const rule of rules) {
		if (rule.action.type === "route") {
			paths.add(normalizePath(rule.action.imageBedPath));
		}
	}

	return Array.from(paths);
}

/**
 * Returns all configured image bed folder paths (main image bed + enabled sub-imagebeds),
 * normalized and deduplicated.
 */
export function getConfiguredImageBedPaths(
	settings: Pick<PicButlerSettings, "imageBedPath"> & {
		subImageBeds?: Array<{ path: string; enabled: boolean }>;
	}
): string[] {
	const paths = new Set<string>([normalizePath(settings.imageBedPath)]);
	for (const sub of settings.subImageBeds ?? []) {
		if (sub.enabled && sub.path.trim().length > 0) {
			paths.add(normalizePath(validateImageBedPath(sub.path)));
		}
	}
	return Array.from(paths);
}

/**
 * Returns managed bed paths that live strictly inside `rootPath`, so scanning a parent bed
 * does not swallow files belonging to a nested sub-imagebed.
 */
export function getNestedChildBedPaths(rootPath: string, allBedPaths: readonly string[]): string[] {
	const normalizedRoot = normalizePath(rootPath);
	return allBedPaths
		.map((bedPath) => normalizePath(bedPath))
		.filter((bedPath) => bedPath !== normalizedRoot && bedPath.startsWith(`${normalizedRoot}/`));
}

export function isManagedImageBedPath(filePath: string, managedImageBedPaths: string[]): boolean {
	const normalizedPath = normalizePath(filePath);
	return managedImageBedPaths.some((managedPath) => {
		const normalizedManagedPath = normalizePath(managedPath);
		return normalizedPath === normalizedManagedPath || normalizedPath.startsWith(`${normalizedManagedPath}/`);
	});
}

export function resolveRouteDecision(
	context: RouteContext,
	settings: Pick<PicButlerSettings, "imageBedPath" | "excludePatterns" | "allowedExtensions">,
	rules: ImageRouteRule[],
	managedImageBedPaths: string[]
): RouteDecision {
	if (isManagedImageBedPath(context.file.path, managedImageBedPaths)) {
		return { type: "ignore", source: "managed-image-bed" };
	}

	if (settings.excludePatterns.some((pattern) => matchesPattern(context.file.path, pattern))) {
		return { type: "ignore", source: "legacy-exclude" };
	}

	for (const rule of rules) {
		if (!matchesRoute(rule, context, settings.allowedExtensions)) {
			continue;
		}

		if (rule.action.type === "ignore") {
			return { type: "ignore", source: "rule" };
		}

		return {
			type: "route",
			imageBedPath: normalizePath(rule.action.imageBedPath),
			source: "rule",
		};
	}

	return {
		type: "route",
		imageBedPath: normalizePath(settings.imageBedPath),
		source: "default",
	};
}

const IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "gif", "svg", "webp", "bmp", "ico", "tiff", "avif"]);

function matchesRoute(rule: ImageRouteRule, context: RouteContext, allowedExtensions: string[]): boolean {
	if (!matchesMediaScope(rule.mediaScope, context.file.extension, allowedExtensions)) {
		return false;
	}

	switch (rule.match.type) {
		case "notePathGlob":
			return typeof context.activeNotePath === "string" && matchesPattern(context.activeNotePath, rule.match.pattern);
		case "filePathGlob":
			return matchesPattern(context.file.path, rule.match.pattern);
		case "fileNameRegex":
			try {
				return new RegExp(rule.match.pattern).test(context.file.name);
			} catch {
				return false;
			}
	}
}

function matchesMediaScope(mediaScope: RouteMediaScope | undefined, extension: string, allowedExtensions: string[]): boolean {
	const normalizedExtension = extension.toLowerCase();

	if (!mediaScope || mediaScope.type === "all-supported") {
		return allowedExtensions.map((item) => item.toLowerCase()).includes(normalizedExtension);
	}

	if (mediaScope.type === "images") {
		return IMAGE_EXTENSIONS.has(normalizedExtension);
	}

	return mediaScope.extensions.includes(normalizedExtension);
}

import type { ImageRouteRule, RouteMediaScope } from "./routing";
import { validateImageBedPath } from "./validation";

export type SubImageBedMatcherType = "note" | "path" | "name";
export type SubImageBedMediaScopeType = "images" | "all-supported" | "custom";

export interface SubImageBedCollectionRule {
	type: SubImageBedMatcherType;
	pattern: string;
	mediaScope: SubImageBedMediaScopeType;
	extensions: string[];
}

export interface SubImageBedSettings {
	id: string;
	name: string;
	path: string;
	enabled: boolean;
	collapsed?: boolean;
	collectionRules: SubImageBedCollectionRule[];
	protectedPatterns: string[];
}

export function createSubImageBed(): SubImageBedSettings {
	return {
		id: `sub-imagebed-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
		name: "New sub-imagebed",
		path: "PicButler/Sub-imagebed",
		enabled: true,
		collapsed: false,
		collectionRules: [{ type: "note", pattern: "", mediaScope: "images", extensions: [] }],
		protectedPatterns: [],
	};
}

export function compileSubImageBedRouteRules(subImageBeds: SubImageBedSettings[]): ImageRouteRule[] {
	const rules: ImageRouteRule[] = [];
	let index = 0;

	for (const subImageBed of subImageBeds) {
		if (!subImageBed.enabled) {
			continue;
		}

		const targetPath = validateImageBedPath(subImageBed.path);
		for (const pattern of subImageBed.protectedPatterns) {
			const trimmedPattern = pattern.trim();
			if (trimmedPattern.length > 0) {
				index++;
				rules.push({
					id: `sub-imagebed-ignore-${index}`,
					match: { type: "filePathGlob", pattern: trimmedPattern },
					action: { type: "ignore" },
				});
			}
		}

		for (const rule of subImageBed.collectionRules) {
			const pattern = rule.pattern.trim();
			if (pattern.length > 0) {
				index++;
				rules.push({
					id: `sub-imagebed-route-${index}`,
					match: toRouteMatch(rule.type, pattern),
					action: { type: "route", imageBedPath: targetPath },
					mediaScope: toRouteMediaScope(rule.mediaScope, rule.extensions),
				});
			}
		}
	}

	return rules;
}

function toRouteMatch(type: SubImageBedMatcherType, pattern: string): ImageRouteRule["match"] {
	if (type === "note") {
		return { type: "notePathGlob", pattern };
	}
	if (type === "path") {
		return { type: "filePathGlob", pattern };
	}
	return { type: "fileNameRegex", pattern };
}

function toRouteMediaScope(type: SubImageBedMediaScopeType, extensions: string[]): RouteMediaScope {
	if (type === "images") {
		return { type: "images" };
	}
	if (type === "all-supported") {
		return { type: "all-supported" };
	}
	return {
		type: "extensions",
		extensions: extensions
			.map((item) => item.trim().replace(/^\./, "").toLowerCase())
			.filter((item) => item.length > 0),
	};
}

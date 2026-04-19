import { validateImageBedPath } from "./validation";

export type SubImageBedMatcherType = "note" | "path" | "name";

export interface SubImageBedCollectionRule {
	type: SubImageBedMatcherType;
	pattern: string;
}

export interface SubImageBedSettings {
	id: string;
	name: string;
	path: string;
	enabled: boolean;
	collectionRules: SubImageBedCollectionRule[];
	protectedPatterns: string[];
}

export function createSubImageBed(): SubImageBedSettings {
	return {
		id: `sub-imagebed-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
		name: "New sub-imagebed",
		path: "PicButler/Sub-imagebed",
		enabled: true,
		collectionRules: [{ type: "note", pattern: "" }],
		protectedPatterns: [],
	};
}

export function compileSubImageBedRouteRules(subImageBeds: SubImageBedSettings[]): string {
	const lines: string[] = [];

	for (const subImageBed of subImageBeds) {
		if (!subImageBed.enabled) {
			continue;
		}

		const targetPath = validateImageBedPath(subImageBed.path);
		for (const pattern of subImageBed.protectedPatterns) {
			const trimmedPattern = pattern.trim();
			if (trimmedPattern.length > 0) {
				lines.push(`path:${trimmedPattern} -> ignore`);
			}
		}

		for (const rule of subImageBed.collectionRules) {
			const pattern = rule.pattern.trim();
			if (pattern.length > 0) {
				lines.push(`${rule.type}:${pattern} -> ${targetPath}`);
			}
		}
	}

	return lines.join("\n");
}

import { normalizePath } from "obsidian";
import type { PicButlerSettings } from "../../settings";

export interface ImageBedOption {
	id: string | null;
	name: string;
	path: string;
}

export function listImageBeds(settings: PicButlerSettings): ImageBedOption[] {
	const beds: ImageBedOption[] = [
		{ id: null, name: "Main image bed", path: normalizePath(settings.imageBedPath) },
	];
	for (const sub of settings.subImageBeds) {
		if (sub.enabled) {
			beds.push({ id: sub.id, name: sub.name || "Sub-imagebed", path: normalizePath(sub.path) });
		}
	}
	return beds;
}

export function resolveImageBed(settings: PicButlerSettings, id: string | null): ImageBedOption {
	const beds = listImageBeds(settings);
	return beds.find((bed) => bed.id === id) ?? beds[0] ?? {
		id: null,
		name: "Main image bed",
		path: normalizePath(settings.imageBedPath),
	};
}

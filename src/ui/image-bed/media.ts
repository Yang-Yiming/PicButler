import type { TFile } from "obsidian";

export type ImageBedViewMode = "stacks" | "files";

export interface ImageBedGroup {
	id: string;
	label: string;
	files: TFile[];
	latestMtime: number;
	totalSize: number;
}

export interface ImageBedStack extends ImageBedGroup {
	visibleFiles: TFile[];
}

export interface ImageBedSections {
	stacks: ImageBedStack[];
	looseFiles: TFile[];
}

export type MediaKind = "image" | "video" | "audio" | "other";
export type MediaSortBy = "recent" | "name" | "size";

export const IMAGE_EXTENSIONS = new Set([
	"png", "jpg", "jpeg", "gif", "svg", "webp", "bmp", "ico", "tiff", "avif",
]);
const VIDEO_EXTENSIONS = new Set(["mp4", "webm", "mov", "avi", "mkv"]);
const AUDIO_EXTENSIONS = new Set(["mp3", "wav", "ogg", "flac", "aac", "m4a"]);

export function getMediaKind(extension: string): MediaKind {
	const ext = extension.toLowerCase();
	if (IMAGE_EXTENSIONS.has(ext)) {
		return "image";
	}
	if (VIDEO_EXTENSIONS.has(ext)) {
		return "video";
	}
	if (AUDIO_EXTENSIONS.has(ext)) {
		return "audio";
	}
	return "other";
}

export function compareFiles(a: TFile, b: TFile, sortBy: MediaSortBy): number {
	if (sortBy === "name") {
		return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });
	}
	if (sortBy === "size" && b.stat.size !== a.stat.size) {
		return b.stat.size - a.stat.size;
	}
	return b.stat.mtime - a.stat.mtime;
}

export function sortFiles(files: TFile[], sortBy: MediaSortBy): TFile[] {
	return [...files].sort((a, b) => compareFiles(a, b, sortBy));
}

export function sortStacks<T extends ImageBedGroup>(stacks: T[], sortBy: MediaSortBy): T[] {
	return [...stacks].sort((a, b) => {
		if (sortBy === "name") {
			return a.label.localeCompare(b.label, undefined, { numeric: true, sensitivity: "base" });
		}
		if (sortBy === "size" && b.totalSize !== a.totalSize) {
			return b.totalSize - a.totalSize;
		}
		return b.latestMtime - a.latestMtime || a.label.localeCompare(b.label);
	});
}

/** Files to show for a stack cover/scrub: matching files first, then the rest. */
export function getStackPreviewFiles(stack: ImageBedStack): TFile[] {
	if (stack.visibleFiles.length === stack.files.length) {
		return stack.files;
	}
	const visiblePaths = new Set(stack.visibleFiles.map((file) => file.path));
	return [...stack.visibleFiles, ...stack.files.filter((file) => !visiblePaths.has(file.path))];
}

export function formatFileSize(bytes: number): string {
	if (bytes < 1024) {
		return `${bytes} B`;
	}
	if (bytes < 1024 * 1024) {
		return `${(bytes / 1024).toFixed(1)} KB`;
	}
	return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatDate(timestamp: number): string {
	const date = new Date(timestamp);
	const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
	return `${months[date.getMonth()]} ${date.getDate()}`;
}

export function getFileIconName(extension: string): string {
	const kind = getMediaKind(extension);
	if (kind === "video") {
		return "video";
	}
	if (kind === "audio") {
		return "music";
	}
	if (kind === "image") {
		return "image";
	}
	return "file-text";
}

export function getRelativeGroupPath(file: TFile, imageBedPath: string): string {
	const parentPath = file.parent?.path ?? imageBedPath;
	if (parentPath === imageBedPath) {
		return "";
	}
	return parentPath.slice(imageBedPath.length + 1);
}

export function groupImageBedFiles(files: TFile[], imageBedPath: string): ImageBedGroup[] {
	const grouped = new Map<string, ImageBedGroup>();

	for (const file of files) {
		const relativeDir = getRelativeGroupPath(file, imageBedPath);
		const existing = grouped.get(relativeDir);

		if (existing) {
			existing.files.push(file);
			existing.latestMtime = Math.max(existing.latestMtime, file.stat.mtime);
			existing.totalSize += file.stat.size;
			continue;
		}

		grouped.set(relativeDir, {
			id: relativeDir,
			label: relativeDir || "Root files",
			files: [file],
			latestMtime: file.stat.mtime,
			totalSize: file.stat.size,
		});
	}

	return Array.from(grouped.values()).sort((a, b) => {
		if (b.latestMtime !== a.latestMtime) {
			return b.latestMtime - a.latestMtime;
		}
		return a.label.localeCompare(b.label);
	});
}

export function splitImageBedSections(groups: ImageBedGroup[]): ImageBedSections {
	const stacks: ImageBedStack[] = [];
	const looseFiles: TFile[] = [];

	for (const group of groups) {
		if (group.id !== "" && group.files.length > 1) {
			stacks.push({ ...group, visibleFiles: [...group.files] });
			continue;
		}
		looseFiles.push(...group.files);
	}

	looseFiles.sort((a, b) => b.stat.mtime - a.stat.mtime);
	return { stacks, looseFiles };
}

export function filterImageBedSections(groups: ImageBedGroup[], query: string): ImageBedSections {
	const sections = splitImageBedSections(groups);
	const normalizedQuery = query.trim().toLowerCase();
	if (!normalizedQuery) {
		return sections;
	}

	const matchesQuery = (file: TFile): boolean =>
		file.name.toLowerCase().includes(normalizedQuery)
		|| file.path.toLowerCase().includes(normalizedQuery);

	return {
		stacks: sections.stacks
			.map((stack) => ({
				...stack,
				visibleFiles: stack.files.filter(matchesQuery),
			}))
			.filter((stack) => stack.visibleFiles.length > 0),
		looseFiles: sections.looseFiles.filter(matchesQuery),
	};
}

export function getLatestMtime(files: TFile[]): number {
	return files.reduce((latest, file) => Math.max(latest, file.stat.mtime), 0);
}

import type { TFile } from "obsidian";

export type ImageBedViewMode = "stacks" | "files";

export interface ImageBedGroup {
	id: string;
	label: string;
	files: TFile[];
	latestMtime: number;
	totalSize: number;
}

export interface ImageBedSections {
	stacks: ImageBedGroup[];
	looseFiles: TFile[];
}

const VIDEO_EXTENSIONS = new Set(["mp4", "webm", "ogg", "mov", "avi", "mkv"]);
const AUDIO_EXTENSIONS = new Set(["mp3", "wav", "ogg", "flac", "aac", "m4a"]);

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
	const ext = extension.toLowerCase();
	if (VIDEO_EXTENSIONS.has(ext)) {
		return "video";
	}
	if (AUDIO_EXTENSIONS.has(ext)) {
		return "music";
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
	const stacks: ImageBedGroup[] = [];
	const looseFiles: TFile[] = [];

	for (const group of groups) {
		if (group.id !== "" && group.files.length > 1) {
			stacks.push(group);
			continue;
		}
		looseFiles.push(...group.files);
	}

	looseFiles.sort((a, b) => b.stat.mtime - a.stat.mtime);
	return { stacks, looseFiles };
}

export function getLatestMtime(files: TFile[]): number {
	return files.reduce((latest, file) => Math.max(latest, file.stat.mtime), 0);
}

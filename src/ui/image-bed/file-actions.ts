import { App, MarkdownView, normalizePath, Notice, TFile } from "obsidian";
import type PicButlerPlugin from "../../main";
import { ensureFolderExists, getUniquePath } from "../../utils/file-utils";
import { collectVaultBacklinks } from "../../utils/references";
import { ConfirmationModal } from "../confirmation-modal";
import { DuplicatesModal } from "../duplicates-modal";
import { PreviewModal } from "../preview-modal";
import { RenameFileModal } from "../rename-modal";
import { StatsModal } from "../stats-modal";

interface AppWithShowInFolder {
	showInFolder?: (path: string) => void;
}

export function openInNewTab(app: App, file: TFile): void {
	void app.workspace.getLeaf("tab").openFile(file);
}

export function openNoteByPath(app: App, notePath: string): void {
	void app.workspace.openLinkText(notePath, "", false);
}

export function canRevealInSystemExplorer(app: App): boolean {
	return typeof (app as unknown as AppWithShowInFolder).showInFolder === "function";
}

export function revealInSystemExplorer(app: App, file: TFile): void {
	(app as unknown as AppWithShowInFolder).showInFolder?.(file.path);
}

export function openRenameModal(
	plugin: PicButlerPlugin,
	file: TFile,
	onRenamed?: (file: TFile) => void
): void {
	new RenameFileModal(plugin.app, plugin, file, onRenamed).open();
}

export async function moveFilesToImageBed(
	plugin: PicButlerPlugin,
	files: TFile[],
	targetBedPath: string,
	targetBedName: string
): Promise<number> {
	if (files.length === 0) {
		return 0;
	}
	const normalizedRoot = normalizePath(targetBedPath);
	await ensureFolderExists(plugin.app.vault, normalizedRoot);
	const backlinks = await collectVaultBacklinks(plugin.app);
	let moved = 0;

	for (const file of files) {
		const desiredPath = normalizePath(`${normalizedRoot}/${file.name}`);
		if (desiredPath === file.path) {
			continue;
		}
		const finalPath = getUniquePath(
			plugin.app.vault,
			desiredPath,
			file.extension,
			undefined,
			file.path
		);
		if (finalPath === file.path) {
			continue;
		}

		const oldName = file.name;
		const oldPath = file.path;
		const refNotes = (backlinks.get(oldPath) ?? []).filter((p) => p.toLowerCase().endsWith(".md"));
		await plugin.app.fileManager.renameFile(file, finalPath);
		for (const notePath of refNotes) {
			const noteFile = plugin.app.vault.getAbstractFileByPath(notePath);
			if (noteFile instanceof TFile) {
				await plugin.organizer.updateLinksInNote(noteFile, oldName, oldPath, file);
			}
		}
		moved++;
	}

	plugin.organizer.invalidateReferenceCache();
	if (moved > 0) {
		new Notice(
			moved === 1
				? `Moved file to “${targetBedName}”.`
				: `Moved ${moved} files to “${targetBedName}”.`
		);
	}
	return moved;
}

function findTargetMarkdownView(app: App): MarkdownView | null {
	const active = app.workspace.getActiveViewOfType(MarkdownView);
	if (active) {
		return active;
	}
	const recentLeaf = app.workspace.getMostRecentLeaf();
	if (recentLeaf?.view instanceof MarkdownView) {
		return recentLeaf.view;
	}
	for (const leaf of app.workspace.getLeavesOfType("markdown")) {
		if (leaf.view instanceof MarkdownView) {
			return leaf.view;
		}
	}
	return null;
}

export function insertMarkdownLinks(app: App, files: TFile[]): boolean {
	if (files.length === 0) {
		return false;
	}
	const view = findTargetMarkdownView(app);
	if (!view || !view.file) {
		new Notice("No active Markdown note found to insert into.");
		return false;
	}
	const sourcePath = view.file.path;
	const text = files.map((file) => app.fileManager.generateMarkdownLink(file, sourcePath)).join("\n");
	view.editor.replaceSelection(text);
	new Notice(
		files.length === 1
			? `Inserted link into “${view.file.basename}”.`
			: `Inserted ${files.length} links into “${view.file.basename}”.`
	);
	return true;
}

export async function copyMarkdownLinks(app: App, files: TFile[]): Promise<void> {
	if (files.length === 0) {
		return;
	}
	const sourcePath = app.workspace.getActiveFile()?.path ?? "";
	const text = files.map((file) => app.fileManager.generateMarkdownLink(file, sourcePath)).join("\n");
	try {
		await navigator.clipboard.writeText(text);
		new Notice(files.length === 1 ? "Link copied to clipboard." : `Copied ${files.length} links to clipboard.`);
	} catch {
		new Notice("Could not access the clipboard.");
	}
}

/** Asks for confirmation (with backlink warnings if referenced), then trashes the files. */
export function confirmTrashFiles(
	plugin: PicButlerPlugin,
	files: TFile[],
	backlinks?: Map<string, string[]>
): Promise<boolean> {
	const message =
		files.length === 1
			? `Delete “${files[0]?.name ?? ""}”? It will be moved to trash.`
			: `Delete ${files.length} selected files? They will be moved to trash.`;

	const referencingSources = new Set<string>();
	let referencedFileCount = 0;
	if (backlinks) {
		for (const file of files) {
			const refs = backlinks.get(file.path) ?? [];
			if (refs.length > 0) {
				referencedFileCount++;
				for (const source of refs) {
					referencingSources.add(source);
				}
			}
		}
	}

	const sortedRefs = Array.from(referencingSources).sort((a, b) =>
		a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" })
	);
	const warningText =
		sortedRefs.length > 0
			? files.length === 1
				? `Referenced in ${sortedRefs.length} note(s) — deleting will leave broken links:`
				: `${referencedFileCount} of these files are referenced in ${sortedRefs.length} note(s):`
			: undefined;

	return new Promise((resolve) => {
		new ConfirmationModal(
			plugin.app,
			message,
			async () => {
				for (const file of files) {
					await plugin.app.fileManager.trashFile(file);
				}
				plugin.organizer.invalidateReferenceCache();
				new Notice(
					files.length === 1
						? `Deleted ${files[0]?.name ?? "file"}.`
						: `Deleted ${files.length} files.`
				);
				resolve(true);
			},
			() => resolve(false),
			{
				title: files.length === 1 ? "Delete file" : "Delete files",
				confirmText: "Delete",
				isDanger: true,
				warningText,
				details: sortedRefs.length > 0 ? sortedRefs : undefined,
			}
		).open();
	});
}

export async function previewAndClearUnusedFiles(
	plugin: PicButlerPlugin,
	imageBedPath?: string,
	onDone?: () => void
): Promise<void> {
	const result = await plugin.organizer.clearUnusedFiles(true, imageBedPath);
	if (!result || result.filesToDelete.length === 0) {
		return;
	}
	new PreviewModal(
		plugin.app,
		"Clear unused files",
		result.filesToDelete.map((file) => ({ label: file.path, file })),
		async (selectedFiles) => {
			await plugin.organizer.trashFilesAndCleanup(selectedFiles, imageBedPath);
			onDone?.();
		},
		{
			selectable: true,
			confirmText: "Delete",
			isDanger: true,
		}
	).open();
}

export async function openStatisticsModal(
	plugin: PicButlerPlugin,
	imageBedPath?: string,
	onChanged?: () => void
): Promise<void> {
	const stats = await plugin.organizer.collectStatistics(imageBedPath);
	if (!stats) {
		return;
	}
	new StatsModal(plugin.app, plugin, stats, {
		onClearUnused: () => void previewAndClearUnusedFiles(plugin, imageBedPath, onChanged),
		onFindDuplicates: () => void openDuplicatesModal(plugin, imageBedPath, onChanged),
	}).open();
}

export async function openDuplicatesModal(
	plugin: PicButlerPlugin,
	imageBedPath?: string,
	onChanged?: () => void
): Promise<void> {
	const result = await plugin.organizer.findDuplicateGroups(imageBedPath);
	if (!result) {
		return;
	}
	if (result.groups.length === 0) {
		const skippedMsg =
			result.skippedLargeFiles > 0
				? ` (${result.skippedLargeFiles} files over 100 MB were skipped)`
				: "";
		new Notice(`PicButler: No duplicate files found.${skippedMsg}`);
		return;
	}
	new DuplicatesModal(plugin.app, plugin, result, onChanged).open();
}

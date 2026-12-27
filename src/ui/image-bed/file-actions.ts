import { App, MarkdownView, Notice, TFile } from "obsidian";
import type PicButlerPlugin from "../../main";
import { ConfirmationModal } from "../confirmation-modal";
import { PreviewModal } from "../preview-modal";

export function openInNewTab(app: App, file: TFile): void {
	void app.workspace.getLeaf("tab").openFile(file);
}

export function openNoteByPath(app: App, notePath: string): void {
	void app.workspace.openLinkText(notePath, "", false);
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

/** Asks for confirmation, then trashes the files. Resolves true once deletion finished. */
export function confirmTrashFiles(plugin: PicButlerPlugin, files: TFile[]): Promise<boolean> {
	const message = files.length === 1
		? `Delete “${files[0]?.name ?? ""}”? It will be moved to trash.`
		: `Delete ${files.length} selected files? They will be moved to trash.`;

	return new Promise((resolve) => {
		new ConfirmationModal(
			plugin.app,
			message,
			async () => {
				for (const file of files) {
					await plugin.app.fileManager.trashFile(file);
				}
				new Notice(files.length === 1 ? `Deleted ${files[0]?.name ?? "file"}.` : `Deleted ${files.length} files.`);
				resolve(true);
			},
			() => resolve(false),
			{
				title: files.length === 1 ? "Delete file" : "Delete files",
				confirmText: "Delete",
				isDanger: true,
			}
		).open();
	});
}

export async function previewAndClearUnusedFiles(
	plugin: PicButlerPlugin,
	imageBedPath: string,
	onDone: () => void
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
			if (selectedFiles.length === result.filesToDelete.length) {
				await plugin.organizer.clearUnusedFiles(false, imageBedPath);
			} else {
				for (const file of selectedFiles) {
					await plugin.app.fileManager.trashFile(file);
				}
				new Notice(`Deleted ${selectedFiles.length} unused file(s).`);
			}
			onDone();
		},
		{
			selectable: true,
			confirmText: "Delete",
			isDanger: true,
		}
	).open();
}

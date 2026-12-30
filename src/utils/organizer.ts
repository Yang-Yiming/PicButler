import { App, Editor, MarkdownView, Notice, normalizePath, TAbstractFile, TFile, TFolder } from "obsidian";
import PicButlerPlugin from "../main";
import { applySurgicalUpdate } from "./editor-utils";
import { ensureFolderExists, getUniquePath, isExtensionAllowed } from "./file-utils";
import { getAllLinksInText, getBatchUpdatedContent, generateNewName, getUpdatedContent } from "./image-processor";
import { Logger } from "./logger";
import { matchesAnyPattern } from "./path-matcher";
import { collectVaultBacklinks } from "./references";
import { getConfiguredImageBedPaths, getNestedChildBedPaths } from "./routing";

export interface ReorganizePlanItem {
	file: TFile;
	oldPath: string;
	newPath: string;
	bedRootPath: string;
	referencingNotePaths: string[];
}

export interface ImageBedStatistics {
	bedLabel: string;
	scannedBeds: string[];
	totalFiles: number;
	totalSize: number;
	unusedFiles: TFile[];
	unusedSize: number;
	recentCount: number;
	extensionStats: Array<{ ext: string; count: number; size: number }>;
}

export interface DuplicateGroup {
	hash: string;
	size: number;
	files: TFile[];
}

export interface DuplicateScanResult {
	groups: DuplicateGroup[];
	skippedLargeFiles: number;
	totalReclaimableBytes: number;
}

export class FileOrganizer {
	app: App;
	plugin!: PicButlerPlugin;
	private isOperating = false;
	private backlinksCache: { data: Map<string, string[]>; timestamp: number } | null = null;
	private static readonly CACHE_TTL_MS = 5000;
	private static readonly MAX_DUPLICATE_FILE_SIZE = 100 * 1024 * 1024;

	constructor(app: App, plugin: PicButlerPlugin) {
		this.app = app;
		this.plugin = plugin;
	}

	invalidateReferenceCache(): void {
		this.backlinksCache = null;
	}

	async organizeFile(
		file: TFile,
		activeNote?: TFile | null,
		editor?: Editor,
		skipEditorUpdate = false
	): Promise<{ oldName: string; oldPath: string; file: TFile } | null> {
		if (!this.isAllowed(file)) {
			return null;
		}

		if (!this.app.vault.getAbstractFileByPath(file.path)) {
			Logger.warn(`File ${file.path} no longer exists.`);
			return null;
		}

		const routeDecision = this.plugin.resolveRouteForFile(file, activeNote);
		if (routeDecision.type !== "route") {
			Logger.debug(`File ${file.path} was skipped by routing.`, routeDecision);
			return null;
		}

		const imageBedPath = normalizePath(routeDecision.imageBedPath);
		const oldName = file.name;
		const oldPath = file.path;
		const newName = generateNewName(file, this.plugin.settings.namingRule, activeNote);
		const targetPath = normalizePath(`${imageBedPath}/${newName}.${file.extension}`);

		if (targetPath === file.path) {
			return null;
		}

		const finalPath = getUniquePath(this.app.vault, targetPath, file.extension, undefined, file.path);
		if (finalPath === file.path) {
			return null;
		}

		await ensureFolderExists(this.app.vault, finalPath.substring(0, finalPath.lastIndexOf("/")));

		try {
			await this.app.fileManager.renameFile(file, finalPath);
			this.invalidateReferenceCache();

			if (editor && activeNote && !skipEditorUpdate) {
				try {
					this.replaceLinkInEditor(editor, oldName, oldPath, file, activeNote);
				} catch (updateError) {
					Logger.error("Failed to update links in the editor after moving a file.", updateError);
					new Notice(
						`PicButler: File moved successfully, but links in the current note could not be updated. Update the link to ${file.name} manually.`,
						8000
					);
				}
			}

			new Notice(`PicButler: Moved ${oldName} to ${finalPath}.`);
			return { oldName, oldPath, file };
		} catch (error) {
			Logger.error(`Failed to move ${oldName} to ${finalPath}.`, error);
			const errorMsg = error instanceof Error ? error.message : String(error);
			new Notice(
				`PicButler: Failed to organize ${oldName}. ${errorMsg}\n\nTip: Check whether the file is locked or whether you have write permissions.`,
				8000
			);
			return null;
		}
	}

	async organizeFiles(files: TFile[], activeNote: TFile, editor: Editor): Promise<void> {
		if (!this.acquireLock()) {
			return;
		}

		try {
			const processedFiles: Array<{ oldName: string; oldPath: string; file: TFile }> = [];

			for (const file of files) {
				const result = await this.organizeFile(file, activeNote, editor, true);
				if (result) {
					processedFiles.push(result);
				}
			}

			if (processedFiles.length === 0) {
				return;
			}

			const content = editor.getValue();
			const newContent = getBatchUpdatedContent(
				content,
				processedFiles.map((item) => ({
					oldName: item.oldName,
					oldPath: item.oldPath,
					newFile: item.file,
				})),
				activeNote,
				this.app.fileManager.generateMarkdownLink.bind(this.app.fileManager)
			);

			applySurgicalUpdate(editor, newContent);
			new Notice(`PicButler: Organized ${processedFiles.length} files.`);
		} finally {
			this.releaseLock();
		}
	}

	getAttachmentsInNote(note: TFile, content: string): Set<TFile> {
		const attachments = new Set<TFile>();
		const resolvedLinks = this.app.metadataCache.resolvedLinks[note.path] || {};

		for (const path in resolvedLinks) {
			const file = this.app.vault.getAbstractFileByPath(path);
			if (file instanceof TFile && this.isAllowed(file)) {
				attachments.add(file);
			}
		}

		for (const linkPath of getAllLinksInText(content)) {
			const file = this.app.metadataCache.getFirstLinkpathDest(linkPath, note.path);
			if (file instanceof TFile && this.isAllowed(file)) {
				attachments.add(file);
			}
		}

		return attachments;
	}

	async updateLinksInNote(note: TFile, oldName: string, oldPath: string, newFile: TFile): Promise<void> {
		const openView = this.findOpenMarkdownView(note.path);
		if (openView) {
			const content = openView.editor.getValue();
			const newContent = getUpdatedContent(
				content,
				oldName,
				newFile,
				note,
				this.app.fileManager.generateMarkdownLink.bind(this.app.fileManager),
				oldPath
			);
			if (content !== newContent) {
				applySurgicalUpdate(openView.editor, newContent);
			}
			return;
		}

		const content = await this.app.vault.read(note);
		const newContent = getUpdatedContent(
			content,
			oldName,
			newFile,
			note,
			this.app.fileManager.generateMarkdownLink.bind(this.app.fileManager),
			oldPath
		);

		if (content !== newContent) {
			await this.app.vault.modify(note, newContent);
		}
	}

	isAllowed(file: TFile): boolean {
		return isExtensionAllowed(file.extension, this.plugin.allowedExtensionsSet);
	}

	async clearUnusedFiles(
		dryRun = false,
		targetImageBedPath?: string
	): Promise<{ filesToDelete: TFile[] } | void> {
		if (!this.acquireLock()) {
			return;
		}

		try {
			return await this.clearUnusedFilesInternal(dryRun, targetImageBedPath);
		} finally {
			this.releaseLock();
		}
	}

	/**
	 * Deletes an exact user-confirmed list of files and removes any empty folders left behind
	 * under the affected image bed root(s).
	 */
	async trashFilesAndCleanup(files: TFile[], targetImageBedPath?: string): Promise<number> {
		if (files.length === 0) {
			return 0;
		}
		if (!this.acquireLock()) {
			return 0;
		}

		try {
			let deletedCount = 0;
			const affectedRoots = new Set<string>();
			const targetRoots = this.getTargetBedRoots(targetImageBedPath);

			for (const file of files) {
				const existing = this.app.vault.getAbstractFileByPath(file.path);
				if (!(existing instanceof TFile)) {
					continue;
				}
				const owningRoot = this.findOwningBedRoot(file.path, targetRoots);
				await this.trashAbstractFile(existing);
				deletedCount++;
				if (owningRoot) {
					affectedRoots.add(owningRoot);
				}
			}

			this.invalidateReferenceCache();
			for (const rootPath of affectedRoots) {
				await this.removeEmptyFolders(rootPath, rootPath);
			}

			if (deletedCount > 0) {
				new Notice(`PicButler: Deleted ${deletedCount} unused file(s).`);
			}
			return deletedCount;
		} finally {
			this.releaseLock();
		}
	}

	async reorganizeAllFiles(
		dryRun = false,
		targetImageBedPath?: string
	): Promise<{ filesToMove: ReorganizePlanItem[] } | void> {
		if (!this.acquireLock()) {
			return;
		}

		try {
			return await this.reorganizeAllFilesInternal(dryRun, targetImageBedPath);
		} finally {
			this.releaseLock();
		}
	}

	/**
	 * Applies an already-previewed list of reorganization moves verbatim,
	 * avoiding re-randomization of {{rand}}/{{time}} placeholders.
	 */
	async applyReorganization(items: ReorganizePlanItem[]): Promise<number> {
		if (items.length === 0) {
			return 0;
		}
		if (!this.acquireLock()) {
			return 0;
		}

		try {
			let movedCount = 0;
			const affectedRoots = new Set<string>();

			for (const item of items) {
				const existing = this.app.vault.getAbstractFileByPath(item.file.path);
				if (!(existing instanceof TFile)) {
					continue;
				}
				const oldName = existing.name;
				const oldPath = existing.path;
				const finalPath = getUniquePath(
					this.app.vault,
					item.newPath,
					existing.extension,
					undefined,
					existing.path
				);
				if (finalPath === existing.path) {
					continue;
				}

				try {
					const parentDir = finalPath.includes("/")
						? finalPath.substring(0, finalPath.lastIndexOf("/"))
						: "";
					if (parentDir) {
						await ensureFolderExists(this.app.vault, parentDir);
					}
					await this.app.fileManager.renameFile(existing, finalPath);
					movedCount++;
					affectedRoots.add(item.bedRootPath);

					for (const notePath of item.referencingNotePaths) {
						const noteFile = this.app.vault.getAbstractFileByPath(notePath);
						if (noteFile instanceof TFile && noteFile.extension.toLowerCase() === "md") {
							await this.updateLinksInNote(noteFile, oldName, oldPath, existing);
						}
					}
				} catch (error) {
					Logger.error(`Failed to reorganize ${oldPath} to ${finalPath}.`, error);
					const errorMsg = error instanceof Error ? error.message : String(error);
					new Notice(`PicButler: Failed to reorganize ${oldName}. ${errorMsg}`, 6000);
				}
			}

			this.invalidateReferenceCache();
			if (movedCount > 0) {
				for (const rootPath of affectedRoots) {
					await this.removeEmptyFolders(rootPath, rootPath);
				}
				new Notice(`PicButler: Reorganized ${movedCount} file(s).`);
			} else {
				new Notice("No files needed reorganizing.");
			}
			return movedCount;
		} finally {
			this.releaseLock();
		}
	}

	async collectStatistics(targetImageBedPath?: string): Promise<ImageBedStatistics | null> {
		if (!this.acquireLock()) {
			return null;
		}

		try {
			return await this.collectStatisticsInternal(targetImageBedPath);
		} finally {
			this.releaseLock();
		}
	}

	async findDuplicateGroups(targetImageBedPath?: string): Promise<DuplicateScanResult | null> {
		if (!this.acquireLock()) {
			return null;
		}

		try {
			return await this.findDuplicatesInternal(targetImageBedPath);
		} finally {
			this.releaseLock();
		}
	}

	/**
	 * Redirects all Markdown/HTML references from `removeFiles` to `keepFile`,
	 * then trashes `removeFiles` and cleans up empty folders.
	 */
	async mergeDuplicateGroup(keepFile: TFile, removeFiles: TFile[]): Promise<number> {
		const targets = removeFiles.filter((file) => file.path !== keepFile.path);
		if (targets.length === 0) {
			return 0;
		}
		if (!this.acquireLock()) {
			return 0;
		}

		try {
			const backlinks = await this.collectVaultBacklinksCached(true);
			const affectedRoots = new Set<string>();
			const targetRoots = this.getTargetBedRoots();
			let removedCount = 0;

			for (const dupFile of targets) {
				const notePaths = backlinks.get(dupFile.path) ?? [];
				for (const notePath of notePaths) {
					const noteFile = this.app.vault.getAbstractFileByPath(notePath);
					if (noteFile instanceof TFile && noteFile.extension.toLowerCase() === "md") {
						await this.updateLinksInNote(noteFile, dupFile.name, dupFile.path, keepFile);
					}
				}
				const existing = this.app.vault.getAbstractFileByPath(dupFile.path);
				if (existing instanceof TFile) {
					const owningRoot = this.findOwningBedRoot(existing.path, targetRoots);
					await this.trashAbstractFile(existing);
					removedCount++;
					if (owningRoot) {
						affectedRoots.add(owningRoot);
					}
				}
			}

			this.invalidateReferenceCache();
			for (const rootPath of affectedRoots) {
				await this.removeEmptyFolders(rootPath, rootPath);
			}
			return removedCount;
		} finally {
			this.releaseLock();
		}
	}

	async findDuplicates(targetImageBedPath?: string): Promise<void> {
		const result = await this.findDuplicateGroups(targetImageBedPath);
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

		let message = `Found ${result.groups.length} duplicate group(s):\n\n`;
		for (let index = 0; index < Math.min(result.groups.length, 5); index++) {
			const group = result.groups[index];
			if (!group) {
				continue;
			}
			message += `Group ${index + 1} (${group.files.length} files):\n`;
			for (const file of group.files) {
				message += `  - ${file.path}\n`;
			}
			message += "\n";
		}

		if (result.groups.length > 5) {
			message += `... and ${result.groups.length - 5} more group(s)`;
		}
		if (result.skippedLargeFiles > 0) {
			message += `\n(${result.skippedLargeFiles} files over 100 MB were skipped)`;
		}

		new Notice(message, 15000);
		Logger.info("Duplicate detection completed.", { duplicateGroups: result.groups.length });
	}

	async showStatistics(targetImageBedPath?: string): Promise<void> {
		const stats = await this.collectStatistics(targetImageBedPath);
		if (!stats) {
			return;
		}

		const extBreakdown = stats.extensionStats
			.map(({ ext, count }) => `  ${ext}: ${count}`)
			.join("\n");

		const message =
			`PicButler statistics\n\n` +
			`Total files: ${stats.totalFiles}\n` +
			`Total size: ${this.formatSize(stats.totalSize)}\n` +
			`Unused files: ${stats.unusedFiles.length}\n` +
			`Recently added (7 days): ${stats.recentCount}\n\n` +
			`File types:\n${extBreakdown}`;

		new Notice(message, 10000);
		Logger.info("Statistics displayed.", {
			totalFiles: stats.totalFiles,
			totalSize: stats.totalSize,
			unusedCount: stats.unusedFiles.length,
		});
	}

	private acquireLock(): boolean {
		if (this.isOperating) {
			new Notice("Another operation is already in progress. Please wait.");
			return false;
		}
		this.isOperating = true;
		return true;
	}

	private releaseLock(): void {
		this.isOperating = false;
	}

	private findOpenMarkdownView(notePath: string): MarkdownView | null {
		const leaves = this.app.workspace.getLeavesOfType?.("markdown") ?? [];
		for (const leaf of leaves) {
			if (leaf.view instanceof MarkdownView && leaf.view.file?.path === notePath) {
				return leaf.view;
			}
		}
		return null;
	}

	private replaceLinkInEditor(
		editor: Editor,
		oldName: string,
		oldPath: string,
		newFile: TFile,
		activeNote: TFile | null
	): void {
		if (!activeNote) {
			return;
		}

		const content = editor.getValue();
		const newContent = getUpdatedContent(
			content,
			oldName,
			newFile,
			activeNote,
			this.app.fileManager.generateMarkdownLink.bind(this.app.fileManager),
			oldPath
		);

		if (content !== newContent) {
			applySurgicalUpdate(editor, newContent);
		}
	}

	private async collectVaultBacklinksCached(forceRefresh = false): Promise<Map<string, string[]>> {
		if (
			!forceRefresh &&
			this.backlinksCache &&
			Date.now() - this.backlinksCache.timestamp < FileOrganizer.CACHE_TTL_MS
		) {
			return this.backlinksCache.data;
		}

		const data = await collectVaultBacklinks(this.app);
		this.backlinksCache = { data, timestamp: Date.now() };
		return data;
	}

	private getTargetBedRoots(targetImageBedPath?: string): string[] {
		if (targetImageBedPath !== undefined) {
			return [normalizePath(targetImageBedPath)];
		}
		return getConfiguredImageBedPaths(this.plugin.settings);
	}

	private findOwningBedRoot(filePath: string, candidateRoots: readonly string[]): string | null {
		const normalizedFile = normalizePath(filePath);
		let bestMatch: string | null = null;
		for (const root of candidateRoots) {
			const normalizedRoot = normalizePath(root);
			if (normalizedFile === normalizedRoot || normalizedFile.startsWith(`${normalizedRoot}/`)) {
				if (!bestMatch || normalizedRoot.length > bestMatch.length) {
					bestMatch = normalizedRoot;
				}
			}
		}
		return bestMatch;
	}

	private getAllProtectedPatterns(): string[] {
		const patterns = [...(this.plugin.settings.excludePatterns ?? [])];
		for (const sub of this.plugin.settings.subImageBeds ?? []) {
			if (sub.enabled && Array.isArray(sub.protectedPatterns)) {
				patterns.push(...sub.protectedPatterns);
			}
		}
		return patterns;
	}

	private getScannedImageBedEntries(targetImageBedPath?: string): {
		roots: string[];
		foundAnyFolder: boolean;
		entries: Array<{ file: TFile; bedRootPath: string }>;
	} {
		const allConfiguredBeds = getConfiguredImageBedPaths(this.plugin.settings);
		const roots = this.getTargetBedRoots(targetImageBedPath);
		const protectedPatterns = this.getAllProtectedPatterns();
		const seenPaths = new Set<string>();
		const entries: Array<{ file: TFile; bedRootPath: string }> = [];
		let foundAnyFolder = false;

		for (const rootPath of roots) {
			const folder = this.app.vault.getAbstractFileByPath(rootPath);
			if (!(folder instanceof TFolder)) {
				continue;
			}
			foundAnyFolder = true;
			const nestedChildren = getNestedChildBedPaths(rootPath, allConfiguredBeds);
			const files: TFile[] = [];
			this.collectFiles(folder, files, nestedChildren, protectedPatterns);
			for (const file of files) {
				if (!seenPaths.has(file.path)) {
					seenPaths.add(file.path);
					entries.push({ file, bedRootPath: rootPath });
				}
			}
		}

		return { roots, foundAnyFolder, entries };
	}

	private async clearUnusedFilesInternal(
		dryRun: boolean,
		targetImageBedPath?: string
	): Promise<{ filesToDelete: TFile[] } | void> {
		const { foundAnyFolder, entries } = this.getScannedImageBedEntries(targetImageBedPath);
		if (!foundAnyFolder) {
			new Notice("Image bed folder not found.");
			return;
		}
		if (entries.length === 0) {
			new Notice("No files found in the image bed.");
			return;
		}

		const backlinks = await this.collectVaultBacklinksCached();
		const now = Date.now();
		const filesToDelete: TFile[] = [];
		const affectedRoots = new Set<string>();
		let deletedCount = 0;
		const safetyBufferMs = (this.plugin.settings.safetyBufferMinutes ?? 0) * 60 * 1000;

		for (const { file, bedRootPath } of entries) {
			if (!file.path.startsWith(`${bedRootPath}/`) && file.path !== bedRootPath) {
				continue;
			}
			if (now - file.stat.mtime < safetyBufferMs) {
				continue;
			}
			if ((backlinks.get(file.path)?.length ?? 0) > 0) {
				continue;
			}

			if (dryRun) {
				filesToDelete.push(file);
			} else {
				await this.trashAbstractFile(file);
				deletedCount++;
				affectedRoots.add(bedRootPath);
			}
		}

		if (dryRun) {
			if (filesToDelete.length === 0) {
				new Notice("No unused files would be deleted.");
			}
			return { filesToDelete };
		}

		this.invalidateReferenceCache();
		if (deletedCount > 0) {
			for (const rootPath of affectedRoots) {
				await this.removeEmptyFolders(rootPath, rootPath);
			}
			new Notice(`PicButler: Cleared ${deletedCount} unused files from the image bed.`);
			return;
		}

		new Notice("No unused files found in the image bed.");
	}

	private async reorganizeAllFilesInternal(
		dryRun: boolean,
		targetImageBedPath?: string
	): Promise<{ filesToMove: ReorganizePlanItem[] } | void> {
		const { foundAnyFolder, entries } = this.getScannedImageBedEntries(targetImageBedPath);
		if (!foundAnyFolder) {
			new Notice("Image bed folder not found.");
			return;
		}
		if (entries.length === 0) {
			new Notice("No files found in the image bed.");
			return;
		}

		if (!dryRun) {
			new Notice(`PicButler: Reorganizing ${entries.length} files...`);
		}

		const backlinks = await this.collectVaultBacklinksCached();
		const plannedPaths = new Set<string>();
		const filesToMove: ReorganizePlanItem[] = [];
		const affectedRoots = new Set<string>();
		let movedCount = 0;

		for (const { file, bedRootPath } of entries) {
			const referencingNotePaths = (backlinks.get(file.path) ?? []).filter((notePath) =>
				notePath.toLowerCase().endsWith(".md")
			);
			const firstNotePath = referencingNotePaths[0];
			const firstNoteObj = firstNotePath ? this.app.vault.getAbstractFileByPath(firstNotePath) : null;
			const activeNote = firstNoteObj instanceof TFile ? firstNoteObj : null;

			const oldName = file.name;
			const oldPath = file.path;
			const newName = generateNewName(file, this.plugin.settings.namingRule, activeNote);
			const targetPath = normalizePath(`${bedRootPath}/${newName}.${file.extension}`);

			if (targetPath === file.path) {
				plannedPaths.add(file.path);
				continue;
			}

			const finalPath = getUniquePath(
				this.app.vault,
				targetPath,
				file.extension,
				plannedPaths,
				file.path
			);
			if (finalPath === file.path) {
				plannedPaths.add(file.path);
				continue;
			}

			plannedPaths.add(finalPath);

			if (dryRun) {
				filesToMove.push({ file, oldPath, newPath: finalPath, bedRootPath, referencingNotePaths });
				continue;
			}

			try {
				const parentDir = finalPath.includes("/")
					? finalPath.substring(0, finalPath.lastIndexOf("/"))
					: "";
				if (parentDir) {
					await ensureFolderExists(this.app.vault, parentDir);
				}
				await this.app.fileManager.renameFile(file, finalPath);
				movedCount++;
				affectedRoots.add(bedRootPath);

				for (const notePath of referencingNotePaths) {
					const noteFile = this.app.vault.getAbstractFileByPath(notePath);
					if (noteFile instanceof TFile) {
						await this.updateLinksInNote(noteFile, oldName, oldPath, file);
					}
				}
			} catch (error) {
				Logger.error(`Failed to reorganize ${file.path} to ${finalPath}.`, error);
				const errorMsg = error instanceof Error ? error.message : String(error);
				new Notice(`PicButler: Failed to reorganize ${file.name}. ${errorMsg}`, 6000);
			}
		}

		if (dryRun) {
			if (filesToMove.length === 0) {
				new Notice("No files would be reorganized.");
			}
			return { filesToMove };
		}

		this.invalidateReferenceCache();
		if (movedCount > 0) {
			for (const rootPath of affectedRoots) {
				await this.removeEmptyFolders(rootPath, rootPath);
			}
			new Notice(`PicButler: Successfully reorganized ${movedCount} files.`);
			return;
		}

		new Notice("No files need reorganizing.");
	}

	private async removeEmptyFolders(folderPath: string, rootImageBedPath?: string): Promise<void> {
		const normalizedPath = normalizePath(folderPath);
		const rootPath = normalizePath(rootImageBedPath ?? this.plugin.settings.imageBedPath);
		const folder = this.app.vault.getAbstractFileByPath(normalizedPath);

		if (!(folder instanceof TFolder)) {
			return;
		}

		const nestedBeds = getNestedChildBedPaths(rootPath, getConfiguredImageBedPaths(this.plugin.settings));
		for (const child of [...folder.children]) {
			if (child instanceof TFolder) {
				const childNorm = normalizePath(child.path);
				if (nestedBeds.includes(childNorm)) {
					continue;
				}
				await this.removeEmptyFolders(child.path, rootPath);
			}
		}

		if (folder.children.length === 0 && normalizedPath !== rootPath) {
			await this.trashAbstractFile(folder);
		}
	}

	private collectFiles(
		folder: TFolder,
		files: TFile[],
		excludedFolders: readonly string[],
		protectedPatterns: readonly string[]
	): void {
		for (const child of folder.children) {
			if (child instanceof TFile) {
				if (this.isAllowed(child) && !matchesAnyPattern(child.path, protectedPatterns)) {
					files.push(child);
				}
				continue;
			}

			if (child instanceof TFolder) {
				const normalizedChildPath = normalizePath(child.path);
				if (excludedFolders.includes(normalizedChildPath)) {
					continue;
				}
				this.collectFiles(child, files, excludedFolders, protectedPatterns);
			}
		}
	}

	private async hashFile(file: TFile): Promise<string> {
		const content = await this.app.vault.readBinary(file);
		const hashBuffer = await crypto.subtle.digest("SHA-256", content);
		return Array.from(new Uint8Array(hashBuffer))
			.map((byte) => byte.toString(16).padStart(2, "0"))
			.join("");
	}

	private async findDuplicatesInternal(targetImageBedPath?: string): Promise<DuplicateScanResult | null> {
		const { foundAnyFolder, entries } = this.getScannedImageBedEntries(targetImageBedPath);
		if (!foundAnyFolder) {
			new Notice("Image bed folder not found.");
			return null;
		}
		if (entries.length === 0) {
			new Notice("No files found in the image bed.");
			return null;
		}

		const sizeGroups = new Map<number, TFile[]>();
		let skippedLargeFiles = 0;

		for (const { file } of entries) {
			if (file.stat.size > FileOrganizer.MAX_DUPLICATE_FILE_SIZE) {
				skippedLargeFiles++;
				continue;
			}

			const bucket = sizeGroups.get(file.stat.size);
			if (bucket) {
				bucket.push(file);
			} else {
				sizeGroups.set(file.stat.size, [file]);
			}
		}

		const groups: DuplicateGroup[] = [];
		let totalReclaimableBytes = 0;

		for (const [size, files] of sizeGroups.entries()) {
			if (files.length <= 1) {
				continue;
			}

			const hashGroups = new Map<string, TFile[]>();
			for (const file of files) {
				try {
					const hash = await this.hashFile(file);
					const bucket = hashGroups.get(hash);
					if (bucket) {
						bucket.push(file);
					} else {
						hashGroups.set(hash, [file]);
					}
				} catch (error) {
					Logger.error(`Failed to read file ${file.path} for duplicate detection.`, error);
				}
			}

			for (const [hash, groupFiles] of hashGroups.entries()) {
				if (groupFiles.length > 1) {
					groups.push({ hash, size, files: groupFiles });
					totalReclaimableBytes += size * (groupFiles.length - 1);
				}
			}
		}

		groups.sort((a, b) => b.size * (b.files.length - 1) - a.size * (a.files.length - 1));
		return { groups, skippedLargeFiles, totalReclaimableBytes };
	}

	private async collectStatisticsInternal(targetImageBedPath?: string): Promise<ImageBedStatistics | null> {
		const { roots, foundAnyFolder, entries } = this.getScannedImageBedEntries(targetImageBedPath);
		if (!foundAnyFolder) {
			new Notice("Image bed folder not found.");
			return null;
		}
		if (entries.length === 0) {
			new Notice("No files found in the image bed.");
			return null;
		}

		let totalSize = 0;
		const extMap = new Map<string, { count: number; size: number }>();
		const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
		let recentCount = 0;

		for (const { file } of entries) {
			totalSize += file.stat.size;
			const ext = file.extension.toLowerCase();
			const existing = extMap.get(ext);
			if (existing) {
				existing.count++;
				existing.size += file.stat.size;
			} else {
				extMap.set(ext, { count: 1, size: file.stat.size });
			}
			if (file.stat.ctime > sevenDaysAgo) {
				recentCount++;
			}
		}

		const backlinks = await this.collectVaultBacklinksCached();
		const unusedFiles: TFile[] = [];
		let unusedSize = 0;
		for (const { file } of entries) {
			if ((backlinks.get(file.path)?.length ?? 0) === 0) {
				unusedFiles.push(file);
				unusedSize += file.stat.size;
			}
		}

		const extensionStats = Array.from(extMap.entries())
			.map(([ext, data]) => ({ ext, count: data.count, size: data.size }))
			.sort((a, b) => b.size - a.size || b.count - a.count);

		const bedLabel =
			targetImageBedPath !== undefined
				? normalizePath(targetImageBedPath)
				: roots.length > 1
					? `All image beds (${roots.length})`
					: roots[0] ?? this.plugin.settings.imageBedPath;

		return {
			bedLabel,
			scannedBeds: roots,
			totalFiles: entries.length,
			totalSize,
			unusedFiles,
			unusedSize,
			recentCount,
			extensionStats,
		};
	}

	private async trashAbstractFile(file: TAbstractFile): Promise<void> {
		await this.app.fileManager.trashFile(file);
	}

	private formatSize(bytes: number): string {
		if (bytes < 1024) {
			return `${bytes} B`;
		}
		if (bytes < 1024 * 1024) {
			return `${(bytes / 1024).toFixed(2)} KB`;
		}
		return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
	}
}

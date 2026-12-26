import { App, Editor, Notice, normalizePath, TAbstractFile, TFile, TFolder } from "obsidian";
import PicButlerPlugin from "../main";
import { applySurgicalUpdate } from "./editor-utils";
import { ensureFolderExists, getUniquePath, isExtensionAllowed } from "./file-utils";
import { getAllLinksInText, getBatchUpdatedContent, generateNewName, getUpdatedContent } from "./image-processor";
import { Logger } from "./logger";
import { matchesAnyPattern } from "./path-matcher";

interface LinkEntry {
	link: string;
}

interface CachedFileLinks {
	embeds?: LinkEntry[];
	links?: LinkEntry[];
}

interface CanvasNode {
	file?: string;
}

interface CanvasData {
	nodes?: CanvasNode[];
}

interface BacklinksData {
	data?: Record<string, unknown>;
}

interface MetadataCacheWithBacklinks {
	getBacklinksForFile?: (file: TFile) => BacklinksData | Record<string, unknown> | undefined;
}

export class FileOrganizer {
	app: App;
	plugin!: PicButlerPlugin;
	private isOperating = false;
	private usedFilePathsCache: { data: Set<string>; timestamp: number } | null = null;
	private static readonly CACHE_TTL_MS = 5000;
	private static readonly MAX_DUPLICATE_FILE_SIZE = 100 * 1024 * 1024;

	constructor(app: App, plugin: PicButlerPlugin) {
		this.app = app;
		this.plugin = plugin;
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

		const finalPath = getUniquePath(this.app.vault, targetPath, file.extension);
		if (finalPath === file.path) {
			return null;
		}

		await ensureFolderExists(this.app.vault, finalPath.substring(0, finalPath.lastIndexOf("/")));

		try {
			await this.app.fileManager.renameFile(file, finalPath);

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

	async reorganizeAllFiles(
		dryRun = false,
		targetImageBedPath?: string
	): Promise<{ filesToMove: Array<{ file: TFile; oldPath: string; newPath: string }> } | void> {
		if (!this.acquireLock()) {
			return;
		}

		try {
			return await this.reorganizeAllFilesInternal(dryRun, targetImageBedPath);
		} finally {
			this.releaseLock();
		}
	}

	async findDuplicates(targetImageBedPath?: string): Promise<void> {
		if (!this.acquireLock()) {
			return;
		}

		try {
			await this.findDuplicatesInternal(targetImageBedPath);
		} finally {
			this.releaseLock();
		}
	}

	async showStatistics(targetImageBedPath?: string): Promise<void> {
		if (!this.acquireLock()) {
			return;
		}

		try {
			await this.showStatisticsInternal(targetImageBedPath);
		} finally {
			this.releaseLock();
		}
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

	private async collectUsedFilePaths(): Promise<Set<string>> {
		if (
			this.usedFilePathsCache &&
			Date.now() - this.usedFilePathsCache.timestamp < FileOrganizer.CACHE_TTL_MS
		) {
			return this.usedFilePathsCache.data;
		}

		const result = await this.collectUsedFilePathsInternal();
		this.usedFilePathsCache = { data: result, timestamp: Date.now() };
		return result;
	}

	private async collectUsedFilePathsInternal(): Promise<Set<string>> {
		const usedFiles = new Set<string>();
		const resolvedLinks = this.app.metadataCache.resolvedLinks;

		for (const notePath in resolvedLinks) {
			for (const linkPath in resolvedLinks[notePath]) {
				const dest = this.app.metadataCache.getFirstLinkpathDest(linkPath, notePath);
				if (dest) {
					usedFiles.add(dest.path);
				}
			}
		}

		for (const fileToScan of this.app.vault.getMarkdownFiles()) {
			const cache = this.app.metadataCache.getFileCache?.(fileToScan) as CachedFileLinks | null | undefined;
			if (cache) {
				this.addCachedLinks(usedFiles, fileToScan, cache.embeds);
				this.addCachedLinks(usedFiles, fileToScan, cache.links);
			}

			const content = await this.app.vault.cachedRead(fileToScan);
			for (const linkPath of getAllLinksInText(content)) {
				const file = this.app.metadataCache.getFirstLinkpathDest(linkPath, fileToScan.path);
				if (file) {
					usedFiles.add(file.path);
				}
			}
		}

		const canvasFiles = this.app.vault.getFiles().filter((file) => file.extension === "canvas");
		for (const canvasFile of canvasFiles) {
			try {
				const content = await this.app.vault.cachedRead(canvasFile);
				const data = JSON.parse(content) as CanvasData;
				if (!Array.isArray(data.nodes)) {
					continue;
				}

				for (const node of data.nodes) {
					if (typeof node.file !== "string") {
						continue;
					}

					const dest = this.app.metadataCache.getFirstLinkpathDest(node.file, canvasFile.path);
					if (dest) {
						usedFiles.add(dest.path);
						continue;
					}

					const direct = this.app.vault.getAbstractFileByPath(node.file);
					if (direct instanceof TFile) {
						usedFiles.add(direct.path);
					}
				}
			} catch {
				Logger.debug(`Failed to parse canvas file: ${canvasFile.path}`);
			}
		}

		return usedFiles;
	}

	private addCachedLinks(usedFiles: Set<string>, fileToScan: TFile, entries?: LinkEntry[]): void {
		for (const entry of entries || []) {
			const dest = this.app.metadataCache.getFirstLinkpathDest(entry.link, fileToScan.path);
			if (dest) {
				usedFiles.add(dest.path);
			}
		}
	}

	private async clearUnusedFilesInternal(
		dryRun: boolean,
		targetImageBedPath?: string
	): Promise<{ filesToDelete: TFile[] } | void> {
		const { imageBedPath, folder, allFiles } = this.getImageBedFiles(targetImageBedPath);
		if (!folder) {
			new Notice("Image bed folder not found.");
			return;
		}
		if (allFiles.length === 0) {
			new Notice("No files found in the image bed.");
			return;
		}

		const usedFiles = await this.collectUsedFilePaths();
		const now = Date.now();
		const filesToDelete: TFile[] = [];
		let deletedCount = 0;
		const safetyBufferMs = this.plugin.settings.safetyBufferMinutes * 60 * 1000;

		for (const file of allFiles) {
			if (!file.path.startsWith(`${imageBedPath}/`) && file.path !== imageBedPath) {
				continue;
			}
			if (now - file.stat.mtime < safetyBufferMs) {
				continue;
			}
			if (usedFiles.has(file.path)) {
				continue;
			}

			if (dryRun) {
				filesToDelete.push(file);
			} else {
				await this.trashAbstractFile(file);
				deletedCount++;
			}
		}

		if (dryRun) {
			if (filesToDelete.length === 0) {
					new Notice("No unused files would be deleted.");
			}
			return { filesToDelete };
		}

		if (deletedCount > 0) {
			await this.removeEmptyFolders(imageBedPath, imageBedPath);
			new Notice(`PicButler: Cleared ${deletedCount} unused files from the image bed.`);
			return;
		}

			new Notice("No unused files found in the image bed.");
	}

	private async reorganizeAllFilesInternal(
		dryRun: boolean,
		targetImageBedPath?: string
	): Promise<{ filesToMove: Array<{ file: TFile; oldPath: string; newPath: string }> } | void> {
		const { imageBedPath, folder, allFiles } = this.getImageBedFiles(targetImageBedPath);
		if (!folder) {
			new Notice("Image bed folder not found.");
			return;
		}
		if (allFiles.length === 0) {
			new Notice("No files found in the image bed.");
			return;
		}

		new Notice(`PicButler: Reorganizing ${allFiles.length} files...`);
		const imageToNotes = new Map<string, Set<TFile>>();

		for (const file of allFiles) {
			const cache = this.getBacklinksForFile(file);
			if (!cache) {
				continue;
			}

			const notePaths = "data" in cache && cache.data ? Object.keys(cache.data) : Object.keys(cache);
			for (const notePath of notePaths) {
				const noteFile = this.app.vault.getAbstractFileByPath(notePath);
				if (!(noteFile instanceof TFile)) {
					continue;
				}

				if (!imageToNotes.has(file.path)) {
					imageToNotes.set(file.path, new Set());
				}
				imageToNotes.get(file.path)?.add(noteFile);
			}
		}

		for (const noteFile of this.app.vault.getMarkdownFiles()) {
			const content = await this.app.vault.cachedRead(noteFile);
			for (const linkPath of getAllLinksInText(content)) {
				const linkedFile = this.app.metadataCache.getFirstLinkpathDest(linkPath, noteFile.path);
				if (!linkedFile || (linkedFile.path !== imageBedPath && !linkedFile.path.startsWith(`${imageBedPath}/`))) {
					continue;
				}

				if (!imageToNotes.has(linkedFile.path)) {
					imageToNotes.set(linkedFile.path, new Set());
				}
				imageToNotes.get(linkedFile.path)?.add(noteFile);
			}
		}

		let movedCount = 0;
		const filesToMove: Array<{ file: TFile; oldPath: string; newPath: string }> = [];

		for (const file of allFiles) {
			const notes = imageToNotes.get(file.path);
			const activeNote = notes && notes.size > 0 ? Array.from(notes)[0] ?? null : null;
			const oldName = file.name;
			const oldPath = file.path;
			const newName = generateNewName(file, this.plugin.settings.namingRule, activeNote);
			const targetPath = normalizePath(`${imageBedPath}/${newName}.${file.extension}`);

			if (targetPath === file.path) {
				continue;
			}

			const finalPath = getUniquePath(this.app.vault, targetPath, file.extension);
			if (finalPath === file.path) {
				continue;
			}

			if (dryRun) {
				filesToMove.push({ file, oldPath, newPath: finalPath });
				continue;
			}

			try {
				await ensureFolderExists(this.app.vault, finalPath.substring(0, finalPath.lastIndexOf("/")));
				await this.app.fileManager.renameFile(file, finalPath);
				movedCount++;

				if (!notes) {
					continue;
				}

				for (const note of notes) {
					await this.updateLinksInNote(note, oldName, oldPath, file);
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

		if (movedCount > 0) {
			await this.removeEmptyFolders(imageBedPath, imageBedPath);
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

		for (const child of folder.children) {
			if (child instanceof TFolder) {
				await this.removeEmptyFolders(child.path, rootPath);
			}
		}

		if (folder.children.length === 0 && normalizedPath !== rootPath) {
			await this.trashAbstractFile(folder);
		}
	}

	private collectFiles(folder: TFolder, files: TFile[]): void {
		for (const child of folder.children) {
			if (child instanceof TFile) {
				if (this.isAllowed(child) && !matchesAnyPattern(child.path, this.plugin.settings.excludePatterns)) {
					files.push(child);
				}
				continue;
			}

			if (child instanceof TFolder) {
				this.collectFiles(child, files);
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

	private async findDuplicatesInternal(targetImageBedPath?: string): Promise<void> {
		const { folder, allFiles } = this.getImageBedFiles(targetImageBedPath);
		if (!folder) {
			new Notice("Image bed folder not found.");
			return;
		}
		if (allFiles.length === 0) {
			new Notice("No files found in the image bed.");
			return;
		}

		const sizeGroups = new Map<number, TFile[]>();
		let skippedCount = 0;

		for (const file of allFiles) {
			if (file.stat.size > FileOrganizer.MAX_DUPLICATE_FILE_SIZE) {
				skippedCount++;
				continue;
			}

			if (!sizeGroups.has(file.stat.size)) {
				sizeGroups.set(file.stat.size, []);
			}
			sizeGroups.get(file.stat.size)?.push(file);
		}

		const duplicateGroups: TFile[][] = [];
		for (const files of sizeGroups.values()) {
			if (files.length <= 1) {
				continue;
			}

			const hashGroups = new Map<string, TFile[]>();
			for (const file of files) {
				try {
					const hash = await this.hashFile(file);
					if (!hashGroups.has(hash)) {
						hashGroups.set(hash, []);
					}
					hashGroups.get(hash)?.push(file);
				} catch (error) {
					Logger.error(`Failed to read file ${file.path} for duplicate detection.`, error);
				}
			}

			for (const group of hashGroups.values()) {
				if (group.length > 1) {
					duplicateGroups.push(group);
				}
			}
		}

		if (duplicateGroups.length === 0) {
			const skippedMsg = skippedCount > 0 ? ` (${skippedCount} files over 100 MB were skipped)` : "";
			new Notice(`PicButler: No duplicate files found.${skippedMsg}`);
			return;
		}

		let message = `Found ${duplicateGroups.length} duplicate group(s):\n\n`;
		for (let index = 0; index < Math.min(duplicateGroups.length, 5); index++) {
			const group = duplicateGroups[index];
			if (!group) {
				continue;
			}

			message += `Group ${index + 1} (${group.length} files):\n`;
			for (const file of group) {
				message += `  - ${file.path}\n`;
			}
			message += "\n";
		}

		if (duplicateGroups.length > 5) {
			message += `... and ${duplicateGroups.length - 5} more group(s)`;
		}
		if (skippedCount > 0) {
			message += `\n(${skippedCount} files over 100 MB were skipped)`;
		}

		new Notice(message, 15000);
		Logger.info("Duplicate detection completed.", { duplicateGroups: duplicateGroups.length });
	}

	private async showStatisticsInternal(targetImageBedPath?: string): Promise<void> {
		const { folder, allFiles } = this.getImageBedFiles(targetImageBedPath);
		if (!folder) {
			new Notice("Image bed folder not found.");
			return;
		}
		if (allFiles.length === 0) {
			new Notice("No files found in the image bed.");
			return;
		}

		let totalSize = 0;
		const extensionCounts: Record<string, number> = {};
		const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
		let recentCount = 0;

		for (const file of allFiles) {
			totalSize += file.stat.size;
			const ext = file.extension.toLowerCase();
			extensionCounts[ext] = (extensionCounts[ext] || 0) + 1;
			if (file.stat.ctime > sevenDaysAgo) {
				recentCount++;
			}
		}

		const usedFiles = await this.collectUsedFilePaths();
		const unusedCount = allFiles.filter((file) => !usedFiles.has(file.path)).length;
		const extBreakdown = Object.entries(extensionCounts)
			.sort((a, b) => b[1] - a[1])
			.map(([ext, count]) => `  ${ext}: ${count}`)
			.join("\n");

		const message =
			`PicButler statistics\n\n` +
			`Total files: ${allFiles.length}\n` +
			`Total size: ${this.formatSize(totalSize)}\n` +
			`Unused files: ${unusedCount}\n` +
			`Recently added (7 days): ${recentCount}\n\n` +
			`File types:\n${extBreakdown}`;

		new Notice(message, 10000);
		Logger.info("Statistics displayed.", { totalFiles: allFiles.length, totalSize, unusedCount });
	}

	private getImageBedFiles(targetImageBedPath?: string): { imageBedPath: string; folder: TFolder | null; allFiles: TFile[] } {
		const imageBedPath = normalizePath(targetImageBedPath ?? this.plugin.settings.imageBedPath);
		const folder = this.app.vault.getAbstractFileByPath(imageBedPath);

		if (!(folder instanceof TFolder)) {
			return { imageBedPath, folder: null, allFiles: [] };
		}

		const allFiles: TFile[] = [];
		this.collectFiles(folder, allFiles);
		return { imageBedPath, folder, allFiles };
	}

	private getBacklinksForFile(file: TFile): BacklinksData | Record<string, unknown> | undefined {
		const metadataCache = this.app.metadataCache as typeof this.app.metadataCache & MetadataCacheWithBacklinks;
		return metadataCache.getBacklinksForFile?.(file);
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

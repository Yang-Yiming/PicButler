import { App, TFile, normalizePath, Notice, Editor, TFolder } from "obsidian";
import PicButlerPlugin from "../main";
import { getAllLinksInText, generateNewName, getUpdatedContent, getBatchUpdatedContent } from "./image-processor";
import { applySurgicalUpdate } from "./editor-utils";
import { ensureFolderExists, getUniquePath, isExtensionAllowed } from "./file-utils";
import { Logger } from "./logger";
import { matchesAnyPattern } from "./path-matcher";

export class FileOrganizer {
    app: App;
    plugin: PicButlerPlugin;
    private isOperating = false;
    private usedFilePathsCache: { data: Set<string>, timestamp: number } | null = null;
    private static readonly CACHE_TTL_MS = 5000; // 5 seconds

    constructor(app: App, plugin: PicButlerPlugin) {
        this.app = app;
        this.plugin = plugin;
    }

    /**
     * Acquires the operation lock. Returns false if another operation is in progress.
     */
    private acquireLock(): boolean {
        if (this.isOperating) {
            new Notice("PicButler: Another operation is in progress. Please wait.");
            return false;
        }
        this.isOperating = true;
        return true;
    }

    private releaseLock(): void {
        this.isOperating = false;
    }

    async organizeFile(file: TFile, activeNote?: TFile | null, editor?: Editor, skipEditorUpdate: boolean = false): Promise<{ oldName: string, oldPath: string, file: TFile } | null> {
        if (!this.isAllowed(file)) return null;

        // Check if file matches any exclude pattern
        if (this.plugin.settings.excludePatterns.length > 0 &&
            matchesAnyPattern(file.path, this.plugin.settings.excludePatterns)) {
            Logger.debug(`File ${file.path} matches exclude pattern, skipping organization`);
            return null;
        }

        if (!this.app.vault.getAbstractFileByPath(file.path)) {
            Logger.warn(`File ${file.path} no longer exists.`);
            return null;
        }

        const imageBedPath = normalizePath(this.plugin.settings.imageBedPath);
        if (file.path.startsWith(imageBedPath + "/")) {
            return null;
        }

        const oldName = file.name;
        const oldPath = file.path;
        const newName = generateNewName(file, this.plugin.settings.namingRule, activeNote);
        const targetPath = normalizePath(`${imageBedPath}/${newName}.${file.extension}`);

        if (targetPath === file.path) return null;

        const finalPath = getUniquePath(this.app.vault, targetPath, file.extension);
        if (finalPath === file.path) return null;

        await ensureFolderExists(this.app.vault, finalPath.substring(0, finalPath.lastIndexOf("/")));

        try {
            await this.app.fileManager.renameFile(file, finalPath);
            
            if (editor && activeNote && !skipEditorUpdate) {
                try {
                    this.replaceLinkInEditor(editor, oldName, oldPath, file, activeNote);
                } catch (updateError) {
                    Logger.error("Failed to update links in editor after moving file", updateError);
                    new Notice(`PicButler: File moved successfully, but failed to update links in the current note. You may need to manually update the link to ${file.name}.`, 8000);
                }
            }

            new Notice(`PicButler: Moved ${oldName} to ${finalPath}`);
            return { oldName, oldPath, file };
        } catch (error) {
            Logger.error(`Error moving file ${oldName} to ${finalPath}`, error);
            const errorMsg = error instanceof Error ? error.message : String(error);
            new Notice(`PicButler: Failed to organize ${oldName}. ${errorMsg}\n\nTip: Check if the file is locked or if you have write permissions.`, 8000);
            return null;
        }
    }

    async organizeFiles(files: TFile[], activeNote: TFile, editor: Editor): Promise<void> {
        if (!this.acquireLock()) return;
        try {
            const processedFiles: { oldName: string, oldPath: string, file: TFile }[] = [];

            for (const file of files) {
                const result = await this.organizeFile(file, activeNote, editor, true);
                if (result) {
                    processedFiles.push(result);
                }
            }

            if (processedFiles.length > 0) {
                const content = editor.getValue();

                const newContent = getBatchUpdatedContent(
                    content,
                    processedFiles.map(item => ({
                        oldName: item.oldName,
                        oldPath: item.oldPath,
                        newFile: item.file,
                    })),
                    activeNote,
                    this.app.fileManager.generateMarkdownLink.bind(this.app.fileManager),
                );

                applySurgicalUpdate(editor, newContent);

                new Notice(`PicButler: Organized ${processedFiles.length} files.`);
            }
        } finally {
            this.releaseLock();
        }
    }

    public getAttachmentsInNote(note: TFile, content: string): Set<TFile> {
        const attachments = new Set<TFile>();
        
        // 1. From metadata cache
        const resolvedLinks = this.app.metadataCache.resolvedLinks[note.path] || {};
        for (const path in resolvedLinks) {
            const file = this.app.vault.getAbstractFileByPath(path);
            if (file instanceof TFile && this.isAllowed(file)) {
                attachments.add(file);
            }
        }

        // 2. From HTML/Markdown links
        const links = getAllLinksInText(content);
        for (const linkPath of links) {
            const file = this.app.metadataCache.getFirstLinkpathDest(linkPath, note.path);
            if (file instanceof TFile && this.isAllowed(file)) {
                attachments.add(file);
            }
        }

        return attachments;
    }

    private replaceLinkInEditor(editor: Editor, oldName: string, oldPath: string, newFile: TFile, activeNote: TFile | null) {
        if (!activeNote) return;
        const content = editor.getValue();
        const newContent = getUpdatedContent(
            content, 
            oldName, 
            newFile, 
            activeNote, 
            this.app.fileManager.generateMarkdownLink.bind(this.app.fileManager),
            oldPath,
        );

        if (content !== newContent) {
            applySurgicalUpdate(editor, newContent);
        }
    }

    public async updateLinksInNote(note: TFile, oldName: string, oldPath: string, newFile: TFile): Promise<void> {
        const content = await this.app.vault.read(note);
        const newContent = getUpdatedContent(
            content, 
            oldName, 
            newFile, 
            note, 
            this.app.fileManager.generateMarkdownLink.bind(this.app.fileManager),
            oldPath,
        );
        if (content !== newContent) {
            await this.app.vault.modify(note, newContent);
        }
    }

    isAllowed(file: TFile): boolean {
        return isExtensionAllowed(file.extension, this.plugin.allowedExtensionsSet);
    }

    private async collectUsedFilePaths(): Promise<Set<string>> {
        // Return cached result if still fresh
        if (this.usedFilePathsCache &&
            Date.now() - this.usedFilePathsCache.timestamp < FileOrganizer.CACHE_TTL_MS) {
            return this.usedFilePathsCache.data;
        }

        const result = await this._collectUsedFilePaths();
        this.usedFilePathsCache = { data: result, timestamp: Date.now() };
        return result;
    }

    private async _collectUsedFilePaths(): Promise<Set<string>> {
        const usedFiles = new Set<string>();

        // 1. Use resolved links from metadata cache
        const resolvedLinks = this.app.metadataCache.resolvedLinks;
        for (const notePath in resolvedLinks) {
            for (const linkPath in resolvedLinks[notePath]) {
                const dest = this.app.metadataCache.getFirstLinkpathDest(linkPath, notePath);
                if (dest) usedFiles.add(dest.path);
            }
        }

        // 2. Scan markdown files for links (cache first, then HTML scan as fallback)
        const markdownFiles = this.app.vault.getMarkdownFiles();

        for (const fileToScan of markdownFiles) {
            const cache = this.app.metadataCache.getFileCache?.(fileToScan) as any;
            if (cache) {
                const addFrom = (arr?: { link: string }[]) => {
                    for (const entry of arr || []) {
                        const dest = this.app.metadataCache.getFirstLinkpathDest(entry.link, fileToScan.path);
                        if (dest) usedFiles.add(dest.path);
                    }
                };
                addFrom(cache.embeds);
                addFrom(cache.links);
            }

            const content = await this.app.vault.cachedRead(fileToScan);
            const links = getAllLinksInText(content);
            for (const linkPath of links) {
                const file = this.app.metadataCache.getFirstLinkpathDest(linkPath, fileToScan.path);
                if (file) usedFiles.add(file.path);
            }
        }

        // 3. Scan canvas files for embedded file references
        const canvasFiles = this.app.vault.getFiles().filter(f => f.extension === "canvas");
        for (const canvasFile of canvasFiles) {
            try {
                const content = await this.app.vault.cachedRead(canvasFile);
                const data = JSON.parse(content);
                if (Array.isArray(data?.nodes)) {
                    for (const node of data.nodes) {
                        if (typeof node.file === "string") {
                            const dest = this.app.metadataCache.getFirstLinkpathDest(node.file, canvasFile.path);
                            if (dest) {
                                usedFiles.add(dest.path);
                            } else {
                                // Try direct path match as fallback
                                const direct = this.app.vault.getAbstractFileByPath(node.file);
                                if (direct instanceof TFile) usedFiles.add(direct.path);
                            }
                        }
                    }
                }
            } catch {
                Logger.debug(`Failed to parse canvas file: ${canvasFile.path}`);
            }
        }

        return usedFiles;
    }

    async clearUnusedFiles(dryRun: boolean = false): Promise<{ filesToDelete: TFile[] } | void> {
        if (!this.acquireLock()) return;
        try {
            return await this._clearUnusedFiles(dryRun);
        } finally {
            this.releaseLock();
        }
    }

    private async _clearUnusedFiles(dryRun: boolean = false): Promise<{ filesToDelete: TFile[] } | void> {
        const imageBedPath = normalizePath(this.plugin.settings.imageBedPath);
        const folder = this.app.vault.getAbstractFileByPath(imageBedPath);

        if (!folder || !(folder instanceof TFolder)) {
            new Notice("PicButler: Image bed folder not found.");
            return;
        }

        const allFiles: TFile[] = [];
        this.collectFiles(folder, allFiles);

        if (allFiles.length === 0) {
            new Notice("PicButler: No files found in image bed.");
            return;
        }

        const usedFiles = await this.collectUsedFilePaths();
        const now = Date.now();

        let deletedCount = 0;
        const filesToDelete: TFile[] = [];

        for (const file of allFiles) {
            // Safety check: ensure it's actually inside the image bed
            if (!file.path.startsWith(imageBedPath + "/") && file.path !== imageBedPath) {
                continue;
            }

            // Use configurable safety buffer (convert minutes to milliseconds)
            const safetyBufferMs = this.plugin.settings.safetyBufferMinutes * 60 * 1000;
            if (now - file.stat.mtime < safetyBufferMs) continue;

            if (!usedFiles.has(file.path)) {
                if (dryRun) {
                    filesToDelete.push(file);
                } else {
                    await this.app.vault.trash(file, this.plugin.settings.useSystemTrash);
                    deletedCount++;
                }
            }
        }

        if (dryRun) {
            if (filesToDelete.length === 0) {
                new Notice("PicButler: No unused files would be deleted.");
            }
            return { filesToDelete };
        }

        if (deletedCount > 0) {
            // Clean up empty folders after deleting files
            await this.removeEmptyFolders(imageBedPath);
            new Notice(`PicButler: Cleared ${deletedCount} unused files from image bed.`);
        } else {
            new Notice("PicButler: No unused files found in image bed.");
        }
    }

    async reorganizeAllFiles(dryRun: boolean = false): Promise<{ filesToMove: Array<{ file: TFile, oldPath: string, newPath: string }> } | void> {
        if (!this.acquireLock()) return;
        try {
            return await this._reorganizeAllFiles(dryRun);
        } finally {
            this.releaseLock();
        }
    }

    private async _reorganizeAllFiles(dryRun: boolean = false): Promise<{ filesToMove: Array<{ file: TFile, oldPath: string, newPath: string }> } | void> {
        const imageBedPath = normalizePath(this.plugin.settings.imageBedPath);
        const folder = this.app.vault.getAbstractFileByPath(imageBedPath);
        
        if (!folder || !(folder instanceof TFolder)) {
            new Notice("PicButler: Image bed folder not found.");
            return;
        }

        const allFiles: TFile[] = [];
        this.collectFiles(folder, allFiles);

        if (allFiles.length === 0) {
            new Notice("PicButler: No files found in image bed.");
            return;
        }

        new Notice(`PicButler: Reorganizing ${allFiles.length} files...`);

        const imageToNotes = new Map<string, Set<TFile>>();
        
        // 1. Standard links
        for (const file of allFiles) {
            const cache = (this.app.metadataCache as any).getBacklinksForFile(file);
            if (cache) {
                for (const notePath of Object.keys(cache.data || cache)) {
                    const noteFile = this.app.vault.getAbstractFileByPath(notePath);
                    if (noteFile instanceof TFile) {
                        if (!imageToNotes.has(file.path)) imageToNotes.set(file.path, new Set());
                        imageToNotes.get(file.path)?.add(noteFile);
                    }
                }
            }
        }

        // 2. HTML links
        for (const noteFile of this.app.vault.getMarkdownFiles()) {
            const content = await this.app.vault.cachedRead(noteFile);
            const links = getAllLinksInText(content);
            for (const linkPath of links) {
                const file = this.app.metadataCache.getFirstLinkpathDest(linkPath, noteFile.path);
                if (file && file.path.startsWith(imageBedPath)) {
                    if (!imageToNotes.has(file.path)) imageToNotes.set(file.path, new Set());
                    imageToNotes.get(file.path)?.add(noteFile);
                }
            }
        }

        let movedCount = 0;
        const filesToMove: Array<{ file: TFile, oldPath: string, newPath: string }> = [];

        for (const file of allFiles) {
            const notes = imageToNotes.get(file.path);
            const activeNote = notes && notes.size > 0 ? Array.from(notes)[0] : null;

            const oldName = file.name;
            const oldPath = file.path;
            const newName = generateNewName(file, this.plugin.settings.namingRule, activeNote);
            const targetPath = normalizePath(`${imageBedPath}/${newName}.${file.extension}`);

            if (targetPath === file.path) continue;

            const finalPath = getUniquePath(this.app.vault, targetPath, file.extension);
            if (finalPath === file.path) continue;

            if (dryRun) {
                filesToMove.push({ file, oldPath, newPath: finalPath });
            } else {
                try {
                    await ensureFolderExists(this.app.vault, finalPath.substring(0, finalPath.lastIndexOf("/")));
                    await this.app.fileManager.renameFile(file, finalPath);
                    movedCount++;

                    if (notes) {
                        for (const note of notes) {
                            await this.updateLinksInNote(note, oldName, oldPath, file);
                        }
                    }
                } catch (error) {
                    Logger.error(`Failed to reorganize ${file.path} to ${finalPath}`, error);
                    const errorMsg = error instanceof Error ? error.message : String(error);
                    new Notice(`PicButler: Failed to reorganize ${file.name}. ${errorMsg}`, 6000);
                }
            }
        }

        if (dryRun) {
            if (filesToMove.length === 0) {
                new Notice("PicButler: No files would be reorganized.");
            }
            return { filesToMove };
        }

        if (movedCount > 0) {
            await this.removeEmptyFolders(imageBedPath);
            new Notice(`PicButler: Successfully reorganized ${movedCount} files.`);
        } else {
            new Notice("PicButler: No files needed reorganizing.");
        }
    }

    private async removeEmptyFolders(folderPath: string): Promise<void> {
        const normalizedPath = normalizePath(folderPath);
        const rootPath = normalizePath(this.plugin.settings.imageBedPath);

        const folder = this.app.vault.getAbstractFileByPath(normalizedPath);
        if (!folder || !(folder instanceof TFolder)) return;

        // Recursively check subfolders first
        for (const child of folder.children) {
            if (child instanceof TFolder) {
                await this.removeEmptyFolders(child.path);
            }
        }

        // After checking subfolders, if this folder is now empty and it's not the root image bed, delete it
        if (folder.children.length === 0 && normalizedPath !== rootPath) {
            await this.app.vault.trash(folder, this.plugin.settings.useSystemTrash);
        }
    }

    private collectFiles(folder: TFolder, files: TFile[]) {
        for (const child of folder.children) {
            if (child instanceof TFile) {
                if (this.isAllowed(child)) {
                    files.push(child);
                }
            } else if (child instanceof TFolder) {
                this.collectFiles(child, files);
            }
        }
    }

    private static readonly MAX_DUPLICATE_FILE_SIZE = 100 * 1024 * 1024; // 100MB

    private async hashFile(file: TFile): Promise<string> {
        const content = await this.app.vault.readBinary(file);
        const hashBuffer = await crypto.subtle.digest("SHA-256", content);
        const hashArray = new Uint8Array(hashBuffer);
        return Array.from(hashArray).map(b => b.toString(16).padStart(2, "0")).join("");
    }

    async findDuplicates(): Promise<void> {
        if (!this.acquireLock()) return;
        try {
            await this._findDuplicates();
        } finally {
            this.releaseLock();
        }
    }

    private async _findDuplicates(): Promise<void> {
        const imageBedPath = normalizePath(this.plugin.settings.imageBedPath);
        const folder = this.app.vault.getAbstractFileByPath(imageBedPath);

        if (!folder || !(folder instanceof TFolder)) {
            new Notice("PicButler: Image bed folder not found.");
            return;
        }

        const allFiles: TFile[] = [];
        this.collectFiles(folder, allFiles);

        if (allFiles.length === 0) {
            new Notice("PicButler: No files found in image bed.");
            return;
        }

        // Group files by size first (quick filter)
        const sizeGroups = new Map<number, TFile[]>();
        let skippedCount = 0;
        for (const file of allFiles) {
            const size = file.stat.size;
            if (size > FileOrganizer.MAX_DUPLICATE_FILE_SIZE) {
                skippedCount++;
                continue;
            }
            if (!sizeGroups.has(size)) {
                sizeGroups.set(size, []);
            }
            sizeGroups.get(size)?.push(file);
        }

        // Find potential duplicates (same size, then compare by hash)
        const duplicateGroups: TFile[][] = [];
        for (const [, files] of sizeGroups) {
            if (files.length > 1) {
                const hashGroups = new Map<string, TFile[]>();
                for (const file of files) {
                    try {
                        const hash = await this.hashFile(file);
                        if (!hashGroups.has(hash)) {
                            hashGroups.set(hash, []);
                        }
                        hashGroups.get(hash)?.push(file);
                    } catch (error) {
                        Logger.error(`Failed to read file ${file.path} for duplicate detection`, error);
                    }
                }

                for (const group of hashGroups.values()) {
                    if (group.length > 1) {
                        duplicateGroups.push(group);
                    }
                }
            }
        }

        if (duplicateGroups.length === 0) {
            const skippedMsg = skippedCount > 0 ? ` (${skippedCount} files over 100MB were skipped)` : "";
            new Notice(`PicButler: No duplicate files found.${skippedMsg}`);
            return;
        }

        // Build message
        let message = `Found ${duplicateGroups.length} duplicate group(s):\n\n`;
        for (let i = 0; i < Math.min(duplicateGroups.length, 5); i++) {
            const group = duplicateGroups[i];
            if (!group) continue;
            message += `Group ${i + 1} (${group.length} files):\n`;
            for (const file of group) {
                message += `  - ${file.path}\n`;
            }
            message += '\n';
        }

        if (duplicateGroups.length > 5) {
            message += `... and ${duplicateGroups.length - 5} more group(s)`;
        }
        if (skippedCount > 0) {
            message += `\n(${skippedCount} files over 100MB were skipped)`;
        }

        new Notice(message, 15000);
        Logger.info("Duplicate detection completed", { duplicateGroups: duplicateGroups.length });
    }

    async showStatistics(): Promise<void> {
        if (!this.acquireLock()) return;
        try {
            await this._showStatistics();
        } finally {
            this.releaseLock();
        }
    }

    private async _showStatistics(): Promise<void> {
        const imageBedPath = normalizePath(this.plugin.settings.imageBedPath);
        const folder = this.app.vault.getAbstractFileByPath(imageBedPath);

        if (!folder || !(folder instanceof TFolder)) {
            new Notice("PicButler: Image bed folder not found.");
            return;
        }

        const allFiles: TFile[] = [];
        this.collectFiles(folder, allFiles);

        if (allFiles.length === 0) {
            new Notice("PicButler: No files found in image bed.");
            return;
        }

        // Calculate statistics
        let totalSize = 0;
        const extensionCounts: Record<string, number> = {};
        const now = Date.now();
        const sevenDaysAgo = now - (7 * 24 * 60 * 60 * 1000);
        let recentCount = 0;

        for (const file of allFiles) {
            totalSize += file.stat.size;

            const ext = file.extension.toLowerCase();
            extensionCounts[ext] = (extensionCounts[ext] || 0) + 1;

            if (file.stat.ctime > sevenDaysAgo) {
                recentCount++;
            }
        }

        // Find unused files
        const usedFiles = await this.collectUsedFilePaths();

        const unusedCount = allFiles.filter(f => !usedFiles.has(f.path)).length;

        // Format size
        const formatSize = (bytes: number): string => {
            if (bytes < 1024) return `${bytes} B`;
            if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(2)} KB`;
            return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
        };

        // Build statistics message
        const extBreakdown = Object.entries(extensionCounts)
            .sort((a, b) => b[1] - a[1])
            .map(([ext, count]) => `  ${ext}: ${count}`)
            .join('\n');

        const message = `PicButler Statistics\n\n` +
            `Total Files: ${allFiles.length}\n` +
            `Total Size: ${formatSize(totalSize)}\n` +
            `Unused Files: ${unusedCount}\n` +
            `Recently Added (7 days): ${recentCount}\n\n` +
            `File Types:\n${extBreakdown}`;

        new Notice(message, 10000);
        Logger.info("Statistics displayed", { totalFiles: allFiles.length, totalSize, unusedCount });
    }
}

import { App, TFile, normalizePath, Notice, Editor, TFolder } from "obsidian";
import PicButlerPlugin from "../main";
import { getAllLinksInText, generateNewName, getUpdatedContent } from "./image-processor";

export class FileOrganizer {
    app: App;
    plugin: PicButlerPlugin;

    private readonly SAFETY_BUFFER = 60 * 1000; // 1 minute safety buffer

    constructor(app: App, plugin: PicButlerPlugin) {
        this.app = app;
        this.plugin = plugin;
    }

    async organizeFile(file: TFile, activeNote?: TFile | null, editor?: Editor, skipEditorUpdate: boolean = false): Promise<{ oldName: string, oldPath: string, file: TFile } | null> {
        if (!this.isAllowed(file)) return null;

        if (!this.app.vault.getAbstractFileByPath(file.path)) {
            console.warn(`PicButler: File ${file.path} no longer exists.`);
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

        const finalPath = this.getUniquePath(targetPath, file.extension);
        if (finalPath === file.path) return null;

        await this.ensureFolderExists(finalPath.substring(0, finalPath.lastIndexOf("/")));

        try {
            await this.app.fileManager.renameFile(file, finalPath);
            
            if (editor && activeNote && !skipEditorUpdate) {
                try {
                    this.replaceLinkInEditor(editor, oldName, oldPath, file, activeNote);
                } catch (updateError) {
                    console.error("PicButler: Link update failed after rename", updateError);
                }
            }

            new Notice(`PicButler: Moved ${oldName} to ${finalPath}`);
            return { oldName, oldPath, file };
        } catch (error) {
            console.error("PicButler: Error moving file", error);
            new Notice(`PicButler: Failed to move ${oldName}. ${error instanceof Error ? error.message : String(error)}`);
            return null;
        }
    }

    async organizeFiles(files: TFile[], activeNote: TFile, editor: Editor): Promise<void> {
        const processedFiles: { oldName: string, oldPath: string, file: TFile }[] = [];

        for (const file of files) {
            const result = await this.organizeFile(file, activeNote, editor, true);
            if (result) {
                processedFiles.push(result);
            }
        }

        if (processedFiles.length > 0) {
            let content = editor.getValue();
            const selections = editor.listSelections();
            const scrollInfo = editor.getScrollInfo();

            for (const item of processedFiles) {
                content = getUpdatedContent(
                    content, 
                    item.oldName,
                    item.file,
                    activeNote,
                    this.app.fileManager.generateMarkdownLink.bind(this.app.fileManager),
                    item.oldPath,
                );
            }

            editor.setValue(content);

            try {
                if (selections && selections.length > 0) {
                    editor.setSelections(selections);
                }
            } catch (e) {
                const first = selections?.[0]?.anchor ?? { line: 0, ch: 0 };
                editor.setCursor(first);
            }

            editor.scrollTo(scrollInfo.left, scrollInfo.top);
            
            new Notice(`PicButler: Organized ${processedFiles.length} files.`);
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

    private getUniquePath(targetPath: string, extension: string): string {
        let finalPath = targetPath;
        let counter = 1;
        const pathWithoutExt = targetPath.substring(0, targetPath.lastIndexOf("."));
        
        while (this.app.vault.getAbstractFileByPath(finalPath)) {
            finalPath = normalizePath(`${pathWithoutExt}_${counter}.${extension}`);
            counter++;
        }
        return finalPath;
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
            const selections = editor.listSelections();
            const scrollInfo = editor.getScrollInfo();
            
            editor.setValue(newContent);

            try {
                if (selections && selections.length > 0) {
                    editor.setSelections(selections);
                }
            } catch (e) {
                const first = selections?.[0]?.anchor ?? { line: 0, ch: 0 };
                editor.setCursor(first);
            }
            
            editor.scrollTo(scrollInfo.left, scrollInfo.top);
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
        return this.plugin.allowedExtensionsSet.has(file.extension.toLowerCase());
    }

    async ensureFolderExists(path: string): Promise<void> {
        const normalizedPath = normalizePath(path);
        const folder = this.app.vault.getAbstractFileByPath(normalizedPath);
        
        if (folder && folder instanceof TFolder) {
            return;
        }

        // Recursive folder creation
        const parts = normalizedPath.split("/");
        let currentPath = "";
        
        for (const part of parts) {
            currentPath = currentPath === "" ? part : `${currentPath}/${part}`;
            const abstractFile = this.app.vault.getAbstractFileByPath(currentPath);
            if (!abstractFile) {
                await this.app.vault.createFolder(currentPath);
            } else if (!(abstractFile instanceof TFolder)) {
                throw new Error(`PicButler: Cannot create folder at ${currentPath} because a file already exists there.`);
            }
        }
    }

    async clearUnusedFiles(): Promise<void> {
        const imageBedPath = this.plugin.settings.imageBedPath;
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

        const usedFiles = new Set<string>();
        const now = Date.now();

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

        let deletedCount = 0;
        for (const file of allFiles) {
            // Safety check: ensure it's actually inside the image bed
            if (!file.path.startsWith(imageBedPath + "/")) {
                // If it's exactly the image bed folder, skip (though allFiles should only contain TFiles)
                if (file.path !== imageBedPath) continue;
            }
            
            if (now - file.stat.mtime < this.SAFETY_BUFFER) continue;

            if (!usedFiles.has(file.path)) {
                await this.app.vault.trash(file, true);
                deletedCount++;
            }
        }

        if (deletedCount > 0) {
            // Clean up empty folders after deleting files
            await this.removeEmptyFolders(imageBedPath);
            new Notice(`PicButler: Cleared ${deletedCount} unused files from image bed.`);
        } else {
            new Notice("PicButler: No unused files found in image bed.");
        }
    }

    async reorganizeAllFiles(): Promise<void> {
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
        for (const file of allFiles) {
            const notes = imageToNotes.get(file.path);
            const activeNote = notes && notes.size > 0 ? Array.from(notes)[0] : null;
            
            const oldName = file.name;
            const oldPath = file.path;
            const newName = generateNewName(file, this.plugin.settings.namingRule, activeNote);
            const targetPath = normalizePath(`${imageBedPath}/${newName}.${file.extension}`);

            if (targetPath === file.path) continue;

            const finalPath = this.getUniquePath(targetPath, file.extension);
            if (finalPath === file.path) continue;

            try {
                await this.ensureFolderExists(finalPath.substring(0, finalPath.lastIndexOf("/")));
                await this.app.fileManager.renameFile(file, finalPath);
                movedCount++;

                if (notes) {
                    for (const note of notes) {
                        await this.updateLinksInNote(note, oldName, oldPath, file);
                    }
                }
            } catch (error) {
                console.error(`PicButler: Error reorganizing ${file.path}`, error);
            }
        }

        if (movedCount > 0) {
            await this.removeEmptyFolders(imageBedPath);
            new Notice(`PicButler: Successfully reorganized ${movedCount} files.`);
        } else {
            new Notice("PicButler: No files needed reorganizing.");
        }
    }

    private async removeEmptyFolders(folderPath: string): Promise<void> {
        const folder = this.app.vault.getAbstractFileByPath(folderPath);
        if (!folder || !(folder instanceof TFolder)) return;

        // Recursively check subfolders first
        for (const child of folder.children) {
            if (child instanceof TFolder) {
                await this.removeEmptyFolders(child.path);
            }
        }

        // After checking subfolders, if this folder is now empty and it's not the root image bed, delete it
        if (folder.children.length === 0 && folderPath !== this.plugin.settings.imageBedPath) {
            await this.app.vault.trash(folder, true);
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
}

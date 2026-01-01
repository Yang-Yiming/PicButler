import { App, TFile, moment, normalizePath, Notice, Editor, TFolder } from "obsidian";
import PicButlerPlugin from "../main";

export class FileOrganizer {
    app: App;
    plugin: PicButlerPlugin;

    constructor(app: App, plugin: PicButlerPlugin) {
        this.app = app;
        this.plugin = plugin;
    }

    async organizeFile(file: TFile, activeNote?: TFile, editor?: Editor): Promise<void> {
        if (!this.isAllowed(file)) return;

        // Don't organize if already in the target folder
        if (file.path.startsWith(this.plugin.settings.imageBedPath)) {
            return;
        }

        const oldName = file.name;
        const newName = this.generateNewName(file, activeNote);
        const targetPath = normalizePath(`${this.plugin.settings.imageBedPath}/${newName}.${file.extension}`);

        // Ensure target folder exists
        await this.ensureFolderExists(this.plugin.settings.imageBedPath);

        // Handle collision
        let finalPath = targetPath;
        let counter = 1;
        while (this.app.vault.getAbstractFileByPath(finalPath)) {
            finalPath = normalizePath(`${this.plugin.settings.imageBedPath}/${newName}_${counter}.${file.extension}`);
            counter++;
        }

        try {
            await this.app.fileManager.renameFile(file, finalPath);
            
            // Manually update link in editor if provided
            if (editor && activeNote) {
                this.replaceLinkInEditor(editor, oldName, file, activeNote);
            }

            new Notice(`PicButler: Moved ${oldName} to ${finalPath}`);
        } catch (error) {
            console.error("PicButler: Error moving file", error);
            new Notice(`PicButler: Failed to move ${oldName}`);
        }
    }

    private replaceLinkInEditor(editor: Editor, oldName: string, newFile: TFile, activeNote: TFile) {
        const content = editor.getValue();
        const encodedOldName = encodeURIComponent(oldName).replace(/\(/g, "%28").replace(/\)/g, "%29");
        const newLink = this.app.fileManager.generateMarkdownLink(newFile, activeNote.path);
        
        let newContent = content;

        // 1. Handle <img src="..."> tags
        const imgRegex = new RegExp(`(src\\s*=\\s*["'])(?:[^"']*\\/)?${this.escapeRegExp(oldName)}(["'])`, 'gi');
        const imgEncodedRegex = new RegExp(`(src\\s*=\\s*["'])(?:[^"']*\\/)?${this.escapeRegExp(encodedOldName)}(["'])`, 'gi');
        
        const newPath = newFile.path;
        const encodedNewPath = encodeURIComponent(newPath).replace(/\(/g, "%28").replace(/\)/g, "%29");

        newContent = newContent.replace(imgRegex, `$1${newPath}$2`);
        newContent = newContent.replace(imgEncodedRegex, `$1${encodedNewPath}$2`);

        // 2. Handle WikiLinks and Markdown links
        const wikiRegex = new RegExp(`(!?\\[\\[)(?:[^\\|\\]]*\\/)?${this.escapeRegExp(oldName)}(\\|.*?)?(\\]\\])`, 'g');
        const oldNameNoExt = oldName.substring(0, oldName.lastIndexOf('.'));
        const wikiNoExtRegex = new RegExp(`(!?\\[\\[)(?:[^\\|\\]]*\\/)?${this.escapeRegExp(oldNameNoExt)}(\\|.*?)?(\\]\\])`, 'g');

        const replaceWiki = (match: string, p1: string, p2: string, p3: string) => {
            const alias = p2 ? p2.substring(1) : undefined;
            const link = this.app.fileManager.generateMarkdownLink(newFile, activeNote.path, undefined, alias);
            return (p1.startsWith('!') && !link.startsWith('!') ? '!' : '') + link;
        };

        newContent = newContent.replace(wikiRegex, replaceWiki);
        newContent = newContent.replace(wikiNoExtRegex, replaceWiki);

        const mdRegex = new RegExp(`(\\]\\()(?:[^\\)]*\\/)?${this.escapeRegExp(oldName)}(\\))`, 'g');
        const mdEncodedRegex = new RegExp(`(\\]\\()(?:[^\\)]*\\/)?${this.escapeRegExp(encodedOldName)}(\\))`, 'g');
        
        const newMdPath = newLink.match(/\((.*?)\)/)?.[1] || encodedNewPath;
        newContent = newContent.replace(mdRegex, `$1${newMdPath}$2`);
        newContent = newContent.replace(mdEncodedRegex, `$1${newMdPath}$2`);

        if (content !== newContent) {
            editor.setValue(newContent);
        }
    }

    private escapeRegExp(str: string) {
        return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }

    isAllowed(file: TFile): boolean {
        return this.plugin.settings.allowedExtensions.includes(file.extension.toLowerCase());
    }

    generateNewName(file: TFile, activeNote?: TFile): string {
        let name = this.plugin.settings.namingRule;
        const now = moment();

        const placeholders: Record<string, string> = {
            "{{date}}": now.format("YYYY-MM-DD"),
            "{{time}}": now.format("HHmmss"),
            "{{originalname}}": file.basename,
            "{{notename}}": activeNote ? activeNote.basename : "unknown",
            "{{rand}}": Math.random().toString(36).substring(2, 7),
        };

        for (const [placeholder, value] of Object.entries(placeholders)) {
            name = name.split(placeholder).join(value);
        }

        // Clean up name to be a valid filename
        return name.replace(/[\\/:*?"<>|]/g, "_");
    }

    async ensureFolderExists(path: string): Promise<void> {
        const folder = this.app.vault.getAbstractFileByPath(path);
        if (!folder) {
            await this.app.vault.createFolder(path);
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

        const resolvedLinks = this.app.metadataCache.resolvedLinks;
        const usedFiles = new Set<string>();

        for (const notePath in resolvedLinks) {
            for (const linkPath in resolvedLinks[notePath]) {
                usedFiles.add(linkPath);
            }
        }

        let deletedCount = 0;
        for (const file of allFiles) {
            if (!usedFiles.has(file.path)) {
                await this.app.vault.trash(file, true);
                deletedCount++;
            }
        }

        if (deletedCount > 0) {
            new Notice(`PicButler: Cleared ${deletedCount} unused files from image bed.`);
        } else {
            new Notice("PicButler: No unused files found in image bed.");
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

import { App, TFile, moment, normalizePath, Notice, Editor, TFolder } from "obsidian";
import PicButlerPlugin from "../main";

export class FileOrganizer {
    app: App;
    plugin: PicButlerPlugin;

    constructor(app: App, plugin: PicButlerPlugin) {
        this.app = app;
        this.plugin = plugin;
    }

    async organizeFile(file: TFile, activeNote?: TFile | null, editor?: Editor, skipEditorUpdate: boolean = false): Promise<{ oldName: string, file: TFile } | null> {
        if (!this.isAllowed(file)) return null;

        // Double check file existence
        if (!this.app.vault.getAbstractFileByPath(file.path)) {
            console.warn(`PicButler: File ${file.path} no longer exists.`);
            return null;
        }

        // Don't organize if already in the target folder
        const imageBedPath = normalizePath(this.plugin.settings.imageBedPath);
        if (file.path.startsWith(imageBedPath + "/")) {
            return null;
        }

        const oldName = file.name;
        const newName = this.generateNewName(file, activeNote);
        const targetPath = normalizePath(`${imageBedPath}/${newName}.${file.extension}`);

        // If target path is same as current path, skip
        if (targetPath === file.path) {
            return null;
        }

        // Ensure target folder exists
        await this.ensureFolderExists(imageBedPath);

        // Handle collision
        let finalPath = targetPath;
        let counter = 1;
        while (this.app.vault.getAbstractFileByPath(finalPath)) {
            finalPath = normalizePath(`${imageBedPath}/${newName}_${counter}.${file.extension}`);
            counter++;
        }

        try {
            // Use Obsidian's built-in rename which handles link updates
            await this.app.fileManager.renameFile(file, finalPath);
            
            // Manually update link in editor if provided (for HTML tags or unsaved changes)
            if (editor && activeNote && !skipEditorUpdate) {
                this.replaceLinkInEditor(editor, oldName, file, activeNote);
            }

            new Notice(`PicButler: Moved ${oldName} to ${finalPath}`);
            return { oldName, file };
        } catch (error) {
            console.error("PicButler: Error moving file", error);
            const message = error instanceof Error ? error.message : String(error);
            new Notice(`PicButler: Failed to move ${oldName}. ${message}`);
            return null;
        }
    }

    private replaceLinkInEditor(editor: Editor, oldName: string, newFile: TFile, activeNote: TFile | null) {
        const content = editor.getValue();
        const newContent = this.getUpdatedContent(content, oldName, newFile, activeNote);

        if (content !== newContent) {
            const selections = editor.listSelections();
            const scrollInfo = editor.getScrollInfo();
            
            editor.setValue(newContent);
            
            editor.setSelections(selections);
            editor.scrollTo(scrollInfo.left, scrollInfo.top);
        }
    }

    /**
     * Returns all potential resource links (Markdown, Wiki, HTML) found in the text.
     */
    public getAllLinksInText(content: string): string[] {
        const links: string[] = [];
        // Robust regex for:
        // 1. HTML src/href: src="...", src='...', src=...
        // 2. WikiLinks: [[...]], ![[...]]
        // 3. Markdown links: [...](...), ![...](...)
        const linkRegex = /(?:src|href)\s*=\s*["']?([^"'\s>]+)["']?|!?\[\[([^\]\|#^]+)(?:[\|#^][^\]]*)?\]\]|!?\[[^\]]*\]\(([^)]+)\)/gi;
        
        let match;
        while ((match = linkRegex.exec(content)) !== null) {
            const linkPath = match[1] || match[2] || match[3];
            if (linkPath) {
                // Clean up potential URL parameters or anchors in HTML/Markdown links
                const cleanPath = linkPath.split(/[?#]/)[0];
                if (cleanPath) {
                    links.push(decodeURIComponent(cleanPath));
                }
            }
        }
        return links;
    }

    public getUpdatedContent(content: string, oldName: string, newFile: TFile, activeNote: TFile | null): string {
        if (!activeNote) return content;
        
        const encodedOldName = encodeURIComponent(oldName).replace(/\(/g, "%28").replace(/\)/g, "%29");
        const oldNameNoExt = oldName.substring(0, oldName.lastIndexOf('.'));
        const newPath = newFile.path;
        const encodedNewPath = encodeURIComponent(newPath).replace(/\(/g, "%28").replace(/\)/g, "%29");
        const newLink = this.app.fileManager.generateMarkdownLink(newFile, activeNote.path);
        const newMdPath = newLink.match(/\((.*?)\)/)?.[1] || encodedNewPath;

        let newContent = content;

        // Define replacement rules: [regex, replacement]
        const replacements: [RegExp, string | ((match: string, ...args: any[]) => string)][ ] = [
            // 1. HTML img tags
            [new RegExp(`(src\\s*=\\s*["'])(?:[^"']*\\/)?${this.escapeRegExp(oldName)}(["'])`, 'gi'), `$1${newPath}$2`],
            [new RegExp(`(src\\s*=\\s*["'])(?:[^"']*\\/)?${this.escapeRegExp(encodedOldName)}(["'])`, 'gi'), `$1${encodedNewPath}$2`],
            
            // 2. WikiLinks
            [new RegExp(`(!?\\[\\[)(?:[^\\|\\]]*\\/)?${this.escapeRegExp(oldName)}(\\|.*?)?(\\]\\])`, 'g'), (match, p1, p2, p3) => {
                const alias = p2 ? p2.substring(1) : undefined;
                const link = this.app.fileManager.generateMarkdownLink(newFile, activeNote.path, undefined, alias);
                return (p1.startsWith('!') && !link.startsWith('!') ? '!' : '') + link;
            }],
            [new RegExp(`(!?\\[\\[)(?:[^\\|\\]]*\\/)?${this.escapeRegExp(oldNameNoExt)}(\\|.*?)?(\\]\\])`, 'g'), (match, p1, p2, p3) => {
                const alias = p2 ? p2.substring(1) : undefined;
                const link = this.app.fileManager.generateMarkdownLink(newFile, activeNote.path, undefined, alias);
                return (p1.startsWith('!') && !link.startsWith('!') ? '!' : '') + link;
            }],

            // 3. Markdown links
            [new RegExp(`(\\]\\()(?:[^\\)]*\\/)?${this.escapeRegExp(oldName)}(\\))`, 'g'), `$1${newMdPath}$2`],
            [new RegExp(`(\\]\\()(?:[^\\)]*\\/)?${this.escapeRegExp(encodedOldName)}(\\))`, 'g'), `$1${newMdPath}$2`]
        ];

        for (const [regex, replacement] of replacements) {
            newContent = newContent.replace(regex, replacement as any);
        }

        return newContent;
    }

    private escapeRegExp(str: string) {
        return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }

    isAllowed(file: TFile): boolean {
        return this.plugin.settings.allowedExtensions.includes(file.extension.toLowerCase());
    }

    generateNewName(file: TFile, activeNote?: TFile | null): string {
        let name = this.plugin.settings.namingRule;
        const now = moment();

        const placeholders: Record<string, string> = {
            "{{date}}": now.format("YYYY-MM-DD"),
            "{{time}}": now.format("HHmmss"),
            "{{originalname}}": file.basename,
            "{{notename}}": activeNote ? activeNote.basename : "unlinked",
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

        const usedFiles = new Set<string>();
        const now = Date.now();
        const SAFETY_BUFFER = 60 * 1000; // 1 minute safety buffer

        // 1. Use resolved links from metadata cache (covers WikiLinks, standard Markdown links, and Canvas links)
        const resolvedLinks = this.app.metadataCache.resolvedLinks;
        for (const notePath in resolvedLinks) {
            for (const linkPath in resolvedLinks[notePath]) {
                usedFiles.add(linkPath);
            }
        }

        // 2. Scan markdown and canvas files for HTML <img> tags and other links which might be missed by resolvedLinks
        const filesToScan = [
            ...this.app.vault.getMarkdownFiles(),
            ...this.app.vault.getFiles().filter(f => f.extension === 'canvas')
        ];

        for (const fileToScan of filesToScan) {
            const content = await this.app.vault.cachedRead(fileToScan);
            const links = this.getAllLinksInText(content);
            for (const linkPath of links) {
                const file = this.app.metadataCache.getFirstLinkpathDest(linkPath, fileToScan.path);
                if (file) {
                    usedFiles.add(file.path);
                }
            }
        }

        let deletedCount = 0;
        for (const file of allFiles) {
            // Safety check: skip if file is not in the image bed (redundant but safe)
            if (!file.path.startsWith(imageBedPath)) continue;

            // Safety check: skip if file was modified very recently
            if (now - file.stat.mtime < SAFETY_BUFFER) continue;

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

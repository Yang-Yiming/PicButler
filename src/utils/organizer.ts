import { App, TFile, moment, normalizePath, Notice, Editor } from "obsidian";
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

        const oldLinkText = activeNote ? this.app.fileManager.generateMarkdownLink(file, activeNote.path) : null;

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
            if (editor && activeNote && oldLinkText) {
                const newLinkText = this.app.fileManager.generateMarkdownLink(file, activeNote.path);
                this.replaceLinkInEditor(editor, oldLinkText, newLinkText);
            }

            new Notice(`PicButler: Moved ${file.name} to ${finalPath}`);
        } catch (error) {
            console.error("PicButler: Error moving file", error);
            new Notice(`PicButler: Failed to move ${file.name}`);
        }
    }

    private replaceLinkInEditor(editor: Editor, oldLink: string, newLink: string) {
        const cursor = editor.getCursor();
        const lineText = editor.getLine(cursor.line);
        
        if (lineText.contains(oldLink)) {
            const newLineText = lineText.replace(oldLink, newLink);
            editor.setLine(cursor.line, newLineText);
        } else {
            // If not on current line, search the whole document (limited to avoid performance issues)
            const content = editor.getValue();
            if (content.contains(oldLink)) {
                const newContent = content.replace(oldLink, newLink);
                editor.setValue(newContent);
            }
        }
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
}

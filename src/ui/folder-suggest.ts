import { AbstractInputSuggest, App, TFolder } from "obsidian";

export class FolderSuggest extends AbstractInputSuggest<TFolder> {
    inputEl: HTMLInputElement;
    private cachedFolders: TFolder[] | null = null;

    constructor(app: App, inputEl: HTMLInputElement) {
        super(app, inputEl);
        this.inputEl = inputEl;
    }

    private getFolders(): TFolder[] {
        if (!this.cachedFolders) {
            this.cachedFolders = this.app.vault.getAllLoadedFiles().filter(
                (file): file is TFolder => file instanceof TFolder
            );
        }
        return this.cachedFolders;
    }

    getSuggestions(query: string): TFolder[] {
        const folders = this.getFolders();
        const lowerCaseQuery = query.toLowerCase();
        return folders.filter(folder => folder.path.toLowerCase().contains(lowerCaseQuery));
    }

    renderSuggestion(folder: TFolder, el: HTMLElement): void {
        el.setText(folder.path);
    }

    selectSuggestion(folder: TFolder): void {
        this.inputEl.value = folder.path;
        this.inputEl.dispatchEvent(new Event("input"));
        this.close();
    }
}

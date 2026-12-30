import { AbstractInputSuggest, App, TFolder } from "obsidian";

export class FolderSuggest extends AbstractInputSuggest<TFolder> {
	inputEl: HTMLInputElement;
	private onSelectCallback?: (folderPath: string) => void;

	constructor(app: App, inputEl: HTMLInputElement, onSelect?: (folderPath: string) => void) {
		super(app, inputEl);
		this.inputEl = inputEl;
		this.onSelectCallback = onSelect;
	}

	private getFolders(): TFolder[] {
		return this.app.vault
			.getAllLoadedFiles()
			.filter((file): file is TFolder => file instanceof TFolder);
	}

	getSuggestions(query: string): TFolder[] {
		const folders = this.getFolders();
		const lowerCaseQuery = query.toLowerCase();
		return folders.filter((folder) => folder.path.toLowerCase().contains(lowerCaseQuery));
	}

	renderSuggestion(folder: TFolder, el: HTMLElement): void {
		el.setText(folder.path);
	}

	selectSuggestion(folder: TFolder): void {
		this.inputEl.value = folder.path;
		this.inputEl.dispatchEvent(new Event("input"));
		this.inputEl.dispatchEvent(new Event("change"));
		this.onSelectCallback?.(folder.path);
		this.close();
	}
}

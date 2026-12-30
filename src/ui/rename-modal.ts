import { App, Modal, normalizePath, Notice, TFile } from "obsidian";
import type PicButlerPlugin from "../main";
import { collectVaultBacklinks } from "../utils/references";

const ILLEGAL_FILENAME_CHARS = /[\\/:*?"<>|]/;

export class RenameFileModal extends Modal {
	private plugin: PicButlerPlugin;
	private file: TFile;
	private onRenamed?: (file: TFile) => void;

	constructor(app: App, plugin: PicButlerPlugin, file: TFile, onRenamed?: (file: TFile) => void) {
		super(app);
		this.plugin = plugin;
		this.file = file;
		this.onRenamed = onRenamed;
	}

	onOpen(): void {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.addClass("picbutler-rename-modal");

		contentEl.createEl("h2", { text: "Rename file" });

		const field = contentEl.createDiv({ cls: "picbutler-rename-field" });
		const inputRow = field.createDiv({ cls: "picbutler-rename-input-row" });
		const input = inputRow.createEl("input", {
			type: "text",
			cls: "picbutler-rename-input",
			value: this.file.basename,
			attr: { "aria-label": "New file name" },
		});
		if (this.file.extension) {
			inputRow.createSpan({
				cls: "picbutler-rename-ext",
				text: `.${this.file.extension}`,
			});
		}
		const errorEl = field.createDiv({ cls: "picbutler-field-error is-hidden" });

		const buttonContainer = contentEl.createDiv({ cls: "modal-button-container" });
		const submitBtn = buttonContainer.createEl("button", { text: "Rename", cls: "mod-cta" });
		const cancelBtn = buttonContainer.createEl("button", { text: "Cancel" });
		cancelBtn.addEventListener("click", () => this.close());

		const getTargetPath = (rawBasename: string): string => {
			const parentPath = this.file.parent?.path ?? "";
			const fileName = this.file.extension ? `${rawBasename}.${this.file.extension}` : rawBasename;
			return normalizePath(parentPath ? `${parentPath}/${fileName}` : fileName);
		};

		const validate = (): string | null => {
			const trimmed = input.value.trim();
			if (!trimmed) {
				return "File name cannot be empty.";
			}
			if (trimmed === "." || trimmed === ".." || ILLEGAL_FILENAME_CHARS.test(trimmed)) {
				return 'File name cannot contain \\ / : * ? " < > | characters.';
			}
			const targetPath = getTargetPath(trimmed);
			if (targetPath !== this.file.path && this.app.vault.getAbstractFileByPath(targetPath)) {
				return "A file with this name already exists in this folder.";
			}
			return null;
		};

		const syncValidation = (): boolean => {
			const err = validate();
			if (err) {
				errorEl.setText(err);
				errorEl.removeClass("is-hidden");
				input.addClass("is-invalid");
				submitBtn.disabled = true;
				return false;
			}
			errorEl.addClass("is-hidden");
			input.removeClass("is-invalid");
			submitBtn.disabled = input.value.trim() === this.file.basename;
			return true;
		};

		const submit = async (): Promise<void> => {
			if (!syncValidation()) {
				return;
			}
			const trimmed = input.value.trim();
			const targetPath = getTargetPath(trimmed);
			if (targetPath === this.file.path) {
				this.close();
				return;
			}

			submitBtn.disabled = true;
			submitBtn.setText("Renaming...");
			const oldName = this.file.name;
			const oldPath = this.file.path;

			try {
				const backlinks = await collectVaultBacklinks(this.app);
				const refNotes = (backlinks.get(oldPath) ?? []).filter((p) =>
					p.toLowerCase().endsWith(".md")
				);
				await this.app.fileManager.renameFile(this.file, targetPath);
				for (const notePath of refNotes) {
					const noteFile = this.app.vault.getAbstractFileByPath(notePath);
					if (noteFile instanceof TFile) {
						await this.plugin.organizer.updateLinksInNote(noteFile, oldName, oldPath, this.file);
					}
				}
				this.plugin.organizer.invalidateReferenceCache();
				new Notice(`Renamed to ${this.file.name}.`);
				this.onRenamed?.(this.file);
				this.close();
			} catch (error) {
				const msg = error instanceof Error ? error.message : String(error);
				errorEl.setText(`Rename failed: ${msg}`);
				errorEl.removeClass("is-hidden");
				submitBtn.disabled = false;
				submitBtn.setText("Rename");
			}
		};

		input.addEventListener("input", () => syncValidation());
		input.addEventListener("keydown", (event) => {
			if (event.key === "Enter") {
				event.preventDefault();
				void submit();
			}
		});
		submitBtn.addEventListener("click", () => void submit());

		syncValidation();
		window.requestAnimationFrame(() => {
			input.focus();
			input.select();
		});
	}

	onClose(): void {
		this.contentEl.empty();
	}
}

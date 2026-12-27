import { App, Modal, setIcon, TFile } from "obsidian";
import { formatFileSize, getFileIconName, getMediaKind } from "./image-bed/media";

export interface PreviewItem {
	label: string;
	file: TFile;
}

export interface PreviewModalOptions {
	selectable?: boolean;
	confirmText?: string;
	isDanger?: boolean;
}

export class PreviewModal extends Modal {
	private title: string;
	private items: PreviewItem[];
	private onApply: (selectedFiles: TFile[]) => Promise<void>;
	private options: PreviewModalOptions;
	private selectedPaths: Set<string>;

	constructor(
		app: App,
		title: string,
		items: PreviewItem[],
		onApply: (selectedFiles: TFile[]) => Promise<void>,
		options: PreviewModalOptions = {}
	) {
		super(app);
		this.title = title;
		this.items = items;
		this.onApply = onApply;
		this.options = options;
		this.selectedPaths = new Set(items.map((item) => item.file.path));
	}

	onOpen(): void {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.addClass("picbutler-preview-modal");

		contentEl.createEl("h2", { text: this.title });

		if (this.items.length === 0) {
			contentEl.createEl("p", { text: "No items to display." });
			return;
		}

		const summaryBar = contentEl.createDiv({ cls: "picbutler-preview-summary-bar" });
		const summaryText = summaryBar.createSpan({ cls: "picbutler-preview-summary" });

		const selectable = Boolean(this.options.selectable);
		let toggleAllBtn: HTMLButtonElement | null = null;
		if (selectable) {
			toggleAllBtn = summaryBar.createEl("button", {
				cls: "picbutler-preview-toggle-all",
				text: "Deselect all",
			});
		}

		const listContainer = contentEl.createDiv({ cls: "picbutler-preview-list" });
		const list = listContainer.createEl("ul", { cls: "picbutler-preview-items" });
		const checkboxes: Array<{ input: HTMLInputElement; path: string }> = [];

		const buttonContainer = contentEl.createDiv({ cls: "modal-button-container" });
		const applyButton = buttonContainer.createEl("button", {
			cls: this.options.isDanger ? "mod-warning" : "mod-cta",
		});
		const cancelButton = buttonContainer.createEl("button", { text: "Cancel" });
		cancelButton.addEventListener("click", () => this.close());

		const updateSummary = (): void => {
			const selectedItems = selectable
				? this.items.filter((item) => this.selectedPaths.has(item.file.path))
				: this.items;
			const totalSize = selectedItems.reduce((sum, item) => sum + item.file.stat.size, 0);
			const sizeLabel = formatFileSize(totalSize);

			if (selectable) {
				summaryText.setText(
					`${selectedItems.length} of ${this.items.length} file(s) selected · ${sizeLabel}`
				);
			} else {
				summaryText.setText(`${this.items.length} file(s) will be affected · ${sizeLabel}`);
			}

			const actionLabel = this.options.confirmText ?? "Apply";
			applyButton.setText(`${actionLabel} (${selectedItems.length})`);
			applyButton.disabled = selectedItems.length === 0;

			if (toggleAllBtn) {
				toggleAllBtn.setText(
					selectedItems.length === this.items.length ? "Deselect all" : "Select all"
				);
			}
		};

		for (const item of this.items) {
			const li = list.createEl("li", { cls: "picbutler-preview-item" });

			if (selectable) {
				const cb = li.createEl("input", {
					type: "checkbox",
					cls: "picbutler-preview-checkbox",
				});
				cb.checked = this.selectedPaths.has(item.file.path);
				cb.addEventListener("change", () => {
					if (cb.checked) {
						this.selectedPaths.add(item.file.path);
					} else {
						this.selectedPaths.delete(item.file.path);
					}
					updateSummary();
				});
				checkboxes.push({ input: cb, path: item.file.path });
			}

			const thumb = li.createDiv({ cls: "picbutler-preview-thumb" });
			if (getMediaKind(item.file.extension) === "image") {
				thumb.addClass("picbutler-checkerboard");
				const img = thumb.createEl("img", {
					attr: { loading: "lazy", alt: item.file.name },
				});
				img.src = this.app.vault.getResourcePath(item.file);
			} else {
				const iconEl = thumb.createSpan({ cls: "picbutler-preview-thumb-icon" });
				setIcon(iconEl, getFileIconName(item.file.extension));
			}

			const info = li.createDiv({ cls: "picbutler-preview-info" });
			info.createDiv({ cls: "picbutler-preview-path", text: item.label, attr: { title: item.label } });
			info.createDiv({
				cls: "picbutler-preview-meta",
				text: formatFileSize(item.file.stat.size),
			});
		}

		toggleAllBtn?.addEventListener("click", () => {
			const selectAll = this.selectedPaths.size < this.items.length;
			this.selectedPaths.clear();
			for (const entry of checkboxes) {
				entry.input.checked = selectAll;
				if (selectAll) {
					this.selectedPaths.add(entry.path);
				}
			}
			updateSummary();
		});

		applyButton.addEventListener("click", () => {
			const selectedFiles = selectable
				? this.items.filter((item) => this.selectedPaths.has(item.file.path)).map((item) => item.file)
				: this.items.map((item) => item.file);
			void this.applyChanges(applyButton, selectedFiles);
		});

		updateSummary();
	}

	private async applyChanges(applyButton: HTMLButtonElement, selectedFiles: TFile[]): Promise<void> {
		applyButton.disabled = true;
		applyButton.setText("Processing...");
		try {
			await this.onApply(selectedFiles);
		} finally {
			this.close();
		}
	}

	onClose(): void {
		const { contentEl } = this;
		contentEl.empty();
	}
}

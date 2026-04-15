import { App, Modal, TFile } from "obsidian";

interface PreviewItem {
    label: string;
    file: TFile;
}

export class PreviewModal extends Modal {
    private title: string;
    private items: PreviewItem[];
    private onApply: () => Promise<void>;

    constructor(app: App, title: string, items: PreviewItem[], onApply: () => Promise<void>) {
        super(app);
        this.title = title;
        this.items = items;
        this.onApply = onApply;
    }

    onOpen() {
        const { contentEl } = this;
        contentEl.empty();
        contentEl.addClass("picbutler-preview-modal");

        contentEl.createEl("h2", { text: this.title });

        if (this.items.length === 0) {
            contentEl.createEl("p", { text: "No items to display." });
            return;
        }

        contentEl.createEl("p", {
            text: `${this.items.length} file(s) will be affected:`,
            cls: "picbutler-preview-summary"
        });

        const listContainer = contentEl.createEl("div", { cls: "picbutler-preview-list" });

        const list = listContainer.createEl("ul", { cls: "picbutler-preview-items" });

        for (const item of this.items) {
            const li = list.createEl("li", { cls: "picbutler-preview-item" });
            li.setText(item.label);
        }

        const buttonContainer = contentEl.createDiv({ cls: "modal-button-container" });

        const applyButton = buttonContainer.createEl("button", {
            text: `Apply (${this.items.length} files)`,
            cls: "mod-cta"
        });
        applyButton.addEventListener("click", () => {
            void this.applyChanges(applyButton);
        });

        const cancelButton = buttonContainer.createEl("button", { text: "Cancel" });
        cancelButton.addEventListener("click", () => {
            this.close();
        });
    }

    private async applyChanges(applyButton: HTMLButtonElement): Promise<void> {
        applyButton.disabled = true;
        applyButton.setText("Processing...");
        try {
            await this.onApply();
        } finally {
            this.close();
        }
    }

    onClose() {
        const { contentEl } = this;
        contentEl.empty();
    }
}

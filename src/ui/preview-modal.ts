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
        listContainer.style.maxHeight = "400px";
        listContainer.style.overflowY = "auto";
        listContainer.style.border = "1px solid var(--background-modifier-border)";
        listContainer.style.borderRadius = "4px";
        listContainer.style.padding = "8px";
        listContainer.style.marginBottom = "16px";

        const list = listContainer.createEl("ul");
        list.style.listStyle = "none";
        list.style.padding = "0";
        list.style.margin = "0";

        for (const item of this.items) {
            const li = list.createEl("li");
            li.style.padding = "4px 0";
            li.style.borderBottom = "1px solid var(--background-modifier-border)";
            li.style.fontSize = "var(--font-ui-smaller)";
            li.setText(item.label);
        }

        const buttonContainer = contentEl.createDiv({ cls: "modal-button-container" });

        const applyButton = buttonContainer.createEl("button", {
            text: `Apply (${this.items.length} files)`,
            cls: "mod-cta"
        });
        applyButton.addEventListener("click", async () => {
            applyButton.disabled = true;
            applyButton.setText("Processing...");
            try {
                await this.onApply();
            } finally {
                this.close();
            }
        });

        const cancelButton = buttonContainer.createEl("button", { text: "Cancel" });
        cancelButton.addEventListener("click", () => {
            this.close();
        });
    }

    onClose() {
        const { contentEl } = this;
        contentEl.empty();
    }
}

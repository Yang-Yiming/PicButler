import { App, Modal } from "obsidian";

export class ConfirmationModal extends Modal {
    private message: string;
    private onConfirm: () => void | Promise<void>;
    private onCancel?: () => void;

    constructor(app: App, message: string, onConfirm: () => void | Promise<void>, onCancel?: () => void) {
        super(app);
        this.message = message;
        this.onConfirm = onConfirm;
        this.onCancel = onCancel;
    }

    onOpen() {
        const { contentEl } = this;
        contentEl.empty();

        contentEl.createEl("h2", { text: "Confirm action" });
        contentEl.createEl("p", { text: this.message });

        const buttonContainer = contentEl.createDiv({ cls: "modal-button-container" });

        const confirmButton = buttonContainer.createEl("button", { text: "Confirm", cls: "mod-cta" });
        confirmButton.addEventListener("click", () => {
            this.close();
            void this.onConfirm();
        });

        const cancelButton = buttonContainer.createEl("button", { text: "Cancel" });
        cancelButton.addEventListener("click", () => {
            this.close();
            if (this.onCancel) this.onCancel();
        });
    }

    onClose() {
        const { contentEl } = this;
        contentEl.empty();
    }
}

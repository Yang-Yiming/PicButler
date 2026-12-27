import { App, Modal } from "obsidian";

export interface ConfirmationModalOptions {
	title?: string;
	confirmText?: string;
	isDanger?: boolean;
}

export class ConfirmationModal extends Modal {
	private message: string;
	private onConfirm: () => void | Promise<void>;
	private onCancel?: () => void;
	private options: ConfirmationModalOptions;

	constructor(
		app: App,
		message: string,
		onConfirm: () => void | Promise<void>,
		onCancel?: () => void,
		options: ConfirmationModalOptions = {}
	) {
		super(app);
		this.message = message;
		this.onConfirm = onConfirm;
		this.onCancel = onCancel;
		this.options = options;
	}

	onOpen(): void {
		const { contentEl } = this;
		contentEl.empty();

		contentEl.createEl("h2", { text: this.options.title ?? "Confirm action" });
		contentEl.createEl("p", { text: this.message });

		const buttonContainer = contentEl.createDiv({ cls: "modal-button-container" });

		const confirmButton = buttonContainer.createEl("button", {
			text: this.options.confirmText ?? "Confirm",
			cls: this.options.isDanger ? "mod-warning" : "mod-cta",
		});
		confirmButton.addEventListener("click", () => {
			this.close();
			void this.onConfirm();
		});

		const cancelButton = buttonContainer.createEl("button", { text: "Cancel" });
		cancelButton.addEventListener("click", () => {
			this.close();
			if (this.onCancel) {
				this.onCancel();
			}
		});
	}

	onClose(): void {
		const { contentEl } = this;
		contentEl.empty();
	}
}

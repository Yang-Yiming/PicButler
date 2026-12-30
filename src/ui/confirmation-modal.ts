import { App, Modal, setIcon } from "obsidian";

export interface ConfirmationModalOptions {
	title?: string;
	confirmText?: string;
	isDanger?: boolean;
	warningText?: string;
	details?: string[];
}

export class ConfirmationModal extends Modal {
	private message: string;
	private onConfirm: () => void | Promise<void>;
	private onCancel?: () => void;
	private options: ConfirmationModalOptions;
	private settled = false;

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
		contentEl.addClass("picbutler-confirm-modal");

		contentEl.createEl("h2", { text: this.options.title ?? "Confirm action" });
		contentEl.createEl("p", { text: this.message });

		if (this.options.warningText || (this.options.details && this.options.details.length > 0)) {
			const callout = contentEl.createDiv({ cls: "picbutler-confirm-warning" });
			if (this.options.warningText) {
				const header = callout.createDiv({ cls: "picbutler-confirm-warning-header" });
				setIcon(header.createSpan({ cls: "picbutler-confirm-warning-icon" }), "alert-triangle");
				header.createSpan({ text: this.options.warningText });
			}
			if (this.options.details && this.options.details.length > 0) {
				const list = callout.createEl("ul", { cls: "picbutler-confirm-warning-list" });
				const maxItems = 6;
				for (const item of this.options.details.slice(0, maxItems)) {
					list.createEl("li", { text: item });
				}
				if (this.options.details.length > maxItems) {
					list.createEl("li", {
						cls: "picbutler-confirm-warning-more",
						text: `+${this.options.details.length - maxItems} more`,
					});
				}
			}
		}

		const buttonContainer = contentEl.createDiv({ cls: "modal-button-container" });

		const confirmButton = buttonContainer.createEl("button", {
			text: this.options.confirmText ?? "Confirm",
			cls: this.options.isDanger ? "mod-warning" : "mod-cta",
		});
		confirmButton.addEventListener("click", () => {
			this.settled = true;
			this.close();
			void this.onConfirm();
		});

		const cancelButton = buttonContainer.createEl("button", { text: "Cancel" });
		cancelButton.addEventListener("click", () => {
			this.settled = true;
			this.close();
			this.onCancel?.();
		});
	}

	onClose(): void {
		if (!this.settled) {
			this.settled = true;
			this.onCancel?.();
		}
		this.contentEl.empty();
	}
}

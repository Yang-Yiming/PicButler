import { App, Modal, setIcon, TFile } from "obsidian";
import { formatDate, formatFileSize, getFileIconName, getMediaKind } from "./media";

export interface QuickLookActions {
	openInTab: (file: TFile) => void;
	insertLink: (file: TFile) => void;
	copyLink: (file: TFile) => void;
	getReferencingNotes: (file: TFile) => string[];
	openNote: (notePath: string) => void;
	/** Resolves true when the file was actually deleted. */
	deleteFile: (file: TFile) => Promise<boolean>;
}

/** Large preview with ←/→ navigation inside the scope it was opened from. */
export class QuickLookModal extends Modal {
	private files: TFile[];
	private index: number;
	private stageEl!: HTMLElement;
	private titleEl_!: HTMLElement;
	private metaEl!: HTMLElement;
	private counterEl!: HTMLElement;
	private prevButton!: HTMLElement;
	private nextButton!: HTMLElement;
	private backdropButton!: HTMLElement;
	private refsEl!: HTMLElement;
	private backdropMode: "checker" | "light" | "dark" = "checker";

	constructor(app: App, files: TFile[], index: number, private actions: QuickLookActions) {
		super(app);
		this.files = [...files];
		this.index = Math.max(0, Math.min(files.length - 1, index));
	}

	onOpen(): void {
		this.modalEl.addClass("picbutler-quicklook");
		this.containerEl.addClass("picbutler-quicklook-container");
		const { contentEl } = this;
		contentEl.empty();

		const bar = contentEl.createDiv({ cls: "picbutler-quicklook-bar" });
		const copy = bar.createDiv({ cls: "picbutler-quicklook-copy" });
		this.titleEl_ = copy.createDiv({ cls: "picbutler-quicklook-title" });
		this.metaEl = copy.createDiv({ cls: "picbutler-quicklook-meta" });
		const tools = bar.createDiv({ cls: "picbutler-quicklook-tools" });
		this.counterEl = tools.createSpan({ cls: "picbutler-quicklook-counter" });
		this.backdropButton = this.tool(tools, "contrast", "Cycle preview background", () => this.cycleBackdrop());
		this.tool(tools, "file-input", "Insert into active note", () => {
			this.withCurrent((file) => this.actions.insertLink(file));
		});
		this.tool(tools, "link", "Copy Markdown link", () => this.withCurrent((file) => this.actions.copyLink(file)));
		this.tool(tools, "external-link", "Open in new tab", () => {
			this.withCurrent((file) => this.actions.openInTab(file));
			this.close();
		});
		this.tool(tools, "trash-2", "Delete", () => void this.deleteCurrent(), "mod-warning");

		const body = contentEl.createDiv({ cls: "picbutler-quicklook-body" });
		this.prevButton = this.tool(body, "chevron-left", "Previous", () => this.step(-1), "picbutler-quicklook-nav is-prev");
		this.stageEl = body.createDiv({ cls: "picbutler-quicklook-stage" });
		this.nextButton = this.tool(body, "chevron-right", "Next", () => this.step(1), "picbutler-quicklook-nav is-next");

		this.refsEl = contentEl.createDiv({ cls: "picbutler-quicklook-refs" });

		this.scope.register([], "ArrowLeft", () => {
			this.step(-1);
			return false;
		});
		this.scope.register([], "ArrowRight", () => {
			this.step(1);
			return false;
		});
		this.scope.register([], " ", (event) => {
			if (event.target instanceof HTMLMediaElement) {
				return true;
			}
			this.close();
			return false;
		});

		this.renderCurrent();
	}

	onClose(): void {
		this.contentEl.empty();
	}

	private tool(parent: HTMLElement, icon: string, label: string, onClick: () => void, cls = ""): HTMLElement {
		const button = parent.createDiv({
			cls: `clickable-icon picbutler-quicklook-tool ${cls}`.trim(),
			attr: { role: "button", tabindex: "0", "aria-label": label },
		});
		setIcon(button, icon);
		button.addEventListener("click", (event) => {
			event.stopPropagation();
			onClick();
		});
		button.addEventListener("keydown", (event) => {
			if (event.key === "Enter" || event.key === " ") {
				event.preventDefault();
				event.stopPropagation();
				onClick();
			}
		});
		return button;
	}

	private withCurrent(action: (file: TFile) => void): void {
		const file = this.files[this.index];
		if (file) {
			action(file);
		}
	}

	private step(delta: number): void {
		if (this.files.length <= 1) {
			return;
		}
		this.index = (this.index + delta + this.files.length) % this.files.length;
		this.renderCurrent();
	}

	private async deleteCurrent(): Promise<void> {
		const file = this.files[this.index];
		if (!file || !(await this.actions.deleteFile(file))) {
			return;
		}
		this.files.splice(this.index, 1);
		if (this.files.length === 0) {
			this.close();
			return;
		}
		this.index = Math.min(this.index, this.files.length - 1);
		this.renderCurrent();
	}

	private cycleBackdrop(): void {
		const order: Array<"checker" | "light" | "dark"> = ["checker", "light", "dark"];
		const next = order[(order.indexOf(this.backdropMode) + 1) % order.length] ?? "checker";
		this.backdropMode = next;
		this.applyBackdropClass();
	}

	private applyBackdropClass(): void {
		this.stageEl.toggleClass("is-backdrop-checker", this.backdropMode === "checker");
		this.stageEl.toggleClass("is-backdrop-light", this.backdropMode === "light");
		this.stageEl.toggleClass("is-backdrop-dark", this.backdropMode === "dark");
		const labels = { checker: "Checkerboard", light: "Light", dark: "Dark" };
		this.backdropButton.setAttribute(
			"aria-label",
			`Preview background: ${labels[this.backdropMode]}. Click to switch`
		);
	}

	private renderReferences(file: TFile): void {
		this.refsEl.empty();
		const notes = this.actions.getReferencingNotes(file);
		const label = this.refsEl.createSpan({ cls: "picbutler-quicklook-refs-label" });
		if (notes.length === 0) {
			setIcon(label.createSpan({ cls: "picbutler-quicklook-refs-icon" }), "unlink");
			label.createSpan({ text: "Not referenced in any note" });
			return;
		}
		setIcon(label.createSpan({ cls: "picbutler-quicklook-refs-icon" }), "link-2");
		label.createSpan({ text: `Referenced in ${notes.length}:` });
		const list = this.refsEl.createDiv({ cls: "picbutler-quicklook-refs-list" });
		for (const notePath of notes) {
			const noteName = notePath.replace(/\.md$/i, "").split("/").pop() ?? notePath;
			const pill = list.createEl("button", {
				cls: "picbutler-quicklook-ref-pill",
				attr: { title: notePath },
			});
			setIcon(pill.createSpan({ cls: "picbutler-quicklook-ref-pill-icon" }), "file-text");
			pill.createSpan({ text: noteName });
			pill.addEventListener("click", () => {
				this.actions.openNote(notePath);
				this.close();
			});
		}
	}

	private renderCurrent(): void {
		const file = this.files[this.index];
		if (!file) {
			return;
		}
		const multiple = this.files.length > 1;
		this.prevButton.toggleClass("is-hidden", !multiple);
		this.nextButton.toggleClass("is-hidden", !multiple);
		this.counterEl.setText(multiple ? `${this.index + 1} / ${this.files.length}` : "");
		this.titleEl_.setText(file.name);
		this.titleEl_.title = file.path;
		const baseMeta = `${formatFileSize(file.stat.size)} · ${formatDate(file.stat.mtime)}`;
		this.metaEl.setText(baseMeta);
		this.renderReferences(file);

		// Preload the neighbours so arrowing feels instant.
		for (const neighbour of [this.files[this.index + 1], this.files[this.index - 1]]) {
			if (neighbour && getMediaKind(neighbour.extension) === "image") {
				new Image().src = this.app.vault.getResourcePath(neighbour);
			}
		}

		this.stageEl.empty();
		const src = this.app.vault.getResourcePath(file);
		const kind = getMediaKind(file.extension);
		if (kind === "image") {
			this.backdropButton.removeClass("is-hidden");
			this.applyBackdropClass();
			const img = this.stageEl.createEl("img", { attr: { alt: file.name, src } });
			img.addEventListener("load", () => {
				if (this.files[this.index] === file && img.naturalWidth > 0) {
					this.metaEl.setText(`${img.naturalWidth} × ${img.naturalHeight} · ${baseMeta}`);
				}
			});
			return;
		}
		this.backdropButton.addClass("is-hidden");
		this.stageEl.removeClass("is-backdrop-checker", "is-backdrop-light", "is-backdrop-dark");
		if (kind === "video") {
			this.stageEl.createEl("video", { attr: { src, controls: "" } });
			return;
		}
		if (kind === "audio") {
			this.stageEl.createEl("audio", { attr: { src, controls: "" } });
			return;
		}
		const fallback = this.stageEl.createDiv({ cls: "picbutler-quicklook-fallback" });
		setIcon(fallback.createDiv({ cls: "picbutler-quicklook-fallback-icon" }), getFileIconName(file.extension));
		fallback.createDiv({ text: "No preview for this file type." });
		const open = fallback.createEl("button", { text: "Open in new tab", cls: "mod-cta" });
		open.addEventListener("click", () => {
			this.actions.openInTab(file);
			this.close();
		});
	}
}

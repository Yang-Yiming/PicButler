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

const MIN_ZOOM = 1;
const MAX_ZOOM = 4;

/** Large preview with ←/→ navigation and image zoom/pan inside the scope it was opened from. */
export class QuickLookModal extends Modal {
	private files: TFile[];
	private index: number;
	private stageEl!: HTMLElement;
	private titleEl_!: HTMLElement;
	private metaEl!: HTMLElement;
	private counterEl!: HTMLElement;
	private prevButton!: HTMLElement;
	private nextButton!: HTMLElement;
	private zoomButton!: HTMLElement;
	private backdropButton!: HTMLElement;
	private refsEl!: HTMLElement;
	private backdropMode: "checker" | "light" | "dark" = "checker";

	private activeImg: HTMLImageElement | null = null;
	private zoom = 1;
	private panX = 0;
	private panY = 0;
	private isPanning = false;
	private dragMoved = false;
	private panStartX = 0;
	private panStartY = 0;
	private panOriginX = 0;
	private panOriginY = 0;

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
		this.zoomButton = this.tool(tools, "zoom-in", "Toggle zoom (Z)", () => this.toggleZoom());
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
		this.bindStageZoomEvents();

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
		this.scope.register([], "z", () => {
			if (this.activeImg) {
				this.toggleZoom();
				return false;
			}
			return true;
		});
		this.scope.register([], "=", () => {
			if (this.activeImg) {
				this.setZoom(this.zoom + 0.5);
				return false;
			}
			return true;
		});
		this.scope.register([], "-", () => {
			if (this.activeImg) {
				this.setZoom(this.zoom - 0.5);
				return false;
			}
			return true;
		});
		this.scope.register([], "0", () => {
			if (this.activeImg) {
				this.resetZoom();
				return false;
			}
			return true;
		});

		this.renderCurrent();
	}

	onClose(): void {
		this.activeImg = null;
		this.contentEl.empty();
	}

	private bindStageZoomEvents(): void {
		this.stageEl.addEventListener(
			"wheel",
			(event) => {
				if (!this.activeImg) {
					return;
				}
				if (event.ctrlKey || event.metaKey || this.zoom > 1) {
					event.preventDefault();
					const delta = event.deltaY < 0 ? 0.25 : -0.25;
					this.setZoom(this.zoom + delta);
				}
			},
			{ passive: false }
		);

		this.stageEl.addEventListener("pointerdown", (event) => {
			if (!this.activeImg || this.zoom <= 1 || event.button !== 0) {
				return;
			}
			this.isPanning = true;
			this.dragMoved = false;
			this.panStartX = event.clientX;
			this.panStartY = event.clientY;
			this.panOriginX = this.panX;
			this.panOriginY = this.panY;
			this.stageEl.addClass("is-panning");
			this.stageEl.setPointerCapture(event.pointerId);
		});

		this.stageEl.addEventListener("pointermove", (event) => {
			if (!this.isPanning) {
				return;
			}
			const dx = event.clientX - this.panStartX;
			const dy = event.clientY - this.panStartY;
			if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
				this.dragMoved = true;
			}
			this.panX = this.panOriginX + dx;
			this.panY = this.panOriginY + dy;
			this.applyZoomTransform();
		});

		const stopPan = (event: PointerEvent): void => {
			if (!this.isPanning) {
				return;
			}
			this.isPanning = false;
			this.stageEl.removeClass("is-panning");
			if (this.stageEl.hasPointerCapture(event.pointerId)) {
				this.stageEl.releasePointerCapture(event.pointerId);
			}
		};
		this.stageEl.addEventListener("pointerup", stopPan);
		this.stageEl.addEventListener("pointercancel", stopPan);
	}

	private resetZoom(): void {
		this.zoom = 1;
		this.panX = 0;
		this.panY = 0;
		this.isPanning = false;
		this.stageEl.removeClass("is-zoomed", "is-panning");
		this.applyZoomTransform();
		this.syncZoomButton();
	}

	private toggleZoom(): void {
		if (this.zoom > 1) {
			this.resetZoom();
		} else {
			this.setZoom(2);
		}
	}

	private setZoom(nextZoom: number): void {
		const clamped = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(nextZoom * 4) / 4));
		this.zoom = clamped;
		if (clamped <= 1) {
			this.panX = 0;
			this.panY = 0;
		}
		this.stageEl.toggleClass("is-zoomed", clamped > 1);
		this.applyZoomTransform();
		this.syncZoomButton();
	}

	private applyZoomTransform(): void {
		if (!this.activeImg) {
			return;
		}
		this.activeImg.style.setProperty("--picbutler-zoom", String(this.zoom));
		this.activeImg.style.setProperty("--picbutler-pan-x", `${this.panX}px`);
		this.activeImg.style.setProperty("--picbutler-pan-y", `${this.panY}px`);
	}

	private syncZoomButton(): void {
		const zoomed = this.zoom > 1;
		setIcon(this.zoomButton, zoomed ? "zoom-out" : "zoom-in");
		this.zoomButton.toggleClass("is-active", zoomed);
		this.zoomButton.setAttribute(
			"aria-label",
			zoomed ? `Reset zoom (${Math.round(this.zoom * 100)}%)` : "Zoom in (Z)"
		);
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
			const noteName = notePath.replace(/\.(md|canvas)$/i, "").split("/").pop() ?? notePath;
			const pill = list.createEl("button", {
				cls: "picbutler-quicklook-ref-pill",
				attr: { title: notePath },
			});
			setIcon(
				pill.createSpan({ cls: "picbutler-quicklook-ref-pill-icon" }),
				notePath.toLowerCase().endsWith(".canvas") ? "layout-dashboard" : "file-text"
			);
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
		this.activeImg = null;
		this.resetZoom();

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
			this.zoomButton.removeClass("is-hidden");
			this.backdropButton.removeClass("is-hidden");
			this.applyBackdropClass();
			const img = this.stageEl.createEl("img", {
				cls: "picbutler-quicklook-img",
				attr: { alt: file.name, src, draggable: "false" },
			});
			this.activeImg = img;
			this.applyZoomTransform();
			img.addEventListener("click", () => {
				if (this.dragMoved) {
					this.dragMoved = false;
					return;
				}
				this.toggleZoom();
			});
			img.addEventListener("load", () => {
				if (this.files[this.index] === file && img.naturalWidth > 0) {
					this.metaEl.setText(`${img.naturalWidth} × ${img.naturalHeight} · ${baseMeta}`);
				}
			});
			return;
		}
		this.zoomButton.addClass("is-hidden");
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

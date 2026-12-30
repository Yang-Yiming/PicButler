import { App, Modal, Notice, setIcon, TFile } from "obsidian";
import type PicButlerPlugin from "../main";
import type { DuplicateGroup, DuplicateScanResult } from "../utils/organizer";
import { collectVaultBacklinks } from "../utils/references";
import { formatFileSize, getFileIconName, getMediaKind } from "./image-bed/media";

export class DuplicatesModal extends Modal {
	private plugin: PicButlerPlugin;
	private groups: DuplicateGroup[];
	private skippedLargeFiles: number;
	private backlinks = new Map<string, string[]>();
	private keepSelection = new Map<string, string>();
	private onChanged?: () => void;

	constructor(
		app: App,
		plugin: PicButlerPlugin,
		scanResult: DuplicateScanResult,
		onChanged?: () => void
	) {
		super(app);
		this.plugin = plugin;
		this.groups = scanResult.groups.map((group) => ({ ...group, files: [...group.files] }));
		this.skippedLargeFiles = scanResult.skippedLargeFiles;
		this.onChanged = onChanged;
	}

	async onOpen(): Promise<void> {
		this.modalEl.addClass("picbutler-duplicates-modal-shell");
		const { contentEl } = this;
		contentEl.empty();
		contentEl.addClass("picbutler-duplicates-modal");
		contentEl.createEl("h2", { text: "Duplicate files" });
		contentEl.createDiv({ cls: "picbutler-duplicates-loading", text: "Checking note references..." });

		this.backlinks = await collectVaultBacklinks(this.app);
		for (const group of this.groups) {
			const defaultKeep = this.pickDefaultKeepFile(group);
			if (defaultKeep) {
				this.keepSelection.set(group.hash, defaultKeep.path);
			}
		}
		this.render();
	}

	private pickDefaultKeepFile(group: DuplicateGroup): TFile | undefined {
		const sorted = [...group.files].sort((a, b) => {
			const refsA = this.backlinks.get(a.path)?.length ?? 0;
			const refsB = this.backlinks.get(b.path)?.length ?? 0;
			if (refsB !== refsA) {
				return refsB - refsA;
			}
			return a.stat.ctime - b.stat.ctime;
		});
		return sorted[0] ?? group.files[0];
	}

	private render(): void {
		const { contentEl } = this;
		contentEl.empty();

		contentEl.createEl("h2", { text: "Duplicate files" });

		if (this.groups.length === 0) {
			const empty = contentEl.createDiv({ cls: "picbutler-duplicates-empty" });
			setIcon(empty.createDiv({ cls: "picbutler-duplicates-empty-icon" }), "check-circle-2");
			empty.createDiv({ text: "No duplicate files remain." });
			const footer = contentEl.createDiv({ cls: "modal-button-container" });
			const closeBtn = footer.createEl("button", { text: "Done", cls: "mod-cta" });
			closeBtn.addEventListener("click", () => this.close());
			return;
		}

		const reclaimable = this.groups.reduce(
			(sum, group) => sum + group.size * Math.max(0, group.files.length - 1),
			0
		);
		const summaryBar = contentEl.createDiv({ cls: "picbutler-preview-summary-bar" });
		const summaryParts = [
			`${this.groups.length} duplicate group(s)`,
			`${formatFileSize(reclaimable)} reclaimable`,
		];
		if (this.skippedLargeFiles > 0) {
			summaryParts.push(`${this.skippedLargeFiles} file(s) > 100 MB skipped`);
		}
		summaryBar.createSpan({
			cls: "picbutler-preview-summary",
			text: summaryParts.join(" · "),
		});

		const mergeAllBtn = summaryBar.createEl("button", {
			text: "Merge all groups",
			cls: "mod-cta picbutler-preview-toggle-all",
		});
		mergeAllBtn.addEventListener("click", () => void this.mergeAll(mergeAllBtn));

		const list = contentEl.createDiv({ cls: "picbutler-duplicates-list" });
		for (const group of this.groups) {
			this.renderGroup(list, group);
		}

		const footer = contentEl.createDiv({ cls: "modal-button-container" });
		const closeBtn = footer.createEl("button", { text: "Close" });
		closeBtn.addEventListener("click", () => this.close());
	}

	private renderGroup(parent: HTMLElement, group: DuplicateGroup): void {
		const card = parent.createDiv({ cls: "picbutler-dup-group" });
		const header = card.createDiv({ cls: "picbutler-dup-group-header" });

		const previewFile = group.files[0];
		if (previewFile) {
			const thumb = header.createDiv({ cls: "picbutler-preview-thumb" });
			if (getMediaKind(previewFile.extension) === "image") {
				const img = thumb.createEl("img", {
					attr: { loading: "lazy", alt: previewFile.name },
				});
				img.src = this.app.vault.getResourcePath(previewFile);
			} else {
				const iconEl = thumb.createSpan({ cls: "picbutler-preview-thumb-icon" });
				setIcon(iconEl, getFileIconName(previewFile.extension));
			}
		}

		const info = header.createDiv({ cls: "picbutler-dup-group-info" });
		info.createDiv({
			cls: "picbutler-dup-group-title",
			text: `${group.files.length} identical copies · ${formatFileSize(group.size)} each`,
		});
		info.createDiv({
			cls: "picbutler-dup-group-sub",
			text: "Choose one copy to keep. Links to the other copies will be redirected before deletion.",
		});

		const mergeBtn = header.createEl("button", {
			text: "Merge",
			cls: "picbutler-dup-merge-btn",
		});
		mergeBtn.addEventListener("click", () => void this.mergeGroup(group, mergeBtn));

		const rows = card.createDiv({ cls: "picbutler-dup-files" });
		const selectedKeepPath = this.keepSelection.get(group.hash) ?? group.files[0]?.path;

		for (const file of group.files) {
			const row = rows.createEl("label", { cls: "picbutler-dup-file-row" });
			const radio = row.createEl("input", {
				type: "radio",
				attr: { name: `picbutler-dup-${group.hash}` },
			});
			radio.checked = file.path === selectedKeepPath;
			radio.addEventListener("change", () => {
				if (radio.checked) {
					this.keepSelection.set(group.hash, file.path);
				}
			});

			row.createSpan({ cls: "picbutler-dup-file-path", text: file.path, attr: { title: file.path } });
			const refCount = this.backlinks.get(file.path)?.length ?? 0;
			row.createSpan({
				cls: `picbutler-dup-ref-badge${refCount === 0 ? " is-unused" : ""}`,
				text: refCount === 0 ? "Unused" : `${refCount} ref${refCount === 1 ? "" : "s"}`,
			});
		}
	}

	private async mergeGroup(group: DuplicateGroup, button: HTMLButtonElement): Promise<void> {
		const keepPath = this.keepSelection.get(group.hash);
		const keepFile = group.files.find((f) => f.path === keepPath) ?? group.files[0];
		if (!keepFile) {
			return;
		}
		const removeFiles = group.files.filter((f) => f.path !== keepFile.path);
		button.disabled = true;
		button.setText("Merging...");

		const removed = await this.plugin.organizer.mergeDuplicateGroup(keepFile, removeFiles);
		if (removed > 0) {
			new Notice(`Kept ${keepFile.name} and removed ${removed} duplicate(s).`);
			this.groups = this.groups.filter((g) => g.hash !== group.hash);
			this.onChanged?.();
			this.render();
		} else {
			button.disabled = false;
			button.setText("Merge");
		}
	}

	private async mergeAll(button: HTMLButtonElement): Promise<void> {
		button.disabled = true;
		button.setText("Merging...");
		let totalRemoved = 0;

		for (const group of [...this.groups]) {
			const keepPath = this.keepSelection.get(group.hash);
			const keepFile = group.files.find((f) => f.path === keepPath) ?? group.files[0];
			if (!keepFile) {
				continue;
			}
			const removeFiles = group.files.filter((f) => f.path !== keepFile.path);
			totalRemoved += await this.plugin.organizer.mergeDuplicateGroup(keepFile, removeFiles);
		}

		if (totalRemoved > 0) {
			new Notice(`Merged all groups and removed ${totalRemoved} duplicate file(s).`);
			this.groups = [];
			this.onChanged?.();
			this.render();
		} else {
			button.disabled = false;
			button.setText("Merge all groups");
		}
	}

	onClose(): void {
		this.contentEl.empty();
	}
}

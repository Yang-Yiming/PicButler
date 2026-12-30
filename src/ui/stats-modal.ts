import { App, Modal, setIcon } from "obsidian";
import type PicButlerPlugin from "../main";
import type { ImageBedStatistics } from "../utils/organizer";
import { formatFileSize } from "./image-bed/media";

export interface StatsModalActions {
	onClearUnused?: () => void;
	onFindDuplicates?: () => void;
}

export class StatsModal extends Modal {
	private stats: ImageBedStatistics;
	private actions: StatsModalActions;

	constructor(app: App, _plugin: PicButlerPlugin, stats: ImageBedStatistics, actions: StatsModalActions = {}) {
		super(app);
		this.stats = stats;
		this.actions = actions;
	}

	onOpen(): void {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.addClass("picbutler-stats-modal");

		const header = contentEl.createDiv({ cls: "picbutler-stats-header" });
		header.createEl("h2", { text: "Image bed statistics" });
		header.createDiv({ cls: "picbutler-stats-scope", text: this.stats.bedLabel });

		const kpiGrid = contentEl.createDiv({ cls: "picbutler-stats-kpis" });
		this.renderKpi(kpiGrid, "Total files", String(this.stats.totalFiles), formatFileSize(this.stats.totalSize));
		this.renderKpi(
			kpiGrid,
			"Unused files",
			String(this.stats.unusedFiles.length),
			this.stats.unusedFiles.length > 0 ? `${formatFileSize(this.stats.unusedSize)} reclaimable` : "All referenced",
			this.stats.unusedFiles.length > 0
		);
		this.renderKpi(kpiGrid, "Added (7 days)", String(this.stats.recentCount), "Recent activity");

		if (this.stats.extensionStats.length > 0) {
			const section = contentEl.createDiv({ cls: "picbutler-stats-breakdown" });
			section.createDiv({ cls: "picbutler-stats-section-title", text: "File types" });
			const maxSize = Math.max(1, ...this.stats.extensionStats.map((item) => item.size));

			for (const item of this.stats.extensionStats) {
				const row = section.createDiv({ cls: "picbutler-stats-ext-row" });
				row.createSpan({ cls: "picbutler-stats-ext-label", text: item.ext.toUpperCase() });
				const track = row.createDiv({ cls: "picbutler-stats-ext-track" });
				const bar = track.createDiv({ cls: "picbutler-stats-ext-bar" });
				const pct = Math.max(4, Math.round((item.size / maxSize) * 100));
				bar.style.width = `${pct}%`;
				row.createSpan({
					cls: "picbutler-stats-ext-meta",
					text: `${item.count} · ${formatFileSize(item.size)}`,
				});
			}
		}

		const footer = contentEl.createDiv({ cls: "modal-button-container" });
		if (this.actions.onFindDuplicates) {
			const dupBtn = footer.createEl("button", { cls: "picbutler-stats-action-btn" });
			setIcon(dupBtn.createSpan({ cls: "picbutler-btn-icon" }), "copy");
			dupBtn.createSpan({ text: "Find duplicates" });
			dupBtn.addEventListener("click", () => {
				this.close();
				this.actions.onFindDuplicates?.();
			});
		}
		if (this.actions.onClearUnused && this.stats.unusedFiles.length > 0) {
			const clearBtn = footer.createEl("button", { cls: "mod-warning picbutler-stats-action-btn" });
			setIcon(clearBtn.createSpan({ cls: "picbutler-btn-icon" }), "trash-2");
			clearBtn.createSpan({ text: `Clear unused (${this.stats.unusedFiles.length})` });
			clearBtn.addEventListener("click", () => {
				this.close();
				this.actions.onClearUnused?.();
			});
		}
		const closeBtn = footer.createEl("button", { text: "Close" });
		closeBtn.addEventListener("click", () => this.close());
	}

	private renderKpi(
		parent: HTMLElement,
		label: string,
		value: string,
		subtext: string,
		highlight = false
	): void {
		const card = parent.createDiv({ cls: `picbutler-stats-kpi${highlight ? " is-highlight" : ""}` });
		card.createDiv({ cls: "picbutler-stats-kpi-label", text: label });
		card.createDiv({ cls: "picbutler-stats-kpi-value", text: value });
		card.createDiv({ cls: "picbutler-stats-kpi-sub", text: subtext });
	}

	onClose(): void {
		this.contentEl.empty();
	}
}

import { setIcon, TFile } from "obsidian";
import type { ImageBedStack } from "./media";
import { getGridColumnCount, getPanelVisibleCount, getRowEndIndex, prefersReducedMotion } from "./layout";
import { createMoreTile, detachedDiv, getStackMetaText } from "./tiles";

const PANEL_MAX_ROWS = 2;
export const PANEL_SCOPE = "panel";

export interface StackPanelDeps {
	getFileTile: (file: TFile) => HTMLElement;
}

/**
 * Inline disclosure panel: a full-width grid row inserted right after the row
 * that contains the opened stack tile. Only one panel exists at a time.
 */
export class StackPanel {
	private el: HTMLElement | null = null;
	private grid: HTMLElement | null = null;
	private bodyGrid: HTMLElement | null = null;
	private files: TFile[] = [];
	stackId: string | null = null;

	constructor(private deps: StackPanelDeps) {}

	mount(grid: HTMLElement, stack: ImageBedStack, animate: boolean): void {
		this.close(animate);
		this.grid = grid;
		this.stackId = stack.id;
		this.files = stack.visibleFiles;

		const el = detachedDiv({ cls: "picbutler-stack-panel", attr: { "data-stack-panel": stack.id } });
		const inner = el.createDiv({ cls: "picbutler-stack-panel-inner" });
		const card = inner.createDiv({
			cls: "picbutler-stack-panel-card",
			attr: { role: "region", "aria-label": `${stack.label} files` },
		});
		card.createDiv({ cls: "picbutler-stack-panel-caret" });

		const header = card.createDiv({ cls: "picbutler-stack-panel-header" });
		const copy = header.createDiv({ cls: "picbutler-stack-panel-copy" });
		copy.createDiv({ cls: "picbutler-stack-panel-title", text: stack.label });
		copy.createDiv({ cls: "picbutler-stack-panel-meta", text: getStackMetaText(stack) });

		const actions = header.createDiv({ cls: "picbutler-stack-panel-actions" });
		this.addAction(actions, "check-check", "Select all in stack", "panel-select-all");
		this.addAction(actions, "maximize-2", "Open stack", "open-panel-stack");
		this.addAction(actions, "x", "Close", "panel-close");

		this.bodyGrid = card.createDiv({
			cls: "picbutler-grid picbutler-panel-grid",
			attr: { role: "listbox", "aria-label": `${stack.label} files`, "data-scope": PANEL_SCOPE },
		});
		for (const file of this.files) {
			this.bodyGrid.appendChild(this.deps.getFileTile(file));
		}

		this.el = el;
		this.place();
		this.fitRows();

		if (animate && !prefersReducedMotion()) {
			el.addClass("is-collapsed");
			window.requestAnimationFrame(() =>
				window.requestAnimationFrame(() => el.removeClass("is-collapsed"))
			);
		}
	}

	private addAction(parent: HTMLElement, icon: string, label: string, action: string): void {
		const button = parent.createDiv({
			cls: "clickable-icon picbutler-stack-panel-action",
			attr: { role: "button", tabindex: "0", "aria-label": label, "data-action": action },
		});
		setIcon(button, icon);
	}

	get isOpen(): boolean {
		return this.el !== null;
	}

	get visibleFiles(): TFile[] {
		return this.files;
	}

	get bodyEl(): HTMLElement | null {
		return this.bodyGrid;
	}

	/** Brings the panel into view once it has finished expanding. */
	revealSoon(): void {
		const el = this.el;
		if (!el) {
			return;
		}
		window.setTimeout(() => {
			if (el.isConnected) {
				el.scrollIntoView({ block: "nearest", behavior: prefersReducedMotion() ? "auto" : "smooth" });
			}
		}, 240);
	}

	/** Re-anchor after column count or tile size changes. */
	relayout(): void {
		if (!this.el || !this.grid) {
			return;
		}
		this.place();
		this.fitRows();
	}

	close(animate: boolean): void {
		const el = this.el;
		this.el = null;
		this.grid = null;
		this.bodyGrid = null;
		this.stackId = null;
		this.files = [];
		if (!el) {
			return;
		}
		if (!animate || prefersReducedMotion() || !el.isConnected) {
			el.remove();
			return;
		}
		el.addClass("is-collapsed", "is-leaving");
		const done = (): void => el.remove();
		el.addEventListener("transitionend", done, { once: true });
		window.setTimeout(done, 320);
	}

	private place(): void {
		const el = this.el;
		const grid = this.grid;
		if (!el || !grid || this.stackId === null) {
			return;
		}
		const tiles = Array.from(grid.children).filter(
			(child): child is HTMLElement =>
				child instanceof HTMLElement && child.hasClass("picbutler-tile")
		);
		const tile = tiles.find((item) => item.dataset.stackId === this.stackId);
		if (!tile) {
			return;
		}
		const rowEnd = tiles[getRowEndIndex(tiles.indexOf(tile), getGridColumnCount(grid), tiles.length)];
		if (rowEnd && rowEnd.nextElementSibling !== el) {
			rowEnd.after(el);
		}
		const gridRect = grid.getBoundingClientRect();
		const tileRect = tile.getBoundingClientRect();
		el.style.setProperty(
			"--picbutler-caret-x",
			`${tileRect.left + tileRect.width / 2 - gridRect.left}px`
		);
	}

	private fitRows(): void {
		const body = this.bodyGrid;
		if (!body) {
			return;
		}
		body.querySelector(".picbutler-more-tile")?.remove();
		const tiles = Array.from(body.querySelectorAll<HTMLElement>(".picbutler-file-tile"));
		const visible = getPanelVisibleCount(tiles.length, getGridColumnCount(body), PANEL_MAX_ROWS);
		for (const [index, tile] of tiles.entries()) {
			tile.toggleAttribute("hidden", index >= visible);
		}
		if (visible < tiles.length) {
			body.appendChild(createMoreTile(tiles.length - visible));
		}
	}
}

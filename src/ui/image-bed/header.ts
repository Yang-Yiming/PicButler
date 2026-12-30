import { setIcon } from "obsidian";
import type { MediaFilter } from "./backlinks";
import type { ImageBedViewMode, MediaSortBy } from "./media";

export interface HeaderHandlers {
	onImageBedMenu: (anchor: HTMLElement) => void;
	onSearch: (query: string) => void;
	onViewMode: (mode: ImageBedViewMode) => void;
	onToggleSelect: () => void;
	onMoreMenu: (anchor: HTMLElement) => void;
	onSortMenu: (anchor: HTMLElement) => void;
	onFilter: (filter: MediaFilter) => void;
}

export interface AvailableMediaTypes {
	images: boolean;
	av: boolean;
	documents: boolean;
}

export interface HeaderState {
	imageBedName: string;
	imageBedPath: string;
	query: string;
	viewMode: ImageBedViewMode;
	sortBy: MediaSortBy;
	filter: MediaFilter;
	unusedCount: number;
	availableTypes: AvailableMediaTypes;
	selecting: boolean;
	compactSummary: string;
}

const FILTER_OPTIONS: Array<{ value: MediaFilter; label: string }> = [
	{ value: "all", label: "All" },
	{ value: "images", label: "Images" },
	{ value: "av", label: "Audio & video" },
	{ value: "documents", label: "Documents" },
	{ value: "unused", label: "Unused" },
];

const SORT_LABELS: Record<MediaSortBy, string> = {
	recent: "Recent",
	name: "Name",
	size: "Size",
};

export interface HeaderController {
	update: (state: HeaderState) => void;
	focusSearch: () => void;
}

const VIEW_MODES: Array<{ mode: ImageBedViewMode; icon: string; label: string }> = [
	{ mode: "stacks", icon: "layers", label: "Stacks" },
	{ mode: "files", icon: "layout-grid", label: "All files" },
];

function iconButton(parent: HTMLElement, icon: string, label: string, cls = ""): HTMLElement {
	const button = parent.createDiv({
		cls: `clickable-icon picbutler-header-button ${cls}`.trim(),
		attr: { role: "button", tabindex: "0", "aria-label": label },
	});
	setIcon(button, icon);
	return button;
}

function onActivate(el: HTMLElement, handler: () => void): void {
	el.addEventListener("click", handler);
	el.addEventListener("keydown", (event) => {
		if (event.key === "Enter" || event.key === " ") {
			event.preventDefault();
			handler();
		}
	});
}

export function createHeader(parent: HTMLElement, handlers: HeaderHandlers): HeaderController {
	const header = parent.createDiv({ cls: "picbutler-header" });
	const row = header.createDiv({ cls: "picbutler-header-row" });

	const bedButton = row.createDiv({
		cls: "picbutler-bed-button",
		attr: { role: "button", tabindex: "0", "aria-haspopup": "menu" },
	});
	const bedName = bedButton.createSpan({ cls: "picbutler-bed-name" });
	setIcon(bedButton.createSpan({ cls: "picbutler-bed-chevron" }), "chevron-down");
	onActivate(bedButton, () => handlers.onImageBedMenu(bedButton));

	const search = row.createDiv({ cls: "picbutler-search" });
	setIcon(search.createSpan({ cls: "picbutler-search-icon" }), "search");
	const input = search.createEl("input", {
		type: "search",
		attr: { placeholder: "Search", "aria-label": "Search media", spellcheck: "false" },
	});
	const clear = search.createDiv({
		cls: "picbutler-search-clear clickable-icon",
		attr: { role: "button", "aria-label": "Clear search" },
	});
	setIcon(clear, "x");

	let searchTimer: number | null = null;
	const emitSearch = (immediate: boolean): void => {
		if (searchTimer !== null) {
			window.clearTimeout(searchTimer);
		}
		search.toggleClass("has-value", input.value.length > 0);
		if (immediate) {
			handlers.onSearch(input.value);
			return;
		}
		searchTimer = window.setTimeout(() => {
			searchTimer = null;
			handlers.onSearch(input.value);
		}, 120);
	};
	input.addEventListener("input", () => emitSearch(false));
	input.addEventListener("keydown", (event) => {
		if (event.key === "Escape" && input.value) {
			event.preventDefault();
			event.stopPropagation();
			input.value = "";
			emitSearch(true);
		}
	});
	clear.addEventListener("click", () => {
		input.value = "";
		emitSearch(true);
		input.focus();
	});

	const tools = row.createDiv({ cls: "picbutler-header-tools" });
	const modeSwitch = tools.createDiv({
		cls: "picbutler-mode-switch",
		attr: { role: "radiogroup", "aria-label": "Media view" },
	});
	const modeButtons = new Map<ImageBedViewMode, HTMLElement>();
	for (const { mode, icon, label } of VIEW_MODES) {
		const button = iconButton(modeSwitch, icon, label, "picbutler-mode-button");
		button.setAttribute("role", "radio");
		onActivate(button, () => handlers.onViewMode(mode));
		modeButtons.set(mode, button);
	}

	const selectButton = iconButton(tools, "check-square", "Select files");
	onActivate(selectButton, () => handlers.onToggleSelect());
	const moreButton = iconButton(tools, "more-horizontal", "More options");
	onActivate(moreButton, () => handlers.onMoreMenu(moreButton));

	// Second slim bar: dynamic filter chips (or quiet summary when no filters apply) + sort trigger
	const subRow = header.createDiv({ cls: "picbutler-header-subrow" });
	const filterRow = subRow.createDiv({
		cls: "picbutler-filter-row",
		attr: { role: "tablist", "aria-label": "Filter media" },
	});
	const filterChips = new Map<MediaFilter, { el: HTMLElement; countEl: HTMLElement | null }>();
	for (const { value, label } of FILTER_OPTIONS) {
		const chip = filterRow.createDiv({
			cls: "picbutler-filter-chip",
			attr: { role: "tab", tabindex: "0", "aria-selected": "false" },
		});
		chip.createSpan({ text: label });
		const countEl = value === "unused" ? chip.createSpan({ cls: "picbutler-filter-chip-count" }) : null;
		onActivate(chip, () => handlers.onFilter(value));
		filterChips.set(value, { el: chip, countEl });
	}
	const compactSummaryEl = subRow.createDiv({ cls: "picbutler-header-summary is-hidden" });

	const sortButton = subRow.createDiv({
		cls: "picbutler-sort-pill",
		attr: { role: "button", tabindex: "0", "aria-haspopup": "menu", "aria-label": "Change sort order" },
	});
	setIcon(sortButton.createSpan({ cls: "picbutler-sort-pill-icon" }), "arrow-up-down");
	const sortLabel = sortButton.createSpan({ cls: "picbutler-sort-pill-label" });
	onActivate(sortButton, () => handlers.onSortMenu(sortButton));

	return {
		update(state: HeaderState): void {
			bedName.setText(state.imageBedName);
			bedButton.setAttribute("aria-label", `Image bed: ${state.imageBedName}. Change image bed`);
			bedButton.title = state.imageBedPath;
			if (document.activeElement !== input && input.value !== state.query) {
				input.value = state.query;
			}
			search.toggleClass("has-value", input.value.length > 0);
			for (const [mode, button] of modeButtons) {
				const active = mode === state.viewMode;
				button.toggleClass("is-active", active);
				button.setAttribute("aria-checked", String(active));
			}
			selectButton.toggleClass("is-active", state.selecting);
			selectButton.setAttribute("aria-pressed", String(state.selecting));

			const sortText = SORT_LABELS[state.sortBy];
			sortLabel.setText(sortText);
			sortButton.setAttribute("aria-label", `Sorted by ${sortText.toLowerCase()}. Change sort order`);

			const typeCount =
				Number(state.availableTypes.images) +
				Number(state.availableTypes.av) +
				Number(state.availableTypes.documents);
			const showTypeChips = typeCount >= 2;
			const showUnusedChip = state.unusedCount > 0 || state.filter === "unused";
			const hasAnyFilter = showTypeChips || showUnusedChip || state.filter !== "all";

			filterRow.toggleClass("is-hidden", !hasAnyFilter);
			compactSummaryEl.toggleClass("is-hidden", hasAnyFilter);
			compactSummaryEl.setText(state.compactSummary);

			for (const [value, { el, countEl }] of filterChips) {
				let visible = false;
				if (value === "all") {
					visible = hasAnyFilter;
				} else if (value === "unused") {
					visible = showUnusedChip;
				} else if (value === "images") {
					visible = (showTypeChips && state.availableTypes.images) || state.filter === "images";
				} else if (value === "av") {
					visible = (showTypeChips && state.availableTypes.av) || state.filter === "av";
				} else if (value === "documents") {
					visible = (showTypeChips && state.availableTypes.documents) || state.filter === "documents";
				}

				el.toggleClass("is-hidden", !visible);
				const active = value === state.filter;
				el.toggleClass("is-active", active);
				el.setAttribute("aria-selected", String(active));
				if (countEl) {
					countEl.setText(state.unusedCount > 0 ? String(state.unusedCount) : "");
					countEl.toggleClass("is-hidden", state.unusedCount === 0);
				}
			}
		},
		focusSearch(): void {
			input.focus();
			input.select();
		},
	};
}

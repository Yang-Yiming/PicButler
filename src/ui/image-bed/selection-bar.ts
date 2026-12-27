import { setIcon } from "obsidian";

export interface SelectionBarState {
	count: number;
	total: number;
}

export interface SelectionBarHandlers {
	selectAll: () => void;
	insertLinks: () => void;
	copyLinks: () => void;
	deleteSelected: () => void;
	clear: () => void;
}

function barButton(
	parent: HTMLElement,
	text: string,
	icon: string | null,
	onClick: () => void,
	cls = ""
): HTMLButtonElement {
	const button = parent.createEl("button", { cls: `picbutler-selection-button ${cls}`.trim() });
	if (icon) {
		setIcon(button.createSpan({ cls: "picbutler-selection-button-icon" }), icon);
	}
	button.createSpan({ text });
	button.addEventListener("click", onClick);
	return button;
}

/** Floating action bar pinned to the bottom of the view while a selection is active. */
export function renderSelectionBar(
	host: HTMLElement,
	visible: boolean,
	state: SelectionBarState,
	h: SelectionBarHandlers
): void {
	host.empty();
	host.toggleClass("is-visible", visible);
	if (!visible) {
		return;
	}
	const bar = host.createDiv({ cls: "picbutler-selection-bar", attr: { role: "toolbar" } });
	bar.createSpan({
		cls: "picbutler-selection-count",
		text: state.count === 0 ? "Select files" : `${state.count} selected`,
		attr: { "aria-live": "polite" },
	});

	const actions = bar.createDiv({ cls: "picbutler-selection-actions" });
	const all = barButton(actions, "All", "check-check", h.selectAll);
	all.disabled = state.total === 0 || state.count >= state.total;
	all.setAttribute("aria-label", "Select all visible files");
	const insert = barButton(actions, "Insert", "file-input", h.insertLinks);
	insert.disabled = state.count === 0;
	insert.setAttribute("aria-label", "Insert selected links into active note");
	const copy = barButton(actions, "Copy links", "link", h.copyLinks);
	copy.disabled = state.count === 0;
	const del = barButton(actions, "Delete", "trash-2", h.deleteSelected, "mod-warning");
	del.disabled = state.count === 0;

	const close = bar.createDiv({
		cls: "clickable-icon picbutler-selection-close",
		attr: { role: "button", tabindex: "0", "aria-label": "Exit selection" },
	});
	setIcon(close, "x");
	close.addEventListener("click", h.clear);
	close.addEventListener("keydown", (event) => {
		if (event.key === "Enter" || event.key === " ") {
			event.preventDefault();
			h.clear();
		}
	});
}

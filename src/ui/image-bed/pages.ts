import { setIcon, TFile } from "obsidian";
import { formatDate, formatFileSize, ImageBedStack } from "./media";
import type { BrowserSectionId } from "./prefs";

export interface PageDeps {
	getFileTile: (file: TFile) => HTMLElement;
	getStackTile: (stack: ImageBedStack) => HTMLElement;
	isCollapsed: (section: BrowserSectionId) => boolean;
}

/** Scope key → ordered files, used for range selection and Quick Look navigation. */
export type ScopeMap = Map<string, TFile[]>;

export const STACK_GRID_SCOPE = "stacks";

function fileGrid(parent: HTMLElement, scope: string, label: string, files: TFile[], deps: PageDeps): HTMLElement {
	const grid = parent.createDiv({
		cls: "picbutler-grid",
		attr: { role: "listbox", "aria-label": label, "aria-multiselectable": "true", "data-scope": scope },
	});
	for (const file of files) {
		grid.appendChild(deps.getFileTile(file));
	}
	return grid;
}

function sectionHeader(
	parent: HTMLElement,
	section: BrowserSectionId,
	title: string,
	count: string,
	collapsed: boolean
): void {
	const header = parent.createDiv({
		cls: `picbutler-section-header${collapsed ? " is-collapsed" : ""}`,
		attr: {
			role: "button",
			tabindex: "0",
			"aria-expanded": String(!collapsed),
			"data-action": "toggle-section",
			"data-section": section,
		},
	});
	setIcon(header.createSpan({ cls: "picbutler-section-chevron" }), "chevron-down");
	header.createSpan({ cls: "picbutler-section-title", text: title });
	header.createSpan({ cls: "picbutler-section-count", text: count });
}

export interface EmptyStateAction {
	label: string;
	primary?: boolean;
	onClick: () => void;
}

export function renderEmpty(
	parent: HTMLElement,
	message: string,
	icon = "image-off",
	actions: EmptyStateAction[] = []
): void {
	const empty = parent.createDiv({ cls: "picbutler-empty" });
	setIcon(empty.createDiv({ cls: "picbutler-empty-icon" }), icon);
	empty.createDiv({ text: message });
	if (actions.length > 0) {
		const row = empty.createDiv({ cls: "picbutler-empty-actions" });
		for (const action of actions) {
			const btn = row.createEl("button", {
				text: action.label,
				cls: action.primary ? "mod-cta" : "",
			});
			btn.addEventListener("click", action.onClick);
		}
	}
}

export function renderFilesPage(parent: HTMLElement, files: TFile[], deps: PageDeps): ScopeMap {
	fileGrid(parent, "files", "All media files", files, deps);
	return new Map([["files", files]]);
}

export interface StacksPageResult {
	scopes: ScopeMap;
	stackGrid: HTMLElement | null;
}

export function renderStacksPage(
	parent: HTMLElement,
	stacks: ImageBedStack[],
	looseFiles: TFile[],
	deps: PageDeps
): StacksPageResult {
	const scopes: ScopeMap = new Map();
	let stackGrid: HTMLElement | null = null;

	if (stacks.length > 0) {
		const collapsed = deps.isCollapsed("stacks");
		sectionHeader(parent, "stacks", "Stacks", String(stacks.length), collapsed);
		if (!collapsed) {
			stackGrid = parent.createDiv({
				cls: "picbutler-grid picbutler-stack-grid",
				attr: { role: "group", "aria-label": "Stacks", "data-scope": STACK_GRID_SCOPE },
			});
			for (const stack of stacks) {
				stackGrid.appendChild(deps.getStackTile(stack));
			}
		}
	}

	if (looseFiles.length > 0) {
		const collapsed = deps.isCollapsed("loose");
		if (stacks.length > 0) {
			sectionHeader(parent, "loose", "Loose files", String(looseFiles.length), collapsed);
		}
		if (!collapsed || stacks.length === 0) {
			fileGrid(parent, "loose", "Loose files", looseFiles, deps);
			scopes.set("loose", looseFiles);
		}
	}

	if (stacks.length === 0 && looseFiles.length > 0) {
		parent.createDiv({
			cls: "picbutler-hint",
			text: "Subfolders with two or more files appear here as stacks.",
		});
	}
	return { scopes, stackGrid };
}

export function getStackDetailMeta(stack: ImageBedStack): string {
	const size = formatFileSize(stack.totalSize);
	const updated = formatDate(stack.latestMtime);
	return stack.visibleFiles.length === stack.files.length
		? `${stack.files.length} files · ${size} · updated ${updated}`
		: `${stack.visibleFiles.length} of ${stack.files.length} match · ${size} · updated ${updated}`;
}

export function renderDetailPage(
	parent: HTMLElement,
	stack: ImageBedStack,
	imageBedName: string,
	query: string,
	deps: PageDeps
): ScopeMap {
	const header = parent.createDiv({ cls: "picbutler-detail-header" });
	const back = header.createDiv({
		cls: "clickable-icon picbutler-detail-back",
		attr: { role: "button", tabindex: "0", "aria-label": "Back to library", "data-action": "back" },
	});
	setIcon(back, "arrow-left");

	const copy = header.createDiv({ cls: "picbutler-detail-copy" });
	const crumbs = copy.createDiv({ cls: "picbutler-breadcrumbs" });
	crumbs.createSpan({
		cls: "picbutler-crumb is-link",
		text: imageBedName,
		attr: { role: "link", tabindex: "-1", "data-action": "back" },
	});
	const parts = stack.label.split("/");
	for (const [index, part] of parts.entries()) {
		setIcon(crumbs.createSpan({ cls: "picbutler-crumb-sep" }), "chevron-right");
		crumbs.createSpan({
			cls: `picbutler-crumb${index === parts.length - 1 ? " is-current" : ""}`,
			text: part,
		});
	}
	copy.createDiv({ cls: "picbutler-detail-meta", text: getStackDetailMeta(stack) });

	const select = header.createEl("button", {
		cls: "picbutler-detail-select",
		text: query.trim() ? "Select matching" : "Select all",
		attr: { "data-action": "detail-select-all" },
	});
	select.disabled = stack.visibleFiles.length === 0;

	if (stack.visibleFiles.length === 0) {
		renderEmpty(parent, `No files in this stack match “${query}”.`, "search-x");
		return new Map();
	}
	fileGrid(parent, "detail", `${stack.label} files`, stack.visibleFiles, deps);
	return new Map([["detail", stack.visibleFiles]]);
}

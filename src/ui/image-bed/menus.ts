import { Menu } from "obsidian";
import type { ImageBedOption } from "./imagebeds";
import type { MediaSortBy } from "./media";
import type { BrowserPrefs, ThumbnailFit, TileSize } from "./prefs";

export function showMenuAt(menu: Menu, anchor: HTMLElement | MouseEvent): void {
	if (anchor instanceof MouseEvent) {
		menu.showAtMouseEvent(anchor);
		return;
	}
	const rect = anchor.getBoundingClientRect();
	menu.showAtPosition({ x: rect.left, y: rect.bottom + 4 });
}

export interface FileMenuHandlers {
	quickLook: () => void;
	openInTab: () => void;
	insertLink: () => void;
	copyLink: () => void;
	renameFile: () => void;
	revealInExplorer?: () => void;
	moveTargets: Array<{ name: string; onMove: () => void }>;
	toggleSelect: () => void;
	isSelected: boolean;
	deleteFile: () => void;
	referencingNotes: string[];
	openNote: (notePath: string) => void;
}

export function showFileMenu(anchor: HTMLElement | MouseEvent, h: FileMenuHandlers): void {
	const menu = new Menu();
	menu.addItem((item) => item.setTitle("Quick look").setIcon("eye").onClick(h.quickLook));
	menu.addItem((item) => item.setTitle("Open in new tab").setIcon("external-link").onClick(h.openInTab));
	menu.addItem((item) => item.setTitle("Insert into active note").setIcon("file-input").onClick(h.insertLink));
	menu.addItem((item) => item.setTitle("Copy Markdown link").setIcon("link").onClick(h.copyLink));
	menu.addSeparator();
	menu.addItem((item) => item.setTitle("Rename…").setIcon("pencil").onClick(h.renameFile));
	for (const target of h.moveTargets) {
		menu.addItem((item) =>
			item.setTitle(`Move to ${target.name}`).setIcon("folder-input").onClick(target.onMove)
		);
	}
	if (h.revealInExplorer) {
		const reveal = h.revealInExplorer;
		menu.addItem((item) =>
			item.setTitle("Show in system explorer").setIcon("folder-open").onClick(reveal)
		);
	}
	menu.addItem((item) =>
		item
			.setTitle(h.isSelected ? "Deselect" : "Select")
			.setIcon(h.isSelected ? "square" : "check-square")
			.onClick(h.toggleSelect)
	);
	menu.addSeparator();
	if (h.referencingNotes.length === 0) {
		menu.addItem((item) =>
			item.setTitle("Not referenced in any note").setIcon("unlink").setDisabled(true)
		);
	} else {
		const maxNotes = 5;
		for (const notePath of h.referencingNotes.slice(0, maxNotes)) {
			const noteName = notePath.replace(/\.(md|canvas)$/i, "").split("/").pop() ?? notePath;
			menu.addItem((item) =>
				item
					.setTitle(`Open: ${noteName}`)
					.setIcon(notePath.toLowerCase().endsWith(".canvas") ? "layout-dashboard" : "file-text")
					.onClick(() => h.openNote(notePath))
			);
		}
		if (h.referencingNotes.length > maxNotes) {
			menu.addItem((item) =>
				item
					.setTitle(`+${h.referencingNotes.length - maxNotes} more referencing note(s)`)
					.setDisabled(true)
			);
		}
	}
	menu.addSeparator();
	menu.addItem((item) =>
		item.setTitle("Delete").setIcon("trash-2").setWarning(true).onClick(h.deleteFile)
	);
	showMenuAt(menu, anchor);
}

export interface StackMenuHandlers {
	togglePanel: () => void;
	openStack: () => void;
	selectAll: () => void;
	copyLinks: () => void;
	expanded: boolean;
}

export function showStackMenu(anchor: HTMLElement | MouseEvent, h: StackMenuHandlers): void {
	const menu = new Menu();
	menu.addItem((item) =>
		item
			.setTitle(h.expanded ? "Collapse" : "Peek inline")
			.setIcon(h.expanded ? "chevrons-up" : "chevrons-down")
			.onClick(h.togglePanel)
	);
	menu.addItem((item) => item.setTitle("Open stack").setIcon("maximize-2").onClick(h.openStack));
	menu.addSeparator();
	menu.addItem((item) => item.setTitle("Select all files").setIcon("check-check").onClick(h.selectAll));
	menu.addItem((item) => item.setTitle("Copy Markdown links").setIcon("link").onClick(h.copyLinks));
	showMenuAt(menu, anchor);
}

export interface MoreMenuHandlers {
	refresh: () => void;
	setSortBy: (value: MediaSortBy) => void;
	setTileSize: (value: TileSize) => void;
	setThumbnailFit: (value: ThumbnailFit) => void;
	showStatistics: () => void;
	findDuplicates: () => void;
	clearUnused: () => void;
}

const SORT_OPTIONS: Array<[MediaSortBy, string]> = [
	["recent", "Sort by recent"],
	["name", "Sort by name"],
	["size", "Sort by size"],
];
const SIZE_OPTIONS: Array<[TileSize, string]> = [
	["small", "Small thumbnails"],
	["medium", "Medium thumbnails"],
	["large", "Large thumbnails"],
];
const FIT_OPTIONS: Array<[ThumbnailFit, string]> = [
	["cover", "Crop to fill"],
	["contain", "Show whole image"],
];

export function showMoreMenu(anchor: HTMLElement, prefs: BrowserPrefs, h: MoreMenuHandlers): void {
	const menu = new Menu();
	menu.addItem((item) => item.setTitle("Refresh").setIcon("refresh-cw").onClick(h.refresh));
	menu.addSeparator();
	for (const [value, label] of SORT_OPTIONS) {
		menu.addItem((item) =>
			item.setTitle(label).setChecked(prefs.sortBy === value).onClick(() => h.setSortBy(value))
		);
	}
	menu.addSeparator();
	for (const [value, label] of SIZE_OPTIONS) {
		menu.addItem((item) =>
			item.setTitle(label).setChecked(prefs.tileSize === value).onClick(() => h.setTileSize(value))
		);
	}
	menu.addSeparator();
	for (const [value, label] of FIT_OPTIONS) {
		menu.addItem((item) =>
			item
				.setTitle(label)
				.setChecked(prefs.thumbnailFit === value)
				.onClick(() => h.setThumbnailFit(value))
		);
	}
	menu.addSeparator();
	menu.addItem((item) => item.setTitle("Statistics…").setIcon("bar-chart-2").onClick(h.showStatistics));
	menu.addItem((item) => item.setTitle("Find duplicates…").setIcon("copy").onClick(h.findDuplicates));
	menu.addItem((item) =>
		item.setTitle("Clear unused files…").setIcon("trash-2").setWarning(true).onClick(h.clearUnused)
	);
	showMenuAt(menu, anchor);
}

export function showSortMenu(
	anchor: HTMLElement,
	current: MediaSortBy,
	onPick: (value: MediaSortBy) => void
): void {
	const menu = new Menu();
	for (const [value, label] of SORT_OPTIONS) {
		menu.addItem((item) =>
			item.setTitle(label).setChecked(current === value).onClick(() => onPick(value))
		);
	}
	showMenuAt(menu, anchor);
}

export function showImageBedMenu(
	anchor: HTMLElement,
	beds: ImageBedOption[],
	currentId: string | null,
	onPick: (id: string | null) => void
): void {
	const menu = new Menu();
	for (const bed of beds) {
		menu.addItem((item) =>
			item
				.setTitle(`${bed.name} — ${bed.path}`)
				.setIcon(bed.id === null ? "image" : "folder")
				.setChecked(bed.id === currentId)
				.onClick(() => onPick(bed.id))
		);
	}
	showMenuAt(menu, anchor);
}

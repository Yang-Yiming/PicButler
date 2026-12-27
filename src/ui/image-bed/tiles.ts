import { App, setIcon, TFile } from "obsidian";
import {
	formatDate,
	formatFileSize,
	getFileIconName,
	getMediaKind,
	getStackPreviewFiles,
	ImageBedStack,
} from "./media";
import { GroupCheckState } from "./selection";

const COVER_CELLS = 4;

/** Creates a detached div (not yet in the DOM) using Obsidian's DOM helpers. */
export function detachedDiv(info: Parameters<DocumentFragment["createDiv"]>[0]): HTMLDivElement {
	return document.createDocumentFragment().createDiv(info);
}

/** Renders an image (lazy) or a type icon + extension into a thumbnail container. */
export function renderThumb(app: App, container: HTMLElement, file: TFile): void {
	if (getMediaKind(file.extension) === "image") {
		container.addClass("picbutler-checkerboard");
		const img = container.createEl("img", {
			attr: { loading: "lazy", alt: file.name, draggable: "false" },
		});
		img.src = app.vault.getResourcePath(file);
		return;
	}
	container.addClass("is-icon");
	const icon = container.createSpan({ cls: "picbutler-thumb-icon" });
	setIcon(icon, getFileIconName(file.extension));
	container.createSpan({ cls: "picbutler-thumb-ext", text: file.extension.toUpperCase() });
}

function createCheck(parent: HTMLElement, label: string): HTMLElement {
	const check = parent.createDiv({
		cls: "picbutler-tile-check",
		attr: { "data-action": "select", "aria-label": label, role: "checkbox", "aria-checked": "false" },
	});
	setIcon(check, "check");
	return check;
}

export function getFileTileSignature(file: TFile): string {
	return `${file.stat.mtime}:${file.stat.size}`;
}

export function createFileTile(app: App, file: TFile): HTMLElement {
	const tile = detachedDiv({
		cls: "picbutler-tile picbutler-file-tile",
		attr: {
			role: "option",
			tabindex: "-1",
			draggable: "true",
			"aria-selected": "false",
			"aria-label": `${file.name}, ${formatFileSize(file.stat.size)}, ${formatDate(file.stat.mtime)}`,
			title: `${file.path}\n${formatFileSize(file.stat.size)} · ${formatDate(file.stat.mtime)}`,
		},
	});
	tile.dataset.path = file.path;

	const thumb = tile.createDiv({ cls: "picbutler-thumb" });
	renderThumb(app, thumb, file);
	createCheck(tile, `Select ${file.name}`);

	const more = tile.createDiv({
		cls: "picbutler-tile-action clickable-icon",
		attr: { "data-action": "file-menu", "aria-label": "More actions" },
	});
	setIcon(more, "more-horizontal");

	tile.createDiv({ cls: "picbutler-tile-name", text: file.name });
	return tile;
}

export function syncFileTile(tile: HTMLElement, selected: boolean): void {
	tile.toggleClass("is-selected", selected);
	tile.setAttribute("aria-selected", String(selected));
	tile.querySelector(".picbutler-tile-check")?.setAttribute("aria-checked", String(selected));
}

export function getStackTileSignature(stack: ImageBedStack): string {
	const cover = getStackPreviewFiles(stack)
		.slice(0, COVER_CELLS)
		.map((file) => `${file.path}@${file.stat.mtime}`)
		.join("|");
	return `${stack.files.length}:${stack.visibleFiles.length}:${stack.totalSize}:${cover}`;
}

export function getStackMetaText(stack: ImageBedStack): string {
	const base = `${stack.files.length} files · ${formatFileSize(stack.totalSize)}`;
	return stack.visibleFiles.length === stack.files.length
		? base
		: `${stack.visibleFiles.length} of ${stack.files.length} match`;
}

export function createStackTile(app: App, stack: ImageBedStack): HTMLElement {
	const tile = detachedDiv({
		cls: "picbutler-tile picbutler-stack-tile",
		attr: {
			role: "button",
			tabindex: "-1",
			"aria-expanded": "false",
			"aria-label": `${stack.label}, ${stack.files.length} files, updated ${formatDate(stack.latestMtime)}`,
			title: stack.label,
		},
	});
	tile.dataset.stackId = stack.id;

	const frame = tile.createDiv({ cls: "picbutler-stack-frame" });
	const previewFiles = getStackPreviewFiles(stack);
	const coverFiles = previewFiles.slice(0, COVER_CELLS);
	const cover = frame.createDiv({
		cls: `picbutler-thumb picbutler-stack-cover is-count-${coverFiles.length}`,
	});
	for (const file of coverFiles) {
		renderThumb(app, cover.createDiv({ cls: "picbutler-cover-cell" }), file);
	}
	const badge = cover.createDiv({ cls: "picbutler-stack-badge" });
	setIcon(badge.createSpan(), "layers");
	badge.createSpan({ text: String(stack.files.length) });

	createCheck(tile, `Select all files in ${stack.label}`);
	const open = tile.createDiv({
		cls: "picbutler-tile-action clickable-icon",
		attr: { "data-action": "open-stack", "aria-label": "Open stack" },
	});
	setIcon(open, "maximize-2");

	const label = tile.createDiv({ cls: "picbutler-tile-name" });
	label.createSpan({ cls: "picbutler-tile-title", text: stack.label });
	label.createSpan({ cls: "picbutler-tile-meta", text: getStackMetaText(stack) });
	return tile;
}

export function syncStackTile(tile: HTMLElement, checkState: GroupCheckState, expanded: boolean): void {
	tile.toggleClass("is-selected", checkState === "all");
	tile.toggleClass("is-partial", checkState === "some");
	tile.toggleClass("is-expanded", expanded);
	tile.setAttribute("aria-expanded", String(expanded));
	tile.querySelector(".picbutler-tile-check")?.setAttribute(
		"aria-checked",
		checkState === "some" ? "mixed" : String(checkState === "all")
	);
}

/** Shows image `index` of the stack inside its cover (hover scrub). Pass null to restore the mosaic. */
export function setStackScrub(app: App, tile: HTMLElement, files: TFile[], index: number | null): void {
	const cover = tile.querySelector<HTMLElement>(".picbutler-stack-cover");
	if (!cover) {
		return;
	}
	if (index === null || files.length <= 1) {
		cover.removeClass("is-scrubbing");
		return;
	}
	const file = files[index];
	if (!file) {
		return;
	}

	let layer = cover.querySelector<HTMLElement>(".picbutler-scrub-layer");
	let bar = cover.querySelector<HTMLElement>(".picbutler-scrub-bar");
	if (!layer || !bar) {
		layer = cover.createDiv({ cls: "picbutler-scrub-layer" });
		bar = cover.createDiv({ cls: "picbutler-scrub-bar" });
		bar.createSpan({ cls: "picbutler-scrub-progress" });
		cover.createDiv({ cls: "picbutler-scrub-count" });
	}
	cover.addClass("is-scrubbing");
	if (layer.dataset.path !== file.path) {
		layer.dataset.path = file.path;
		layer.empty();
		layer.removeClass("is-icon");
		renderThumb(app, layer, file);
		const next = files[index + 1];
		if (next && getMediaKind(next.extension) === "image") {
			new Image().src = app.vault.getResourcePath(next);
		}
	}
	const progress = bar.querySelector<HTMLElement>(".picbutler-scrub-progress");
	progress?.style.setProperty("--picbutler-scrub-start", `${(index / files.length) * 100}%`);
	progress?.style.setProperty("--picbutler-scrub-width", `${100 / files.length}%`);
	cover.querySelector(".picbutler-scrub-count")?.setText(`${index + 1} / ${files.length}`);
}

export function createMoreTile(remaining: number): HTMLElement {
	const tile = detachedDiv({
		cls: "picbutler-tile picbutler-more-tile",
		attr: { role: "button", tabindex: "-1", "data-action": "open-panel-stack" },
	});
	const thumb = tile.createDiv({ cls: "picbutler-thumb" });
	thumb.createSpan({ cls: "picbutler-more-count", text: `+${remaining}` });
	thumb.createSpan({ cls: "picbutler-more-label", text: "Show all" });
	return tile;
}

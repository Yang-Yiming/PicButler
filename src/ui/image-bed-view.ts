import {
	ItemView,
	Menu,
	normalizePath,
	Notice,
	setIcon,
	TAbstractFile,
	TFile,
	TFolder,
	WorkspaceLeaf,
} from "obsidian";
import PicButlerPlugin, { VIEW_TYPE_IMAGE_BED } from "../main";
import { ConfirmationModal } from "./confirmation-modal";

const IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "gif", "svg", "webp", "bmp", "ico", "tiff", "avif"]);
const VIDEO_EXTENSIONS = new Set(["mp4", "webm", "ogg", "mov", "avi", "mkv"]);
const AUDIO_EXTENSIONS = new Set(["mp3", "wav", "ogg", "flac", "aac", "m4a"]);

interface ImageBedGroup {
	id: string;
	label: string;
	files: TFile[];
	latestMtime: number;
	totalSize: number;
}

function formatFileSize(bytes: number): string {
	if (bytes < 1024) {
		return `${bytes} B`;
	}
	if (bytes < 1024 * 1024) {
		return `${(bytes / 1024).toFixed(1)} KB`;
	}
	return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDate(timestamp: number): string {
	const date = new Date(timestamp);
	const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
	return `${months[date.getMonth()]} ${date.getDate()}`;
}

function getFileIconName(extension: string): string {
	const ext = extension.toLowerCase();
	if (VIDEO_EXTENSIONS.has(ext)) {
		return "video";
	}
	if (AUDIO_EXTENSIONS.has(ext)) {
		return "music";
	}
	return "file-text";
}

export class ImageBedView extends ItemView {
	plugin!: PicButlerPlugin;
	private searchQuery = "";
	private refreshTimer: ReturnType<typeof setTimeout> | null = null;
	private selectedFiles = new Set<string>();
	private expandedGroupIds = new Set<string>();
	private selectionMode = false;
	private currentImageBedId: string | null = null;

	constructor(leaf: WorkspaceLeaf, plugin: PicButlerPlugin) {
		super(leaf);
		this.plugin = plugin;
	}

	getViewType(): string {
		return VIEW_TYPE_IMAGE_BED;
	}

	getDisplayText(): string {
		return `Image bed — ${this.getCurrentImageBedName()}`;
	}

	getIcon(): string {
		return "image-plus";
	}

	async onOpen(): Promise<void> {
		this.currentImageBedId = this.plugin.settings.selectedImageBedId;
		await this.render();
		this.registerEvent(this.app.vault.on("create", (file) => this.handleFileChange(file)));
		this.registerEvent(this.app.vault.on("delete", (file) => this.handleFileChange(file)));
		this.registerEvent(this.app.vault.on("rename", (file) => this.handleFileChange(file)));
	}

	private getCurrentImageBedPath(): string {
		if (this.currentImageBedId !== null) {
			const subImageBed = this.plugin.settings.subImageBeds.find(
				(item) => item.id === this.currentImageBedId
			);
			if (subImageBed?.enabled) {
				return normalizePath(subImageBed.path);
			}
		}
		return normalizePath(this.plugin.settings.imageBedPath);
	}

	private getCurrentImageBedName(): string {
		if (this.currentImageBedId !== null) {
			const subImageBed = this.plugin.settings.subImageBeds.find(
				(item) => item.id === this.currentImageBedId
			);
			if (subImageBed?.enabled) {
				return subImageBed.name || "Sub-imagebed";
			}
		}
		return "Main";
	}

	private getManagedImageBedPaths(): string[] {
		return this.plugin.managedImageBedPaths;
	}

	private handleFileChange(file: TAbstractFile): void {
		const currentPath = this.getCurrentImageBedPath();
		if (!file.path.startsWith(currentPath)) {
			return;
		}

		if (this.refreshTimer) {
			clearTimeout(this.refreshTimer);
		}

		this.refreshTimer = setTimeout(() => {
			this.refreshTimer = null;
			const grid = this.containerEl.querySelector(".picbutler-image-grid");
			if (grid instanceof HTMLElement) {
				this.updateGrid(grid);
				return;
			}
			void this.render();
		}, 300);
	}

	private async render(): Promise<void> {
		const container = this.containerEl.children[1];
		if (!(container instanceof HTMLElement)) {
			return;
		}

		container.empty();
		container.addClass("picbutler-image-bed-container");

		const header = container.createEl("div", { cls: "picbutler-header" });
		const grid = container.createEl("div", {
			cls: "picbutler-image-grid",
			attr: { role: "listbox", "aria-label": "Image bed files" },
		});

		this.renderImageBedSelector(header);

		const searchInput = header.createEl("input", {
			type: "text",
			placeholder: "Search images by name or path...",
			cls: "picbutler-search-input",
			attr: { "aria-label": "Search files" },
		});
		searchInput.value = this.searchQuery;
		searchInput.addEventListener("input", () => {
			this.searchQuery = searchInput.value;
			this.updateGrid(grid);
		});

		const actions = header.createEl("div", { cls: "picbutler-actions" });
		const selectBtn = this.createActionButton(actions, "check-square", "Select", "Toggle selection mode");
		selectBtn.addEventListener("click", () => {
			this.selectionMode = !this.selectionMode;
			this.selectedFiles.clear();
			selectBtn.toggleClass("is-active", this.selectionMode);
			this.updateGrid(grid);
			this.updateSelectionBar(container, grid);
		});

		const cleanupBtn = this.createActionButton(actions, "trash-2", "Clear unused", "Clear unused files");
		cleanupBtn.addEventListener("click", () => {
			void this.clearUnusedFiles(grid);
		});

		this.updateGrid(grid);
	}

	private renderImageBedSelector(header: HTMLElement): void {
		const selectorWrapper = header.createEl("div", { cls: "picbutler-imagebed-selector" });
		const iconEl = selectorWrapper.createSpan({ cls: "picbutler-imagebed-selector-icon" });
		setIcon(iconEl, "folder-kanban");

		const select = selectorWrapper.createEl("select", {
			cls: "dropdown",
			attr: { "aria-label": "Select image bed" },
		});

		const mainOption = select.createEl("option", {
			text: "Main image bed",
			value: "",
		});
		mainOption.selected = this.currentImageBedId === null;

		for (const subImageBed of this.plugin.settings.subImageBeds) {
			if (!subImageBed.enabled) {
				continue;
			}
			const option = select.createEl("option", {
				text: `${subImageBed.name} — ${subImageBed.path}`,
				value: subImageBed.id,
			});
			option.selected = this.currentImageBedId === subImageBed.id;
		}

		select.addEventListener("change", () => {
			const value = select.value;
			this.currentImageBedId = value.length > 0 ? value : null;
			this.plugin.settings.selectedImageBedId = this.currentImageBedId;
			void this.plugin.saveSettings();

			const grid = this.containerEl.querySelector(".picbutler-image-grid");
			if (grid instanceof HTMLElement) {
				this.updateGrid(grid);
			}
			this.updateViewTitle();
		});
	}

	private updateViewTitle(): void {
		const leaf = this.leaf;
		if (leaf) {
			void leaf.setViewState({
				type: this.getViewType(),
				state: leaf.view.getState(),
			});
		}
	}

	private createActionButton(
		parent: HTMLElement,
		iconName: string,
		label: string,
		ariaLabel: string
	): HTMLButtonElement {
		const button = parent.createEl("button", {
			cls: iconName === "trash-2" ? "picbutler-cleanup-button" : "picbutler-select-button",
			attr: { "aria-label": ariaLabel },
		});
		const iconEl = button.createSpan({ cls: "picbutler-icon-button" });
		setIcon(iconEl, iconName);
		button.createSpan({ text: label });
		return button;
	}

	private updateSelectionBar(container: HTMLElement, grid: HTMLElement): void {
		let bar = container.querySelector(".picbutler-selection-bar");

		if (!this.selectionMode) {
			bar?.remove();
			return;
		}

		if (!(bar instanceof HTMLElement)) {
			bar = container.createEl("div", { cls: "picbutler-selection-bar" });
			const header = container.querySelector(".picbutler-header");
			if (header?.nextSibling) {
				container.insertBefore(bar, header.nextSibling);
			} else {
				container.insertBefore(bar, grid);
			}
		}

		bar.empty();
		const count = this.selectedFiles.size;
		bar.createEl("span", { text: `${count} selected` });

		if (count === 0) {
			return;
		}

		const deleteBtn = bar.createEl("button", {
			text: `Delete ${count} file(s)`,
			cls: "mod-warning picbutler-selection-delete",
			attr: { "aria-label": `Delete ${count} selected files` },
		});
		deleteBtn.addEventListener("click", () => {
			new ConfirmationModal(
				this.app,
				`Delete ${count} selected file(s)?`,
				async () => {
					for (const path of this.selectedFiles) {
						const file = this.app.vault.getAbstractFileByPath(path);
						if (file instanceof TFile) {
							await this.app.fileManager.trashFile(file);
						}
					}
					new Notice(`PicButler: Deleted ${count} file(s).`);
					this.selectedFiles.clear();
					this.updateGrid(grid);
					this.updateSelectionBar(container, grid);
				}
			).open();
		});
	}

	private updateGrid(grid: HTMLElement): void {
		grid.empty();
		const imageBedPath = this.getCurrentImageBedPath();
		const folder = this.app.vault.getAbstractFileByPath(imageBedPath);
		const imageBedName = this.getCurrentImageBedName();

		if (!(folder instanceof TFolder)) {
			grid.createEl("div", {
				text: `${imageBedName} folder not found.`,
				cls: "picbutler-empty-state",
			});
			return;
		}

		let files: TFile[] = [];
		this.collectFiles(folder, files);

		if (this.searchQuery) {
			const query = this.searchQuery.toLowerCase();
			files = files.filter(
				(file) => file.name.toLowerCase().includes(query) || file.path.toLowerCase().includes(query)
			);
		}

		if (files.length === 0) {
			grid.createEl("div", {
				text: this.searchQuery ? "No matching images found." : `No images found in ${imageBedName}.`,
				cls: "picbutler-empty-state",
			});
			return;
		}

		files.sort((a, b) => b.stat.mtime - a.stat.mtime);
		const groups = this.groupFiles(files, imageBedPath);
		const validGroupIds = new Set(groups.map((group) => group.id));
		for (const groupId of this.expandedGroupIds) {
			if (!validGroupIds.has(groupId)) {
				this.expandedGroupIds.delete(groupId);
			}
		}

		for (const group of groups) {
			this.renderGroupCard(grid, group, this.expandedGroupIds.has(group.id));
		}
	}

	private groupFiles(files: TFile[], imageBedPath: string): ImageBedGroup[] {
		const grouped = new Map<string, ImageBedGroup>();

		for (const file of files) {
			const relativeDir = this.getRelativeGroupPath(file, imageBedPath);
			const existing = grouped.get(relativeDir);

			if (existing) {
				existing.files.push(file);
				existing.latestMtime = Math.max(existing.latestMtime, file.stat.mtime);
				existing.totalSize += file.stat.size;
				continue;
			}

			grouped.set(relativeDir, {
				id: relativeDir,
				label: relativeDir || "Root files",
				files: [file],
				latestMtime: file.stat.mtime,
				totalSize: file.stat.size,
			});
		}

		return Array.from(grouped.values()).sort((a, b) => {
			if (b.latestMtime !== a.latestMtime) {
				return b.latestMtime - a.latestMtime;
			}
			return a.label.localeCompare(b.label);
		});
	}

	private getRelativeGroupPath(file: TFile, imageBedPath: string): string {
		const parentPath = file.parent?.path ?? imageBedPath;
		if (parentPath === imageBedPath) {
			return "";
		}
		return parentPath.slice(imageBedPath.length + 1);
	}

	private renderGroupCard(grid: HTMLElement, group: ImageBedGroup, isExpanded: boolean): void {
		if (group.files.length === 1) {
			const singleFile = group.files[0];
			if (singleFile) {
				this.renderFileCard(grid, singleFile, grid, group.label);
			}
			return;
		}

		const card = grid.createEl("div", {
			cls: `picbutler-group-card${isExpanded ? " is-expanded" : ""}`,
			attr: {
				role: "option",
				tabindex: "0",
				"aria-label": `${group.label}, ${group.files.length} files, updated ${formatDate(group.latestMtime)}`,
			},
		});

		const stack = card.createEl("div", { cls: "picbutler-group-stack" });
		for (const [index, file] of group.files.slice(0, 3).reverse().entries()) {
			const layer = stack.createEl("div", {
				cls: `picbutler-group-stack-layer layer-${index + 1}`,
			});
			this.renderPreviewContent(layer, file, group.label);
		}

		const badge = stack.createEl("div", {
			cls: `picbutler-group-badge${isExpanded ? " is-expanded" : ""}`,
		});
		if (isExpanded) {
			badge.title = "Collapse group";
			setIcon(badge, "minus");
		} else {
			badge.setText(String(group.files.length));
			badge.title = `${group.files.length} files`;
		}

		const nameLabel = card.createEl("div", { cls: "picbutler-image-name", text: group.label });
		nameLabel.title = group.label;
		card.createEl("div", {
			cls: "picbutler-image-meta",
			text: `${group.files.length} files · ${formatFileSize(group.totalSize)} · ${formatDate(group.latestMtime)}`,
		});

		card.addEventListener("click", () => {
			if (this.expandedGroupIds.has(group.id)) {
				this.expandedGroupIds.delete(group.id);
			} else {
				this.expandedGroupIds.add(group.id);
			}
			this.updateGrid(grid);
		});

		card.addEventListener("keydown", (event) => {
			if (event.key === "Enter" || event.key === " ") {
				event.preventDefault();
				card.click();
			}
		});

		if (!isExpanded) {
			return;
		}

		for (const file of group.files) {
			this.renderFileCard(grid, file, grid, group.label);
		}
	}

	private renderFileCard(grid: HTMLElement, file: TFile, parentGrid: HTMLElement, sourceLabel?: string): void {
		const isSelected = this.selectedFiles.has(file.path);
		const item = grid.createEl("div", {
			cls: `picbutler-image-item${isSelected ? " is-selected" : ""}`,
			attr: {
				role: "option",
				tabindex: "0",
				"aria-selected": String(isSelected),
				"aria-label": `${file.name}, ${formatFileSize(file.stat.size)}, ${formatDate(file.stat.mtime)}`,
			},
		});

		const imgWrapper = item.createEl("div", { cls: "picbutler-image-wrapper" });
		this.renderPreviewContent(imgWrapper, file, file.name);

		if (this.selectionMode) {
			const checkbox = item.createEl("div", {
				cls: `picbutler-checkbox${isSelected ? " is-checked" : ""}`,
				attr: { "aria-hidden": "true" },
			});
			if (isSelected) {
				setIcon(checkbox, "check");
			}
		}

		item.addEventListener("click", (event) => {
			if (this.selectionMode) {
				this.toggleSelectedFile(file.path);
				this.updateGrid(parentGrid);
				const container = this.containerEl.children[1];
				if (container instanceof HTMLElement) {
					this.updateSelectionBar(container, parentGrid);
				}
				return;
			}

			this.showFileMenu(event, file);
		});

		item.addEventListener("keydown", (event) => {
			if (event.key === "Enter" || event.key === " ") {
				event.preventDefault();
				item.click();
			}
		});

		if (!this.selectionMode) {
			const deleteBtn = item.createEl("div", {
				cls: "picbutler-delete-icon",
				attr: { "aria-label": `Delete ${file.name}`, tabindex: "0", role: "button" },
			});
			setIcon(deleteBtn, "trash-2");
			deleteBtn.addEventListener("click", (event) => {
				event.stopPropagation();
				void this.confirmDeleteFile(file);
			});
		}

		const nameLabel = item.createEl("div", { cls: "picbutler-image-name", text: file.name });
		nameLabel.title = file.path;

		const metaText = sourceLabel
			? `${formatFileSize(file.stat.size)} · ${formatDate(file.stat.mtime)} · ${sourceLabel}`
			: `${formatFileSize(file.stat.size)} · ${formatDate(file.stat.mtime)}`;
		const meta = item.createEl("div", {
			cls: "picbutler-image-meta",
			text: metaText,
		});
		meta.title = file.path;
	}

	private toggleSelectedFile(filePath: string): void {
		if (this.selectedFiles.has(filePath)) {
			this.selectedFiles.delete(filePath);
			return;
		}
		this.selectedFiles.add(filePath);
	}

	private showFileMenu(event: MouseEvent, file: TFile): void {
		const menu = new Menu();
		menu.addItem((menuItem) => {
			menuItem
				.setTitle("Copy Markdown link")
				.setIcon("link")
				.onClick(() => {
					void this.copyMarkdownLink(file);
				});
		});
		menu.addItem((menuItem) => {
			menuItem
				.setTitle("Delete")
				.setIcon("trash")
				.setWarning(true)
				.onClick(() => {
					void this.confirmDeleteFile(file);
				});
		});
		menu.showAtMouseEvent(event);
	}

	private async copyMarkdownLink(file: TFile): Promise<void> {
		const link = this.app.fileManager.generateMarkdownLink(file, "");
		await navigator.clipboard.writeText(link);
		new Notice("Link copied to clipboard.");
	}

	private async confirmDeleteFile(file: TFile): Promise<void> {
		const deleteMessage = this.plugin.settings.useSystemTrash
			? `Delete "${file.name}"? It will be sent to the system trash.`
			: `Delete "${file.name}"? It will be sent to Obsidian's .trash folder.`;

		new ConfirmationModal(this.app, deleteMessage, async () => {
			await this.app.fileManager.trashFile(file);
			new Notice(`Deleted ${file.name}.`);
		}).open();
	}

	private renderPreviewContent(container: HTMLElement, file: TFile, alt: string): void {
		if (IMAGE_EXTENSIONS.has(file.extension.toLowerCase())) {
			const img = container.createEl("img", {
				attr: { loading: "lazy", alt },
			});
			img.src = this.app.vault.getResourcePath(file);
			return;
		}

		const iconWrapper = container.createEl("div", { cls: "picbutler-file-icon" });
		const iconEl = iconWrapper.createDiv({ cls: "picbutler-file-type-icon" });
		setIcon(iconEl, getFileIconName(file.extension));
		iconWrapper.createEl("div", {
			text: file.extension.toUpperCase(),
			cls: "picbutler-ext-label",
		});
	}

	private async clearUnusedFiles(grid: HTMLElement): Promise<void> {
		await this.plugin.organizer.clearUnusedFiles();
		this.updateGrid(grid);
	}

	private collectFiles(folder: TFolder, files: TFile[]): void {
		for (const child of folder.children) {
			if (child instanceof TFile) {
				if (this.plugin.organizer.isAllowed(child)) {
					files.push(child);
				}
				continue;
			}

			if (child instanceof TFolder) {
				this.collectFiles(child, files);
			}
		}
	}
}

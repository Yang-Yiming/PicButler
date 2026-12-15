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
import {
	filterImageBedSections,
	formatDate,
	formatFileSize,
	getFileIconName,
	getLatestMtime,
	groupImageBedFiles,
	ImageBedStack,
	ImageBedViewMode,
} from "./image-bed/media";
import {
	animateStackReflow,
	bindStackBrowsing,
	captureStackRects,
	getPushStackPlacement,
	getStackColumnCount,
	getStackFanHorizontalSpan,
	getStackHandShift,
	STACK_HOVER_PEEK_CLOSE_DELAY,
	STACK_HOVER_PEEK_DELAY,
	STACK_PREVIEW_LIMIT,
} from "./image-bed/stack-interaction";
import { PreviewModal } from "./preview-modal";

const IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "gif", "svg", "webp", "bmp", "ico", "tiff", "avif"]);

type ViewMode = ImageBedViewMode;

export class ImageBedView extends ItemView {
	plugin!: PicButlerPlugin;
	private searchQuery = "";
	private refreshTimer: ReturnType<typeof setTimeout> | null = null;
	private selectedFiles = new Set<string>();
	private activeStackId: string | null = null;
	private stackIsPinned = false;
	private hoverPeekTimer: ReturnType<typeof setTimeout> | null = null;
	private hoverPeekCloseTimer: ReturnType<typeof setTimeout> | null = null;
	private hoverPeekCandidateId: string | null = null;
	private suppressHoverPeek = false;
	private detailStackId: string | null = null;
	private detailReturnStackId: string | null = null;
	private detailReturnScrollTop = 0;
	private pendingScrollTop: number | null = null;
	private focusDetailAfterRender = false;
	private focusStackIdAfterRender: string | null = null;
	private selectionMode = false;
	private currentImageBedId: string | null = null;
	private viewMode: ViewMode = "stacks";
	private browserContentEl: HTMLElement | null = null;
	private selectionHost: HTMLElement | null = null;
	private statsEl: HTMLElement | null = null;
	private selectModeButton: HTMLButtonElement | null = null;
	private modeButtons = new Map<ViewMode, HTMLButtonElement>();
	private currentSelectableFiles: TFile[] = [];
	private renderedStackGroups = new Map<string, ImageBedStack>();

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
		this.render();
		this.registerDomEvent(document, "keydown", (event) => this.handleBrowserKeydown(event), {
			capture: true,
		});
		this.registerEvent(this.app.vault.on("create", (file) => this.handleFileChange(file)));
		this.registerEvent(this.app.vault.on("delete", (file) => this.handleFileChange(file)));
		this.registerEvent(this.app.vault.on("rename", (file) => this.handleFileChange(file)));
	}

	async onClose(): Promise<void> {
		if (this.refreshTimer) {
			clearTimeout(this.refreshTimer);
		}
		this.clearStackHoverTimers();
	}

	refreshFromSettings(): void {
		this.resetStackNavigationState();
		this.selectedFiles.clear();
		this.refreshContent();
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
		return "Main image bed";
	}

	private handleFileChange(file: TAbstractFile): void {
		const currentPath = this.getCurrentImageBedPath();
		if (!file.path.startsWith(`${currentPath}/`) && file.path !== currentPath) {
			return;
		}

		if (this.refreshTimer) {
			clearTimeout(this.refreshTimer);
		}

		this.refreshTimer = setTimeout(() => {
			this.refreshTimer = null;
			this.refreshContent();
		}, 300);
	}

	private render(): void {
		const container = this.containerEl.children[1];
		if (!(container instanceof HTMLElement)) {
			return;
		}

		container.empty();
		container.addClass("picbutler-image-bed-container");
		container.addClass("picbutler-browser");

		const header = container.createDiv({ cls: "picbutler-browser-header" });
		this.renderToolbar(header);
		this.renderTitleRow(header);
		this.selectionHost = header.createDiv({ cls: "picbutler-selection-host" });

		this.browserContentEl = container.createDiv({
			cls: "picbutler-browser-content",
			attr: { id: "picbutler-view-panel", role: "tabpanel" },
		});
		this.refreshContent();
	}

	private renderToolbar(header: HTMLElement): void {
		const toolbar = header.createDiv({ cls: "picbutler-browser-toolbar" });
		const context = toolbar.createDiv({ cls: "picbutler-browser-context" });
		const iconEl = context.createSpan({ cls: "picbutler-browser-context-icon" });
		setIcon(iconEl, "images");
		context.createSpan({ cls: "picbutler-browser-brand", text: "PicButler" });
		context.createSpan({ cls: "picbutler-browser-separator", text: "/" });

		const select = context.createEl("select", {
			cls: "dropdown picbutler-imagebed-select",
			attr: { "aria-label": "Select image bed" },
		});
		select.createEl("option", { text: "Main image bed", value: "" });
		for (const subImageBed of this.plugin.settings.subImageBeds) {
			if (!subImageBed.enabled) {
				continue;
			}
			select.createEl("option", {
				text: `${subImageBed.name} — ${subImageBed.path}`,
				value: subImageBed.id,
			});
		}
		select.value = this.currentImageBedId ?? "";
		select.addEventListener("change", () => {
			this.currentImageBedId = select.value.length > 0 ? select.value : null;
			this.plugin.settings.selectedImageBedId = this.currentImageBedId;
			void this.plugin.saveSettings();
			this.selectedFiles.clear();
			this.resetStackNavigationState();
			this.updateViewTitle();
			this.refreshContent();
		});

		const search = toolbar.createDiv({ cls: "picbutler-browser-search" });
		const searchIcon = search.createSpan({ cls: "picbutler-browser-search-icon" });
		setIcon(searchIcon, "search");
		const searchInput = search.createEl("input", {
			type: "text",
			placeholder: "Search media",
			attr: { "aria-label": "Search media" },
		});
		searchInput.value = this.searchQuery;
		searchInput.addEventListener("input", () => {
			this.searchQuery = searchInput.value;
			this.selectedFiles.clear();
			this.refreshContent();
		});

		const actions = toolbar.createDiv({ cls: "picbutler-browser-actions" });
		this.selectModeButton = actions.createEl("button", {
			cls: "picbutler-browser-button picbutler-select-button",
			attr: { "aria-label": "Toggle selection mode" },
		});
		const selectIcon = this.selectModeButton.createSpan({ cls: "picbutler-icon-button" });
		setIcon(selectIcon, "square-check");
		this.selectModeButton.createSpan({ text: "Select" });
		this.selectModeButton.addEventListener("click", () => this.toggleSelectionMode());

		const moreButton = actions.createEl("button", {
			cls: "picbutler-browser-button picbutler-browser-icon-button",
			attr: { "aria-label": "More actions" },
		});
		setIcon(moreButton, "ellipsis");
		moreButton.addEventListener("click", (event) => this.showMoreMenu(event));
	}

	private renderTitleRow(header: HTMLElement): void {
		const titleRow = header.createDiv({ cls: "picbutler-browser-title-row" });
		const titleCopy = titleRow.createDiv({ cls: "picbutler-browser-title-copy" });
		titleCopy.createEl("h1", { text: "Media library" });
		this.statsEl = titleCopy.createDiv({ cls: "picbutler-browser-stats" });

		const modeSwitch = titleRow.createDiv({
			cls: "picbutler-view-switch",
			attr: { role: "tablist", "aria-label": "Media view" },
		});
		for (const [mode, label] of [
			["files", "All files"],
			["stacks", "Stacks"],
		] as const) {
			const button = modeSwitch.createEl("button", {
				text: label,
				cls: "picbutler-view-switch-button",
				attr: {
					id: `picbutler-view-tab-${mode}`,
					role: "tab",
					"aria-controls": "picbutler-view-panel",
					"aria-selected": String(this.viewMode === mode),
				},
			});
			button.addEventListener("click", () => this.setViewMode(mode));
			this.modeButtons.set(mode, button);
		}
		modeSwitch.addEventListener("keydown", (event) => {
			if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") {
				return;
			}
			event.preventDefault();
			const nextMode = this.viewMode === "files" ? "stacks" : "files";
			this.setViewMode(nextMode);
			this.modeButtons.get(nextMode)?.focus();
		});
	}

	private setViewMode(mode: ViewMode): void {
		if (this.viewMode === mode && this.detailStackId === null) {
			return;
		}
		this.viewMode = mode;
		this.resetStackNavigationState();
		this.selectedFiles.clear();
		this.refreshContent();
	}

	private resetStackNavigationState(): void {
		this.clearStackHoverTimers();
		this.stackIsPinned = false;
		this.suppressHoverPeek = false;
		this.activeStackId = null;
		this.detailStackId = null;
		this.detailReturnStackId = null;
		this.detailReturnScrollTop = 0;
		this.pendingScrollTop = null;
		this.focusDetailAfterRender = false;
		this.focusStackIdAfterRender = null;
	}

	private clearHoverPeekTimer(): void {
		if (this.hoverPeekTimer !== null) {
			clearTimeout(this.hoverPeekTimer);
			this.hoverPeekTimer = null;
		}
		this.hoverPeekCandidateId = null;
	}

	private clearHoverPeekCloseTimer(): void {
		if (this.hoverPeekCloseTimer !== null) {
			clearTimeout(this.hoverPeekCloseTimer);
			this.hoverPeekCloseTimer = null;
		}
	}

	private clearStackHoverTimers(): void {
		this.clearHoverPeekTimer();
		this.clearHoverPeekCloseTimer();
	}

	private handleStackPointerEnter(groupId: string, event: PointerEvent): void {
		if (
			event.pointerType === "touch" ||
			this.plugin.settings.stackInteractionMode !== "in-place"
		) {
			return;
		}
		if (this.suppressHoverPeek) {
			return;
		}
		if (this.activeStackId === groupId) {
			this.clearHoverPeekTimer();
			this.clearHoverPeekCloseTimer();
			return;
		}
		if (this.stackIsPinned) {
			return;
		}

		this.clearHoverPeekCloseTimer();
		this.clearHoverPeekTimer();
		this.hoverPeekCandidateId = groupId;
		this.hoverPeekTimer = setTimeout(() => {
			this.hoverPeekTimer = null;
			this.hoverPeekCandidateId = null;
			if (this.stackIsPinned || this.activeStackId === groupId) {
				return;
			}
			if (this.plugin.settings.stackInteractionMode !== "in-place") {
				return;
			}
			const previousStackId = this.activeStackId;
			this.activeStackId = groupId;
			this.focusStackIdAfterRender = null;
			this.rerenderStackSlots([previousStackId, groupId]);
		}, STACK_HOVER_PEEK_DELAY);
	}

	private handleStackPointerLeave(groupId: string, event: PointerEvent): void {
		if (
			event.pointerType === "touch" ||
			this.plugin.settings.stackInteractionMode !== "in-place"
		) {
			return;
		}
		this.suppressHoverPeek = false;
		const wasCandidate = this.hoverPeekCandidateId === groupId;
		if (wasCandidate) {
			this.clearHoverPeekTimer();
		}
		if (this.stackIsPinned) {
			return;
		}
		if (this.activeStackId === groupId) {
			this.scheduleHoverPeekClose(groupId);
		} else if (wasCandidate && this.activeStackId !== null) {
			this.scheduleHoverPeekClose(this.activeStackId);
		}
	}

	private scheduleHoverPeekClose(groupId: string): void {
		if (this.stackIsPinned || this.activeStackId !== groupId) {
			return;
		}
		if (this.plugin.settings.stackInteractionMode !== "in-place") {
			return;
		}
		this.clearHoverPeekCloseTimer();
		this.hoverPeekCloseTimer = setTimeout(() => {
			this.hoverPeekCloseTimer = null;
			if (this.stackIsPinned || this.activeStackId !== groupId) {
				return;
			}
			if (this.plugin.settings.stackInteractionMode !== "in-place") {
				return;
			}
			const previousStackId = this.activeStackId;
			this.activeStackId = null;
			this.focusStackIdAfterRender = null;
			this.rerenderStackSlots([previousStackId]);
		}, STACK_HOVER_PEEK_CLOSE_DELAY);
	}

	private isPointerOverStack(groupId: string): boolean {
		const stacks = this.browserContentEl?.querySelectorAll<HTMLElement>("[data-stack-id]");
		if (!stacks) {
			return false;
		}
		for (const stackEl of Array.from(stacks)) {
			if (stackEl.dataset.stackId === groupId) {
				return stackEl.matches(":hover");
			}
		}
		return false;
	}

	private toggleSelectionMode(): void {
		this.selectionMode = !this.selectionMode;
		this.selectedFiles.clear();
		this.selectModeButton?.classList.toggle("is-active", this.selectionMode);
		this.refreshContent();
	}

	private refreshContent(animateStacks = false): void {
		const content = this.browserContentEl;
		if (!content) {
			return;
		}

		const previousRects = animateStacks && this.viewMode === "stacks" && this.detailStackId === null
			? captureStackRects(content)
			: new Map<string, DOMRect>();

		content.empty();
		this.renderedStackGroups.clear();
		for (const [mode, button] of this.modeButtons) {
			const selected = this.viewMode === mode;
			button.setAttribute("aria-selected", String(selected));
			button.tabIndex = selected ? 0 : -1;
		}
		this.browserContentEl?.setAttribute(
			"aria-labelledby",
			`picbutler-view-tab-${this.viewMode}`
		);
		const imageBedPath = this.getCurrentImageBedPath();
		const imageBedName = this.getCurrentImageBedName();
		const folder = this.app.vault.getAbstractFileByPath(imageBedPath);

		if (!(folder instanceof TFolder)) {
			this.updateHeaderStats([], []);
			this.currentSelectableFiles = [];
			this.finalizeContentRender();
			this.renderEmptyState(content, `${imageBedName} folder not found.`);
			return;
		}

		const allFiles = this.getImageBedFiles(folder);
		const filteredFiles = this.filterFiles(allFiles);
		this.updateHeaderStats(allFiles, filteredFiles);

		if (allFiles.length === 0) {
			this.resetStackNavigationState();
			this.currentSelectableFiles = [];
			this.finalizeContentRender();
			this.renderEmptyState(content, `No media found in ${imageBedName}.`);
			return;
		}

		const allGroups = groupImageBedFiles(allFiles, imageBedPath);
		const sections = filterImageBedSections(allGroups, this.searchQuery);
		this.renderedStackGroups = new Map(
			sections.stacks.map((group) => [group.id, group])
		);

		if (this.detailStackId) {
			const detailGroup = allGroups.find((group) => group.id === this.detailStackId);
			if (detailGroup) {
				const detailStack = sections.stacks.find((stack) => stack.id === detailGroup.id)
					?? { ...detailGroup, visibleFiles: [] };
				this.currentSelectableFiles = detailStack.visibleFiles;
				this.renderStackDetail(content, detailStack);
				this.finalizeContentRender();
				return;
			}
			this.detailStackId = null;
			this.detailReturnStackId = null;
		}

		if (filteredFiles.length === 0) {
			this.clearStackHoverTimers();
			this.stackIsPinned = false;
			this.suppressHoverPeek = false;
			this.activeStackId = null;
			this.currentSelectableFiles = [];
			this.finalizeContentRender();
			this.renderEmptyState(content, `No media matches “${this.searchQuery}”.`);
			return;
		}

		if (this.activeStackId && !sections.stacks.some((group) => group.id === this.activeStackId)) {
			this.clearStackHoverTimers();
			this.stackIsPinned = false;
			this.suppressHoverPeek = false;
			this.activeStackId = null;
		}

		if (this.viewMode === "files") {
			this.currentSelectableFiles = filteredFiles;
			this.renderSectionHeader(content, "All files", `${filteredFiles.length} items`);
			const grid = content.createDiv({
				cls: "picbutler-media-grid",
				attr: { role: "listbox", "aria-label": "All media files" },
			});
			for (const file of filteredFiles) {
				this.renderFileCard(grid, file);
			}
			this.finalizeContentRender();
			return;
		}

		this.currentSelectableFiles = sections.looseFiles;
		this.renderSectionHeader(
			content,
			"Stacks",
			sections.stacks.length === 0
				? "No stacks yet"
				: `${sections.stacks.length} ${sections.stacks.length === 1 ? "stack" : "stacks"}`
		);
		if (sections.stacks.length === 0) {
			const empty = content.createDiv({ cls: "picbutler-inline-empty" });
			empty.createSpan({ text: "Files with two or more related images appear here as stacks." });
		} else {
			const stackMode = this.plugin.settings.stackInteractionMode;
			const stackGrid = content.createDiv({
				cls: `picbutler-media-grid picbutler-stack-grid is-mode-${stackMode}`,
				attr: { role: "group", "aria-label": "Stacks" },
			});
			const columnCount = stackMode === "push" ? getStackColumnCount(stackGrid) : 1;
			for (const [index, group] of sections.stacks.entries()) {
				this.renderStackCard(stackGrid, group, index, columnCount);
			}
		}

		if (sections.looseFiles.length > 0) {
			this.renderSectionHeader(
				content,
				"Loose files",
				`${sections.looseFiles.length} not in a stack`
			);
			const fileGrid = content.createDiv({
				cls: "picbutler-media-grid",
				attr: { role: "listbox", "aria-label": "Loose files" },
			});
			for (const file of sections.looseFiles) {
				this.renderFileCard(fileGrid, file);
			}
		}

		if (this.plugin.settings.stackInteractionMode === "focus" && this.activeStackId) {
			const focusGroup = sections.stacks.find((group) => group.id === this.activeStackId);
			if (focusGroup) {
				this.renderStackFocusStage(content, focusGroup);
			}
		}

		animateStackReflow(content, previousRects);
		this.finalizeContentRender();
	}

	private getImageBedFiles(folder: TFolder): TFile[] {
		const files: TFile[] = [];
		this.collectFiles(folder, files);
		return files.sort((a, b) => b.stat.mtime - a.stat.mtime);
	}

	private filterFiles(files: TFile[]): TFile[] {
		const query = this.searchQuery.trim().toLowerCase();
		if (!query) {
			return files;
		}
		return files.filter(
			(file) => file.name.toLowerCase().includes(query) || file.path.toLowerCase().includes(query)
		);
	}

	private updateHeaderStats(allFiles: TFile[], filteredFiles: TFile[]): void {
		if (!this.statsEl) {
			return;
		}

		if (allFiles.length === 0) {
			this.statsEl.setText("No media");
			return;
		}

		const query = this.searchQuery.trim();
		if (query) {
			this.statsEl.setText(`${filteredFiles.length} of ${allFiles.length} files match`);
			return;
		}

		const totalSize = allFiles.reduce((sum, file) => sum + file.stat.size, 0);
		const latest = getLatestMtime(allFiles);
		this.statsEl.setText(
			`${allFiles.length} files · ${formatFileSize(totalSize)} · updated ${formatDate(latest)}`
		);
	}

	private renderSelectionBar(): void {
		if (!this.selectionHost) {
			return;
		}

		this.selectionHost.empty();
		this.selectionHost.classList.toggle("is-visible", this.selectionMode);
		if (!this.selectionMode) {
			return;
		}

		const bar = this.selectionHost.createDiv({ cls: "picbutler-selection-bar" });
		const count = this.selectedFiles.size;
		const countEl = bar.createSpan({
			cls: "picbutler-selection-count",
			attr: { "aria-live": "polite" },
		});
		countEl.setText(`${count} selected`);

		const actions = bar.createDiv({ cls: "picbutler-selection-actions" });
		const selectAllButton = actions.createEl("button", { text: "Select all" });
		selectAllButton.disabled = this.currentSelectableFiles.length === 0 || count >= this.currentSelectableFiles.length;
		selectAllButton.addEventListener("click", () => {
			for (const file of this.currentSelectableFiles) {
				this.selectedFiles.add(file.path);
			}
			this.refreshContent();
		});

		const clearButton = actions.createEl("button", { text: "Clear" });
		clearButton.disabled = count === 0;
		clearButton.addEventListener("click", () => {
			this.selectedFiles.clear();
			this.refreshContent();
		});

		const deleteButton = actions.createEl("button", {
			text: count === 1 ? "Delete file" : "Delete files",
			cls: "mod-warning",
		});
		deleteButton.disabled = count === 0;
		deleteButton.addEventListener("click", () => this.confirmDeleteSelectedFiles());
	}

	private renderSectionHeader(parent: HTMLElement, title: string, detail: string): void {
		const header = parent.createDiv({ cls: "picbutler-section-header" });
		header.createEl("h2", { text: title });
		header.createSpan({ text: detail });
	}

	private renderStackCard(
		grid: HTMLElement,
		group: ImageBedStack,
		index: number,
		columnCount: number
	): void {
		const stackEl = grid.createDiv();
		this.populateStackCard(stackEl, group, index, columnCount);
	}

	private populateStackCard(
		stackEl: HTMLElement,
		group: ImageBedStack,
		index: number,
		columnCount: number
	): void {
		const mode = this.plugin.settings.stackInteractionMode;
		const isExpanded = mode !== "focus" && this.activeStackId === group.id;
		const isPinned = isExpanded && this.stackIsPinned;
		stackEl.className = `picbutler-stack-slot is-mode-${mode}${
			isExpanded ? " is-expanded is-open" : ""
		}${isPinned ? " is-pinned" : ""}`;
		stackEl.dataset.stackId = group.id;
		if (mode === "in-place") {
			stackEl.addEventListener("pointerenter", (event) =>
				this.handleStackPointerEnter(group.id, event)
			);
			stackEl.addEventListener("pointerleave", (event) =>
				this.handleStackPointerLeave(group.id, event)
			);
		}

		if (mode === "push" && isExpanded) {
			const placement = getPushStackPlacement(index, columnCount);
			stackEl.addClass("is-push-expanded");
			stackEl.style.gridColumn = `${placement.startColumn} / span 2`;
			stackEl.style.gridRowStart = String(placement.row);
			stackEl.style.setProperty("--picbutler-push-anchor", `${placement.anchorPercent}%`);
		}

		const deck = stackEl.createDiv({ cls: "picbutler-stack-deck" });
		if (isExpanded) {
			deck.addClass("is-open");
		}

		if (!isExpanded) {
			const toggleButton = deck.createEl("button", {
				cls: "picbutler-stack-toggle-hit",
				attr: {
					"aria-expanded": "false",
					"aria-label": `${group.label}, ${group.files.length} files, updated ${formatDate(group.latestMtime)}`,
				},
			});
			toggleButton.addEventListener("click", (event) => {
				event.stopPropagation();
				this.pinStack(group.id);
			});
		}

		const previewFiles = this.getStackPreviewFiles(group).slice(0, STACK_PREVIEW_LIMIT);
		const previewContainer = isExpanded
			? deck.createDiv({ cls: "picbutler-stack-hand" })
			: deck;
		const previews: HTMLElement[] = [];
		for (const [previewIndex, file] of previewFiles.entries()) {
			previews.push(this.createStackPreview(previewContainer, group, file, previewIndex, isExpanded));
		}

		const caption = stackEl.createDiv({ cls: "picbutler-stack-caption" });
		const titleRow = caption.createDiv({ cls: "picbutler-stack-title-row" });
		const copy = titleRow.createDiv({ cls: "picbutler-stack-copy" });
		const titleButton = copy.createEl("button", {
			cls: "picbutler-stack-name",
			text: group.label,
			attr: { type: "button", "aria-expanded": String(isExpanded) },
		});
		titleButton.id = `picbutler-stack-title-${this.toElementId(group.id)}`;
		titleButton.title = group.label;
		titleButton.addEventListener("click", (event) => {
			event.stopPropagation();
			if (isExpanded) {
				this.openStackDetail(group);
			} else {
				this.pinStack(group.id);
			}
		});
		const metaRow = copy.createDiv({ cls: "picbutler-stack-meta-row" });
		const statusEl = metaRow.createDiv({
			cls: "picbutler-stack-meta",
			text: isExpanded ? "" : this.getStackMetaText(group),
		});

		if (isExpanded) {
			if (mode === "in-place") {
				const pinButton = metaRow.createEl("button", {
					cls: `picbutler-stack-pin${this.stackIsPinned ? " is-active" : ""}`,
					attr: {
						type: "button",
						"aria-label": this.stackIsPinned
							? `Unpin ${group.label}`
							: `Pin ${group.label}`,
						"aria-pressed": String(this.stackIsPinned),
						title: this.stackIsPinned ? "Unpin stack" : "Keep stack open",
					},
				});
				setIcon(pinButton, "pin");
				pinButton.addEventListener("click", (event) => {
					event.stopPropagation();
					if (this.stackIsPinned) {
						this.unpinActiveStack(group.id);
					} else {
						this.pinActiveStack(group.id);
					}
				});
			}

			const closeButton = metaRow.createEl("button", {
				cls: "picbutler-stack-close",
				attr: {
					type: "button",
					"aria-label": `Close ${group.label}`,
					title: "Close stack browser",
				},
			});
			setIcon(closeButton, "x");
			closeButton.addEventListener("click", (event) => {
				event.stopPropagation();
				this.closeActiveStack(group.id);
			});
		}

		if (!isExpanded) {
			return;
		}

		previewContainer.setAttribute("aria-labelledby", titleButton.id);
		bindStackBrowsing(
			previewContainer,
			statusEl,
			previews,
			(previewIndex) => this.getStackPreviewStatus(group, previewIndex, previewFiles),
			(previewIndex) => {
				const file = previewFiles[previewIndex];
				if (file) {
					if (
						mode === "in-place" &&
						this.activeStackId === group.id &&
						!this.stackIsPinned
					) {
						this.pinActiveStack(group.id, false);
					}
					void this.app.workspace.getLeaf("tab").openFile(file);
				}
			},
			{
				initialIndex: Math.floor(previewFiles.length / 2),
				onActiveIndexChange: () =>
					this.alignStackHand(stackEl, deck, previewContainer),
			}
		);
		window.requestAnimationFrame(() =>
			window.requestAnimationFrame(() => stackEl.addClass("is-hand-ready"))
		);
	}

	private createStackPreview(
		parent: HTMLElement,
		group: ImageBedStack,
		file: TFile,
		index: number,
		expanded: boolean
	): HTMLElement {
		const preview = parent.createDiv({
			cls: "picbutler-stack-preview",
			attr: {
				id: `picbutler-stack-preview-${this.toElementId(group.id)}-${index}`,
				role: "option",
				"aria-label": file.name,
				"aria-selected": "false",
				"aria-hidden": String(!expanded),
			},
		});
		preview.dataset.previewIndex = String(index);
		preview.style.setProperty("--picbutler-preview-index", String(index));
		this.renderPreviewContent(preview, file, file.name);
		return preview;
	}

	private getStackPreviewStatus(
		group: ImageBedStack,
		index: number,
		previewFiles: TFile[]
	): string {
		const file = previewFiles[index];
		if (!file) {
			return "";
		}
		const matchSummary = this.searchQuery.trim()
			? `${group.visibleFiles.length} of ${group.files.length} matching`
			: `${group.files.length} total`;
		return `${String(index + 1).padStart(2, "0")} / ${previewFiles.length} · ${matchSummary} · ${file.name}`;
	}

	private renderStackFocusStage(parent: HTMLElement, group: ImageBedStack): void {
		const stage = parent.createDiv({
			cls: "picbutler-focus-stage",
			attr: {
				role: "dialog",
				"aria-modal": "true",
				"aria-label": `Browse ${group.label}`,
			},
		});
		stage.addEventListener("click", (event) => {
			if (event.target === stage) {
				this.closeActiveStack(group.id);
			}
		});

		const closeButton = stage.createEl("button", {
			cls: "picbutler-focus-close",
			attr: { type: "button", "aria-label": "Close stack browser" },
		});
		setIcon(closeButton, "x");
		closeButton.addEventListener("click", () => this.closeActiveStack(group.id));

		const wrap = stage.createDiv({ cls: "picbutler-focus-card" });
		wrap.createDiv({
			cls: "picbutler-focus-count",
			text: `${group.files.length} ${group.files.length === 1 ? "image" : "images"}`,
		});
		const hand = wrap.createDiv({ cls: "picbutler-focus-hand" });
		const previewFiles = this.getStackPreviewFiles(group).slice(0, STACK_PREVIEW_LIMIT);
		const previews: HTMLElement[] = [];
		for (const [index, file] of previewFiles.entries()) {
			previews.push(this.createStackPreview(hand, group, file, index, true));
		}
		const titleButton = wrap.createEl("button", {
			cls: "picbutler-focus-title",
			text: group.label,
			attr: { type: "button", title: "Open stack" },
		});
		titleButton.id = `picbutler-focus-title-${this.toElementId(group.id)}`;
		hand.setAttribute("aria-labelledby", titleButton.id);
		titleButton.addEventListener("click", () => this.openStackDetail(group));
		const statusEl = wrap.createDiv({ cls: "picbutler-focus-status", text: "" });
		bindStackBrowsing(
			hand,
			statusEl,
			previews,
			(index) => this.getStackPreviewStatus(group, index, previewFiles),
			(index) => {
				const file = previewFiles[index];
				if (file) {
					void this.app.workspace.getLeaf("tab").openFile(file);
				}
			},
			{ initialIndex: Math.floor(previewFiles.length / 2), large: true }
		);
	}

	private getStackPreviewFiles(group: ImageBedStack): TFile[] {
		if (group.visibleFiles.length === group.files.length) {
			return group.files;
		}

		const visiblePaths = new Set(group.visibleFiles.map((file) => file.path));
		return [
			...group.visibleFiles,
			...group.files.filter((file) => !visiblePaths.has(file.path)),
		];
	}

	private getStackMetaText(group: ImageBedStack): string {
		const base = `${group.files.length} files · ${formatFileSize(group.totalSize)}`;
		if (!this.searchQuery.trim() || group.visibleFiles.length === group.files.length) {
			return base;
		}
		return `${base} · ${group.visibleFiles.length} matching`;
	}

	private rerenderStackSlot(groupId: string): boolean {
		const grid = this.browserContentEl?.querySelector<HTMLElement>(".picbutler-stack-grid");
		const group = this.renderedStackGroups.get(groupId);
		if (!grid || !group) {
			return false;
		}
		const slots = Array.from(grid.querySelectorAll<HTMLElement>("[data-stack-id]"));
		const oldSlot = slots.find((element) => element.dataset.stackId === groupId);
		if (!oldSlot) {
			return false;
		}
		const index = slots.indexOf(oldSlot);
		const columnCount = getStackColumnCount(grid);
		const replacement = oldSlot.ownerDocument.createElement("div");
		oldSlot.replaceWith(replacement);
		this.populateStackCard(replacement, group, index, columnCount);
		return true;
	}

	private rerenderStackSlots(groupIds: Array<string | null>): boolean {
		for (const groupId of new Set(groupIds)) {
			if (groupId && !this.rerenderStackSlot(groupId)) {
				this.refreshContent(true);
				return false;
			}
		}
		return true;
	}

	private refreshAfterStackStateChange(groupIds: Array<string | null>): void {
		if (this.plugin.settings.stackInteractionMode === "in-place") {
			if (this.rerenderStackSlots(groupIds)) {
				this.finalizeContentRender();
			}
			return;
		}
		this.refreshContent(true);
	}

	private alignStackHand(stackEl: HTMLElement, deck: HTMLElement, hand: HTMLElement): void {
		const bounds = this.browserContentEl?.getBoundingClientRect();
		if (!bounds) {
			return;
		}
		const previews = Array.from(
			hand.querySelectorAll<HTMLElement>(".picbutler-stack-preview")
		);
		const firstPreview = previews[0];
		if (!firstPreview) {
			return;
		}
		const activeIndex = Math.max(
			0,
			previews.findIndex((preview) => preview.classList.contains("is-active"))
		);
		const span = getStackFanHorizontalSpan(
			previews.length,
			activeIndex,
			firstPreview.offsetWidth,
			firstPreview.offsetHeight
		);
		const anchor = Number.parseFloat(
			stackEl.style.getPropertyValue("--picbutler-push-anchor")
		);
		const anchorFraction = Number.isFinite(anchor) ? anchor / 100 : 0.5;
		const deckRect = deck.getBoundingClientRect();
		const baseCenter = deckRect.left + deckRect.width * anchorFraction;
		const shift = getStackHandShift(
			baseCenter + span.minX,
			span.maxX - span.minX,
			bounds.left,
			bounds.right
		);
		stackEl.style.setProperty("--picbutler-hand-shift", `${shift}px`);
	}

	private toElementId(value: string): string {
		return value.replace(/[^a-zA-Z0-9_-]+/g, "-") || "root";
	}

	private openStackDetail(group: ImageBedStack): void {
		this.clearStackHoverTimers();
		this.stackIsPinned = false;
		this.suppressHoverPeek = false;
		this.detailReturnStackId = group.id;
		this.detailReturnScrollTop = this.getScrollContainer()?.scrollTop ?? 0;
		this.activeStackId = null;
		this.detailStackId = group.id;
		this.focusDetailAfterRender = true;
		this.selectedFiles.clear();
		this.refreshContent();
	}

	private closeStackDetail(): void {
		const returnStackId = this.detailReturnStackId;
		this.detailStackId = null;
		this.detailReturnStackId = null;
		this.activeStackId = returnStackId;
		this.stackIsPinned = returnStackId !== null;
		this.suppressHoverPeek = false;
		this.focusStackIdAfterRender = returnStackId;
		this.pendingScrollTop = this.detailReturnScrollTop;
		this.refreshContent(true);
	}

	private getScrollContainer(): HTMLElement | null {
		const container = this.containerEl.children[1];
		return container instanceof HTMLElement ? container : null;
	}

	private pinStack(groupId: string): void {
		const previousStackId = this.activeStackId;
		this.clearStackHoverTimers();
		this.suppressHoverPeek = false;
		this.activeStackId = groupId;
		this.stackIsPinned = true;
		this.focusStackIdAfterRender = groupId;
		this.refreshAfterStackStateChange([previousStackId, groupId]);
	}

	private pinActiveStack(groupId: string, restoreFocus = true): void {
		if (this.activeStackId !== groupId) {
			return;
		}
		this.clearStackHoverTimers();
		this.suppressHoverPeek = false;
		this.stackIsPinned = true;
		this.focusStackIdAfterRender = restoreFocus ? groupId : null;
		this.refreshAfterStackStateChange([groupId]);
	}

	private unpinActiveStack(groupId: string): void {
		if (this.activeStackId !== groupId) {
			return;
		}
		this.clearStackHoverTimers();
		this.suppressHoverPeek = false;
		this.stackIsPinned = false;
		this.focusStackIdAfterRender = groupId;
		this.refreshAfterStackStateChange([groupId]);
	}

	private closeActiveStack(groupId: string): void {
		const previousStackId = this.activeStackId;
		this.clearStackHoverTimers();
		this.suppressHoverPeek = this.isPointerOverStack(groupId);
		this.stackIsPinned = false;
		this.activeStackId = null;
		this.focusStackIdAfterRender = groupId;
		this.refreshAfterStackStateChange([previousStackId]);
	}

	private handleBrowserKeydown(event: KeyboardEvent): void {
		if (event.key !== "Escape" || event.defaultPrevented || !this.containerEl.isShown()) {
			return;
		}

		if (this.detailStackId) {
			event.preventDefault();
			event.stopImmediatePropagation();
			this.closeStackDetail();
			return;
		}

		if (this.activeStackId) {
			event.preventDefault();
			event.stopImmediatePropagation();
			this.closeActiveStack(this.activeStackId);
		}
	}

	private restorePendingStackFocus(): void {
		const stackId = this.focusStackIdAfterRender;
		if (!stackId) {
			return;
		}
		this.focusStackIdAfterRender = null;
		window.setTimeout(() => {
			const focusStageSurface = this.browserContentEl?.querySelector<HTMLElement>(
				".picbutler-focus-stage .picbutler-stack-hand"
			);
			const stackEl = Array.from(
				this.browserContentEl?.querySelectorAll<HTMLElement>("[data-stack-id]") ?? []
			).find((element) => element.dataset.stackId === stackId);
			const focusTarget = focusStageSurface
				?? stackEl?.querySelector<HTMLElement>(".picbutler-stack-hand")
				?? stackEl?.querySelector<HTMLButtonElement>(".picbutler-stack-toggle-hit");
			focusTarget?.focus({ preventScroll: true });
		}, 0);
	}

	private pruneSelectionToVisibleFiles(): void {
		const visiblePaths = new Set(this.currentSelectableFiles.map((file) => file.path));
		for (const path of this.selectedFiles) {
			if (!visiblePaths.has(path)) {
				this.selectedFiles.delete(path);
			}
		}
	}

	private finalizeContentRender(): void {
		this.pruneSelectionToVisibleFiles();
		this.renderSelectionBar();
		this.restorePendingStackFocus();
		this.restorePendingScrollPosition();
	}

	private restorePendingScrollPosition(): void {
		if (this.pendingScrollTop === null) {
			return;
		}
		const scrollTop = this.pendingScrollTop;
		this.pendingScrollTop = null;
		window.setTimeout(() => {
			const scroller = this.getScrollContainer();
			if (scroller) {
				scroller.scrollTop = scrollTop;
			}
		}, 0);
	}

	private renderStackDetail(parent: HTMLElement, group: ImageBedStack): void {
		const header = parent.createDiv({ cls: "picbutler-stack-detail-header" });
		const backButton = header.createEl("button", {
			cls: "picbutler-browser-button picbutler-browser-icon-button",
			attr: { "aria-label": "Back to stacks" },
		});
		setIcon(backButton, "arrow-left");
		backButton.addEventListener("click", () => this.closeStackDetail());

		const copy = header.createDiv({ cls: "picbutler-stack-detail-copy" });
		copy.createEl("h2", { text: group.label });
		copy.createDiv({
			cls: "picbutler-stack-detail-meta",
			text: this.getStackDetailMetaText(group),
		});

		if (this.selectionMode) {
			const hasSearch = this.searchQuery.trim().length > 0;
			const selectStackButton = header.createEl("button", {
				text: hasSearch ? "Select matching files" : "Select all in stack",
			});
			selectStackButton.disabled = group.visibleFiles.length === 0;
			selectStackButton.addEventListener("click", () => {
				for (const file of group.visibleFiles) {
					this.selectedFiles.add(file.path);
				}
				this.refreshContent();
			});
		}

		if (group.visibleFiles.length === 0) {
			this.renderEmptyState(parent, `No media in ${group.label} matches “${this.searchQuery}”.`);
			this.focusDetailIfNeeded(backButton);
			return;
		}

		const fileGrid = parent.createDiv({
			cls: "picbutler-media-grid",
			attr: { role: "listbox", "aria-label": `${group.label} files` },
		});
		for (const file of group.visibleFiles) {
			this.renderFileCard(fileGrid, file);
		}
		this.focusDetailIfNeeded(backButton);
	}

	private getStackDetailMetaText(group: ImageBedStack): string {
		const base = `${group.files.length} files · ${formatFileSize(group.totalSize)} · updated ${formatDate(group.latestMtime)}`;
		if (!this.searchQuery.trim() || group.visibleFiles.length === group.files.length) {
			return base;
		}
		return `${group.visibleFiles.length} of ${group.files.length} files match · ${formatFileSize(group.totalSize)} total · updated ${formatDate(group.latestMtime)}`;
	}

	private focusDetailIfNeeded(backButton: HTMLButtonElement): void {
		if (!this.focusDetailAfterRender) {
			return;
		}
		this.focusDetailAfterRender = false;
		window.setTimeout(() => backButton.focus({ preventScroll: true }), 0);
	}

	private renderFileCard(grid: HTMLElement, file: TFile): void {
		const isSelected = this.selectedFiles.has(file.path);
		const item = grid.createEl("div", {
			cls: `picbutler-file-item${isSelected ? " is-selected" : ""}`,
			attr: {
				role: "option",
				tabindex: "0",
				"aria-selected": String(isSelected),
				"aria-label": `${file.name}, ${formatFileSize(file.stat.size)}, ${formatDate(file.stat.mtime)}`,
			},
		});

		const preview = item.createDiv({ cls: "picbutler-file-preview" });
		this.renderPreviewContent(preview, file, file.name);

		if (this.selectionMode) {
			const checkbox = item.createDiv({
				cls: `picbutler-file-checkbox${isSelected ? " is-checked" : ""}`,
				attr: { "aria-hidden": "true" },
			});
			if (isSelected) {
				setIcon(checkbox, "check");
			}
		}

		item.createDiv({ cls: "picbutler-file-name", text: file.name }).title = file.path;
		const meta = item.createDiv({
			cls: "picbutler-file-meta",
			text: `${formatFileSize(file.stat.size)} · ${formatDate(file.stat.mtime)}`,
		});
		meta.title = file.path;

		item.addEventListener("click", (event) => {
			if (this.selectionMode) {
				this.toggleSelectedFile(file.path);
				this.refreshContent();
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
				.setTitle("Open")
				.setIcon("external-link")
				.onClick(() => {
					void this.app.workspace.openLinkText(file.path, "", false);
				});
		});
		menu.addItem((menuItem) => {
			menuItem
				.setTitle("Copy Markdown link")
				.setIcon("link")
				.onClick(() => {
					void this.copyMarkdownLink(file);
				});
		});
		menu.addSeparator();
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

	private showMoreMenu(event: MouseEvent): void {
		const menu = new Menu();
		menu.addItem((menuItem) => {
			menuItem
				.setTitle("Refresh")
				.setIcon("refresh-cw")
				.onClick(() => this.refreshContent());
		});
		menu.addItem((menuItem) => {
			menuItem
				.setTitle("Clear unused files")
				.setIcon("trash-2")
				.setWarning(true)
				.onClick(() => {
					void this.previewAndClearUnusedFiles();
				});
		});
		menu.showAtMouseEvent(event);
	}

	private async previewAndClearUnusedFiles(): Promise<void> {
		const result = await this.plugin.organizer.clearUnusedFiles(true);
		if (!result || result.filesToDelete.length === 0) {
			return;
		}
		new PreviewModal(
			this.app,
			"Clear unused files",
			result.filesToDelete.map((file) => ({ label: file.path, file })),
			async () => {
				await this.plugin.organizer.clearUnusedFiles();
				this.refreshContent();
			}
		).open();
	}

	private confirmDeleteSelectedFiles(): void {
		const visiblePaths = new Set(this.currentSelectableFiles.map((file) => file.path));
		const selectedPaths = Array.from(this.selectedFiles).filter((path) => visiblePaths.has(path));
		const count = selectedPaths.length;
		if (count === 0) {
			return;
		}
		const message = count === 1 ? "Delete 1 selected file?" : `Delete ${count} selected files?`;
		new ConfirmationModal(this.app, message, async () => {
			for (const path of selectedPaths) {
				const file = this.app.vault.getAbstractFileByPath(path);
				if (file instanceof TFile) {
					await this.app.fileManager.trashFile(file);
				}
			}
			new Notice(`Deleted ${count} ${count === 1 ? "file" : "files"}.`);
			this.selectedFiles.clear();
			this.refreshContent();
		}).open();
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

		setIcon(container, getFileIconName(file.extension));
		container.createSpan({ cls: "picbutler-file-extension", text: file.extension.toUpperCase() });
	}

	private renderEmptyState(parent: HTMLElement, message: string): void {
		const empty = parent.createDiv({ cls: "picbutler-empty-state" });
		const icon = empty.createDiv({ cls: "picbutler-empty-icon" });
		setIcon(icon, "image-off");
		empty.createDiv({ text: message });
	}

	private updateViewTitle(): void {
		void this.leaf.setViewState({
			type: this.getViewType(),
			state: this.leaf.view.getState(),
		});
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

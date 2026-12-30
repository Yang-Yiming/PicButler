import { debounce, ItemView, normalizePath, Notice, TAbstractFile, TFile, TFolder, WorkspaceLeaf } from "obsidian";
import type PicButlerPlugin from "../../main";
import { VIEW_TYPE_IMAGE_BED } from "../../main";
import { ensureFolderExists } from "../../utils/file-utils";
import { PICBUTLER_ICON_ID } from "../../utils/icons";
import { buildSyncBacklinkIndex, collectVaultBacklinks } from "../../utils/references";
import { getConfiguredImageBedPaths, getNestedChildBedPaths } from "../../utils/routing";
import {
	countUnusedFiles,
	getReferencingNotes,
	matchesMediaFilter,
	MediaFilter,
} from "./backlinks";
import {
	canRevealInSystemExplorer,
	confirmTrashFiles,
	copyMarkdownLinks,
	insertMarkdownLinks,
	moveFilesToImageBed,
	openDuplicatesModal,
	openInNewTab,
	openNoteByPath,
	openRenameModal,
	openStatisticsModal,
	previewAndClearUnusedFiles,
	revealInSystemExplorer,
} from "./file-actions";
import { AvailableMediaTypes, createHeader, HeaderController } from "./header";
import { listImageBeds, resolveImageBed } from "./imagebeds";
import { initRovingFocus, moveGridFocus, setRovingTile } from "./focus";
import { getScrubIndex } from "./layout";
import {
	filterImageBedSections,
	formatDate,
	formatFileSize,
	getLatestMtime,
	getMediaKind,
	getStackPreviewFiles,
	groupImageBedFiles,
	ImageBedStack,
	ImageBedViewMode,
	sortFiles,
	sortStacks,
} from "./media";
import { showFileMenu, showImageBedMenu, showMoreMenu, showSortMenu, showStackMenu } from "./menus";
import {
	renderDetailPage,
	renderEmpty,
	renderFilesPage,
	renderStacksPage,
	PageDeps,
	ScopeMap,
} from "./pages";
import { BrowserPrefs, BrowserSectionId, stepTileSize, TILE_SIZES } from "./prefs";
import { QuickLookModal } from "./quick-look";
import { applySelectionClick, getGroupCheckState, toggleGroupSelection } from "./selection";
import { renderSelectionBar } from "./selection-bar";
import { PANEL_SCOPE, StackPanel } from "./stack-panel";
import {
	createFileTile,
	createStackTile,
	getFileTileSignature,
	getStackTileSignature,
	setStackScrub,
	syncFileTile,
	syncStackTile,
} from "./tiles";

interface CachedTile {
	el: HTMLElement;
	sig: string;
}

const WHEEL_ZOOM_THRESHOLD = 60;
const SCRUB_INTENT_MS = 220;
const NARROW_SIDEBAR_BREAKPOINT = 420;

export class ImageBedView extends ItemView {
	private plugin: PicButlerPlugin;
	private query = "";
	private filter: MediaFilter = "all";
	private unusedCount = 0;
	private backlinks = new Map<string, string[]>();
	private bedId: string | null = null;
	private detail: { stackId: string; returnScrollTop: number } | null = null;
	private openStackId: string | null = null;
	private selected = new Set<string>();
	private anchor: string | null = null;
	private explicitSelect = false;

	private header: HeaderController | null = null;
	private pageEl: HTMLElement | null = null;
	private selectionHost: HTMLElement | null = null;
	private statsText = "";
	private compactSummary = "";
	private availableTypes: AvailableMediaTypes = { images: false, av: false, documents: false };

	private fileTiles = new Map<string, CachedTile>();
	private stackTiles = new Map<string, CachedTile>();
	private stacks = new Map<string, ImageBedStack>();
	private scopes: ScopeMap = new Map();
	private pageFiles: TFile[] = [];
	private stackGrid: HTMLElement | null = null;
	private panel: StackPanel;

	private refreshTimer: number | null = null;
	private backlinkScanTimer: number | null = null;
	private backlinkScanGeneration = 0;
	private currentBedFiles: TFile[] = [];
	private resizeObserver: ResizeObserver | null = null;
	private lastPointerType = "mouse";
	private scrubTile: HTMLElement | null = null;
	private scrubPendingTile: HTMLElement | null = null;
	private scrubIntentTimer: number | null = null;
	private scrubPointerX = 0;
	private wheelAccumulator = 0;
	private savePrefs = debounce(() => void this.plugin.saveSettings(false), 400, true);

	constructor(leaf: WorkspaceLeaf, plugin: PicButlerPlugin) {
		super(leaf);
		this.plugin = plugin;
		this.bedId = plugin.settings.selectedImageBedId;
		this.panel = new StackPanel({
			getFileTile: (file) => this.getFileTile(file),
		});
	}

	getViewType(): string {
		return VIEW_TYPE_IMAGE_BED;
	}

	getDisplayText(): string {
		return `Image bed — ${resolveImageBed(this.plugin.settings, this.bedId).name}`;
	}

	getIcon(): string {
		return PICBUTLER_ICON_ID;
	}

	private get prefs(): BrowserPrefs {
		return this.plugin.settings.browserPrefs;
	}

	// ---------------------------------------------------------------- lifecycle

	async onOpen(): Promise<void> {
		this.bedId = this.plugin.settings.selectedImageBedId;
		const root = this.contentEl;
		root.empty();
		root.addClass("picbutler-browser");

		this.header = createHeader(root, {
			onImageBedMenu: (anchor) =>
				showImageBedMenu(anchor, listImageBeds(this.plugin.settings), this.bedId, (id) => this.switchImageBed(id)),
			onSearch: (query) => {
				this.query = query;
				this.refresh();
			},
			onViewMode: (mode) => this.setViewMode(mode),
			onToggleSelect: () => {
				if (this.selectionActive) {
					this.clearSelection();
				} else {
					this.explicitSelect = true;
					this.syncSelection();
				}
			},
			onMoreMenu: (anchor) => this.openMoreMenu(anchor),
			onSortMenu: (anchor) =>
				showSortMenu(anchor, this.prefs.sortBy, (sortBy) => this.updatePrefs({ sortBy }, true)),
			onFilter: (filter) => {
				if (this.filter !== filter) {
					this.filter = filter;
					this.refresh();
				}
			},
		});
		this.pageEl = root.createDiv({ cls: "picbutler-page" });
		this.selectionHost = root.createDiv({ cls: "picbutler-selection-host" });
		this.applyPrefClasses();
		this.bindPageEvents(this.pageEl);
		this.registerDomEvent(root, "keydown", (event) => this.handleKeydown(event));

		this.resizeObserver = new ResizeObserver(() => this.panel.relayout());
		this.resizeObserver.observe(this.pageEl);

		this.registerEvent(this.app.vault.on("create", (file) => this.handleFileChange(file)));
		this.registerEvent(this.app.vault.on("delete", (file) => this.handleFileChange(file)));
		this.registerEvent(this.app.vault.on("rename", (file, oldPath) => this.handleFileChange(file, oldPath)));
		this.registerEvent(this.app.vault.on("modify", (file) => this.handleFileChange(file)));
		this.registerEvent(this.app.metadataCache.on("resolved", () => this.scheduleBacklinkScan()));

		this.backlinks = buildSyncBacklinkIndex(this.app);
		this.refresh();
		this.scheduleBacklinkScan(true);
	}

	async onClose(): Promise<void> {
		if (this.refreshTimer !== null) {
			window.clearTimeout(this.refreshTimer);
		}
		if (this.backlinkScanTimer !== null) {
			window.clearTimeout(this.backlinkScanTimer);
		}
		this.clearScrubTimer();
		this.backlinkScanGeneration++;
		this.resizeObserver?.disconnect();
		this.panel.close(false);
		this.fileTiles.clear();
		this.stackTiles.clear();
	}

	refreshFromSettings(): void {
		this.bedId = this.plugin.settings.selectedImageBedId;
		this.detail = null;
		this.openStackId = null;
		this.selected.clear();
		this.applyPrefClasses();
		this.refresh();
	}

	private handleFileChange(file: TAbstractFile, oldPath?: string): void {
		if (file instanceof TFile && file.extension.toLowerCase() === "canvas") {
			this.scheduleBacklinkScan();
		}
		const root = resolveImageBed(this.plugin.settings, this.bedId).path;
		const inside = (path: string): boolean => path === root || path.startsWith(`${root}/`);
		if (!inside(file.path) && !(oldPath && inside(oldPath))) {
			return;
		}
		this.scheduleRefresh();
		this.scheduleBacklinkScan();
	}

	private scheduleRefresh(): void {
		if (this.refreshTimer !== null) {
			window.clearTimeout(this.refreshTimer);
		}
		this.refreshTimer = window.setTimeout(() => {
			this.refreshTimer = null;
			this.refresh();
		}, 300);
	}

	private scheduleBacklinkScan(immediate = false): void {
		if (this.backlinkScanTimer !== null) {
			window.clearTimeout(this.backlinkScanTimer);
			this.backlinkScanTimer = null;
		}
		const run = (): void => {
			const gen = ++this.backlinkScanGeneration;
			void collectVaultBacklinks(this.app).then((nextIndex) => {
				if (gen !== this.backlinkScanGeneration || !this.pageEl) {
					return;
				}
				const changed = this.didBedBacklinksChange(this.backlinks, nextIndex, this.currentBedFiles);
				this.backlinks = nextIndex;
				if (!changed) {
					return;
				}
				this.unusedCount = countUnusedFiles(this.currentBedFiles, this.backlinks);
				if (this.filter === "unused") {
					this.refresh();
				} else {
					this.syncSelection();
				}
			});
		};
		if (immediate) {
			run();
			return;
		}
		this.backlinkScanTimer = window.setTimeout(() => {
			this.backlinkScanTimer = null;
			run();
		}, 400);
	}

	private didBedBacklinksChange(
		prev: Map<string, string[]>,
		next: Map<string, string[]>,
		files: readonly TFile[]
	): boolean {
		for (const file of files) {
			const a = prev.get(file.path) ?? [];
			const b = next.get(file.path) ?? [];
			if (a.length !== b.length) {
				return true;
			}
			for (let i = 0; i < a.length; i++) {
				if (a[i] !== b[i]) {
					return true;
				}
			}
		}
		return false;
	}

	// ---------------------------------------------------------------- rendering

	private refresh(): void {
		const page = this.pageEl;
		if (!page) {
			return;
		}
		const scroller = this.contentEl;
		const scrollTop = scroller.scrollTop;
		const focused = document.activeElement instanceof HTMLElement && page.contains(document.activeElement)
			? document.activeElement
			: null;

		this.panel.close(false);
		this.endScrub();
		page.empty();
		this.scopes = new Map();
		this.stacks.clear();
		this.stackGrid = null;
		this.pageFiles = [];

		this.renderPage(page);

		initRovingFocus(this.pageEl);
		this.syncSelection();
		scroller.scrollTop = scrollTop;
		if (focused?.isConnected) {
			focused.focus({ preventScroll: true });
		}
	}

	private renderPage(page: HTMLElement): void {
		const bed = resolveImageBed(this.plugin.settings, this.bedId);
		const folder = this.app.vault.getAbstractFileByPath(bed.path);
		if (!(folder instanceof TFolder)) {
			this.statsText = "Folder not found";
			this.compactSummary = "Folder not found";
			this.availableTypes = { images: false, av: false, documents: false };
			renderEmpty(page, `The folder “${bed.path}” does not exist yet.`, "folder-x", [
				{
					label: "Create folder",
					primary: true,
					onClick: () => {
						void ensureFolderExists(this.app.vault, bed.path).then(() => {
							new Notice(`Created folder “${bed.path}”.`);
							this.refresh();
						});
					},
				},
				{
					label: "Open settings",
					onClick: () => this.openPluginSettings(),
				},
			]);
			return;
		}

		const sortBy = this.prefs.sortBy;
		const nestedChildBeds = getNestedChildBedPaths(
			bed.path,
			getConfiguredImageBedPaths(this.plugin.settings)
		);
		const allFiles = sortFiles(this.collectFiles(folder, nestedChildBeds), sortBy);
		this.currentBedFiles = allFiles;
		this.pruneTileCache(allFiles);
		this.unusedCount = countUnusedFiles(allFiles, this.backlinks);
		this.availableTypes = this.computeAvailableTypes(allFiles);

		const filterMatched = allFiles.filter((file) =>
			matchesMediaFilter(file, this.filter, this.backlinks)
		);
		const query = this.query.trim().toLowerCase();
		const filtered = query
			? filterMatched.filter((file) => file.path.toLowerCase().includes(query))
			: filterMatched;
		this.statsText = this.getStatsText(allFiles, filtered);
		this.compactSummary = this.getCompactSummary(allFiles, filtered);

		if (allFiles.length === 0) {
			this.detail = null;
			renderEmpty(page, `No media in ${bed.name} yet.`);
			return;
		}

		const groups = groupImageBedFiles(filterMatched, bed.path);
		const sections = filterImageBedSections(groups, this.query);
		const stacks = sortStacks(sections.stacks, sortBy);
		for (const stack of stacks) {
			this.stacks.set(stack.id, stack);
		}
		const deps = this.pageDeps();

		if (this.detail) {
			const group = groups.find((item) => item.id === this.detail?.stackId);
			if (group) {
				const stack = this.stacks.get(group.id) ?? { ...group, visibleFiles: [] };
				this.stacks.set(stack.id, stack);
				this.pageFiles = stack.visibleFiles;
				this.scopes = renderDetailPage(page, stack, bed.name, this.query, deps);
				return;
			}
			this.detail = null;
		}

		if (filtered.length === 0) {
			const msg = this.query.trim()
				? `No media matches “${this.query.trim()}”.`
				: this.filter === "unused"
					? "All files in this image bed are referenced."
					: "No files match the current filter.";
			renderEmpty(
				page,
				msg,
				this.query.trim() ? "search-x" : "filter-x",
				this.filter !== "all"
					? [
						{
							label: "Show all files",
							onClick: () => {
								this.filter = "all";
								this.refresh();
							},
						},
					]
					: []
			);
			return;
		}

		this.pageFiles = filtered;
		if (this.prefs.viewMode === "files") {
			this.scopes = renderFilesPage(page, filtered, deps);
			this.renderFooter(page);
			return;
		}

		const result = renderStacksPage(page, stacks, sortFiles(sections.looseFiles, sortBy), deps);
		this.scopes = result.scopes;
		this.stackGrid = result.stackGrid;
		const openStack = this.openStackId ? this.stacks.get(this.openStackId) : undefined;
		if (openStack && this.stackGrid && !this.isNarrowView()) {
			this.panel.mount(this.stackGrid, openStack, false);
			this.scopes.set(PANEL_SCOPE, this.panel.visibleFiles);
		} else {
			this.openStackId = null;
		}
		this.renderFooter(page);
	}

	private renderFooter(page: HTMLElement): void {
		if (!this.statsText) {
			return;
		}
		page.createDiv({ cls: "picbutler-page-footer", text: this.statsText });
	}

	private isNarrowView(): boolean {
		return this.contentEl.clientWidth > 0 && this.contentEl.clientWidth < NARROW_SIDEBAR_BREAKPOINT;
	}

	private computeAvailableTypes(files: readonly TFile[]): AvailableMediaTypes {
		let images = false;
		let av = false;
		let documents = false;
		for (const file of files) {
			const kind = getMediaKind(file.extension);
			if (kind === "image") {
				images = true;
			} else if (kind === "video" || kind === "audio") {
				av = true;
			} else {
				documents = true;
			}
			if (images && av && documents) {
				break;
			}
		}
		return { images, av, documents };
	}

	private getCompactSummary(allFiles: TFile[], filtered: TFile[]): string {
		if (allFiles.length === 0) {
			return "No media";
		}
		if (this.query.trim() || this.filter !== "all") {
			return `${filtered.length} of ${allFiles.length} match`;
		}
		const totalSize = allFiles.reduce((sum, file) => sum + file.stat.size, 0);
		return `${allFiles.length} file${allFiles.length === 1 ? "" : "s"} · ${formatFileSize(totalSize)}`;
	}

	private pageDeps(): PageDeps {
		return {
			getFileTile: (file) => this.getFileTile(file),
			getStackTile: (stack) => this.getStackTile(stack),
			isCollapsed: (section) => this.prefs.collapsedSections.includes(section),
		};
	}

	private getStatsText(allFiles: TFile[], filtered: TFile[]): string {
		if (allFiles.length === 0) {
			return "No media";
		}
		if (this.query.trim() || this.filter !== "all") {
			return `${filtered.length} of ${allFiles.length} files match`;
		}
		const totalSize = allFiles.reduce((sum, file) => sum + file.stat.size, 0);
		return `${allFiles.length} files · ${formatFileSize(totalSize)} · updated ${formatDate(getLatestMtime(allFiles))}`;
	}

	private getFileTile(file: TFile): HTMLElement {
		const sig = getFileTileSignature(file);
		let cached = this.fileTiles.get(file.path);
		if (!cached || cached.sig !== sig) {
			cached = { el: createFileTile(this.app, file), sig };
			this.fileTiles.set(file.path, cached);
		}
		cached.el.removeAttribute("hidden");
		return cached.el;
	}

	private getStackTile(stack: ImageBedStack): HTMLElement {
		const sig = getStackTileSignature(stack);
		let cached = this.stackTiles.get(stack.id);
		if (!cached || cached.sig !== sig) {
			cached = { el: createStackTile(this.app, stack), sig };
			this.stackTiles.set(stack.id, cached);
		}
		return cached.el;
	}

	private pruneTileCache(files: TFile[]): void {
		const paths = new Set(files.map((file) => file.path));
		for (const path of this.fileTiles.keys()) {
			if (!paths.has(path)) {
				this.fileTiles.delete(path);
			}
		}
		for (const path of this.selected) {
			if (!paths.has(path)) {
				this.selected.delete(path);
			}
		}
		if (this.stackTiles.size > 200) {
			this.stackTiles.clear();
		}
	}

	private collectFiles(
		folder: TFolder,
		excludedFolders: readonly string[],
		files: TFile[] = []
	): TFile[] {
		for (const child of folder.children) {
			if (child instanceof TFile) {
				if (this.plugin.organizer.isAllowed(child)) {
					files.push(child);
				}
			} else if (child instanceof TFolder) {
				const normalizedChildPath = normalizePath(child.path);
				if (excludedFolders.includes(normalizedChildPath)) {
					continue;
				}
				this.collectFiles(child, excludedFolders, files);
			}
		}
		return files;
	}

	private applyPrefClasses(): void {
		const root = this.contentEl;
		for (const size of TILE_SIZES) {
			root.toggleClass(`picbutler-size-${size}`, this.prefs.tileSize === size);
		}
		root.toggleClass("picbutler-fit-contain", this.prefs.thumbnailFit === "contain");
	}

	private updatePrefs(patch: Partial<BrowserPrefs>, rerender: boolean): void {
		this.plugin.settings.browserPrefs = { ...this.prefs, ...patch };
		this.savePrefs();
		this.applyPrefClasses();
		if (rerender) {
			this.refresh();
		} else {
			window.requestAnimationFrame(() => this.panel.relayout());
		}
	}

	// ---------------------------------------------------------------- navigation

	private switchImageBed(id: string | null): void {
		if (id === this.bedId) {
			return;
		}
		this.bedId = id;
		this.plugin.settings.selectedImageBedId = id;
		void this.plugin.saveSettings(false);
		this.detail = null;
		this.openStackId = null;
		this.selected.clear();
		this.explicitSelect = false;
		this.refresh();
		this.contentEl.scrollTop = 0;
		void this.leaf.setViewState({ type: this.getViewType(), state: this.leaf.view.getState() });
	}

	private setViewMode(mode: ImageBedViewMode): void {
		if (this.prefs.viewMode === mode && this.detail === null) {
			return;
		}
		this.detail = null;
		this.openStackId = null;
		this.updatePrefs({ viewMode: mode }, true);
		this.contentEl.scrollTop = 0;
	}

	private toggleSection(section: BrowserSectionId): void {
		const collapsed = new Set(this.prefs.collapsedSections);
		if (collapsed.has(section)) {
			collapsed.delete(section);
		} else {
			collapsed.add(section);
		}
		if (section === "stacks") {
			this.openStackId = null;
		}
		this.updatePrefs({ collapsedSections: Array.from(collapsed) }, true);
	}

	private toggleStackPanel(stackId: string): void {
		if (this.isNarrowView()) {
			this.openDetail(stackId);
			return;
		}
		if (this.openStackId === stackId) {
			this.closePanel(true, false);
			return;
		}
		const stack = this.stacks.get(stackId);
		if (!stack || !this.stackGrid) {
			return;
		}
		this.openStackId = stackId;
		this.panel.mount(this.stackGrid, stack, true);
		this.scopes.set(PANEL_SCOPE, this.panel.visibleFiles);
		initRovingFocus(this.pageEl);
		this.syncSelection();
		this.panel.revealSoon();
	}

	private closePanel(animate: boolean, focusTile: boolean): void {
		const stackId = this.openStackId;
		this.openStackId = null;
		this.panel.close(animate);
		this.scopes.delete(PANEL_SCOPE);
		this.syncSelection();
		if (focusTile && stackId) {
			this.stackTiles.get(stackId)?.el.focus({ preventScroll: true });
		}
	}

	private openDetail(stackId: string): void {
		this.detail = { stackId, returnScrollTop: this.contentEl.scrollTop };
		this.openStackId = null;
		this.refresh();
		this.contentEl.scrollTop = 0;
		this.pageEl?.querySelector<HTMLElement>(".picbutler-detail-back")?.focus({ preventScroll: true });
	}

	private closeDetail(): void {
		const detail = this.detail;
		if (!detail) {
			return;
		}
		this.detail = null;
		this.openStackId = this.isNarrowView() ? null : detail.stackId;
		this.refresh();
		this.contentEl.scrollTop = detail.returnScrollTop;
		this.stackTiles.get(detail.stackId)?.el.focus({ preventScroll: true });
	}

	// ---------------------------------------------------------------- selection

	private get visibleSelected(): TFile[] {
		return this.pageFiles.filter((file) => this.selected.has(file.path));
	}

	private get selectionActive(): boolean {
		return this.explicitSelect || this.visibleSelected.length > 0;
	}

	private setSelected(next: Set<string>, anchor: string | null = this.anchor): void {
		this.selected = next;
		this.anchor = anchor;
		this.syncSelection();
	}

	private clearSelection(): void {
		this.explicitSelect = false;
		this.setSelected(new Set(), null);
	}

	private selectFiles(files: TFile[]): void {
		const next = new Set(this.selected);
		for (const file of files) {
			next.add(file.path);
		}
		this.explicitSelect = true;
		this.setSelected(next);
	}

	private syncSelection(): void {
		const active = this.selectionActive;
		this.contentEl.toggleClass("is-selecting", active);
		for (const { el } of this.fileTiles.values()) {
			if (el.isConnected) {
				syncFileTile(el, this.selected.has(el.dataset.path ?? ""));
			}
		}
		for (const [id, { el }] of this.stackTiles) {
			const stack = this.stacks.get(id);
			if (stack && el.isConnected) {
				const paths = stack.visibleFiles.map((file) => file.path);
				syncStackTile(el, getGroupCheckState(this.selected, paths), id === this.openStackId);
			}
		}
		const visibleSelected = this.visibleSelected;
		if (this.selectionHost) {
			renderSelectionBar(
				this.selectionHost,
				active,
				{ count: visibleSelected.length, total: this.pageFiles.length },
				{
					selectAll: () => this.selectFiles(this.pageFiles),
					insertLinks: () => void insertMarkdownLinks(this.app, this.visibleSelected),
					copyLinks: () => void copyMarkdownLinks(this.app, this.visibleSelected),
					deleteSelected: () => void this.deleteFiles(this.visibleSelected),
					clear: () => this.clearSelection(),
				}
			);
		}
		this.header?.update({
			imageBedName: resolveImageBed(this.plugin.settings, this.bedId).name,
			imageBedPath: resolveImageBed(this.plugin.settings, this.bedId).path,
			query: this.query,
			viewMode: this.prefs.viewMode,
			sortBy: this.prefs.sortBy,
			filter: this.filter,
			unusedCount: this.unusedCount,
			availableTypes: this.availableTypes,
			selecting: active,
			compactSummary: this.compactSummary,
		});
	}

	// ---------------------------------------------------------------- file actions

	private getFile(path: string | undefined): TFile | null {
		const file = path ? this.app.vault.getAbstractFileByPath(path) : null;
		return file instanceof TFile ? file : null;
	}

	private getScopeFiles(tile: HTMLElement): TFile[] {
		const scope = tile.closest<HTMLElement>("[data-scope]")?.dataset.scope;
		return (scope && this.scopes.get(scope)) || [];
	}

	private quickLook(tile: HTMLElement): void {
		const files = this.getScopeFiles(tile);
		const index = files.findIndex((file) => file.path === tile.dataset.path);
		if (index < 0) {
			return;
		}
		new QuickLookModal(this.app, files, index, {
			openInTab: (file) => openInNewTab(this.app, file),
			insertLink: (file) => void insertMarkdownLinks(this.app, [file]),
			copyLink: (file) => void copyMarkdownLinks(this.app, [file]),
			getReferencingNotes: (file) => getReferencingNotes(this.backlinks, file.path),
			openNote: (notePath) => openNoteByPath(this.app, notePath),
			deleteFile: (file) => this.deleteFiles([file]),
		}).open();
	}

	private async deleteFiles(files: TFile[]): Promise<boolean> {
		if (files.length === 0) {
			return false;
		}
		const deleted = await confirmTrashFiles(this.plugin, files, this.backlinks);
		if (deleted) {
			const next = new Set(this.selected);
			for (const file of files) {
				next.delete(file.path);
			}
			this.setSelected(next);
		}
		return deleted;
	}

	private activateFileTile(tile: HTMLElement, event: MouseEvent | KeyboardEvent): void {
		const path = tile.dataset.path;
		if (!path) {
			return;
		}
		const ordered = this.getScopeFiles(tile).map((file) => file.path);
		if (event.shiftKey) {
			const result = applySelectionClick(this.selected, ordered, path, this.anchor, "range");
			this.setSelected(result.selected, result.anchor);
			return;
		}
		if (event.metaKey || event.ctrlKey || this.selectionActive) {
			const result = applySelectionClick(this.selected, ordered, path, this.anchor, "toggle");
			this.setSelected(result.selected, result.anchor);
			return;
		}
		this.quickLook(tile);
	}

	private toggleStackSelection(stackId: string): void {
		const stack = this.stacks.get(stackId);
		if (stack) {
			this.setSelected(toggleGroupSelection(this.selected, stack.visibleFiles.map((file) => file.path)));
		}
	}

	private openFileMenu(tile: HTMLElement, anchor: HTMLElement | MouseEvent): void {
		const file = this.getFile(tile.dataset.path);
		if (!file) {
			return;
		}
		const currentBed = resolveImageBed(this.plugin.settings, this.bedId);
		const moveTargets = listImageBeds(this.plugin.settings)
			.filter((bed) => bed.id !== currentBed.id && bed.path !== currentBed.path)
			.map((bed) => ({
				name: bed.name,
				onMove: () => {
					void moveFilesToImageBed(this.plugin, [file], bed.path, bed.name).then((moved) => {
						if (moved > 0) {
							this.refresh();
							this.scheduleBacklinkScan(true);
						}
					});
				},
			}));

		showFileMenu(anchor, {
			quickLook: () => this.quickLook(tile),
			openInTab: () => openInNewTab(this.app, file),
			insertLink: () => void insertMarkdownLinks(this.app, [file]),
			copyLink: () => void copyMarkdownLinks(this.app, [file]),
			renameFile: () =>
				openRenameModal(this.plugin, file, () => {
					this.refresh();
					this.scheduleBacklinkScan(true);
				}),
			revealInExplorer: canRevealInSystemExplorer(this.app)
				? () => revealInSystemExplorer(this.app, file)
				: undefined,
			moveTargets,
			isSelected: this.selected.has(file.path),
			toggleSelect: () => {
				const ordered = this.getScopeFiles(tile).map((item) => item.path);
				const result = applySelectionClick(this.selected, ordered, file.path, this.anchor, "toggle");
				this.setSelected(result.selected, result.anchor);
			},
			deleteFile: () => void this.deleteFiles([file]),
			referencingNotes: getReferencingNotes(this.backlinks, file.path),
			openNote: (notePath) => openNoteByPath(this.app, notePath),
		});
	}

	private openStackMenu(stackId: string, anchor: MouseEvent): void {
		const stack = this.stacks.get(stackId);
		if (!stack) {
			return;
		}
		showStackMenu(anchor, {
			expanded: this.openStackId === stackId,
			togglePanel: () => this.toggleStackPanel(stackId),
			openStack: () => this.openDetail(stackId),
			selectAll: () => this.selectFiles(stack.visibleFiles),
			copyLinks: () => void copyMarkdownLinks(this.app, stack.visibleFiles),
		});
	}

	private openMoreMenu(anchor: HTMLElement): void {
		const currentBedPath = resolveImageBed(this.plugin.settings, this.bedId).path;
		const onDataChanged = (): void => {
			this.refresh();
			this.scheduleBacklinkScan(true);
		};
		showMoreMenu(anchor, this.prefs, {
			refresh: onDataChanged,
			setTileSize: (tileSize) => this.updatePrefs({ tileSize }, false),
			setThumbnailFit: (thumbnailFit) => this.updatePrefs({ thumbnailFit }, false),
			showStatistics: () => void openStatisticsModal(this.plugin, currentBedPath, onDataChanged),
			findDuplicates: () => void openDuplicatesModal(this.plugin, currentBedPath, onDataChanged),
			clearUnused: () => void previewAndClearUnusedFiles(this.plugin, currentBedPath, onDataChanged),
		});
	}

	// ---------------------------------------------------------------- events

	private bindPageEvents(page: HTMLElement): void {
		this.registerDomEvent(page, "pointerdown", (event) => {
			this.lastPointerType = event.pointerType;
		});
		this.registerDomEvent(page, "click", (event) => this.handleClick(event));
		this.registerDomEvent(page, "dblclick", (event) => {
			const target = event.target instanceof Element ? event.target : null;
			const stackTile = target?.closest<HTMLElement>(".picbutler-stack-tile");
			if (stackTile?.dataset.stackId !== undefined && !target?.closest("[data-action]")) {
				this.openDetail(stackTile.dataset.stackId);
			}
		});
		this.registerDomEvent(page, "contextmenu", (event) => this.handleContextMenu(event));
		this.registerDomEvent(page, "dragstart", (event) => this.handleDragStart(event));
		this.registerDomEvent(page, "pointermove", (event) => this.handleScrub(event));
		this.registerDomEvent(page, "pointerleave", () => this.endScrub());
		this.registerDomEvent(page, "focusin", (event) => {
			if (event.target instanceof HTMLElement && event.target.hasClass("picbutler-tile")) {
				setRovingTile(event.target);
			}
		});
		this.registerDomEvent(page, "wheel", (event) => this.handleWheel(event), { passive: false });
	}

	private handleClick(event: MouseEvent): void {
		const target = event.target instanceof Element ? event.target : null;
		if (!target) {
			return;
		}
		const fileTile = target.closest<HTMLElement>(".picbutler-file-tile");
		const stackTile = target.closest<HTMLElement>(".picbutler-stack-tile");
		const actionEl = target.closest<HTMLElement>("[data-action]");
		if (actionEl && this.runAction(actionEl, event, fileTile, stackTile)) {
			event.preventDefault();
			event.stopPropagation();
			return;
		}
		if (fileTile) {
			this.activateFileTile(fileTile, event);
		} else if (stackTile?.dataset.stackId !== undefined) {
			if (event.metaKey || event.ctrlKey) {
				this.toggleStackSelection(stackTile.dataset.stackId);
			} else {
				this.toggleStackPanel(stackTile.dataset.stackId);
			}
		}
	}

	private runAction(
		actionEl: HTMLElement,
		event: MouseEvent | KeyboardEvent,
		fileTile: HTMLElement | null,
		stackTile: HTMLElement | null
	): boolean {
		const stackId = stackTile?.dataset.stackId;
		switch (actionEl.dataset.action) {
			case "select":
				if (fileTile?.dataset.path) {
					const ordered = this.getScopeFiles(fileTile).map((file) => file.path);
					const mode = event.shiftKey ? "range" : "toggle";
					const result = applySelectionClick(this.selected, ordered, fileTile.dataset.path, this.anchor, mode);
					this.setSelected(result.selected, result.anchor);
				} else if (stackId !== undefined) {
					this.toggleStackSelection(stackId);
				}
				return true;
			case "file-menu":
				if (fileTile) {
					this.openFileMenu(fileTile, actionEl);
				}
				return true;
			case "open-stack":
				if (stackId !== undefined) {
					this.openDetail(stackId);
				}
				return true;
			case "open-panel-stack":
				if (this.panel.stackId !== null) {
					this.openDetail(this.panel.stackId);
				}
				return true;
			case "panel-close":
				this.closePanel(true, true);
				return true;
			case "panel-select-all": {
				const stack = this.openStackId ? this.stacks.get(this.openStackId) : undefined;
				if (stack) {
					this.selectFiles(stack.visibleFiles);
				}
				return true;
			}
			case "toggle-section": {
				const section = actionEl.dataset.section;
				if (section === "stacks" || section === "loose") {
					this.toggleSection(section);
				}
				return true;
			}
			case "back":
				this.closeDetail();
				return true;
			case "detail-select-all":
				this.selectFiles(this.pageFiles);
				return true;
			default:
				return false;
		}
	}

	private handleDragStart(event: DragEvent): void {
		const target = event.target instanceof Element ? event.target : null;
		const fileTile = target?.closest<HTMLElement>(".picbutler-file-tile");
		const file = this.getFile(fileTile?.dataset.path);
		if (!file || !event.dataTransfer) {
			return;
		}
		const filesToDrag =
			this.selected.has(file.path) && this.visibleSelected.length > 0
				? this.visibleSelected
				: [file];
		const sourcePath = this.app.workspace.getActiveFile()?.path ?? "";
		const markdown = filesToDrag
			.map((item) => this.app.fileManager.generateMarkdownLink(item, sourcePath))
			.join("\n");
		event.dataTransfer.effectAllowed = "copy";
		event.dataTransfer.setData("text/plain", markdown);
	}

	private handleContextMenu(event: MouseEvent): void {
		const target = event.target instanceof Element ? event.target : null;
		const fileTile = target?.closest<HTMLElement>(".picbutler-file-tile");
		const stackTile = target?.closest<HTMLElement>(".picbutler-stack-tile");
		if (!fileTile && !stackTile) {
			return;
		}
		event.preventDefault();
		if (fileTile) {
			if (this.lastPointerType === "touch" && fileTile.dataset.path) {
				// Long-press on touch devices starts a selection instead of opening a menu.
				this.explicitSelect = true;
				const next = new Set(this.selected);
				next.add(fileTile.dataset.path);
				this.setSelected(next, fileTile.dataset.path);
				return;
			}
			this.openFileMenu(fileTile, event);
		} else if (stackTile?.dataset.stackId !== undefined) {
			this.openStackMenu(stackTile.dataset.stackId, event);
		}
	}

	private handleScrub(event: PointerEvent): void {
		if (event.pointerType !== "mouse" && event.pointerType !== "pen") {
			return;
		}
		const target = event.target instanceof Element ? event.target : null;
		const cover = target?.closest<HTMLElement>(".picbutler-stack-cover");
		const tile = cover?.closest<HTMLElement>(".picbutler-stack-tile");
		const stack = tile?.dataset.stackId !== undefined ? this.stacks.get(tile.dataset.stackId) : undefined;
		if (!cover || !tile || !stack) {
			this.endScrub();
			return;
		}

		this.scrubPointerX = event.clientX;
		if (this.scrubTile === tile) {
			const files = getStackPreviewFiles(stack);
			const rect = cover.getBoundingClientRect();
			setStackScrub(this.app, tile, files, getScrubIndex(event.clientX - rect.left, rect.width, files.length));
			return;
		}

		if (this.scrubPendingTile === tile) {
			return;
		}

		this.endScrub();
		this.scrubPendingTile = tile;
		this.scrubIntentTimer = window.setTimeout(() => {
			this.scrubIntentTimer = null;
			if (this.scrubPendingTile !== tile || !tile.isConnected) {
				return;
			}
			const currentStack = tile.dataset.stackId !== undefined ? this.stacks.get(tile.dataset.stackId) : undefined;
			const currentCover = tile.querySelector<HTMLElement>(".picbutler-stack-cover");
			if (!currentStack || !currentCover) {
				return;
			}
			this.scrubPendingTile = null;
			this.scrubTile = tile;
			const files = getStackPreviewFiles(currentStack);
			const rect = currentCover.getBoundingClientRect();
			setStackScrub(
				this.app,
				tile,
				files,
				getScrubIndex(this.scrubPointerX - rect.left, rect.width, files.length)
			);
		}, SCRUB_INTENT_MS);
	}

	private clearScrubTimer(): void {
		if (this.scrubIntentTimer !== null) {
			window.clearTimeout(this.scrubIntentTimer);
			this.scrubIntentTimer = null;
		}
		this.scrubPendingTile = null;
	}

	private endScrub(): void {
		this.clearScrubTimer();
		if (this.scrubTile) {
			setStackScrub(this.app, this.scrubTile, [], null);
			this.scrubTile = null;
		}
	}

	private handleWheel(event: WheelEvent): void {
		if (!event.ctrlKey && !event.metaKey) {
			return;
		}
		event.preventDefault();
		this.wheelAccumulator += event.deltaY;
		if (Math.abs(this.wheelAccumulator) < WHEEL_ZOOM_THRESHOLD) {
			return;
		}
		const next = stepTileSize(this.prefs.tileSize, -this.wheelAccumulator);
		this.wheelAccumulator = 0;
		if (next !== this.prefs.tileSize) {
			this.updatePrefs({ tileSize: next }, false);
		}
	}

	private openPluginSettings(): void {
		const appWithSettings = this.app as {
			setting?: { open?: () => void; openTabById?: (id: string) => void };
		};
		appWithSettings.setting?.open?.();
		appWithSettings.setting?.openTabById?.(this.plugin.manifest.id);
	}

	private handleKeydown(event: KeyboardEvent): void {
		const target = event.target instanceof HTMLElement ? event.target : null;
		if (!target || target.matches("input, textarea, select") || event.defaultPrevented) {
			return;
		}
		const mod = event.metaKey || event.ctrlKey;

		if (event.key === "/" || (mod && event.key.toLowerCase() === "f")) {
			event.preventDefault();
			event.stopPropagation();
			this.header?.focusSearch();
			return;
		}

		if (event.key === "Escape") {
			if (this.selectionActive) {
				this.clearSelection();
			} else if (this.openStackId) {
				this.closePanel(true, true);
			} else if (this.detail) {
				this.closeDetail();
			} else {
				return;
			}
			event.preventDefault();
			event.stopPropagation();
			return;
		}

		if (!this.pageEl?.contains(target)) {
			return;
		}

		if (mod && event.key.toLowerCase() === "a") {
			event.preventDefault();
			this.selectFiles(this.pageFiles);
			return;
		}

		const isTile = target.hasClass("picbutler-tile");
		if (!isTile) {
			if ((event.key === "Enter" || event.key === " ") && target.dataset.action) {
				event.preventDefault();
				target.click();
			}
			return;
		}

		if (moveGridFocus(target, event.key)) {
			event.preventDefault();
			return;
		}

		const isFile = target.hasClass("picbutler-file-tile");
		const stackId = target.dataset.stackId;
		if (event.key === " " || event.key === "Enter") {
			event.preventDefault();
			if (isFile) {
				if (event.key === " " && !event.shiftKey) {
					this.quickLook(target);
				} else {
					this.activateFileTile(target, event);
				}
			} else if (stackId !== undefined) {
				if (mod) {
					this.openDetail(stackId);
				} else {
					this.toggleStackPanel(stackId);
				}
			} else if (target.dataset.action) {
				target.click();
			}
			return;
		}

		if ((event.key === "Delete" || event.key === "Backspace") && isFile) {
			event.preventDefault();
			const selected = this.visibleSelected;
			const file = this.getFile(target.dataset.path);
			void this.deleteFiles(selected.length > 0 ? selected : file ? [file] : []);
		}
	}
}

import { MarkdownView, Notice, Plugin, TFile, WorkspaceLeaf } from "obsidian";
import { PreviewModal } from "./ui/preview-modal";
import { openDuplicatesModal, openStatisticsModal } from "./ui/image-bed/file-actions";
import { ImageBedView } from "./ui/image-bed/view";
import { DEFAULT_SETTINGS, PicButlerSettings, PicButlerSettingTab } from "./settings";
import { normalizeBrowserPrefs } from "./ui/image-bed/prefs";
import { PICBUTLER_ICON_ID, registerPicButlerIcons } from "./utils/icons";
import { Logger } from "./utils/logger";
import { FileOrganizer } from "./utils/organizer";
import {
	getManagedImageBedPaths,
	ImageRouteRule,
	isManagedImageBedPath,
	parseRouteRules,
	resolveRouteDecision,
} from "./utils/routing";
import {
	compileSubImageBedRouteRules,
	SubImageBedCollectionRule,
	SubImageBedMatcherType,
	SubImageBedMediaScopeType,
	SubImageBedSettings,
} from "./utils/sub-imagebeds";
import { validateImageBedPath, validateNamingRule } from "./utils/validation";

export const VIEW_TYPE_IMAGE_BED = "picbutler-image-bed-view";

const PASTE_CAPTURE_WINDOW_MS = 3000;

export default class PicButlerPlugin extends Plugin {
	settings!: PicButlerSettings;
	organizer!: FileOrganizer;
	allowedExtensionsSet = new Set<string>();
	routeRules: ImageRouteRule[] = [];
	managedImageBedPaths: string[] = [];
	ribbonIconEl: HTMLElement | null = null;
	private guiRegistered = false;
	private isActive = false;
	private pendingPasteFiles: TFile[] = [];
	private pasteDebounceTimer: ReturnType<typeof setTimeout> | null = null;
	private lastPasteTimestamp = 0;
	private lastInteractionNotePath: string | null = null;

	private static isSettingsData(value: unknown): value is Partial<PicButlerSettings> {
		return typeof value === "object" && value !== null;
	}

	async onload(): Promise<void> {
		registerPicButlerIcons();
		await this.loadSettings();
		this.updateExtensionsSet();
		this.organizer = new FileOrganizer(this.app, this);
		this.isActive = true;

		this.addSettingTab(new PicButlerSettingTab(this.app, this));

		if (this.settings.enableGui) {
			this.initGui();
		}

		this.addCommand({
			id: "open-image-bed",
			name: "Open image bed",
			checkCallback: (checking) => {
				if (!this.settings.enableGui) {
					return false;
				}
				if (!checking) {
					void this.activateView();
				}
				return true;
			},
		});

		this.addCommand({
			id: "open-image-bed-sidebar",
			name: "Open image bed in sidebar",
			checkCallback: (checking) => {
				if (!this.settings.enableGui) {
					return false;
				}
				if (!checking) {
					void this.activateView("sidebar");
				}
				return true;
			},
		});

		this.refreshRibbonIcon();

		this.addCommand({
			id: "organize-active-file",
			name: "Organize active file",
			checkCallback: (checking) => {
				const activeFile = this.app.workspace.getActiveFile();
				if (!activeFile || !this.organizer.isAllowed(activeFile)) {
					return false;
				}
				if (!checking) {
					const activeView = this.app.workspace.getActiveViewOfType(MarkdownView);
					void this.organizer.organizeFile(activeFile, undefined, activeView?.editor);
				}
				return true;
			},
		});

		this.addCommand({
			id: "organize-all-attachments-in-note",
			name: "Organize all attachments in current note",
			callback: async () => {
				const activeView = this.app.workspace.getActiveViewOfType(MarkdownView);
					if (!activeView) {
						new Notice("No active note found.");
					return;
				}

				const activeFile = activeView.file;
				if (!activeFile) {
					return;
				}

				const editor = activeView.editor;
				const content = editor.getValue();
				const filesToProcess = this.organizer.getAttachmentsInNote(activeFile, content);

				if (filesToProcess.size === 0) {
					new Notice("No attachments found in this note.");
					return;
				}

				await this.organizer.organizeFiles(Array.from(filesToProcess), activeFile, editor);
			},
		});

		this.addCommand({
			id: "clear-unused-files",
			name: "Clear unused files in image bed",
			callback: async () => {
				const result = await this.organizer.clearUnusedFiles(true);
				if (!result || result.filesToDelete.length === 0) {
					return;
				}

				new PreviewModal(
					this.app,
					"Clear unused files",
					result.filesToDelete.map((file) => ({ label: file.path, file })),
					async (selectedFiles) => {
						await this.organizer.trashFilesAndCleanup(selectedFiles);
					},
					{ selectable: true, confirmText: "Delete", isDanger: true }
				).open();
			},
		});

		this.addCommand({
			id: "reorganize-all-files",
			name: "Reorganize all files in image bed",
			callback: async () => {
				const result = await this.organizer.reorganizeAllFiles(true);
				if (!result || result.filesToMove.length === 0) {
					return;
				}

				const planByPath = new Map(result.filesToMove.map((item) => [item.file.path, item]));
				new PreviewModal(
					this.app,
					"Reorganize files",
					result.filesToMove.map((item) => ({
						label: `${item.oldPath} → ${item.newPath}`,
						file: item.file,
					})),
					async (selectedFiles) => {
						const selectedItems = selectedFiles
							.map((file) => planByPath.get(file.path))
							.filter((item): item is NonNullable<typeof item> => item !== undefined);
						await this.organizer.applyReorganization(selectedItems);
					},
					{ selectable: true, confirmText: "Reorganize" }
				).open();
			},
		});

		this.addCommand({
			id: "show-statistics",
			name: "Show image bed statistics",
			callback: async () => {
				await openStatisticsModal(this, undefined, () => this.refreshImageBedViews());
			},
		});

		this.addCommand({
			id: "find-duplicates",
			name: "Find duplicate files in image bed",
			callback: async () => {
				await openDuplicatesModal(this, undefined, () => this.refreshImageBedViews());
			},
		});

		this.registerEvent(
			this.app.workspace.on("file-menu", (menu, file) => {
				if (!(file instanceof TFile) || !this.organizer.isAllowed(file)) {
					return;
				}

					menu.addItem((item) => {
						item.setTitle("Organize file")
						.setIcon("folder-input")
						.onClick(() => {
							const activeView = this.app.workspace.getActiveViewOfType(MarkdownView);
							void this.organizer.organizeFile(file, activeView?.file, activeView?.editor);
						});
				});
			})
		);

		this.registerEvent(
			this.app.workspace.on("files-menu", (menu, files) => {
				const mediaFiles = files.filter(
					(file): file is TFile => file instanceof TFile && this.organizer.isAllowed(file)
				);

				if (mediaFiles.length === 0) {
					return;
				}

					menu.addItem((item) => {
						item.setTitle(`Organize ${mediaFiles.length} files with PicButler`)
						.setIcon("folder-input")
						.onClick(() => {
							void this.organizeFilesFromMenu(mediaFiles);
						});
				});
			})
		);

		this.registerEvent(
			this.app.vault.on("create", (file) => {
				if (!this.settings.autoProcessPasted) {
					return;
				}
				if (!this.isWithinPasteWindow()) {
					return;
				}
				if (!(file instanceof TFile) || !this.organizer.isAllowed(file)) {
					return;
				}
				if (isManagedImageBedPath(file.path, this.managedImageBedPaths)) {
					return;
				}

				this.pendingPasteFiles.push(file);

				if (this.pasteDebounceTimer) {
					clearTimeout(this.pasteDebounceTimer);
				}

				this.pasteDebounceTimer = setTimeout(() => {
					this.pasteDebounceTimer = null;
					void this.processPendingPastes();
				}, 600);
			})
		);

		this.registerDocumentCapture(document);
		this.registerEvent(
			this.app.workspace.on("window-open", (_workspaceWindow, win) => {
				this.registerDocumentCapture(win.document);
			})
		);
	}

	private registerDocumentCapture(doc: Document): void {
		const recordInteraction = (): void => {
			this.lastPasteTimestamp = Date.now();
			const activeView = this.app.workspace.getActiveViewOfType(MarkdownView);
			this.lastInteractionNotePath = activeView?.file?.path ?? null;
		};
		this.registerDomEvent(doc, "paste", recordInteraction);
		this.registerDomEvent(doc, "drop", recordInteraction);
	}

	onunload(): void {
		this.isActive = false;
		if (this.pasteDebounceTimer) {
			clearTimeout(this.pasteDebounceTimer);
			this.pasteDebounceTimer = null;
		}
		this.pendingPasteFiles = [];
		this.lastPasteTimestamp = 0;
	}

	async loadSettings(): Promise<void> {
		const loadedData: unknown = await this.loadData();
			const settingsData: Partial<PicButlerSettings> = PicButlerPlugin.isSettingsData(loadedData) ? loadedData : {};
		this.settings = Object.assign({}, DEFAULT_SETTINGS, settingsData);
		this.settings.imageBedPath = validateImageBedPath(this.settings.imageBedPath);
		this.settings.namingRule = validateNamingRule(this.settings.namingRule);
		this.settings.subImageBeds = this.normalizeSubImageBeds(this.settings.subImageBeds);
		this.settings.selectedImageBedId = this.validateSelectedImageBedId(this.settings.selectedImageBedId);
		this.settings.browserPrefs = normalizeBrowserPrefs(this.settings.browserPrefs);
		// Legacy keys no longer used.
		Reflect.deleteProperty(this.settings, "stackInteractionMode");
		Reflect.deleteProperty(this.settings, "useSystemTrash");
		this.updateRoutingState();
		Logger.setLogLevel(this.settings.logLevel);
	}

	async saveSettings(refreshViews = true): Promise<void> {
		this.settings.selectedImageBedId = this.validateSelectedImageBedId(this.settings.selectedImageBedId);
		this.updateExtensionsSet();
		this.updateRoutingState();
		await this.saveData(this.settings);
		Logger.setLogLevel(this.settings.logLevel);

		if (this.settings.enableGui) {
			this.initGui();
		}
		this.refreshRibbonIcon();
		if (refreshViews) {
			this.refreshImageBedViews();
		}
	}

	refreshImageBedViews(): void {
		for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_IMAGE_BED)) {
			const view = leaf.view as { refreshFromSettings?: () => void };
			view.refreshFromSettings?.();
		}
	}

	initGui(): void {
		if (this.guiRegistered) {
			return;
		}
		this.registerView(VIEW_TYPE_IMAGE_BED, (leaf) => new ImageBedView(leaf, this));
		this.guiRegistered = true;
	}

	refreshRibbonIcon(): void {
		if (this.settings.enableGui) {
			if (!this.ribbonIconEl) {
				this.ribbonIconEl = this.addRibbonIcon(PICBUTLER_ICON_ID, "Open image bed", () => {
					void this.activateView();
				});
			}
			return;
		}

		if (this.ribbonIconEl) {
			this.ribbonIconEl.remove();
			this.ribbonIconEl = null;
		}
	}

	async activateView(placement?: "tab" | "sidebar"): Promise<void> {
		if (!this.settings.enableGui) {
			return;
		}

		this.initGui();
		const { workspace } = this.app;
		let leaf: WorkspaceLeaf | null = null;
		const leaves = workspace.getLeavesOfType(VIEW_TYPE_IMAGE_BED);

		if (leaves.length > 0) {
			const existingLeaf = leaves[0];
			if (existingLeaf) {
				const isInRoot = existingLeaf.getRoot() === workspace.rootSplit;
				if (placement === "sidebar" && isInRoot) {
					existingLeaf.detach();
				} else if (placement === "tab" && !isInRoot) {
					existingLeaf.detach();
				} else {
					leaf = existingLeaf;
				}
			}
		}

		if (!leaf) {
			leaf = placement === "sidebar" ? workspace.getRightLeaf(false) : workspace.getLeaf(true);
			if (!leaf) {
				leaf = workspace.getLeaf(true);
			}
			await leaf.setViewState({ type: VIEW_TYPE_IMAGE_BED, active: true });
		}

		void workspace.revealLeaf(leaf);
	}

	updateExtensionsSet(): void {
		this.allowedExtensionsSet = new Set(this.settings.allowedExtensions.map((ext) => ext.toLowerCase()));
	}

	resolveRouteForFile(file: TFile, activeNote?: TFile | null) {
		return resolveRouteDecision(
			{
				file,
				activeNotePath: activeNote?.path,
			},
			{
				imageBedPath: this.settings.imageBedPath,
				excludePatterns: this.settings.excludePatterns,
				allowedExtensions: this.settings.allowedExtensions,
			},
			this.routeRules,
			this.managedImageBedPaths
		);
	}

	private async processPendingPastes(): Promise<void> {
		if (!this.isActive) {
			return;
		}

		const files = this.pendingPasteFiles.splice(0);
		if (files.length === 0) {
			return;
		}

		let targetView = this.app.workspace.getActiveViewOfType(MarkdownView);
		if ((!targetView || !targetView.file) && this.lastInteractionNotePath) {
			for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
				if (leaf.view instanceof MarkdownView && leaf.view.file?.path === this.lastInteractionNotePath) {
					targetView = leaf.view;
					break;
				}
			}
		}
		if (!targetView || !targetView.file) {
			return;
		}

		const editor = targetView.editor;
		const content = editor.getValue();
		const links = this.organizer.getAttachmentsInNote(targetView.file, content);
		const linkedFiles = files.filter((file) => {
			const existingFile = this.app.vault.getAbstractFileByPath(file.path);
			return existingFile instanceof TFile && Array.from(links).some((link) => link.path === file.path);
		});

		if (linkedFiles.length === 0) {
			return;
		}

		if (linkedFiles.length === 1) {
			const file = linkedFiles[0];
			if (file) {
				await this.organizer.organizeFile(file, targetView.file, editor);
			}
			return;
		}

		await this.organizer.organizeFiles(linkedFiles, targetView.file, editor);
	}

	private isWithinPasteWindow(): boolean {
		return Date.now() - this.lastPasteTimestamp <= PASTE_CAPTURE_WINDOW_MS;
	}

	private async organizeFilesFromMenu(mediaFiles: TFile[]): Promise<void> {
		const activeView = this.app.workspace.getActiveViewOfType(MarkdownView);
		if (activeView?.file) {
			await this.organizer.organizeFiles(mediaFiles, activeView.file, activeView.editor);
			return;
		}

		for (const file of mediaFiles) {
			await this.organizer.organizeFile(file);
		}
	}

	private updateRoutingState(): void {
		const compiledSubImageBedRules = compileSubImageBedRouteRules(this.settings.subImageBeds);
		const parsedRules = parseRouteRules(this.settings.routeRulesText);
		this.routeRules = [...compiledSubImageBedRules, ...parsedRules.rules];
		this.managedImageBedPaths = getManagedImageBedPaths(this.settings, this.routeRules);

		for (const error of parsedRules.errors) {
			Logger.warn(`Invalid routing rule: ${error}`);
		}
	}

	private normalizeSubImageBeds(value: unknown): SubImageBedSettings[] {
		if (!Array.isArray(value)) {
			return [];
		}

		return value
			.filter((item): item is Record<string, unknown> => typeof item === "object" && item !== null)
			.map((item, index) => ({
				id: typeof item.id === "string" && item.id.trim().length > 0 ? item.id : `sub-imagebed-${index + 1}`,
				name: typeof item.name === "string" && item.name.trim().length > 0 ? item.name.trim() : `Sub-imagebed ${index + 1}`,
				path: validateImageBedPath(typeof item.path === "string" ? item.path : ""),
				enabled: typeof item.enabled === "boolean" ? item.enabled : true,
				collapsed: typeof item.collapsed === "boolean" ? item.collapsed : false,
				collectionRules: this.normalizeSubImageBedCollectionRules(item.collectionRules),
				protectedPatterns: this.normalizePatternList(item.protectedPatterns),
			}));
	}

	private normalizeSubImageBedCollectionRules(value: unknown): SubImageBedCollectionRule[] {
		if (!Array.isArray(value)) {
			return [];
		}

		return value
			.filter((item): item is Record<string, unknown> => typeof item === "object" && item !== null)
			.map((item) => ({
				type: this.normalizeSubImageBedMatcherType(item.type),
				pattern: typeof item.pattern === "string" ? item.pattern.trim() : "",
				mediaScope: this.normalizeSubImageBedMediaScope(item.mediaScope),
				extensions: this.normalizePatternList(item.extensions).map((item) => item.replace(/^\./, "").toLowerCase()),
			}))
			.filter((rule) => rule.pattern.length > 0);
	}

	private normalizeSubImageBedMatcherType(value: unknown): SubImageBedMatcherType {
		return value === "path" || value === "name" || value === "note" ? value : "note";
	}

	private normalizeSubImageBedMediaScope(value: unknown): SubImageBedMediaScopeType {
		return value === "all-supported" || value === "custom" || value === "images" ? value : "images";
	}

	private normalizePatternList(value: unknown): string[] {
		if (!Array.isArray(value)) {
			return [];
		}

		return value
			.filter((item): item is string => typeof item === "string")
			.map((item) => item.trim())
			.filter((item) => item.length > 0);
	}

	private validateSelectedImageBedId(id: unknown): string | null {
		if (typeof id !== "string") {
			return null;
		}
		const subImageBed = this.settings.subImageBeds.find((item) => item.id === id);
		if (!subImageBed || !subImageBed.enabled) {
			return null;
		}
		return id;
	}
}

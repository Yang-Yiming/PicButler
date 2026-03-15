import { Plugin, TFile, Notice, MarkdownView, WorkspaceLeaf } from 'obsidian';
import { DEFAULT_SETTINGS, PicButlerSettings, PicButlerSettingTab } from "./settings";
import { FileOrganizer } from "./utils/organizer";
import { validateImageBedPath, validateNamingRule } from "./utils/validation";
import { Logger } from "./utils/logger";
import { PreviewModal } from "./ui/preview-modal";

export const VIEW_TYPE_IMAGE_BED = "picbutler-image-bed-view";

export default class PicButlerPlugin extends Plugin {
	settings: PicButlerSettings;
	organizer: FileOrganizer;
	allowedExtensionsSet: Set<string>;
	ribbonIconEl: HTMLElement | null = null;
	private guiRegistered = false;
	private isActive = false;
	private pendingPasteFiles: TFile[] = [];
	private pasteDebounceTimer: ReturnType<typeof setTimeout> | null = null;

	async onload() {
		await this.loadSettings();
		this.updateExtensionsSet();
		this.organizer = new FileOrganizer(this.app, this);
		this.isActive = true;

		// This adds a settings tab so the user can configure various aspects of the plugin
		this.addSettingTab(new PicButlerSettingTab(this.app, this));

		if (this.settings.enableGui) {
			await this.initGui();
		}

		this.addCommand({
			id: 'open-image-bed',
			name: 'Open image bed',
			checkCallback: (checking: boolean) => {
				if (this.settings.enableGui) {
					if (!checking) {
						this.activateView();
					}
					return true;
				}
				return false;
			}
		});

		this.refreshRibbonIcon();

		this.addCommand({
			id: 'organize-active-file',
			name: 'Organize active file',
			checkCallback: (checking: boolean) => {
				const activeFile = this.app.workspace.getActiveFile();
				if (activeFile && this.organizer.isAllowed(activeFile)) {
					if (!checking) {
						const activeView = this.app.workspace.getActiveViewOfType(MarkdownView);
						this.organizer.organizeFile(activeFile, undefined, activeView?.editor);
					}
					return true;
				}
				return false;
			}
		});

		this.addCommand({
			id: 'organize-all-attachments-in-note',
			name: 'Organize all attachments in current note',
			callback: async () => {
				const activeView = this.app.workspace.getActiveViewOfType(MarkdownView);
				if (!activeView) {
					new Notice("No active markdown note found.");
					return;
				}

				const activeFile = activeView.file;
				if (!activeFile) return;

				const editor = activeView.editor;
				const content = editor.getValue();
				const filesToProcess = this.organizer.getAttachmentsInNote(activeFile, content);

				if (filesToProcess.size === 0) {
					new Notice("No attachments found in this note.");
					return;
				}

				await this.organizer.organizeFiles(Array.from(filesToProcess), activeFile, editor);
			}
		});

		this.addCommand({
			id: 'clear-unused-files',
			name: 'Clear unused files in image bed',
			callback: async () => {
				const result = await this.organizer.clearUnusedFiles(true);
				if (!result || result.filesToDelete.length === 0) return;

				new PreviewModal(
					this.app,
					"Clear Unused Files",
					result.filesToDelete.map(f => ({ label: f.path, file: f })),
					async () => {
						await this.organizer.clearUnusedFiles();
					}
				).open();
			}
		});

		this.addCommand({
			id: 'preview-clear-unused-files',
			name: 'Preview clearing unused files (dry-run)',
			callback: async () => {
				const result = await this.organizer.clearUnusedFiles(true);
				if (!result || result.filesToDelete.length === 0) return;

				new PreviewModal(
					this.app,
					"Preview: Unused Files",
					result.filesToDelete.map(f => ({ label: f.path, file: f })),
					async () => {
						await this.organizer.clearUnusedFiles();
					}
				).open();
			}
		});

		this.addCommand({
			id: 'reorganize-all-files',
			name: 'Reorganize all files in image bed',
			callback: async () => {
				const result = await this.organizer.reorganizeAllFiles(true);
				if (!result || result.filesToMove.length === 0) return;

				new PreviewModal(
					this.app,
					"Reorganize Files",
					result.filesToMove.map(item => ({
						label: `${item.oldPath} → ${item.newPath}`,
						file: item.file
					})),
					async () => {
						await this.organizer.reorganizeAllFiles();
					}
				).open();
			}
		});

		this.addCommand({
			id: 'preview-reorganize-all-files',
			name: 'Preview reorganizing all files (dry-run)',
			callback: async () => {
				const result = await this.organizer.reorganizeAllFiles(true);
				if (!result || result.filesToMove.length === 0) return;

				new PreviewModal(
					this.app,
					"Preview: Reorganization",
					result.filesToMove.map(item => ({
						label: `${item.oldPath} → ${item.newPath}`,
						file: item.file
					})),
					async () => {
						await this.organizer.reorganizeAllFiles();
					}
				).open();
			}
		});

		this.addCommand({
			id: 'show-statistics',
			name: 'Show image bed statistics',
			callback: async () => {
				await this.organizer.showStatistics();
			}
		});

		this.addCommand({
			id: 'find-duplicates',
			name: 'Find duplicate files in image bed',
			callback: async () => {
				await this.organizer.findDuplicates();
			}
		});

		this.registerEvent(
			this.app.workspace.on("file-menu", (menu, file) => {
				if (file instanceof TFile && this.organizer.isAllowed(file)) {
					menu.addItem((item) => {
						item.setTitle("PicButler: Organize")
							.setIcon("image-plus")
							.onClick(async () => {
								const activeView = this.app.workspace.getActiveViewOfType(MarkdownView);
								await this.organizer.organizeFile(file, activeView?.file, activeView?.editor);
							});
					});
				}
			})
		);

		this.registerEvent(
			this.app.workspace.on("files-menu", (menu, files) => {
				const mediaFiles = files.filter(f => f instanceof TFile && this.organizer.isAllowed(f)) as TFile[];
				if (mediaFiles.length > 0) {
					menu.addItem((item) => {
						item.setTitle(`PicButler: Organize ${mediaFiles.length} files`)
							.setIcon("image-plus")
							.onClick(async () => {
								const activeView = this.app.workspace.getActiveViewOfType(MarkdownView);
								if (activeView && activeView.file) {
									await this.organizer.organizeFiles(mediaFiles, activeView.file, activeView.editor);
								} else {
									for (const file of mediaFiles) {
										await this.organizer.organizeFile(file);
									}
								}
							});
					});
				}
			})
		);

		this.registerEvent(
			this.app.vault.on("create", async (file) => {
				if (!this.settings.autoProcessPasted) return;
				if (file instanceof TFile && this.organizer.isAllowed(file)) {
					// Skip if already in image bed
					if (file.path.startsWith(this.settings.imageBedPath)) return;

					// Queue file for batch processing
					this.pendingPasteFiles.push(file);

					// Reset debounce timer — waits for rapid pastes to finish
					if (this.pasteDebounceTimer) {
						clearTimeout(this.pasteDebounceTimer);
					}

					this.pasteDebounceTimer = setTimeout(() => {
						this.pasteDebounceTimer = null;
						this.processPendingPastes();
					}, 600);
				}
			})
		);
	}

	private async processPendingPastes(): Promise<void> {
		if (!this.isActive) return;

		const files = this.pendingPasteFiles.splice(0);
		if (files.length === 0) return;

		const activeView = this.app.workspace.getActiveViewOfType(MarkdownView);
		if (!activeView || !activeView.file) return;

		const editor = activeView.editor;
		const content = editor.getValue();

		// Filter to files actually referenced in the editor
		const links = this.organizer.getAttachmentsInNote(activeView.file, content);
		const linkedFiles = files.filter(f =>
			this.app.vault.getAbstractFileByPath(f.path) &&
			Array.from(links).some(l => l.path === f.path)
		);

		if (linkedFiles.length === 0) return;

		if (linkedFiles.length === 1) {
			const file = linkedFiles[0];
			if (file) {
				await this.organizer.organizeFile(file, activeView.file, editor);
			}
		} else {
			await this.organizer.organizeFiles(linkedFiles, activeView.file, editor);
		}
	}

	onunload() {
		this.isActive = false;
		if (this.pasteDebounceTimer) {
			clearTimeout(this.pasteDebounceTimer);
			this.pasteDebounceTimer = null;
		}
		this.pendingPasteFiles = [];
	}

	async loadSettings() {
		const loadedData = await this.loadData();
		this.settings = Object.assign({}, DEFAULT_SETTINGS, loadedData);

		// Validate settings to prevent path traversal attacks
		this.settings.imageBedPath = validateImageBedPath(this.settings.imageBedPath);
		this.settings.namingRule = validateNamingRule(this.settings.namingRule);

		// Initialize logger with settings
		Logger.setLogLevel(this.settings.logLevel);
	}

	async saveSettings() {
		this.updateExtensionsSet();
		await this.saveData(this.settings);

		// Update logger when settings change
		Logger.setLogLevel(this.settings.logLevel);

		if (this.settings.enableGui) {
			await this.initGui();
		}
		this.refreshRibbonIcon();
	}

	async initGui() {
		if (this.guiRegistered) return;
		const { ImageBedView } = await import("./ui/image-bed-view");
		this.registerView(
			VIEW_TYPE_IMAGE_BED,
			(leaf) => new ImageBedView(leaf, this)
		);
		this.guiRegistered = true;
	}

	refreshRibbonIcon() {
		if (this.settings.enableGui) {
			if (!this.ribbonIconEl) {
				this.ribbonIconEl = this.addRibbonIcon("image-plus", "PicButler Image Bed", () => {
					this.activateView();
				});
			}
		} else {
			if (this.ribbonIconEl) {
				this.ribbonIconEl.remove();
				this.ribbonIconEl = null;
			}
		}
	}

	async activateView() {
		if (this.settings.enableGui) {
			await this.initGui();
		} else {
			return;
		}

		const { workspace } = this.app;

		let leaf: WorkspaceLeaf | null = null;
		const leaves = workspace.getLeavesOfType(VIEW_TYPE_IMAGE_BED);

		if (leaves.length > 0) {
			const existingLeaf = leaves[0];
			if (existingLeaf) {
				// If it's in the sidebar, detach it so we can open it in the main area
				if (existingLeaf.getRoot() !== workspace.rootSplit) {
					existingLeaf.detach();
				} else {
					leaf = existingLeaf;
				}
			}
		}

		if (!leaf) {
			leaf = workspace.getLeaf(true);
			await leaf.setViewState({ type: VIEW_TYPE_IMAGE_BED, active: true });
		}

		if (leaf) {
			workspace.revealLeaf(leaf);
		}
	}

	updateExtensionsSet() {
		this.allowedExtensionsSet = new Set(this.settings.allowedExtensions.map(ext => ext.toLowerCase()));
	}
}

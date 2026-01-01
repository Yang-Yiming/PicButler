import { Plugin, TFile, Notice, MarkdownView } from 'obsidian';
import { DEFAULT_SETTINGS, PicButlerSettings, PicButlerSettingTab } from "./settings";
import { FileOrganizer } from "./utils/organizer";

export default class PicButlerPlugin extends Plugin {
	settings: PicButlerSettings;
	organizer: FileOrganizer;

	async onload() {
		await this.loadSettings();
		this.organizer = new FileOrganizer(this.app, this);

		// This adds a settings tab so the user can configure various aspects of the plugin
		this.addSettingTab(new PicButlerSettingTab(this.app, this));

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
				const resolvedLinks = this.app.metadataCache.resolvedLinks;
				const attachments = resolvedLinks[activeFile.path] || {};
				
				const filesToProcess = new Set<TFile>();

				// 1. Add files from resolved links
				for (const path in attachments) {
					const file = this.app.vault.getAbstractFileByPath(path);
					if (file instanceof TFile && this.organizer.isAllowed(file)) {
						filesToProcess.add(file);
					}
				}

				// 2. Add files from <img> tags and other links that might not be in resolvedLinks
				const links = this.organizer.getAllLinksInText(content);
				for (const linkPath of links) {
					const file = this.app.metadataCache.getFirstLinkpathDest(linkPath, activeFile.path);
					if (file instanceof TFile && this.organizer.isAllowed(file)) {
						filesToProcess.add(file);
					}
				}

				if (filesToProcess.size === 0) {
					new Notice("No attachments found in this note.");
					return;
				}

				let count = 0;
				const processedFiles: { oldName: string, file: TFile }[] = [];

				for (const file of filesToProcess) {
					// Check again if it's already in the target folder to avoid unnecessary processing
					if (file.path.startsWith(this.settings.imageBedPath)) continue;
					
					const result = await this.organizer.organizeFile(file, activeFile, editor, true);
					if (result) {
						processedFiles.push(result);
						count++;
					}
				}

				if (processedFiles.length > 0) {
					let content = editor.getValue();
					const selections = editor.listSelections();
					const scrollInfo = editor.getScrollInfo();

					for (const item of processedFiles) {
						content = this.organizer.getUpdatedContent(content, item.oldName, item.file, activeFile);
					}

					editor.setValue(content);
					editor.setSelections(selections);
					editor.scrollTo(scrollInfo.left, scrollInfo.top);
				}

				new Notice(`PicButler: Organized ${count} attachments.`);
			}
		});

		this.addCommand({
			id: 'clear-unused-files',
			name: 'Clear unused files in image bed',
			callback: async () => {
				await this.organizer.clearUnusedFiles();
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
								const activeFile = activeView?.file;
								const editor = activeView?.editor;
								
								const processedFiles: { oldName: string, file: TFile }[] = [];

								for (const file of mediaFiles) {
									const result = await this.organizer.organizeFile(file, activeFile, editor, true);
									if (result) {
										processedFiles.push(result);
									}
								}

								if (editor && activeFile && processedFiles.length > 0) {
									let content = editor.getValue();
									const selections = editor.listSelections();
									const scrollInfo = editor.getScrollInfo();

									for (const item of processedFiles) {
										content = this.organizer.getUpdatedContent(content, item.oldName, item.file, activeFile);
									}

									editor.setValue(content);
									editor.setSelections(selections);
									editor.scrollTo(scrollInfo.left, scrollInfo.top);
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

					// Wait a bit to ensure the file is fully written and links are being created
					// Also helps to avoid race conditions if multiple events fire
					setTimeout(async () => {
						const activeView = this.app.workspace.getActiveViewOfType(MarkdownView);
						if (!activeView) return;

						const activeFile = activeView.file;
						if (!activeFile) return;

						const editor = activeView.editor;
						const content = editor.getValue();

						// Check if the file is referenced in the editor
						// We check for the filename, basename and their encoded versions
						const fileName = file.name;
						const fileBaseName = file.basename;
						const encodedFileName = encodeURIComponent(fileName).replace(/\(/g, "%28").replace(/\)/g, "%29");
						const encodedBaseName = encodeURIComponent(fileBaseName).replace(/\(/g, "%28").replace(/\)/g, "%29");

						if (content.includes(fileName) || content.includes(encodedFileName) || 
							content.includes(fileBaseName) || content.includes(encodedBaseName)) {
							await this.organizer.organizeFile(file, activeFile, editor);
						}
					}, 600);
				}
			})
		);
	}

	onunload() {
	}

	async loadSettings() {
		this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
	}

	async saveSettings() {
		await this.saveData(this.settings);
	}
}

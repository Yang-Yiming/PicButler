import { ItemView, WorkspaceLeaf, TFile, TFolder, Notice, Menu, normalizePath } from "obsidian";
import PicButlerPlugin, { VIEW_TYPE_IMAGE_BED } from "../main";

export class ImageBedView extends ItemView {
    plugin: PicButlerPlugin;
    private searchQuery: string = "";

    constructor(leaf: WorkspaceLeaf, plugin: PicButlerPlugin) {
        super(leaf);
        this.plugin = plugin;
    }

    getViewType() {
        return VIEW_TYPE_IMAGE_BED;
    }

    getDisplayText() {
        return "PicButler Image Bed";
    }

    getIcon() {
        return "image-plus";
    }

    async onOpen() {
        this.render();
        
        // Register event to refresh when files change in the image bed
        this.registerEvent(this.app.vault.on("create", (file) => this.handleFileChange(file)));
        this.registerEvent(this.app.vault.on("delete", (file) => this.handleFileChange(file)));
        this.registerEvent(this.app.vault.on("rename", (file) => this.handleFileChange(file)));
    }

    private handleFileChange(file: any) {
        const imageBedPath = normalizePath(this.plugin.settings.imageBedPath);
        if (file.path && file.path.startsWith(imageBedPath)) {
            const grid = this.containerEl.querySelector(".picbutler-image-grid") as HTMLElement;
            if (grid) {
                this.updateGrid(grid);
            } else {
                this.render();
            }
        }
    }

    async render() {
        const container = this.containerEl.children[1] as HTMLElement;
        if (!container) return;
        
        container.empty();
        container.addClass("picbutler-image-bed-container");

        const header = container.createEl("div", { cls: "picbutler-header" });
        
        const grid = container.createEl("div", { cls: "picbutler-image-grid" });

        const searchInput = header.createEl("input", {
            type: "text",
            placeholder: "Search images by name or path...",
            cls: "picbutler-search-input"
        });
        searchInput.value = this.searchQuery;
        searchInput.addEventListener("input", () => {
            this.searchQuery = searchInput.value;
            this.updateGrid(grid);
        });
        
        const actions = header.createEl("div", { cls: "picbutler-actions" });
        const cleanupBtn = actions.createEl("button", { 
            cls: "picbutler-cleanup-button",
        });
        cleanupBtn.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-trash-2"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/><line x1="10" x2="10" y1="11" y2="17"/><line x1="14" x2="14" y1="11" y2="17"/></svg><span>Clear Unused</span>`;
        
        cleanupBtn.addEventListener("click", async () => {
            await this.plugin.organizer.clearUnusedFiles();
            this.updateGrid(grid);
        });

        this.updateGrid(grid);
    }

    private updateGrid(grid: HTMLElement) {
        grid.empty();

        const imageBedPath = normalizePath(this.plugin.settings.imageBedPath);
        const folder = this.app.vault.getAbstractFileByPath(imageBedPath);

        if (!folder || !(folder instanceof TFolder)) {
            grid.createEl("div", { text: "Image bed folder not found.", cls: "picbutler-empty-state" });
            return;
        }

        let files: TFile[] = [];
        this.collectFiles(folder, files);

        if (this.searchQuery) {
            const query = this.searchQuery.toLowerCase();
            files = files.filter(f => 
                f.name.toLowerCase().includes(query) || 
                f.path.toLowerCase().includes(query)
            );
        }

        if (files.length === 0) {
            grid.createEl("div", { 
                text: this.searchQuery ? "No matching images found." : "No images found.", 
                cls: "picbutler-empty-state" 
            });
            return;
        }

        // Sort files by mtime descending (newest first)
        files.sort((a, b) => b.stat.mtime - a.stat.mtime);

        for (const file of files) {
            const item = grid.createEl("div", { cls: "picbutler-image-item" });
            
            const imgWrapper = item.createEl("div", { cls: "picbutler-image-wrapper" });
            const img = imgWrapper.createEl("img");
            img.src = this.app.vault.getResourcePath(file);
            img.loading = "lazy";

            // Click to copy link or open menu
            item.addEventListener("click", (e) => {
                const menu = new Menu();
                menu.addItem((item) => {
                    item.setTitle("Copy Markdown Link")
                        .setIcon("link")
                        .onClick(() => {
                            const link = this.app.fileManager.generateMarkdownLink(file, "");
                            navigator.clipboard.writeText(link);
                            new Notice("Link copied to clipboard");
                        });
                });
                menu.addItem((item) => {
                    item.setTitle("Delete")
                        .setIcon("trash")
                        .setWarning(true)
                        .onClick(async () => {
                            await this.app.vault.trash(file, this.plugin.settings.useSystemTrash);
                            new Notice(`Deleted ${file.name}`);
                        });
                });
                menu.showAtMouseEvent(e);
            });

            // Trash icon on hover
            const deleteBtn = item.createEl("div", { cls: "picbutler-delete-icon" });
            deleteBtn.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-trash-2"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/><line x1="10" x2="10" y1="11" y2="17"/><line x1="14" x2="14" y1="11" y2="17"/></svg>`;
            deleteBtn.addEventListener("click", async (e) => {
                e.stopPropagation();
                await this.app.vault.trash(file, this.plugin.settings.useSystemTrash);
                new Notice(`Deleted ${file.name}`);
            });

            const nameLabel = item.createEl("div", { cls: "picbutler-image-name", text: file.name });
            nameLabel.title = file.path;
        }
    }

    private collectFiles(folder: TFolder, files: TFile[]) {
        for (const child of folder.children) {
            if (child instanceof TFile) {
                if (this.plugin.organizer.isAllowed(child)) {
                    files.push(child);
                }
            } else if (child instanceof TFolder) {
                this.collectFiles(child, files);
            }
        }
    }
}

import { ItemView, WorkspaceLeaf, TFile, TFolder, Notice, Menu, normalizePath } from "obsidian";
import PicButlerPlugin, { VIEW_TYPE_IMAGE_BED } from "../main";
import { ConfirmationModal } from "./confirmation-modal";

const IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "gif", "svg", "webp", "bmp", "ico", "tiff", "avif"]);
const VIDEO_EXTENSIONS = new Set(["mp4", "webm", "ogg", "mov", "avi", "mkv"]);
const AUDIO_EXTENSIONS = new Set(["mp3", "wav", "ogg", "flac", "aac", "m4a"]);

function getFileTypeIcon(extension: string): string {
    const ext = extension.toLowerCase();
    if (VIDEO_EXTENSIONS.has(ext)) {
        return `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2" ry="2"/></svg>`;
    }
    if (AUDIO_EXTENSIONS.has(ext)) {
        return `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>`;
    }
    // Document (PDF, etc.)
    return `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>`;
}

function formatFileSize(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDate(timestamp: number): string {
    const d = new Date(timestamp);
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    return `${months[d.getMonth()]} ${d.getDate()}`;
}

interface ImageBedGroup {
    id: string;
    label: string;
    files: TFile[];
    latestMtime: number;
    totalSize: number;
}

export class ImageBedView extends ItemView {
    plugin: PicButlerPlugin;
    private searchQuery: string = "";
    private refreshTimer: ReturnType<typeof setTimeout> | null = null;
    private selectedFiles: Set<string> = new Set();
    private expandedGroupIds: Set<string> = new Set();
    private selectionMode = false;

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
            // Debounce: rapid vault changes produce one re-render
            if (this.refreshTimer) {
                clearTimeout(this.refreshTimer);
            }
            this.refreshTimer = setTimeout(() => {
                this.refreshTimer = null;
                const grid = this.containerEl.querySelector(".picbutler-image-grid") as HTMLElement;
                if (grid) {
                    this.updateGrid(grid);
                } else {
                    this.render();
                }
            }, 300);
        }
    }

    async render() {
        const container = this.containerEl.children[1] as HTMLElement;
        if (!container) return;

        container.empty();
        container.addClass("picbutler-image-bed-container");

        const header = container.createEl("div", { cls: "picbutler-header" });

        const grid = container.createEl("div", {
            cls: "picbutler-image-grid",
            attr: { role: "listbox", "aria-label": "Image bed files" }
        });

        const searchInput = header.createEl("input", {
            type: "text",
            placeholder: "Search images by name or path...",
            cls: "picbutler-search-input",
            attr: { "aria-label": "Search files" }
        });
        searchInput.value = this.searchQuery;
        searchInput.addEventListener("input", () => {
            this.searchQuery = searchInput.value;
            this.updateGrid(grid);
        });

        const actions = header.createEl("div", { cls: "picbutler-actions" });

        // Select mode toggle
        const selectBtn = actions.createEl("button", {
            cls: "picbutler-select-button",
            attr: { "aria-label": "Toggle selection mode" }
        });
        selectBtn.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 11 12 14 22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg><span>Select</span>`;
        selectBtn.addEventListener("click", () => {
            this.selectionMode = !this.selectionMode;
            this.selectedFiles.clear();
            selectBtn.toggleClass("is-active", this.selectionMode);
            this.updateGrid(grid);
            this.updateSelectionBar(container, grid);
        });

        const cleanupBtn = actions.createEl("button", {
            cls: "picbutler-cleanup-button",
            attr: { "aria-label": "Clear unused files" }
        });
        cleanupBtn.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-trash-2"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/><line x1="10" x2="10" y1="11" y2="17"/><line x1="14" x2="14" y1="11" y2="17"/></svg><span>Clear Unused</span>`;

        cleanupBtn.addEventListener("click", async () => {
            await this.plugin.organizer.clearUnusedFiles();
            this.updateGrid(grid);
        });

        this.updateGrid(grid);
    }

    private updateSelectionBar(container: HTMLElement, grid: HTMLElement) {
        let bar = container.querySelector(".picbutler-selection-bar") as HTMLElement;

        if (!this.selectionMode) {
            bar?.remove();
            return;
        }

        if (!bar) {
            bar = container.createEl("div", { cls: "picbutler-selection-bar" });
            bar.style.display = "flex";
            bar.style.alignItems = "center";
            bar.style.justifyContent = "space-between";
            bar.style.padding = "6px 10px";
            bar.style.backgroundColor = "var(--background-secondary)";
            bar.style.borderBottom = "1px solid var(--background-modifier-border)";
            // Insert after header
            const header = container.querySelector(".picbutler-header");
            if (header && header.nextSibling) {
                container.insertBefore(bar, header.nextSibling);
            } else {
                container.insertBefore(bar, grid);
            }
        }

        bar.empty();
        const count = this.selectedFiles.size;
        bar.createEl("span", { text: `${count} selected` });

        if (count > 0) {
            const deleteBtn = bar.createEl("button", {
                text: `Delete ${count} file(s)`,
                cls: "mod-warning",
                attr: { "aria-label": `Delete ${count} selected files` }
            });
            deleteBtn.style.marginLeft = "auto";
            deleteBtn.addEventListener("click", () => {
                new ConfirmationModal(
                    this.app,
                    `Are you sure you want to delete ${count} selected file(s)?`,
                    async () => {
                        for (const path of this.selectedFiles) {
                            const file = this.app.vault.getAbstractFileByPath(path);
                            if (file instanceof TFile) {
                                await this.app.vault.trash(file, this.plugin.settings.useSystemTrash);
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

        files.sort((a, b) => b.stat.mtime - a.stat.mtime);
        const groups = this.groupFiles(files, imageBedPath);
        const validGroupIds = new Set(groups.map((group) => group.id));
        this.expandedGroupIds.forEach((groupId) => {
            if (!validGroupIds.has(groupId)) {
                this.expandedGroupIds.delete(groupId);
            }
        });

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

    private renderGroupCard(grid: HTMLElement, group: ImageBedGroup, isExpanded: boolean) {
        if (group.files.length === 1) {
            const singleFile = group.files[0];
            if (!singleFile) {
                return;
            }
            this.renderFileCard(grid, singleFile, grid, group.label);
            return;
        }

        const card = grid.createEl("div", {
            cls: `picbutler-group-card${isExpanded ? " is-expanded" : ""}`,
            attr: {
                role: "option",
                tabindex: "0",
                "aria-label": `${group.label}, ${group.files.length} files, updated ${formatDate(group.latestMtime)}`
            }
        });

        const stack = card.createEl("div", { cls: "picbutler-group-stack" });
        const previewFiles = group.files.slice(0, 3).reverse();
        previewFiles.forEach((file, index) => {
            const layer = stack.createEl("div", {
                cls: `picbutler-group-stack-layer layer-${index + 1}`
            });
            this.renderPreviewContent(layer, file, group.label);
        });

        const badge = stack.createEl("div", {
            cls: `picbutler-group-badge${isExpanded ? " is-expanded" : ""}`,
        });
        if (isExpanded) {
            badge.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 15h12"/></svg>`;
            badge.title = "Collapse group";
        } else {
            badge.setText(String(group.files.length));
            badge.title = `${group.files.length} files`;
        }

        const nameLabel = card.createEl("div", { cls: "picbutler-image-name", text: group.label });
        nameLabel.title = group.label;

        const meta = card.createEl("div", {
            cls: "picbutler-image-meta",
            text: `${group.files.length} files · ${formatFileSize(group.totalSize)} · ${formatDate(group.latestMtime)}`
        });

        card.addEventListener("click", () => {
            if (this.expandedGroupIds.has(group.id)) {
                this.expandedGroupIds.delete(group.id);
            } else {
                this.expandedGroupIds.add(group.id);
            }
            this.updateGrid(grid);
        });

        card.addEventListener("keydown", (e) => {
            if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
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

    private renderFileCard(grid: HTMLElement, file: TFile, parentGrid: HTMLElement, sourceLabel?: string) {
        const isImage = IMAGE_EXTENSIONS.has(file.extension.toLowerCase());
        const isSelected = this.selectedFiles.has(file.path);

        const item = grid.createEl("div", {
            cls: `picbutler-image-item${isSelected ? " is-selected" : ""}`,
            attr: {
                role: "option",
                tabindex: "0",
                "aria-selected": String(isSelected),
                "aria-label": `${file.name}, ${formatFileSize(file.stat.size)}, ${formatDate(file.stat.mtime)}`
            }
        });

        const imgWrapper = item.createEl("div", { cls: "picbutler-image-wrapper" });
        this.renderPreviewContent(imgWrapper, file, file.name);

        if (this.selectionMode) {
            const checkbox = item.createEl("div", {
                cls: `picbutler-checkbox${isSelected ? " is-checked" : ""}`,
                attr: { "aria-hidden": "true" }
            });

            if (isSelected) {
                checkbox.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`;
            }
        }

        item.addEventListener("click", (e) => {
            if (this.selectionMode) {
                if (this.selectedFiles.has(file.path)) {
                    this.selectedFiles.delete(file.path);
                } else {
                    this.selectedFiles.add(file.path);
                }
                this.updateGrid(parentGrid);
                const container = this.containerEl.children[1] as HTMLElement;
                if (container) this.updateSelectionBar(container, parentGrid);
                return;
            }

            const menu = new Menu();
            menu.addItem((menuItem) => {
                menuItem.setTitle("Copy Markdown Link")
                    .setIcon("link")
                    .onClick(() => {
                        const link = this.app.fileManager.generateMarkdownLink(file, "");
                        navigator.clipboard.writeText(link);
                        new Notice("Link copied to clipboard");
                    });
            });
            menu.addItem((menuItem) => {
                menuItem.setTitle("Delete")
                    .setIcon("trash")
                    .setWarning(true)
                    .onClick(async () => {
                        new ConfirmationModal(
                            this.app,
                            `Delete "${file.name}"? This will send it to ${this.plugin.settings.useSystemTrash ? "the system trash" : "Obsidian's .trash folder"}.`,
                            async () => {
                                await this.app.vault.trash(file, this.plugin.settings.useSystemTrash);
                                new Notice(`Deleted ${file.name}`);
                            }
                        ).open();
                    });
            });
            menu.showAtMouseEvent(e);
        });

        item.addEventListener("keydown", (e) => {
            if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                item.click();
            }
        });

        if (!this.selectionMode) {
            const deleteBtn = item.createEl("div", {
                cls: "picbutler-delete-icon",
                attr: { "aria-label": `Delete ${file.name}`, tabindex: "0", role: "button" }
            });
            deleteBtn.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-trash-2"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/><line x1="10" x2="10" y1="11" y2="17"/><line x1="14" x2="14" y1="11" y2="17"/></svg>`;
            deleteBtn.addEventListener("click", async (e) => {
                e.stopPropagation();
                new ConfirmationModal(
                    this.app,
                    `Delete "${file.name}"?`,
                    async () => {
                        await this.app.vault.trash(file, this.plugin.settings.useSystemTrash);
                        new Notice(`Deleted ${file.name}`);
                    }
                ).open();
            });
        }

        const nameLabel = item.createEl("div", { cls: "picbutler-image-name", text: file.name });
        nameLabel.title = file.path;

        const meta = item.createEl("div", {
            cls: "picbutler-image-meta",
            text: sourceLabel ? `${formatFileSize(file.stat.size)} · ${formatDate(file.stat.mtime)} · ${sourceLabel}` : `${formatFileSize(file.stat.size)} · ${formatDate(file.stat.mtime)}`
        });
        meta.title = file.path;
    }

    private renderPreviewContent(container: HTMLElement, file: TFile, alt: string) {
        const isImage = IMAGE_EXTENSIONS.has(file.extension.toLowerCase());

        if (isImage) {
            const img = container.createEl("img", {
                attr: { loading: "lazy", alt }
            });
            img.src = this.app.vault.getResourcePath(file);
            return;
        }

        const iconWrapper = container.createEl("div", { cls: "picbutler-file-icon" });
        iconWrapper.innerHTML = getFileTypeIcon(file.extension);
        iconWrapper.createEl("div", {
            text: file.extension.toUpperCase(),
            cls: "picbutler-ext-label"
        });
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

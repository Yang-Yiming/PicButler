import { vi } from 'vitest';

export class TFile {
    path: string;
    name: string;
    basename: string;
    extension: string;
    stat: { mtime: number; ctime: number; size: number };
    vault: any;
    parent: TFolder | null;

    constructor(path: string, mtime: number = Date.now()) {
        this.path = path;
        const parts = path.split('/');
        this.name = parts[parts.length - 1];
        const nameParts = this.name.split('.');
        this.extension = nameParts.pop() || '';
        this.basename = nameParts.join('.');
        this.stat = { mtime, ctime: mtime, size: 100 };
        this.vault = mockApp.vault;
        this.parent = null;
    }
}

export class TFolder {
    path: string;
    name: string;
    children: (TFile | TFolder)[] = [];
    vault: any;
    parent: TFolder | null;

    constructor(path: string) {
        this.path = path;
        const parts = path.split('/');
        this.name = parts[parts.length - 1];
        this.vault = mockApp.vault;
        this.parent = null;
    }

    isRoot(): boolean {
        return this.path === '/' || this.path === '';
    }
}

export class Editor {
    getValue = vi.fn();
    setValue = vi.fn();
    getSelection = vi.fn();
    replaceSelection = vi.fn();
    replaceRange = vi.fn();
    getCursor = vi.fn();
    setCursor = vi.fn();
    listSelections = vi.fn(() => []);
    setSelections = vi.fn();
    getScrollInfo = vi.fn(() => ({ left: 0, top: 0 }));
    scrollTo = vi.fn();
}

export class MarkdownView {
    file: TFile;
    editor: Editor;

    constructor(file: TFile, editor: Editor) {
        this.file = file;
        this.editor = editor;
    }
}

export const moment = () => ({
    format: (fmt: string) => {
        if (fmt === "YYYY-MM-DD") return "2024-01-01";
        if (fmt === "HHmmss") return "120000";
        return fmt;
    }
});

export const normalizePath = (path: string) => path.replace(/\\/g, '/').replace(/\/+/g, '/').replace(/\/$/, '');

export const Notice = vi.fn();

// Mock requestAnimationFrame for tests
if (typeof global.requestAnimationFrame === 'undefined') {
    (global as any).requestAnimationFrame = (callback: FrameRequestCallback) => setTimeout(callback, 0);
}

export const mockApp = {
    vault: {
        getAbstractFileByPath: vi.fn(),
        createFolder: vi.fn(),
        rename: vi.fn(),
        trash: vi.fn(),
        read: vi.fn(),
        readBinary: vi.fn(),
        modify: vi.fn(),
        cachedRead: vi.fn(),
        getMarkdownFiles: vi.fn(() => []),
        getFiles: vi.fn(() => []),
    },
    fileManager: {
        renameFile: vi.fn(),
        trashFile: vi.fn(),
        generateMarkdownLink: vi.fn((file, notePath) => `[[${file.name}]]`),
    },
    metadataCache: {
        resolvedLinks: {},
        getFileCache: vi.fn(),
        getBacklinksForFile: vi.fn(),
        getFirstLinkpathDest: vi.fn(),
    },
    workspace: {
        getActiveFile: vi.fn(),
        getActiveViewOfType: vi.fn(),
        getLeavesOfType: vi.fn(() => []),
    }
};

export const mockPlugin = {
    settings: {
        imageBedPath: "PicButler",
        namingRule: "{{date}}_{{originalname}}",
        allowedExtensions: ["png", "jpg", "jpeg"],
        autoProcessPasted: true,
        excludePatterns: [],
        routeRulesText: "",
    },
    allowedExtensionsSet: new Set(["png", "jpg", "jpeg"]),
    routeRules: [],
    managedImageBedPaths: ["PicButler"],
    resolveRouteForFile: vi.fn((file) => ({
        type: "route",
        imageBedPath: "PicButler",
        source: "default",
    })),
    saveSettings: vi.fn(),
};

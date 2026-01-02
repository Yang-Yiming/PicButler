import { vi } from 'vitest';

export class TFile {
    path: string;
    name: string;
    basename: string;
    extension: string;
    stat: { mtime: number; ctime: number; size: number };

    constructor(path: string, mtime: number = Date.now()) {
        this.path = path;
        const parts = path.split('/');
        this.name = parts[parts.length - 1];
        const nameParts = this.name.split('.');
        this.extension = nameParts.pop() || '';
        this.basename = nameParts.join('.');
        this.stat = { mtime, ctime: mtime, size: 100 };
    }
}

export class TFolder {
    path: string;
    name: string;
    children: (TFile | TFolder)[] = [];

    constructor(path: string) {
        this.path = path;
        const parts = path.split('/');
        this.name = parts[parts.length - 1];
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

export const mockApp = {
    vault: {
        getAbstractFileByPath: vi.fn(),
        createFolder: vi.fn(),
        rename: vi.fn(),
        trash: vi.fn(),
        read: vi.fn(),
        modify: vi.fn(),
        cachedRead: vi.fn(),
        getMarkdownFiles: vi.fn(() => []),
        getFiles: vi.fn(() => []),
    },
    fileManager: {
        renameFile: vi.fn(),
        generateMarkdownLink: vi.fn((file, notePath) => `[[${file.name}]]`),
    },
    metadataCache: {
        resolvedLinks: {},
        getBacklinksForFile: vi.fn(),
        getFirstLinkpathDest: vi.fn(),
    },
    workspace: {
        getActiveFile: vi.fn(),
        getActiveViewOfType: vi.fn(),
    }
};

export const mockPlugin = {
    settings: {
        imageBedPath: "PicButler",
        namingRule: "{{date}}_{{originalname}}",
        allowedExtensions: ["png", "jpg", "jpeg"],
        autoProcessPasted: true,
    },
    saveSettings: vi.fn(),
};

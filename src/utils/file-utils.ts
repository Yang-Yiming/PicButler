import { App, TFile, TFolder, normalizePath, Vault } from "obsidian";

/**
 * Checks if a file extension is allowed based on a set of allowed extensions.
 */
export const isExtensionAllowed = (extension: string, allowedExtensions: Set<string>): boolean => {
    return allowedExtensions.has(extension.toLowerCase());
};

/**
 * Generates a unique path by appending a counter if the file already exists.
 */
export const getUniquePath = (vault: Vault, targetPath: string, extension: string): string => {
    let finalPath = targetPath;
    let counter = 1;
    const pathWithoutExt = targetPath.substring(0, targetPath.lastIndexOf("."));
    
    while (vault.getAbstractFileByPath(finalPath)) {
        finalPath = normalizePath(`${pathWithoutExt}_${counter}.${extension}`);
        counter++;
    }
    return finalPath;
};

/**
 * Ensures that a folder exists, creating it recursively if necessary.
 */
export const ensureFolderExists = async (vault: Vault, path: string): Promise<void> => {
    const normalizedPath = normalizePath(path);
    const folder = vault.getAbstractFileByPath(normalizedPath);
    
    if (folder && folder instanceof TFolder) {
        return;
    }

    const parts = normalizedPath.split("/");
    let currentPath = "";
    for (const part of parts) {
        currentPath = currentPath ? `${currentPath}/${part}` : part;
        const currentFolder = vault.getAbstractFileByPath(currentPath);
        if (!currentFolder) {
            await vault.createFolder(currentPath);
        }
    }
};

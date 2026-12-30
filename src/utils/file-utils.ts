import { TFolder, normalizePath, Vault } from "obsidian";

/**
 * Checks if a file extension is allowed based on a set of allowed extensions.
 */
export const isExtensionAllowed = (extension: string, allowedExtensions: Set<string>): boolean => {
	return allowedExtensions.has(extension.toLowerCase());
};

/**
 * Generates a unique path by appending a counter if the file already exists
 * or is already reserved by an earlier planned move in a batch/dry-run.
 */
export const getUniquePath = (
	vault: Vault,
	targetPath: string,
	extension: string,
	reservedPaths?: ReadonlySet<string>,
	currentPath?: string
): string => {
	let finalPath = normalizePath(targetPath);
	let counter = 1;
	const dotIndex = finalPath.lastIndexOf(".");
	const pathWithoutExt = dotIndex >= 0 ? finalPath.substring(0, dotIndex) : finalPath;

	const isTaken = (candidate: string): boolean => {
		if (currentPath && normalizePath(currentPath) === candidate) {
			return false;
		}
		if (reservedPaths?.has(candidate)) {
			return true;
		}
		return Boolean(vault.getAbstractFileByPath(candidate));
	};

	while (isTaken(finalPath)) {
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
	if (!normalizedPath) {
		return;
	}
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

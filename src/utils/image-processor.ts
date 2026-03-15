import { TFile, moment } from "obsidian";

export const LINK_REGEX = /(?:src|href|data-src)\s*=\s*(?:["']([^"'>]*?)["']|([^"'\s>]+))|!?\[\[([^\]\|#^]+)(?:[\|#^][^\]]*)?\]\]|!?\[[^\]]*\]\(([^)]+)\)/gi;

/**
 * Strips markdown code blocks and inline code from text.
 */
export function stripCodeBlocks(content: string): string {
    return content
        .replace(/```[\s\S]*?```/g, '') // Fenced code blocks
        .replace(/`.*?`/g, '');         // Inline code
}

/**
 * Returns all potential resource links (Markdown, Wiki, HTML) found in the text.
 * Automatically ignores content within code blocks.
 */
export function getAllLinksInText(content: string): string[] {
    const links: string[] = [];
    let match;
    
    const cleanContent = stripCodeBlocks(content);
    
    // Reset regex state because of 'g' flag
    LINK_REGEX.lastIndex = 0;
    while ((match = LINK_REGEX.exec(cleanContent)) !== null) {
        const linkPath = match[1] || match[2] || match[3] || match[4];
        if (linkPath) {
            const cleanPath = linkPath.split(/[?#]/)[0];
            if (cleanPath) {
                try {
                    links.push(decodeURIComponent(cleanPath));
                } catch (e) {
                    // If decoding fails, use the raw path
                    links.push(cleanPath);
                }
            }
        }
    }
    return links;
}

export function escapeRegExp(str: string) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Generates a new name for the file based on the naming rule.
 */
export function generateNewName(
    file: TFile,
    namingRule: string,
    activeNote?: TFile | null
): string {
    let name = namingRule;
    const now = moment();

    const placeholders: Record<string, string> = {
        "{{date}}": now.format("YYYY-MM-DD"),
        "{{time}}": now.format("HHmmss"),
        "{{originalname}}": file.basename,
        "{{notename}}": activeNote ? activeNote.basename : "unlinked",
        "{{rand}}": Math.random().toString(36).substring(2, 7),
    };

    for (const [placeholder, value] of Object.entries(placeholders)) {
        name = name.split(placeholder).join(value);
    }

    // Normalize slashes and remove other illegal characters
    name = name.replace(/\\/g, "/");
    // Clean up name to be a valid path (allow / but not other illegal chars)
    return name.replace(/[:*?"<>|]/g, "_");
}

/**
 * Updates the content of a note by replacing links to the old file with links to the new file.
 */
export function getUpdatedContent(
    content: string,
    oldName: string,
    newFile: TFile,
    activeNote: TFile,
    generateMarkdownLink: (file: TFile, sourcePath: string, subpath?: string, alias?: string) => string,
    oldPath?: string,
): string {
    const encodedOldName = encodeURIComponent(oldName).replace(/\(/g, "%28").replace(/\)/g, "%29");
    const encodedOldNameStandard = encodeURIComponent(oldName);
    const oldNameNoExt = oldName.substring(0, oldName.lastIndexOf('.'));
    const newPath = newFile.path;
    const encodedNewPath = newPath.split('/').map(p => encodeURIComponent(p).replace(/\(/g, "%28").replace(/\)/g, "%29")).join('/');
    
    const newLink = generateMarkdownLink(newFile, activeNote.path);
    const newMdPath = newLink.match(/\((.*?)\)/)?.[1] || encodedNewPath;

    const normalizedOldPath = oldPath ? oldPath.replace(/\\/g, "/") : undefined;

    const shouldReplace = (rawLink: string): boolean => {
        if (!rawLink) return false;
        const basePart = rawLink.split(/[?#]/)[0];
        if (!basePart) return false;
        const base = basePart.replace(/\\/g, "/");
        const decoded = (() => {
            try { return decodeURIComponent(base); } catch { return base; }
        })();

        if (normalizedOldPath) {
            if (decoded.includes("/")) {
                return decoded === normalizedOldPath;
            }
            // No path info, fall back to basename match
            return decoded === oldName;
        }

        const basename = decoded.split("/").pop();
        return basename === oldName;
    };

    let newContent = content;

    // 1. HTML tags (img src, a href, data-src, etc.)
    newContent = newContent.replace(/((?:src|href|data-src)\s*=\s*)(?:(["'])(.*?)\2|([^"'>\s]+))/gi, (match, p1: string, p2: string | undefined, p3: string | undefined, p4: string | undefined) => {
        const url = p3 || p4 || "";
        const quote = p2 || "";
        if (!shouldReplace(url)) return match;
        const useEncoded = url.includes("%") || url !== decodeURIComponent(url);
        const replacementPath = useEncoded ? encodedNewPath : newPath;
        return `${p1}${quote}${replacementPath}${quote}`;
    });

    // 2. WikiLinks
    newContent = newContent.replace(/(!?\[\[)([^\]|#]+)(\|.*?)?(\]\])/g, (match, p1: string, target: string, aliasPart: string | undefined, p4: string) => {
        if (!shouldReplace(target)) return match;
        const alias = aliasPart ? aliasPart.substring(1) : undefined;
        const link = generateMarkdownLink(newFile, activeNote.path, undefined, alias);
        return (p1.startsWith('!') && !link.startsWith('!') ? '!' : '') + link;
    });

    // 3. Markdown links
    newContent = newContent.replace(/(\]\()([^\)]*)(\))/g, (match, p1: string, target: string, p3: string) => {
        if (!shouldReplace(target)) return match;
        const useEncoded = target.includes("%") || target !== decodeURIComponent(target);
        const replacementPath = useEncoded ? encodedNewPath : newMdPath;
        return `${p1}${replacementPath}${p3}`;
    });

    return newContent;
}

export interface BatchReplacement {
    oldName: string;
    oldPath?: string;
    newFile: TFile;
}

/**
 * Batch-updates content by replacing links for multiple files in a single pass per link format.
 * More efficient than calling getUpdatedContent() in a loop.
 */
export function getBatchUpdatedContent(
    content: string,
    replacements: BatchReplacement[],
    activeNote: TFile,
    generateMarkdownLink: (file: TFile, sourcePath: string, subpath?: string, alias?: string) => string,
): string {
    if (replacements.length === 0) return content;

    // Pre-compute replacement metadata for each entry
    const entries = replacements.map(r => {
        const encodedNewPath = r.newFile.path.split('/').map(p => encodeURIComponent(p).replace(/\(/g, "%28").replace(/\)/g, "%29")).join('/');
        const newLink = generateMarkdownLink(r.newFile, activeNote.path);
        const newMdPath = newLink.match(/\((.*?)\)/)?.[1] || encodedNewPath;
        const normalizedOldPath = r.oldPath ? r.oldPath.replace(/\\/g, "/") : undefined;
        return { ...r, encodedNewPath, newMdPath, normalizedOldPath };
    });

    const findReplacement = (rawLink: string) => {
        if (!rawLink) return undefined;
        const basePart = rawLink.split(/[?#]/)[0];
        if (!basePart) return undefined;
        const base = basePart.replace(/\\/g, "/");
        const decoded = (() => {
            try { return decodeURIComponent(base); } catch { return base; }
        })();

        for (const entry of entries) {
            if (entry.normalizedOldPath) {
                if (decoded.includes("/")) {
                    if (decoded === entry.normalizedOldPath) return entry;
                } else if (decoded === entry.oldName) {
                    return entry;
                }
            } else {
                const basename = decoded.split("/").pop();
                if (basename === entry.oldName) return entry;
            }
        }
        return undefined;
    };

    let newContent = content;

    // 1. HTML tags — single pass
    newContent = newContent.replace(/((?:src|href|data-src)\s*=\s*)(?:(["'])(.*?)\2|([^"'>\s]+))/gi, (match, p1: string, p2: string | undefined, p3: string | undefined, p4: string | undefined) => {
        const url = p3 || p4 || "";
        const quote = p2 || "";
        const entry = findReplacement(url);
        if (!entry) return match;
        const useEncoded = url.includes("%") || url !== decodeURIComponent(url);
        return `${p1}${quote}${useEncoded ? entry.encodedNewPath : entry.newFile.path}${quote}`;
    });

    // 2. WikiLinks — single pass
    newContent = newContent.replace(/(!?\[\[)([^\]|#]+)(\|.*?)?(\]\])/g, (match, p1: string, target: string, aliasPart: string | undefined, p4: string) => {
        const entry = findReplacement(target);
        if (!entry) return match;
        const alias = aliasPart ? aliasPart.substring(1) : undefined;
        const link = generateMarkdownLink(entry.newFile, activeNote.path, undefined, alias);
        return (p1.startsWith('!') && !link.startsWith('!') ? '!' : '') + link;
    });

    // 3. Markdown links — single pass
    newContent = newContent.replace(/(\]\()([^\)]*)(\))/g, (match, p1: string, target: string, p3: string) => {
        const entry = findReplacement(target);
        if (!entry) return match;
        const useEncoded = target.includes("%") || target !== decodeURIComponent(target);
        return `${p1}${useEncoded ? entry.encodedNewPath : entry.newMdPath}${p3}`;
    });

    return newContent;
}

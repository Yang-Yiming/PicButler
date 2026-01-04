import { TFile, moment } from "obsidian";

export const LINK_REGEX = /(?:src|href)\s*=\s*(?:["']([^"'>]*?)["']|([^"'\s>]+))|!?\[\[([^\]\|#^]+)(?:[\|#^][^\]]*)?\]\]|!?\[[^\]]*\]\(([^)]+)\)/gi;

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
                links.push(decodeURIComponent(cleanPath));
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
    generateMarkdownLink: (file: TFile, sourcePath: string, subpath?: string, alias?: string) => string
): string {
    const encodedOldName = encodeURIComponent(oldName).replace(/\(/g, "%28").replace(/\)/g, "%29");
    const encodedOldNameStandard = encodeURIComponent(oldName);
    const oldNameNoExt = oldName.substring(0, oldName.lastIndexOf('.'));
    const newPath = newFile.path;
    const encodedNewPath = newPath.split('/').map(p => encodeURIComponent(p).replace(/\(/g, "%28").replace(/\)/g, "%29")).join('/');
    
    const newLink = generateMarkdownLink(newFile, activeNote.path);
    const newMdPath = newLink.match(/\((.*?)\)/)?.[1] || encodedNewPath;

    let newContent = content;

    // Define replacement rules: [regex, replacement]
    const replacements: [RegExp, string | ((match: string, ...args: any[]) => string)][ ] = [
        // 1. HTML tags (img src, a href, etc.)
        [new RegExp(`((?:src|href)\\s*=\\s*)(["']?)(?:[^"'>]*?/)?${escapeRegExp(oldName)}\\2(?=[\\s>])`, 'gi'), `$1$2${newPath}$2`],
        [new RegExp(`((?:src|href)\\s*=\\s*)(["']?)(?:[^"'>]*?/)?${escapeRegExp(encodedOldName)}\\2(?=[\\s>])`, 'gi'), `$1$2${encodedNewPath}$2`],
        [new RegExp(`((?:src|href)\\s*=\\s*)(["']?)(?:[^"'>]*?/)?${escapeRegExp(encodedOldNameStandard)}\\2(?=[\\s>])`, 'gi'), `$1$2${encodedNewPath}$2`],
        
        // 2. WikiLinks
        [new RegExp(`(!?\\[\\[)(?:[^\\|\\]]*\\/)?${escapeRegExp(oldName)}(\\|.*?)?(\\]\\])`, 'g'), (match, p1, p2, p3) => {
            const alias = p2 ? p2.substring(1) : undefined;
            const link = generateMarkdownLink(newFile, activeNote.path, undefined, alias);
            return (p1.startsWith('!') && !link.startsWith('!') ? '!' : '') + link;
        }],
        [new RegExp(`(!?\\[\\[)(?:[^\\|\\]]*\\/)?${escapeRegExp(oldNameNoExt)}(\\|.*?)?(\\]\\])`, 'g'), (match, p1, p2, p3) => {
            const alias = p2 ? p2.substring(1) : undefined;
            const link = generateMarkdownLink(newFile, activeNote.path, undefined, alias);
            return (p1.startsWith('!') && !link.startsWith('!') ? '!' : '') + link;
        }],

        // 3. Markdown links
        [new RegExp(`(\\]\\()(?:[^\\)]*\\/)?${escapeRegExp(oldName)}(\\))`, 'g'), `$1${newMdPath}$2`],
        [new RegExp(`(\\]\\()(?:[^\\)]*\\/)?${escapeRegExp(encodedOldName)}(\\))`, 'g'), `$1${newMdPath}$2`]
    ];

    for (const [regex, replacement] of replacements) {
        newContent = newContent.replace(regex, replacement as any);
    }

    return newContent;
}

export function isFileAllowed(file: TFile, allowedExtensions: string[]): boolean {
    return allowedExtensions.includes(file.extension.toLowerCase());
}

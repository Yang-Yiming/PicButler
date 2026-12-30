import { TFile, moment } from "obsidian";

export const LINK_REGEX =
	/(?:src|href|data-src)\s*=\s*(?:["']([^"'>]*?)["']|([^"'\s>]+))|!?\[\[([^\]|#^]+)(?:[|#^][^\]]*)?\]\]|!?\[[^\]]*\]\((?:<([^>\n]+)>|((?:[^()\n]|\([^()\n]*\))+?)(?:\s+(?:"[^"]*"|'[^']*'))?)\)/gi;

const CODE_SEGMENT_REGEX = /```[\s\S]*?```|~~~[\s\S]*?~~~|(`+)(?!`)(?:(?!\1)[^\n])*\1/g;

const MARKDOWN_LINK_REGEX =
	/(\]\()(<[^>]*>(?:\s+(?:"[^"]*"|'[^']*'))?|(?:[^()\n]|\([^()\n]*\))*)(\))/g;

/**
 * Strips markdown code blocks (backtick or tilde fenced) and inline code from text.
 */
export function stripCodeBlocks(content: string): string {
	return content.replace(CODE_SEGMENT_REGEX, "");
}

/**
 * Returns all potential resource links (Markdown, Wiki, HTML) found in the text.
 * Automatically ignores content within code blocks.
 */
export function getAllLinksInText(content: string): string[] {
	const links: string[] = [];
	let match: RegExpExecArray | null;

	const cleanContent = stripCodeBlocks(content);

	// Reset regex state because of 'g' flag
	LINK_REGEX.lastIndex = 0;
	while ((match = LINK_REGEX.exec(cleanContent)) !== null) {
		const linkPath = match[1] || match[2] || match[3] || match[4] || match[5];
		if (linkPath) {
			const cleanPath = linkPath.trim().split(/[?#]/)[0];
			if (cleanPath) {
				try {
					links.push(decodeURIComponent(cleanPath));
				} catch {
					// If decoding fails, use the raw path
					links.push(cleanPath);
				}
			}
		}
	}
	return links;
}

export function escapeRegExp(str: string): string {
	return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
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

function isUrlEncoded(url: string): boolean {
	if (!url.includes("%")) {
		return false;
	}
	try {
		return url !== decodeURIComponent(url);
	} catch {
		return false;
	}
}

function splitUrlSuffix(rawUrl: string): { base: string; suffix: string } {
	const idx = rawUrl.search(/[?#]/);
	if (idx < 0) {
		return { base: rawUrl, suffix: "" };
	}
	return {
		base: rawUrl.slice(0, idx),
		suffix: rawUrl.slice(idx),
	};
}

interface ParsedMarkdownTarget {
	url: string;
	wrappedInAngles: boolean;
	titleSuffix: string;
}

function parseMarkdownTarget(rawTarget: string): ParsedMarkdownTarget {
	const angleMatch = rawTarget.match(/^<([^>]+)>(\s+(?:"[^"]*"|'[^']*'))?$/);
	if (angleMatch && angleMatch[1] !== undefined) {
		return {
			url: angleMatch[1],
			wrappedInAngles: true,
			titleSuffix: angleMatch[2] ?? "",
		};
	}

	const titleMatch = rawTarget.match(/^(.+?)(\s+(?:"[^"]*"|'[^']*'))$/);
	if (titleMatch && titleMatch[1] !== undefined && titleMatch[2] !== undefined) {
		return {
			url: titleMatch[1],
			wrappedInAngles: false,
			titleSuffix: titleMatch[2],
		};
	}

	return {
		url: rawTarget,
		wrappedInAngles: false,
		titleSuffix: "",
	};
}

function formatMarkdownTarget(
	replacementPath: string,
	suffix: string,
	wrappedInAngles: boolean,
	titleSuffix: string
): string {
	const fullUrl = `${replacementPath}${suffix}`;
	return wrappedInAngles ? `<${fullUrl}>${titleSuffix}` : `${fullUrl}${titleSuffix}`;
}

function transformOutsideCodeBlocks(content: string, transform: (chunk: string) => string): string {
	let result = "";
	let lastIndex = 0;
	CODE_SEGMENT_REGEX.lastIndex = 0;
	let match: RegExpExecArray | null;

	while ((match = CODE_SEGMENT_REGEX.exec(content)) !== null) {
		if (match.index > lastIndex) {
			result += transform(content.slice(lastIndex, match.index));
		}
		result += match[0];
		lastIndex = match.index + match[0].length;
	}

	if (lastIndex < content.length) {
		result += transform(content.slice(lastIndex));
	}

	return result;
}

function encodeVaultPath(vaultPath: string): string {
	return vaultPath
		.split("/")
		.map((segment) => encodeURIComponent(segment).replace(/\(/g, "%28").replace(/\)/g, "%29"))
		.join("/");
}

function extractMarkdownPathFromGeneratedLink(generatedLink: string, fallback: string): string {
	const angleMatch = generatedLink.match(/\]\(<([^>]+)>\)/);
	if (angleMatch?.[1]) {
		return angleMatch[1];
	}
	const parenMatch = generatedLink.match(/\]\(((?:[^()\n]|\([^()\n]*\))*)\)/);
	return parenMatch?.[1] || fallback;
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
	oldPath?: string
): string {
	return getBatchUpdatedContent(
		content,
		[{ oldName, oldPath, newFile }],
		activeNote,
		generateMarkdownLink
	);
}

export interface BatchReplacement {
	oldName: string;
	oldPath?: string;
	newFile: TFile;
}

/**
 * Batch-updates content by replacing links for multiple files in a single pass per link format.
 * Preserves code blocks, WikiLink subpaths/aliases, Markdown/HTML #subpaths & ?queries, and titles.
 */
export function getBatchUpdatedContent(
	content: string,
	replacements: BatchReplacement[],
	activeNote: TFile,
	generateMarkdownLink: (file: TFile, sourcePath: string, subpath?: string, alias?: string) => string
): string {
	if (replacements.length === 0) {
		return content;
	}

	const entries = replacements.map((item) => {
		const encodedNewPath = encodeVaultPath(item.newFile.path);
		const newLink = generateMarkdownLink(item.newFile, activeNote.path);
		const newMdPath = extractMarkdownPathFromGeneratedLink(newLink, encodedNewPath);
		const normalizedOldPath = item.oldPath ? item.oldPath.replace(/\\/g, "/") : undefined;
		return { ...item, encodedNewPath, newMdPath, normalizedOldPath };
	});

	const findReplacement = (rawLink: string) => {
		if (!rawLink) {
			return undefined;
		}
		const { base: basePart } = splitUrlSuffix(rawLink);
		if (!basePart) {
			return undefined;
		}
		const base = basePart.replace(/\\/g, "/");
		const decoded = (() => {
			try {
				return decodeURIComponent(base);
			} catch {
				return base;
			}
		})();

		for (const entry of entries) {
			if (entry.normalizedOldPath) {
				if (decoded.includes("/")) {
					if (decoded === entry.normalizedOldPath) {
						return entry;
					}
				} else if (decoded === entry.oldName) {
					return entry;
				}
			} else {
				const basename = decoded.split("/").pop();
				if (basename === entry.oldName) {
					return entry;
				}
			}
		}
		return undefined;
	};

	return transformOutsideCodeBlocks(content, (chunk) => {
		let updated = chunk;

		// 1. HTML tags — single pass
		updated = updated.replace(
			/((?:src|href|data-src)\s*=\s*)(?:(["'])(.*?)\2|([^"'>\s]+))/gi,
			(match, p1: string, p2: string | undefined, p3: string | undefined, p4: string | undefined) => {
				const url = p3 || p4 || "";
				const quote = p2 || "";
				const entry = findReplacement(url);
				if (!entry) {
					return match;
				}
				const { base, suffix } = splitUrlSuffix(url);
				const replacementPath = isUrlEncoded(base) ? entry.encodedNewPath : entry.newFile.path;
				return `${p1}${quote}${replacementPath}${suffix}${quote}`;
			}
		);

		// 2. WikiLinks — single pass (preserving optional #subpath and |alias)
		updated = updated.replace(
			/(!?\[\[)([^\]|#]+)(#[^\]|]+)?(\|[^\]]*)?(\]\])/g,
			(
				match,
				p1: string,
				target: string,
				subpathPart: string | undefined,
				aliasPart: string | undefined
			) => {
				const entry = findReplacement(target);
				if (!entry) {
					return match;
				}
				const alias = aliasPart ? aliasPart.substring(1) : undefined;
				const link = generateMarkdownLink(entry.newFile, activeNote.path, subpathPart, alias);
				return (p1.startsWith("!") && !link.startsWith("!") ? "!" : "") + link;
			}
		);

		// 3. Markdown links — single pass (preserving #subpath, ?query, <angles>, and "title")
		updated = updated.replace(
			MARKDOWN_LINK_REGEX,
			(match, p1: string, rawTarget: string, p3: string) => {
				const parsed = parseMarkdownTarget(rawTarget);
				const entry = findReplacement(parsed.url);
				if (!entry) {
					return match;
				}
				const { base, suffix } = splitUrlSuffix(parsed.url);
				const replacementPath = parsed.wrappedInAngles
					? entry.newFile.path
					: isUrlEncoded(base)
						? entry.encodedNewPath
						: entry.newMdPath;
				const formatted = formatMarkdownTarget(
					replacementPath,
					suffix,
					parsed.wrappedInAngles,
					parsed.titleSuffix
				);
				return `${p1}${formatted}${p3}`;
			}
		);

		return updated;
	});
}

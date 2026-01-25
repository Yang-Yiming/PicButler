/**
 * Validation utilities for settings to prevent security issues.
 */

const DEFAULT_IMAGE_BED_PATH = "PicButler";
const DEFAULT_NAMING_RULE = "{{date}}_{{originalname}}";

/**
 * Validates and sanitizes the image bed path to prevent path traversal attacks.
 * Returns the sanitized path or the default if invalid.
 */
export function validateImageBedPath(path: string): string {
	if (!path || path.trim() === "") {
		return DEFAULT_IMAGE_BED_PATH;
	}

	// Prevent path traversal
	if (path.includes("..")) {
		console.warn("PicButler: Invalid image bed path (contains '..'). Using default.");
		return DEFAULT_IMAGE_BED_PATH;
	}

	// Prevent absolute paths (Unix and Windows)
	if (path.startsWith("/") || /^[a-zA-Z]:/.test(path)) {
		console.warn("PicButler: Invalid image bed path (absolute path). Using default.");
		return DEFAULT_IMAGE_BED_PATH;
	}

	return path.trim();
}

/**
 * Validates and sanitizes the naming rule to prevent path traversal attacks.
 * Returns the sanitized rule or the default if invalid.
 */
export function validateNamingRule(rule: string): string {
	if (!rule || rule.trim() === "") {
		return DEFAULT_NAMING_RULE;
	}

	// Prevent path traversal
	if (rule.includes("..")) {
		console.warn("PicButler: Invalid naming rule (contains '..'). Using default.");
		return DEFAULT_NAMING_RULE;
	}

	return rule.trim();
}

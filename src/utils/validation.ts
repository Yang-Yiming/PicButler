/**
 * Validation utilities for settings to prevent security issues.
 */

import { Logger } from "./logger";

const DEFAULT_IMAGE_BED_PATH = "PicButler";
const DEFAULT_NAMING_RULE = "{{date}}_{{originalname}}";

function hasPathTraversal(value: string): boolean {
	return value.split(/[/\\]/).some((segment) => segment === "..");
}

/**
 * Validates and sanitizes the image bed path to prevent path traversal attacks.
 * Returns the sanitized path or the default if invalid.
 */
export function validateImageBedPath(path: string): string {
	if (!path || path.trim() === "") {
		return DEFAULT_IMAGE_BED_PATH;
	}

	const trimmed = path.trim();

	// Prevent path traversal
	if (hasPathTraversal(trimmed)) {
		Logger.warn("Invalid image bed path (contains '..'). Using default.");
		return DEFAULT_IMAGE_BED_PATH;
	}

	// Prevent absolute paths (Unix and Windows)
	if (trimmed.startsWith("/") || /^[a-zA-Z]:/.test(trimmed)) {
		Logger.warn("Invalid image bed path (absolute path). Using default.");
		return DEFAULT_IMAGE_BED_PATH;
	}

	return trimmed;
}

/**
 * Validates and sanitizes the naming rule to prevent path traversal attacks.
 * Returns the sanitized rule or the default if invalid.
 */
export function validateNamingRule(rule: string): string {
	if (!rule || rule.trim() === "") {
		return DEFAULT_NAMING_RULE;
	}

	const trimmed = rule.trim();

	// Prevent path traversal
	if (hasPathTraversal(trimmed)) {
		Logger.warn("Invalid naming rule (contains '..'). Using default.");
		return DEFAULT_NAMING_RULE;
	}

	return trimmed;
}

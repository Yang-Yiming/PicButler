/**
 * Utility functions for file path operations
 */

/**
 * Checks if a file path matches a glob pattern.
 * Supports ** for recursive matching and * for single-level matching.
 */
export function matchesPattern(filePath: string, pattern: string): boolean {
	// Normalize paths to use forward slashes
	const normalizedPath = filePath.replace(/\\/g, "/");
	const normalizedPattern = pattern.replace(/\\/g, "/");

	// Escape regex special characters except glob wildcards (* and ?)
	const escapedPattern = normalizedPattern.replace(/[.+^${}()|[\]\\]/g, "\\$&");

	// Convert glob pattern to regex
	// ** matches any number of directories
	// * matches anything except /
	const regexPattern = escapedPattern
		.replace(/\*\*/g, "___DOUBLE_STAR___")
		.replace(/\*/g, "[^/]*")
		.replace(/___DOUBLE_STAR___/g, ".*")
		.replace(/\?/g, "[^/]");

	try {
		const regex = new RegExp(`^${regexPattern}$`);
		return regex.test(normalizedPath);
	} catch {
		return false;
	}
}

/**
 * Checks if a file path matches any of the given patterns.
 */
export function matchesAnyPattern(filePath: string, patterns: readonly string[]): boolean {
	return patterns.some((pattern) => matchesPattern(filePath, pattern));
}

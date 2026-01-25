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

	// Convert glob pattern to regex
	// ** matches any number of directories
	// * matches anything except /
	const regexPattern = normalizedPattern
		.replace(/\*\*/g, "___DOUBLE_STAR___")
		.replace(/\*/g, "[^/]*")
		.replace(/___DOUBLE_STAR___/g, ".*")
		.replace(/\?/g, "[^/]");

	const regex = new RegExp(`^${regexPattern}$`);
	return regex.test(normalizedPath);
}

/**
 * Checks if a file path matches any of the given patterns.
 */
export function matchesAnyPattern(filePath: string, patterns: string[]): boolean {
	return patterns.some(pattern => matchesPattern(filePath, pattern));
}

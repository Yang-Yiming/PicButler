import { addIcon } from "obsidian";

export const PICBUTLER_ICON_ID = "picbutler-gallery";

/**
 * Lucide-matched custom SVG icon (Obsidian 100x100 viewBox, stroke-width 8):
 * a clean stacked gallery frame representing PicButler's local image bed & stacks.
 */
const PICBUTLER_ICON_SVG = [
	`<g fill="none" stroke="currentColor" stroke-width="8" stroke-linecap="round" stroke-linejoin="round">`,
	`<path d="M30 14h48a10 10 0 0 1 10 10v44"/>`,
	`<rect x="12" y="26" width="62" height="60" rx="10"/>`,
	`<path d="M15 74l19-19 13 13 10-10 15 16"/>`,
	`</g>`,
	`<circle cx="31" cy="44" r="5" fill="currentColor"/>`,
].join("");

export function registerPicButlerIcons(): void {
	addIcon(PICBUTLER_ICON_ID, PICBUTLER_ICON_SVG);
}

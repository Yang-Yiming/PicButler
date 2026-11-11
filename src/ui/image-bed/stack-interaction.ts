export const STACK_PREVIEW_LIMIT = 6;

const STACK_POSITIONS = [
	{ left: 12, y: -4, rotation: -7 },
	{ left: 27, y: 1, rotation: -4 },
	{ left: 42, y: 3, rotation: -2 },
	{ left: 58, y: 3, rotation: 2 },
	{ left: 73, y: 1, rotation: 4 },
	{ left: 88, y: -4, rotation: 7 },
];

export function configureStackPreview(preview: HTMLElement, index: number, expanded: boolean): void {
	const position = STACK_POSITIONS[index];
	if (!position) {
		return;
	}

	preview.style.setProperty("--picbutler-stack-left", expanded ? `${position.left}%` : "50%");
	preview.style.setProperty("--picbutler-stack-y", expanded ? `${position.y}px` : "0px");
	preview.style.setProperty("--picbutler-stack-rotation", expanded ? `${position.rotation}deg` : "0deg");
	preview.style.setProperty("--picbutler-stack-z", String(index + 1));
}

export function clearStackPreview(preview: HTMLElement): void {
	preview.style.removeProperty("--picbutler-stack-left");
	preview.style.removeProperty("--picbutler-stack-y");
	preview.style.removeProperty("--picbutler-stack-rotation");
	preview.style.removeProperty("--picbutler-stack-z");
	preview.classList.remove("is-active");
}

export function bindStackBrowsing(
	pointerEl: HTMLElement,
	deckEl: HTMLElement,
	statusEl: HTMLElement,
	previewCount: number,
	statusForIndex: (index: number) => string
): void {
	if (previewCount === 0) {
		return;
	}

	const previews = Array.from(deckEl.querySelectorAll<HTMLElement>(".picbutler-stack-preview"));

	const setActive = (index: number): void => {
		const boundedIndex = Math.max(0, Math.min(previewCount - 1, index));
		for (const [previewIndex, preview] of previews.entries()) {
			preview.classList.toggle("is-active", previewIndex === boundedIndex);
		}
		statusEl.setText(statusForIndex(boundedIndex));
	};

	setActive(0);

	pointerEl.addEventListener("pointermove", (event) => {
		const rect = deckEl.getBoundingClientRect();
		if (rect.width <= 0) {
			return;
		}
		const ratio = Math.max(0, Math.min(0.999, (event.clientX - rect.left) / rect.width));
		setActive(Math.floor(ratio * previewCount));
	});
}

export function captureStackRects(gridEl: HTMLElement): Map<string, DOMRect> {
	const rects = new Map<string, DOMRect>();
	for (const stackEl of Array.from(gridEl.querySelectorAll<HTMLElement>("[data-stack-id]"))) {
		const stackId = stackEl.dataset.stackId;
		if (stackId) {
			rects.set(stackId, stackEl.getBoundingClientRect());
		}
	}
	return rects;
}

export function animateStackReflow(gridEl: HTMLElement, previousRects: Map<string, DOMRect>): void {
	if (previousRects.size === 0 || prefersReducedMotion()) {
		return;
	}

	for (const stackEl of Array.from(gridEl.querySelectorAll<HTMLElement>("[data-stack-id]"))) {
		const stackId = stackEl.dataset.stackId;
		const previous = stackId ? previousRects.get(stackId) : undefined;
		if (!previous) {
			continue;
		}

		const next = stackEl.getBoundingClientRect();
		const deltaX = previous.left - next.left;
		const deltaY = previous.top - next.top;
		if (Math.abs(deltaX) < 1 && Math.abs(deltaY) < 1) {
			continue;
		}

		stackEl.animate(
			[
				{ transform: `translate(${deltaX}px, ${deltaY}px)` },
				{ transform: "translate(0, 0)" },
			],
			{
				duration: 300,
				easing: "cubic-bezier(0.2, 0.8, 0.2, 1)",
			}
		);
	}
}

export function prefersReducedMotion(): boolean {
	return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

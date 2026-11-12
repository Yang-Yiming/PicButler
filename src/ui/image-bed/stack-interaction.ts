export const STACK_PREVIEW_LIMIT = 6;

export interface StackPreviewPlacement {
	left: number;
	y: number;
	rotation: number;
}

export type StackToggleAction = "open" | "close" | "reopen";

export interface StackToggleResolution {
	action: StackToggleAction;
	activeStackId: string | null;
	closingStackId: string | null;
}

export function getExpandedStackSpan(fileCount: number): number {
	return fileCount === 2 ? 2 : 3;
}

export function getStackPreviewPlacements(count: number): StackPreviewPlacement[] {
	const safeCount = Math.max(0, Math.min(STACK_PREVIEW_LIMIT, count));
	if (safeCount === 0) {
		return [];
	}
	if (safeCount === 1) {
		return [{ left: 50, y: 0, rotation: 0 }];
	}

	const span = Math.min(76, 44 + (safeCount - 2) * 8);
	const start = 50 - span / 2;
	const step = span / (safeCount - 1);

	return Array.from({ length: safeCount }, (_, index) => {
		const progress = index / (safeCount - 1);
		return {
			left: start + step * index,
			y: safeCount === 2 ? (index === 0 ? 1 : -1) : -4 + 7 * Math.sin(Math.PI * progress),
			rotation: -7 + 14 * progress,
		};
	});
}

export function resolveStackToggle(
	activeStackId: string | null,
	closingStackId: string | null,
	groupId: string
): StackToggleResolution {
	if (activeStackId === groupId) {
		if (closingStackId === groupId) {
			return { action: "reopen", activeStackId: groupId, closingStackId: null };
		}
		return { action: "close", activeStackId: groupId, closingStackId: groupId };
	}
	return { action: "open", activeStackId: groupId, closingStackId: null };
}

export function configureStackPreview(
	preview: HTMLElement,
	index: number,
	expanded: boolean,
	previewCount: number = STACK_PREVIEW_LIMIT
): void {
	const position = getStackPreviewPlacements(previewCount)[index];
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
	deckEl: HTMLElement,
	statusEl: HTMLElement,
	previewCount: number,
	statusForIndex: (index: number) => string,
	onOpen: (index: number) => void,
	previousButton?: HTMLButtonElement,
	nextButton?: HTMLButtonElement
): void {
	if (previewCount === 0) {
		return;
	}

	const previews = Array.from(deckEl.querySelectorAll<HTMLElement>(".picbutler-stack-preview"));
	let activeIndex = 0;

	const setActive = (index: number): number => {
		const boundedIndex = Math.max(0, Math.min(previewCount - 1, index));
		activeIndex = boundedIndex;
		for (const [previewIndex, preview] of previews.entries()) {
			preview.classList.toggle("is-active", previewIndex === boundedIndex);
			preview.setAttribute("aria-selected", String(previewIndex === boundedIndex));
		}
		const activePreview = previews[boundedIndex];
		if (activePreview?.id) {
			deckEl.setAttribute("aria-activedescendant", activePreview.id);
		}
		statusEl.setText(statusForIndex(boundedIndex));
		return boundedIndex;
	};

	const cycle = (delta: number): void => {
		setActive((activeIndex + delta + previewCount) % previewCount);
	};

	setActive(0);
	previousButton?.toggleAttribute("disabled", previewCount <= 1);
	nextButton?.toggleAttribute("disabled", previewCount <= 1);

	deckEl.addEventListener("pointermove", (event) => {
		const rect = deckEl.getBoundingClientRect();
		if (rect.width <= 0) {
			return;
		}
		const ratio = Math.max(0, Math.min(0.999, (event.clientX - rect.left) / rect.width));
		setActive(Math.floor(ratio * previewCount));
	});

	deckEl.addEventListener("click", (event) => {
		const target = event.target instanceof HTMLElement ? event.target : null;
		const preview = target?.closest<HTMLElement>(".picbutler-stack-preview");
		if (!preview) {
			const rect = deckEl.getBoundingClientRect();
			if (rect.width > 0) {
				const ratio = Math.max(0, Math.min(0.999, (event.clientX - rect.left) / rect.width));
				setActive(Math.floor(ratio * previewCount));
			}
			return;
		}

		const index = Number(preview.dataset.previewIndex);
		if (!Number.isFinite(index)) {
			return;
		}
		setActive(index);
		onOpen(index);
	});

	deckEl.addEventListener("keydown", (event) => {
		if (event.key === "ArrowLeft") {
			event.preventDefault();
			cycle(-1);
			return;
		}
		if (event.key === "ArrowRight") {
			event.preventDefault();
			cycle(1);
			return;
		}
		if (event.key === "Home") {
			event.preventDefault();
			setActive(0);
			return;
		}
		if (event.key === "End") {
			event.preventDefault();
			setActive(previewCount - 1);
			return;
		}
		if (event.key === "Enter" || event.key === " ") {
			event.preventDefault();
			onOpen(activeIndex);
		}
	});

	previousButton?.addEventListener("click", () => cycle(-1));
	nextButton?.addEventListener("click", () => cycle(1));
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

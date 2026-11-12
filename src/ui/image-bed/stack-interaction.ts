export const STACK_PREVIEW_LIMIT = 6;

export type StackInteractionMode = "in-place" | "focus" | "push";

export interface StackHandPosition {
	x: number;
	y: number;
	rotation: number;
	scale: number;
	z: number;
}

export interface PushStackPlacement {
	startColumn: number;
	row: number;
	anchorPercent: number;
}

export interface StackBrowsingOptions {
	initialIndex?: number;
	large?: boolean;
}

export interface StackBrowsingController {
	setActiveIndex: (index: number) => void;
	getActiveIndex: () => number;
}

export function getStackHandPositions(
	count: number,
	activeIndex: number,
	large = false
): StackHandPosition[] {
	if (count <= 0) {
		return [];
	}

	const boundedActiveIndex = Math.max(0, Math.min(count - 1, activeIndex));
	const spread = large ? 78 : 42;
	const arc = large ? 9 : 4;

	return Array.from({ length: count }, (_, index) => {
		const distance = index - boundedActiveIndex;
		const activeDistance = Math.abs(distance);
		const active = activeDistance === 0;
		const makeWay = active
			? 0
			: (Math.sign(distance) * (large ? 24 : 14)) / (activeDistance + 1);
		const neighborLift = !active && activeDistance === 1 ? (large ? 5 : 2.5) : 0;

		return {
			x: distance * spread + makeWay,
			y: activeDistance * arc + neighborLift + (active ? (large ? -36 : -17) : 0),
			rotation: active
				? 0
				: distance * (large ? 4 : 2.5) + Math.sign(distance) * (large ? 1.2 : 0.9),
			scale: active ? (large ? 1.12 : 1.06) : activeDistance === 1 ? 0.985 : 1,
			z: active ? 100 : 20 - activeDistance,
		};
	});
}

export function applyStackHandPositions(
	previews: HTMLElement[],
	activeIndex: number,
	large = false
): void {
	const positions = getStackHandPositions(previews.length, activeIndex, large);
	for (const [index, preview] of previews.entries()) {
		const position = positions[index];
		if (!position) {
			continue;
		}
		preview.style.setProperty("--picbutler-card-x", `${position.x}px`);
		preview.style.setProperty("--picbutler-card-y", `${position.y}px`);
		preview.style.setProperty("--picbutler-card-rotation", `${position.rotation}deg`);
		preview.style.setProperty("--picbutler-card-scale", String(position.scale));
		preview.style.setProperty("--picbutler-card-z", String(position.z));
		preview.classList.toggle("is-active", index === activeIndex);
		preview.setAttribute("aria-selected", String(index === activeIndex));
	}
}

export function bindStackBrowsing(
	surfaceEl: HTMLElement,
	statusEl: HTMLElement,
	previews: HTMLElement[],
	statusForIndex: (index: number) => string,
	onOpen: (index: number) => void,
	options: StackBrowsingOptions = {}
): StackBrowsingController {
	const previewCount = previews.length;
	let activeIndex = Math.max(
		0,
		Math.min(previewCount - 1, options.initialIndex ?? Math.floor(previewCount / 2))
	);

	const setActiveIndex = (index: number): void => {
		if (previewCount === 0) {
			return;
		}
		activeIndex = Math.max(0, Math.min(previewCount - 1, index));
		applyStackHandPositions(previews, activeIndex, options.large ?? false);
		const activePreview = previews[activeIndex];
		if (activePreview?.id) {
			surfaceEl.setAttribute("aria-activedescendant", activePreview.id);
		}
		statusEl.setText(statusForIndex(activeIndex));
	};

	const cycle = (delta: number): void => {
		if (previewCount === 0) {
			return;
		}
		setActiveIndex((activeIndex + delta + previewCount) % previewCount);
	};

	surfaceEl.tabIndex = 0;
	surfaceEl.setAttribute("role", "listbox");
	surfaceEl.addEventListener("pointermove", (event) => {
		if (previewCount <= 1) {
			return;
		}
		const rect = surfaceEl.getBoundingClientRect();
		if (rect.width <= 0) {
			return;
		}
		const ratio = Math.max(0, Math.min(0.999, (event.clientX - rect.left) / rect.width));
		const nextIndex = Math.min(previewCount - 1, Math.floor(ratio * previewCount));
		const activeCenter = (activeIndex + 0.5) / previewCount;
		if (Math.abs(ratio - activeCenter) > 0.035) {
			setActiveIndex(nextIndex);
		}
	});

	surfaceEl.addEventListener("click", (event) => {
		event.preventDefault();
		event.stopPropagation();
		onOpen(activeIndex);
	});

	surfaceEl.addEventListener("keydown", (event) => {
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
			setActiveIndex(0);
			return;
		}
		if (event.key === "End") {
			event.preventDefault();
			setActiveIndex(previewCount - 1);
			return;
		}
		if (event.key === "Enter" || event.key === " ") {
			event.preventDefault();
			onOpen(activeIndex);
		}
	});

	setActiveIndex(activeIndex);

	return {
		setActiveIndex,
		getActiveIndex: () => activeIndex,
	};
}

export function getPushStackPlacement(
	stackIndex: number,
	columnCount: number
): PushStackPlacement {
	const safeColumns = Math.max(1, Math.floor(columnCount));
	const safeIndex = Math.max(0, Math.floor(stackIndex));
	const column = safeIndex % safeColumns;
	const row = Math.floor(safeIndex / safeColumns) + 1;

	return {
		startColumn: Math.max(1, column),
		row,
		anchorPercent: column === 0 ? 25 : 75,
	};
}

export function getStackColumnCount(gridEl: HTMLElement): number {
	const columns = window.getComputedStyle(gridEl).gridTemplateColumns.trim();
	if (!columns || columns === "none") {
		return 1;
	}
	return Math.max(1, columns.split(/\s+/).length);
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

export function animateStackReflow(
	gridEl: HTMLElement,
	previousRects: Map<string, DOMRect>
): void {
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
				duration: 240,
				easing: "cubic-bezier(0.16, 1, 0.3, 1)",
			}
		);
	}
}

export function prefersReducedMotion(): boolean {
	return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

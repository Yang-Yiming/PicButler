import { setIcon } from "obsidian";
import type PicButlerPlugin from "../main";
import { simulateRoute } from "../utils/settings-helpers";

export interface RouteTesterController {
	refresh: () => void;
}

/**
 * Renders a collapsible routing simulator so users can verify how sub-imagebeds,
 * protected patterns, and advanced rules interact for any sample note/file path.
 */
export function renderRouteTester(
	containerEl: HTMLElement,
	plugin: PicButlerPlugin
): RouteTesterController {
	const details = containerEl.createEl("details", { cls: "picbutler-settings-details" });
	const summary = details.createEl("summary", { cls: "picbutler-settings-details-summary" });
	const summaryIcon = summary.createSpan({ cls: "picbutler-settings-details-icon" });
	setIcon(summaryIcon, "flask-conical");
	summary.createSpan({ text: "Test routing rules" });

	const body = details.createDiv({ cls: "picbutler-route-tester" });
	body.createEl("p", {
		cls: "picbutler-route-tester-desc",
		text: "Enter a sample file path and optional active note path to see where it would be routed.",
	});

	const grid = body.createDiv({ cls: "picbutler-route-tester-inputs" });

	const noteField = grid.createDiv({ cls: "picbutler-sub-imagebed-field" });
	noteField.createEl("label", {
		text: "Active note path (optional)",
		cls: "picbutler-sub-imagebed-field-label",
	});
	const noteInput = noteField.createEl("input", {
		type: "text",
		cls: "picbutler-sub-imagebed-field-input",
		placeholder: "For example: Papers/Reading note.md",
		value: "Papers/Reading note.md",
	});

	const fileField = grid.createDiv({ cls: "picbutler-sub-imagebed-field" });
	fileField.createEl("label", {
		text: "File path",
		cls: "picbutler-sub-imagebed-field-label",
	});
	const fileInput = fileField.createEl("input", {
		type: "text",
		cls: "picbutler-sub-imagebed-field-input",
		placeholder: "For example: Inbox/diagram.png",
		value: "Inbox/diagram.png",
	});

	const resultEl = body.createDiv({ cls: "picbutler-route-result" });

	const refresh = (): void => {
		resultEl.empty();
		const result = simulateRoute(plugin.settings, {
			filePath: fileInput.value,
			activeNotePath: noteInput.value,
		});

		const headerRow = resultEl.createDiv({ cls: "picbutler-route-result-row" });
		const badgeText =
			result.status === "route"
				? "Route"
				: result.status === "ignore"
					? "Ignore"
					: "Skipped";
		headerRow.createSpan({
			text: badgeText,
			cls: `picbutler-route-badge is-${result.status}`,
		});
		if (result.targetPath) {
			headerRow.createEl("code", {
				text: result.targetPath,
				cls: "picbutler-route-target",
			});
		}
		resultEl.createDiv({
			text: result.reason,
			cls: "picbutler-route-reason",
		});

		if (result.parseErrors.length > 0) {
			const errBox = resultEl.createDiv({ cls: "picbutler-field-error" });
			errBox.setText(`Advanced rules warning: ${result.parseErrors[0]}`);
		}
	};

	noteInput.addEventListener("input", refresh);
	fileInput.addEventListener("input", refresh);
	details.addEventListener("toggle", () => {
		if (details.open) {
			refresh();
		}
	});

	refresh();
	return { refresh };
}

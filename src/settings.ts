import { App, PluginSettingTab, setIcon, Setting } from "obsidian";
import PicButlerPlugin from "./main";
import { FolderSuggest } from "./ui/folder-suggest";
import { renderRouteTester, RouteTesterController } from "./ui/settings-route-tester";
import { renderSubImageBedsSection } from "./ui/settings-sub-imagebeds";
import { LogLevel } from "./utils/logger";
import { parseRouteRules } from "./utils/routing";
import { parseAllowedExtensions, previewNamingRule } from "./utils/settings-helpers";
import { SubImageBedSettings } from "./utils/sub-imagebeds";
import { validateImageBedPath, validateNamingRule } from "./utils/validation";
import { BrowserPrefs, DEFAULT_BROWSER_PREFS } from "./ui/image-bed/prefs";

export interface PicButlerSettings {
	imageBedPath: string;
	namingRule: string;
	autoProcessPasted: boolean;
	allowedExtensions: string[];
	enableGui: boolean;
	browserPrefs: BrowserPrefs;
	logLevel: LogLevel;
	safetyBufferMinutes: number;
	excludePatterns: string[];
	routeRulesText: string;
	subImageBeds: SubImageBedSettings[];
	selectedImageBedId: string | null;
}

export const DEFAULT_SETTINGS: PicButlerSettings = {
	imageBedPath: "PicButler",
	namingRule: "{{date}}_{{originalname}}",
	autoProcessPasted: true,
	allowedExtensions: ["png", "jpg", "jpeg", "gif", "svg", "webp", "mp4", "webm", "ogg", "mp3", "wav", "pdf"],
	enableGui: true,
	browserPrefs: { ...DEFAULT_BROWSER_PREFS, collapsedSections: [] },
	logLevel: LogLevel.WARN,
	safetyBufferMinutes: 1,
	excludePatterns: [],
	routeRulesText: "",
	subImageBeds: [],
	selectedImageBedId: null,
};

function createInlineError(setting: Setting): HTMLElement {
	return setting.descEl.createDiv({ cls: "picbutler-field-error is-hidden" });
}

function setInlineError(errorEl: HTMLElement, inputEl: HTMLElement, message: string | null): void {
	if (message) {
		errorEl.setText(message);
		errorEl.removeClass("is-hidden");
		inputEl.addClass("is-invalid");
	} else {
		errorEl.setText("");
		errorEl.addClass("is-hidden");
		inputEl.removeClass("is-invalid");
	}
}

export class PicButlerSettingTab extends PluginSettingTab {
	plugin: PicButlerPlugin;

	constructor(app: App, plugin: PicButlerPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	display(): void {
		const { containerEl } = this;
		const activeEl = document.activeElement;
		if (activeEl instanceof HTMLElement && containerEl.contains(activeEl)) {
			activeEl.blur();
		}
		containerEl.empty();

		let routeTester: RouteTesterController | null = null;
		const notifyRoutingChanged = (): void => {
			routeTester?.refresh();
		};

		// 1. Storage & naming
		new Setting(containerEl).setName("Storage & naming").setHeading();

		let namingPreviewCode: HTMLElement | null = null;
		const updateNamingPreview = (draftRule?: string, draftBedPath?: string): void => {
			if (!namingPreviewCode) {
				return;
			}
			const preview = previewNamingRule(
				draftRule ?? this.plugin.settings.namingRule,
				draftBedPath ?? this.plugin.settings.imageBedPath
			);
			namingPreviewCode.setText(preview);
		};

		const imageBedSetting = new Setting(containerEl)
			.setName("Image bed path")
			.setDesc("Main folder where media files are stored. Files that do not match a sub-imagebed route here.");
		const imageBedError = createInlineError(imageBedSetting);
		imageBedSetting.addText((text) => {
			text.setPlaceholder("For example: picbutler").setValue(this.plugin.settings.imageBedPath);

			text.inputEl.addEventListener("input", () => {
				setInlineError(imageBedError, text.inputEl, null);
				updateNamingPreview(undefined, text.inputEl.value);
			});

			const commit = async (): Promise<void> => {
				const raw = text.inputEl.value.trim();
				const validated = validateImageBedPath(raw);
				if (raw !== validated) {
					setInlineError(
						imageBedError,
						text.inputEl,
						`Path cannot be empty, absolute, or contain '..'. Reset to "${validated}".`
					);
					text.setValue(validated);
				} else {
					setInlineError(imageBedError, text.inputEl, null);
				}
				this.plugin.settings.imageBedPath = validated;
				updateNamingPreview();
				await this.plugin.saveSettings();
				notifyRoutingChanged();
			};

			new FolderSuggest(this.app, text.inputEl, () => void commit());

			text.inputEl.addEventListener("blur", () => void commit());
			text.inputEl.addEventListener("keydown", (event) => {
				if (event.key === "Enter") {
					event.preventDefault();
					void commit();
				}
			});
		});

		const namingSetting = new Setting(containerEl)
			.setName("Naming rule")
			.setDesc("Rename files with / for subfolders. Click a placeholder below to insert it.");
		const placeholderRow = namingSetting.descEl.createDiv({ cls: "picbutler-placeholder-chips" });
		const previewLine = namingSetting.descEl.createDiv({ cls: "picbutler-naming-preview" });
		previewLine.createSpan({ text: "Preview: ", cls: "picbutler-naming-preview-label" });
		namingPreviewCode = previewLine.createEl("code", { cls: "picbutler-naming-preview-code" });
		const namingError = createInlineError(namingSetting);

		namingSetting.addText((text) => {
			text.setPlaceholder("{{date}}_{{originalname}}").setValue(this.plugin.settings.namingRule);

			text.inputEl.addEventListener("input", () => {
				setInlineError(namingError, text.inputEl, null);
				updateNamingPreview(text.inputEl.value);
			});

			const commit = async (): Promise<void> => {
				const raw = text.inputEl.value.trim();
				const validated = validateNamingRule(raw);
				if (raw !== validated) {
					setInlineError(
						namingError,
						text.inputEl,
						`Naming rule cannot be empty or contain '..'. Reset to "${validated}".`
					);
					text.setValue(validated);
				} else {
					setInlineError(namingError, text.inputEl, null);
				}
				this.plugin.settings.namingRule = validated;
				updateNamingPreview();
				await this.plugin.saveSettings();
			};

			const placeholders = ["{{date}}", "{{time}}", "{{originalname}}", "{{notename}}", "{{rand}}"];
			for (const token of placeholders) {
				const chip = placeholderRow.createEl("button", {
					cls: "picbutler-placeholder-chip",
					text: token,
					attr: { type: "button", title: `Insert ${token}` },
				});
				chip.addEventListener("mousedown", (event) => {
					event.preventDefault();
				});
				chip.addEventListener("click", () => {
					const input = text.inputEl;
					const start = input.selectionStart ?? input.value.length;
					const end = input.selectionEnd ?? input.value.length;
					const nextVal = `${input.value.slice(0, start)}${token}${input.value.slice(end)}`;
					text.setValue(nextVal);
					input.focus();
					const caret = start + token.length;
					input.setSelectionRange(caret, caret);
					updateNamingPreview(nextVal);
					void commit();
				});
			}

			text.inputEl.addEventListener("blur", () => void commit());
			text.inputEl.addEventListener("keydown", (event) => {
				if (event.key === "Enter") {
					event.preventDefault();
					void commit();
				}
			});
		});
		updateNamingPreview();

		// 2. Routing & sub-imagebeds
		new Setting(containerEl)
			.setName("Routing & sub-imagebeds")
			.setDesc("Evaluation order: protected patterns → sub-imagebeds (top to bottom) → advanced rules → main image bed.")
			.setHeading();

		renderSubImageBedsSection(containerEl, {
			app: this.app,
			plugin: this.plugin,
			onSettingsMutated: notifyRoutingChanged,
		});

		this.renderAdvancedRoutingSection(containerEl, notifyRoutingChanged);
		routeTester = renderRouteTester(containerEl, this.plugin);

		// 3. Automation & media
		new Setting(containerEl).setName("Automation & media").setHeading();

		new Setting(containerEl)
			.setName("Move pasted or dropped images automatically")
			.setDesc(
				"Automatically move files pasted or dropped into the active note. To move existing linked attachments, run the 'organize all attachments in current note' command."
			)
			.addToggle((toggle) =>
				toggle.setValue(this.plugin.settings.autoProcessPasted).onChange(async (value) => {
					this.plugin.settings.autoProcessPasted = value;
					await this.plugin.saveSettings();
				})
			);

		const extSetting = new Setting(containerEl)
			.setName("Allowed extensions")
			.setDesc("Comma-separated file extensions to manage. Letters and numbers only, without dots.");
		const extError = createInlineError(extSetting);
		extSetting.addText((text) => {
			text.setValue(this.plugin.settings.allowedExtensions.join(", "));

			text.inputEl.addEventListener("input", () => {
				setInlineError(extError, text.inputEl, null);
			});

			const commit = async (): Promise<void> => {
				const parsed = parseAllowedExtensions(text.inputEl.value);
				if (parsed.extensions.length === 0) {
					setInlineError(
						extError,
						text.inputEl,
						"Enter at least one valid extension (letters and numbers only). Keeping previous value."
					);
					text.setValue(this.plugin.settings.allowedExtensions.join(", "));
					return;
				}
				if (parsed.invalid.length > 0) {
					setInlineError(extError, text.inputEl, `Ignored invalid extensions: ${parsed.invalid.join(", ")}.`);
				} else {
					setInlineError(extError, text.inputEl, null);
				}
				this.plugin.settings.allowedExtensions = parsed.extensions;
				text.setValue(parsed.extensions.join(", "));
				await this.plugin.saveSettings();
				notifyRoutingChanged();
			};

			text.inputEl.addEventListener("blur", () => void commit());
			text.inputEl.addEventListener("keydown", (event) => {
				if (event.key === "Enter") {
					event.preventDefault();
					void commit();
				}
			});
		});

		new Setting(containerEl)
			.setName("Protected file patterns")
			.setDesc("Comma-separated glob patterns for files that should never be moved, reorganized, or deleted.")
			.addText((text) => {
				text
					.setPlaceholder("For example: archive/**, templates/**")
					.setValue(this.plugin.settings.excludePatterns.join(", "));
				const commit = async (): Promise<void> => {
					this.plugin.settings.excludePatterns = text.inputEl.value
						.split(",")
						.map((segment) => segment.trim())
						.filter((segment) => segment.length > 0);
					await this.plugin.saveSettings();
					notifyRoutingChanged();
				};
				text.inputEl.addEventListener("blur", () => void commit());
				text.inputEl.addEventListener("keydown", (event) => {
					if (event.key === "Enter") {
						event.preventDefault();
						void commit();
					}
				});
			});

		// 4. Safety & display
		new Setting(containerEl).setName("Safety & display").setHeading();

		const bufferSetting = new Setting(containerEl)
			.setName("Safety buffer")
			.setDesc("Wait this many minutes before deleting recently modified files (0–60) to prevent accidental deletion during active editing.");
		const bufferError = createInlineError(bufferSetting);
		bufferSetting.addText((text) => {
			text.setPlaceholder("1").setValue(String(this.plugin.settings.safetyBufferMinutes));

			text.inputEl.addEventListener("input", () => {
				setInlineError(bufferError, text.inputEl, null);
			});

			const commit = async (): Promise<void> => {
				const raw = text.inputEl.value.trim();
				const minutes = Number.parseInt(raw, 10);
				if (/^\d+$/.test(raw) && !Number.isNaN(minutes) && minutes >= 0 && minutes <= 60) {
					setInlineError(bufferError, text.inputEl, null);
					this.plugin.settings.safetyBufferMinutes = minutes;
					text.setValue(String(minutes));
					await this.plugin.saveSettings();
				} else {
					setInlineError(
						bufferError,
						text.inputEl,
						`Safety buffer must be a whole number between 0 and 60. Reset to ${this.plugin.settings.safetyBufferMinutes}.`
					);
					text.setValue(String(this.plugin.settings.safetyBufferMinutes));
				}
			};

			text.inputEl.addEventListener("blur", () => void commit());
			text.inputEl.addEventListener("keydown", (event) => {
				if (event.key === "Enter") {
					event.preventDefault();
					void commit();
				}
			});
		});

		new Setting(containerEl)
			.setName("Enable GUI")
			.setDesc("Show the image bed browser view and ribbon button.")
			.addToggle((toggle) =>
				toggle.setValue(this.plugin.settings.enableGui).onChange(async (value) => {
					this.plugin.settings.enableGui = value;
					await this.plugin.saveSettings();
				})
			);

		new Setting(containerEl)
			.setName("Log level")
			.setDesc("Control logging verbosity. Debug shows all messages. Error shows only errors.")
			.addDropdown((dropdown) =>
				dropdown
					.addOption(String(LogLevel.DEBUG), "Debug")
					.addOption(String(LogLevel.INFO), "Info")
					.addOption(String(LogLevel.WARN), "Warning")
					.addOption(String(LogLevel.ERROR), "Error")
					.addOption(String(LogLevel.NONE), "None")
					.setValue(String(this.plugin.settings.logLevel))
					.onChange(async (value) => {
						this.plugin.settings.logLevel = Number.parseInt(value, 10) as LogLevel;
						await this.plugin.saveSettings();
					})
			);

		// Prevent auto-focus that triggers suggestion popups on initial open
		setTimeout(() => {
			const focused = document.activeElement;
			if (focused instanceof HTMLElement && containerEl.contains(focused)) {
				focused.blur();
			}
		}, 0);
	}

	private renderAdvancedRoutingSection(
		containerEl: HTMLElement,
		onRoutingChanged: () => void
	): void {
		const details = containerEl.createEl("details", { cls: "picbutler-settings-details" });
		if (this.plugin.settings.routeRulesText.trim().length > 0) {
			details.open = true;
		}
		const summary = details.createEl("summary", { cls: "picbutler-settings-details-summary" });
		const icon = summary.createSpan({ cls: "picbutler-settings-details-icon" });
		setIcon(icon, "code");
		summary.createSpan({ text: "Advanced routing rules" });

		const body = details.createDiv({ cls: "picbutler-advanced-routing-body" });
		body.createEl("p", {
			cls: "picbutler-route-tester-desc",
			text: "Optional. One rule per line, evaluated after sub-imagebeds. Supported matchers: note:<glob>, path:<glob>, name:<regex>. Targets can be a folder path or 'ignore'.",
		});

		const textarea = body.createEl("textarea", {
			cls: "picbutler-route-rules-textarea",
			attr: {
				rows: "4",
				spellcheck: "false",
				placeholder: [
					"note:Papers/** -> Papers/_assets",
					"name:^paper-.* -> Papers/_assets",
					"path:Templates/** -> ignore",
				].join("\n"),
			},
		});
		textarea.value = this.plugin.settings.routeRulesText;

		const errorEl = body.createDiv({ cls: "picbutler-field-error is-hidden" });
		const checkSyntax = (): void => {
			const parsed = parseRouteRules(textarea.value);
			if (parsed.errors.length > 0) {
				setInlineError(errorEl, textarea, parsed.errors.join(" "));
			} else {
				setInlineError(errorEl, textarea, null);
			}
		};
		checkSyntax();

		textarea.addEventListener("input", () => {
			checkSyntax();
		});
		textarea.addEventListener("change", () => {
			void (async () => {
				this.plugin.settings.routeRulesText = textarea.value;
				checkSyntax();
				await this.plugin.saveSettings();
				onRoutingChanged();
			})();
		});
	}
}

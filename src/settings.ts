import { App, Notice, PluginSettingTab, setIcon, Setting } from "obsidian";
import PicButlerPlugin from "./main";
import { FolderSuggest } from "./ui/folder-suggest";
import { LogLevel } from "./utils/logger";
import {
	createSubImageBed,
	SubImageBedMatcherType,
	SubImageBedMediaScopeType,
	SubImageBedSettings,
} from "./utils/sub-imagebeds";
import { validateImageBedPath, validateNamingRule } from "./utils/validation";
import type { StackInteractionMode } from "./ui/image-bed/stack-interaction";

export interface PicButlerSettings {
	imageBedPath: string;
	namingRule: string;
	autoProcessPasted: boolean;
	allowedExtensions: string[];
	enableGui: boolean;
	stackInteractionMode: StackInteractionMode;
	logLevel: LogLevel;
	safetyBufferMinutes: number;
	useSystemTrash: boolean;
	excludePatterns: string[];
	routeRulesText: string;
	subImageBeds: SubImageBedSettings[];
	selectedImageBedId: string | null;
}

export function normalizeStackInteractionMode(value: unknown): StackInteractionMode {
	return value === "focus" || value === "push" ? value : "in-place";
}

export const DEFAULT_SETTINGS: PicButlerSettings = {
	imageBedPath: "PicButler",
	namingRule: "{{date}}_{{originalname}}",
	autoProcessPasted: true,
	allowedExtensions: ["png", "jpg", "jpeg", "gif", "svg", "webp", "mp4", "webm", "ogg", "mp3", "wav", "pdf"],
	enableGui: true,
	stackInteractionMode: "in-place",
	logLevel: LogLevel.WARN,
	safetyBufferMinutes: 1,
	useSystemTrash: false,
	excludePatterns: [],
	routeRulesText: "",
	subImageBeds: [],
	selectedImageBedId: null,
};

const SUB_IMAGE_BED_MATCHER_LABELS: Record<SubImageBedMatcherType, string> = {
	note: "Note path",
	path: "File path",
	name: "File name",
};

const SUB_IMAGE_BED_MEDIA_SCOPE_LABELS: Record<SubImageBedMediaScopeType, string> = {
	images: "Images only",
	"all-supported": "All supported media",
	custom: "Specific extensions",
};

export class PicButlerSettingTab extends PluginSettingTab {
	plugin: PicButlerPlugin;

	constructor(app: App, plugin: PicButlerPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	display(): void {
		const { containerEl } = this;
		// Prevent auto-focus of select elements when rebuilding the DOM
		const activeEl = document.activeElement;
		if (activeEl instanceof HTMLElement && containerEl.contains(activeEl)) {
			activeEl.blur();
		}
		containerEl.empty();

		new Setting(containerEl).setName("Organization").setHeading();

		new Setting(containerEl)
			.setName("Image bed path")
			.setDesc("Choose the main folder where media files are stored. Files that do not match a sub-imagebed route here.")
			.addText((text) => {
				new FolderSuggest(this.app, text.inputEl);
				text
					.setPlaceholder("For example: picbutler")
					.setValue(this.plugin.settings.imageBedPath)
					.onChange(async (value) => {
						const validated = validateImageBedPath(value);
						if (validated !== value) {
							new Notice(`Image bed path cannot contain '..' or be absolute. Reset to '${validated}'.`);
							text.setValue(validated);
						}
						this.plugin.settings.imageBedPath = validated;
						await this.plugin.saveSettings();
					});
			});

		new Setting(containerEl)
			.setName("Naming rule")
			.setDesc("Rename files with / for subfolders. Available placeholders: {{date}}, {{time}}, {{originalname}}, {{notename}}, {{rand}}.")
			.addText((text) =>
				text
					.setPlaceholder("{{date}}_{{originalname}}")
					.setValue(this.plugin.settings.namingRule)
					.onChange(async (value) => {
						const validated = validateNamingRule(value);
						if (validated !== value) {
							new Notice(`Naming rule cannot contain '..'. Reset to '${validated}'.`);
							text.setValue(validated);
						}
						this.plugin.settings.namingRule = validated;
						await this.plugin.saveSettings();
					})
				);

		new Setting(containerEl).setName("Automation").setHeading();

		new Setting(containerEl)
			.setName("Move pasted images automatically")
			.setDesc(
				"Only move files that are created right after you paste into the active note. Existing project attachments stay in place unless you run a command."
			)
			.addToggle((toggle) =>
				toggle.setValue(this.plugin.settings.autoProcessPasted).onChange(async (value) => {
					this.plugin.settings.autoProcessPasted = value;
					await this.plugin.saveSettings();
				})
			);

		new Setting(containerEl)
			.setName("Organize existing attachments manually")
			.setDesc(
				"Run the 'organize all attachments in current note' command from the command palette to move attachments that are already linked in a note."
			);

		new Setting(containerEl).setName("Media").setHeading();

		new Setting(containerEl)
			.setName("Allowed extensions")
			.setDesc("Use a comma-separated list of file extensions to handle. Letters and numbers only, without dots.")
			.addText((text) =>
				text
					.setValue(this.plugin.settings.allowedExtensions.join(","))
					.onChange(async (value) => {
						const extensions = value
							.split(",")
							.map((segment) => segment.trim().replace(/^\./, "").toLowerCase())
							.filter((segment) => /^[a-zA-Z0-9]{1,10}$/.test(segment));
						if (extensions.length === 0) {
							new Notice("No valid extensions found. Keeping the current settings.");
							return;
						}
						this.plugin.settings.allowedExtensions = extensions;
						await this.plugin.saveSettings();
					})
			);

		new Setting(containerEl)
			.setName("Protected file patterns")
			.setDesc("Use comma-separated glob patterns for files that picbutler should never move, reorganize, or delete.")
			.addText((text) =>
				text
					.setPlaceholder("For example: archive/**, templates/**")
					.setValue(this.plugin.settings.excludePatterns.join(", "))
					.onChange(async (value) => {
						this.plugin.settings.excludePatterns = value
							.split(",")
							.map((segment) => segment.trim())
							.filter((segment) => segment.length > 0);
						await this.plugin.saveSettings();
					})
			);

		this.renderSubImageBedsSection(containerEl);

		new Setting(containerEl)
			.setName("Advanced routing rules")
			.setDesc(
				[
					"Optional. Use one rule per line for cases not covered by sub-imagebeds. Supported matchers: note:<glob>, path:<glob>, name:<regex>.",
					"Targets can be an image bed path or 'ignore'. Example: note:Papers/** -> Papers/_assets",
				].join(" ")
			)
			.addTextArea((text) =>
				text
					.setPlaceholder(
						["note:Papers/** -> Papers/_assets", "name:^paper-.* -> Papers/_assets", "path:Templates/** -> ignore"].join("\n")
					)
					.setValue(this.plugin.settings.routeRulesText)
					.onChange(async (value) => {
						this.plugin.settings.routeRulesText = value;
						await this.plugin.saveSettings();
					})
			);

		new Setting(containerEl).setName("Safety").setHeading();

		new Setting(containerEl)
			.setName("Safety buffer")
			.setDesc("Wait this many minutes before deleting recently modified files to reduce accidental deletion during active editing.")
			.addText((text) =>
				text
					.setPlaceholder("1")
					.setValue(String(this.plugin.settings.safetyBufferMinutes))
					.onChange(async (value) => {
						const minutes = Number.parseInt(value, 10);
						if (!Number.isNaN(minutes) && minutes >= 0 && minutes <= 60) {
							this.plugin.settings.safetyBufferMinutes = minutes;
							await this.plugin.saveSettings();
						} else {
							new Notice("Safety buffer must be between 0 and 60 minutes.");
						}
					})
			);

		new Setting(containerEl)
			.setName("Use system trash")
			.setDesc("When enabled, deleted files go to the system trash. When disabled, files go to Obsidian's .trash folder.")
			.addToggle((toggle) =>
				toggle.setValue(this.plugin.settings.useSystemTrash).onChange(async (value) => {
					this.plugin.settings.useSystemTrash = value;
					await this.plugin.saveSettings();
				})
			);

		new Setting(containerEl).setName("Display").setHeading();

		new Setting(containerEl)
			.setName("Enable GUI")
			.setDesc("Show the image bed view in the left sidebar.")
			.addToggle((toggle) =>
				toggle.setValue(this.plugin.settings.enableGui).onChange(async (value) => {
					this.plugin.settings.enableGui = value;
					await this.plugin.saveSettings();
				})
			);

		new Setting(containerEl)
			.setName("Stack browsing style")
			.setDesc("Choose how stacks expand. In place opens after a short hover and pins on click; focus and push open on click.")
			.addDropdown((dropdown) =>
				dropdown
					.addOption("in-place", "In place — overlay without reflow")
					.addOption("focus", "Focus stage — browse in a dimmed stage")
					.addOption("push", "Push aside — expand and reflow stacks")
					.setValue(this.plugin.settings.stackInteractionMode)
					.onChange(async (value) => {
						this.plugin.settings.stackInteractionMode = normalizeStackInteractionMode(value);
						await this.plugin.saveSettings();
						this.plugin.refreshImageBedViews();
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

		// Prevent auto-focus that triggers suggestion popups or dropdowns on initial open
		setTimeout(() => {
			const activeEl = document.activeElement;
			if (activeEl instanceof HTMLElement && containerEl.contains(activeEl)) {
				activeEl.blur();
			}
		}, 0);
	}

	private renderSubImageBedsSection(containerEl: HTMLElement): void {
		const section = containerEl.createDiv({ cls: "picbutler-settings-section picbutler-sub-imagebeds-section" });
		const header = section.createDiv({ cls: "picbutler-settings-section-header" });
		const titleGroup = header.createDiv({ cls: "picbutler-settings-section-title" });
		const titleRow = titleGroup.createEl("div", { cls: "picbutler-settings-section-title-text" });
		const titleIcon = titleRow.createSpan({ cls: "picbutler-settings-section-icon" });
		setIcon(titleIcon, "layers");
		titleRow.appendText(" Sub-imagebeds");
		titleGroup.createEl("p", {
			text: "Create extra destinations, then define which notes or files route into each one.",
		});

		const addButton = header.createEl("button", {
			text: "+ add sub-imagebed",
			cls: "mod-cta picbutler-sub-imagebed-add",
		});
		addButton.addEventListener("click", () => {
			this.plugin.settings.subImageBeds.push(createSubImageBed());
			void this.plugin.saveSettings().then(() => this.display());
		});

		if (this.plugin.settings.subImageBeds.length === 0) {
			const emptyState = section.createDiv({ cls: "picbutler-sub-imagebed-empty" });
			emptyState.createEl("strong", { text: "No sub-imagebeds yet" });
			emptyState.createEl("span", {
				text: "Files that do not match a sub-imagebed continue to use the main image bed.",
			});
			return;
		}

		const list = section.createDiv({ cls: "picbutler-sub-imagebed-list" });
		for (const subImageBed of this.plugin.settings.subImageBeds) {
			this.renderSubImageBedSettings(list, subImageBed);
		}
	}

	private renderSubImageBedSettings(containerEl: HTMLElement, subImageBed: SubImageBedSettings): void {
		const section = containerEl.createDiv({ cls: "picbutler-sub-imagebed-card" });
		if (!subImageBed.enabled) {
			section.addClass("is-disabled");
		}
		const summary = this.getSubImageBedSummary(subImageBed);
		const ruleCount = this.getActiveCollectionRuleCount(subImageBed);

		const headerSetting = new Setting(section)
			.setName(subImageBed.name || "Sub-imagebed")
			.setDesc(summary)
			.addToggle((toggle) =>
				toggle.setValue(subImageBed.enabled).onChange(async (value) => {
					subImageBed.enabled = value;
					await this.plugin.saveSettings();
					this.display();
				})
			)
			.addButton((button) =>
				button
					.setButtonText("Remove")
					.setWarning()
					.onClick(async () => {
						this.plugin.settings.subImageBeds = this.plugin.settings.subImageBeds.filter((item) => item.id !== subImageBed.id);
						await this.plugin.saveSettings();
						this.display();
					})
			);
		headerSetting.settingEl.addClass("picbutler-sub-imagebed-card-header");
		headerSetting.settingEl.addClass("picbutler-sub-imagebed-card-header-clickable");
		headerSetting.settingEl.setAttribute("aria-expanded", String(!subImageBed.collapsed));
		headerSetting.nameEl.addClass("picbutler-sub-imagebed-title");
		const chevron = headerSetting.nameEl.createSpan({
			cls: `picbutler-sub-imagebed-chevron${subImageBed.collapsed ? " is-collapsed" : ""}`,
		});
		setIcon(chevron, "chevron-down");
		headerSetting.infoEl.addClass("picbutler-sub-imagebed-header-info");

		// Inline badges inside header info
		const badgeRow = headerSetting.infoEl.createDiv({ cls: "picbutler-sub-imagebed-header-badges" });
		badgeRow.createSpan({
			text: subImageBed.enabled ? "Enabled" : "Disabled",
			cls: `picbutler-sub-imagebed-header-badge ${subImageBed.enabled ? "is-enabled" : "is-disabled"}`,
		});
		badgeRow.createSpan({
			text: `${ruleCount} rule${ruleCount === 1 ? "" : "s"}`,
			cls: "picbutler-sub-imagebed-header-badge",
		});
		if (subImageBed.protectedPatterns.length > 0) {
			badgeRow.createSpan({
				text: `${subImageBed.protectedPatterns.length} protected`,
				cls: "picbutler-sub-imagebed-header-badge",
			});
		}

		headerSetting.settingEl.addEventListener("click", (event) => {
			const target = event.target;
			if (!(target instanceof HTMLElement)) {
				return;
			}
			if (target.closest(".setting-item-control")) {
				return;
			}
			void this.toggleSubImageBedCollapsed(subImageBed);
		});

		const content = section.createDiv({
			cls: `picbutler-sub-imagebed-card-content${subImageBed.collapsed ? " is-collapsed" : ""}`,
		});

		const body = content.createDiv({
			cls: "picbutler-sub-imagebed-card-body",
		});
		this.renderSubImageBedBasics(body, subImageBed);
		this.renderSubImageBedCollectionRules(body, subImageBed);
		this.renderSubImageBedProtection(body, subImageBed);
	}

	private renderSubImageBedBasics(containerEl: HTMLElement, subImageBed: SubImageBedSettings): void {
		const section = containerEl.createDiv({ cls: "picbutler-sub-imagebed-panel" });
		new Setting(section).setName("Destination").setHeading();

		const fields = section.createDiv({ cls: "picbutler-sub-imagebed-fields" });

		// Name field
		const nameField = fields.createDiv({ cls: "picbutler-sub-imagebed-field" });
		nameField.createEl("label", { text: "Name", cls: "picbutler-sub-imagebed-field-label" });
		nameField.createEl("span", { text: "Used to identify this sub-imagebed in settings.", cls: "picbutler-sub-imagebed-field-desc" });
		const nameInput = nameField.createEl("input", {
			type: "text",
			cls: "picbutler-sub-imagebed-field-input",
			placeholder: "For example: Papers",
			value: subImageBed.name,
		});
		nameInput.addEventListener("change", () => {
			void (async () => {
				subImageBed.name = nameInput.value.trim();
				await this.plugin.saveSettings();
			})();
		});

		// Path field
		const pathField = fields.createDiv({ cls: "picbutler-sub-imagebed-field" });
		pathField.createEl("label", { text: "Path", cls: "picbutler-sub-imagebed-field-label" });
		pathField.createEl("span", { text: "Files routed here are stored in this folder.", cls: "picbutler-sub-imagebed-field-desc" });
		const pathInput = pathField.createEl("input", {
			type: "text",
			cls: "picbutler-sub-imagebed-field-input",
			placeholder: "For example: Papers/_assets",
			value: subImageBed.path,
		});
		new FolderSuggest(this.app, pathInput);
		let draftPath = subImageBed.path;
		pathInput.addEventListener("input", () => {
			draftPath = pathInput.value;
		});
		const commitPath = async () => {
			const validated = validateImageBedPath(draftPath);
			if (validated !== draftPath.trim()) {
				new Notice(`Sub-imagebed path cannot contain '..' or be absolute. Reset to '${validated}'.`);
			}
			subImageBed.path = validated;
			pathInput.value = validated;
			await this.plugin.saveSettings();
			this.display();
		};
		pathInput.addEventListener("blur", () => {
			void commitPath();
		});
		pathInput.addEventListener("keydown", (event) => {
			if (event.key === "Enter") {
				event.preventDefault();
				void commitPath();
			}
		});
	}

	private renderSubImageBedCollectionRules(containerEl: HTMLElement, subImageBed: SubImageBedSettings): void {
		const section = containerEl.createDiv({ cls: "picbutler-sub-imagebed-panel" });
		const header = section.createDiv({ cls: "picbutler-sub-imagebed-panel-header" });
		new Setting(header).setName("Collect files").setHeading();
		header.createEl("span", {
			text: "Rules are checked top to bottom. Any match routes into this sub-imagebed, and each rule can limit which media it applies to.",
		});

		for (const [index, rule] of subImageBed.collectionRules.entries()) {
			const ruleRow = section.createDiv({ cls: "picbutler-rule-row" });

			// Rule header: number + remove
			const ruleHeader = ruleRow.createDiv({ cls: "picbutler-rule-header" });
			ruleHeader.createEl("span", { cls: "picbutler-rule-number", text: `Rule ${index + 1}` });
			const removeBtn = ruleHeader.createEl("button", {
				cls: "picbutler-rule-remove",
				attr: { "aria-label": "Remove rule" },
			});
			setIcon(removeBtn, "trash-2");
			removeBtn.disabled = subImageBed.collectionRules.length <= 1;
			removeBtn.addEventListener("click", () => {
				void (async () => {
					subImageBed.collectionRules.splice(index, 1);
					await this.plugin.saveSettings();
					this.display();
				})();
			});

			// Config row: match type + media scope
			const configRow = ruleRow.createDiv({ cls: "picbutler-rule-config" });

			const matchWrapper = configRow.createDiv({ cls: "picbutler-rule-select-wrapper" });
			matchWrapper.createEl("label", { text: "Match", cls: "picbutler-rule-select-label" });
			const matchSelect = matchWrapper.createEl("select", { cls: "dropdown" });
			for (const [value, label] of Object.entries(SUB_IMAGE_BED_MATCHER_LABELS)) {
				matchSelect.createEl("option", { text: label, value });
			}
			matchSelect.value = rule.type;
			matchSelect.addEventListener("change", () => {
				void (async () => {
					rule.type = matchSelect.value as SubImageBedMatcherType;
					await this.plugin.saveSettings();
					this.display();
				})();
			});

			const scopeWrapper = configRow.createDiv({ cls: "picbutler-rule-select-wrapper" });
			scopeWrapper.createEl("label", { text: "Media", cls: "picbutler-rule-select-label" });
			const scopeSelect = scopeWrapper.createEl("select", { cls: "dropdown" });
			for (const [value, label] of Object.entries(SUB_IMAGE_BED_MEDIA_SCOPE_LABELS)) {
				scopeSelect.createEl("option", { text: label, value });
			}
			scopeSelect.value = rule.mediaScope;
			scopeSelect.addEventListener("change", () => {
				void (async () => {
					rule.mediaScope = scopeSelect.value as SubImageBedMediaScopeType;
					if (rule.mediaScope !== "custom") {
						rule.extensions = [];
					}
					await this.plugin.saveSettings();
					this.display();
				})();
			});

			// Pattern row
			const patternRow = ruleRow.createDiv({ cls: "picbutler-rule-pattern" });
			const patternInput = patternRow.createEl("input", {
				type: "text",
				cls: "picbutler-rule-pattern-input",
				placeholder: this.getCollectionRulePlaceholder(rule.type),
				value: rule.pattern,
			});
			patternInput.addEventListener("change", () => {
				void (async () => {
					rule.pattern = patternInput.value.trim();
					await this.plugin.saveSettings();
				})();
			});

			if (rule.mediaScope === "custom") {
				const extRow = ruleRow.createDiv({ cls: "picbutler-rule-extensions" });
				extRow.createEl("span", { cls: "picbutler-rule-ext-label", text: "Extensions" });
				const extInput = extRow.createEl("input", {
					type: "text",
					cls: "picbutler-rule-ext-input",
					placeholder: "png, jpg, webp",
					value: rule.extensions.join(", "),
				});
				extInput.addEventListener("change", () => {
					void (async () => {
						rule.extensions = extInput.value
							.split(",")
							.map((segment) => segment.trim().replace(/^\./, "").toLowerCase())
							.filter((segment) => /^[a-z0-9]{1,10}$/.test(segment));
						await this.plugin.saveSettings();
					})();
				});
			}
		}

		const addRuleRow = section.createDiv({ cls: "picbutler-rule-add-row" });
		const addBtn = addRuleRow.createEl("button", {
			text: "+ add rule",
			cls: "mod-cta",
		});
		addBtn.addEventListener("click", () => {
			void (async () => {
				subImageBed.collectionRules.push({ type: "note", pattern: "", mediaScope: "images", extensions: [] });
				await this.plugin.saveSettings();
				this.display();
			})();
		});
	}

	private renderSubImageBedProtection(containerEl: HTMLElement, subImageBed: SubImageBedSettings): void {
		const section = containerEl.createDiv({ cls: "picbutler-sub-imagebed-panel" });
		const header = section.createDiv({ cls: "picbutler-sub-imagebed-panel-header" });
		new Setting(header).setName("Protection").setHeading();
		header.createEl("span", {
			text: "Optional patterns that should be ignored before this sub-imagebed collects files.",
		});

		const fields = section.createDiv({ cls: "picbutler-sub-imagebed-fields" });
		const patternField = fields.createDiv({ cls: "picbutler-sub-imagebed-field" });
		patternField.createEl("label", { text: "Protected file patterns", cls: "picbutler-sub-imagebed-field-label" });
		patternField.createEl("span", { text: "Use comma-separated file path patterns.", cls: "picbutler-sub-imagebed-field-desc" });
		const patternInput = patternField.createEl("input", {
			type: "text",
			cls: "picbutler-sub-imagebed-field-input",
			placeholder: "For example: Papers/Templates/**",
			value: subImageBed.protectedPatterns.join(", "),
		});
		patternInput.addEventListener("change", () => {
			void (async () => {
				subImageBed.protectedPatterns = patternInput.value
					.split(",")
					.map((segment) => segment.trim())
					.filter((segment) => segment.length > 0);
				await this.plugin.saveSettings();
			})();
		});
	}

	private getSubImageBedSummary(subImageBed: SubImageBedSettings): string {
		return subImageBed.path.trim() || "No path set";
	}

	private async toggleSubImageBedCollapsed(subImageBed: SubImageBedSettings): Promise<void> {
		subImageBed.collapsed = !subImageBed.collapsed;
		await this.plugin.saveSettings();
		this.display();
	}

	private getActiveCollectionRuleCount(subImageBed: SubImageBedSettings): number {
		return subImageBed.collectionRules.filter((rule) => rule.pattern.trim().length > 0).length;
	}

	private getCollectionRulePlaceholder(type: SubImageBedMatcherType): string {
		if (type === "note") {
			return "For example: Papers/**";
		}
		if (type === "path") {
			return "For example: Inbox/**";
		}
		return "For example: ^paper-.*";
	}
}

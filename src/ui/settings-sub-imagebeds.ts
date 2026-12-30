import { App, setIcon, Setting } from "obsidian";
import type PicButlerPlugin from "../main";
import { ConfirmationModal } from "./confirmation-modal";
import { FolderSuggest } from "./folder-suggest";
import {
	createSubImageBed,
	SubImageBedMatcherType,
	SubImageBedMediaScopeType,
	SubImageBedSettings,
} from "../utils/sub-imagebeds";
import { parseAllowedExtensions, validateRegexPattern } from "../utils/settings-helpers";
import { validateImageBedPath } from "../utils/validation";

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

export interface SubImageBedsSectionOptions {
	app: App;
	plugin: PicButlerPlugin;
	onSettingsMutated: () => void;
}

/**
 * Renders the Sub-imagebeds management section with local DOM updates,
 * inline validation, reordering, and delete confirmation.
 */
export function renderSubImageBedsSection(
	containerEl: HTMLElement,
	options: SubImageBedsSectionOptions
): void {
	const { plugin } = options;
	const section = containerEl.createDiv({ cls: "picbutler-settings-section picbutler-sub-imagebeds-section" });
	const header = section.createDiv({ cls: "picbutler-settings-section-header" });
	const titleGroup = header.createDiv({ cls: "picbutler-settings-section-title" });
	const titleRow = titleGroup.createEl("div", { cls: "picbutler-settings-section-title-text" });
	const titleIcon = titleRow.createSpan({ cls: "picbutler-settings-section-icon" });
	setIcon(titleIcon, "layers");
	titleRow.appendText(" Sub-imagebeds");
	titleGroup.createEl("p", {
		text: "Create extra destinations checked from top to bottom. Files that do not match route to the main image bed.",
	});

	const listHost = section.createDiv({ cls: "picbutler-sub-imagebed-host" });

	const renderList = (): void => {
		listHost.empty();
		const beds = plugin.settings.subImageBeds;
		if (beds.length === 0) {
			const emptyState = listHost.createDiv({ cls: "picbutler-sub-imagebed-empty" });
			emptyState.createEl("strong", { text: "No sub-imagebeds yet" });
			emptyState.createEl("span", {
				text: "Files that do not match a sub-imagebed continue to use the main image bed.",
			});
			return;
		}

		const list = listHost.createDiv({ cls: "picbutler-sub-imagebed-list" });
		for (const [index, subImageBed] of beds.entries()) {
			renderSubImageBedCard(list, subImageBed, index, beds.length, options, renderList);
		}
	};

	const addButton = header.createEl("button", {
		text: "Add sub-imagebed",
		cls: "mod-cta picbutler-sub-imagebed-add",
	});
	addButton.addEventListener("click", () => {
		plugin.settings.subImageBeds.push(createSubImageBed());
		void plugin.saveSettings().then(() => {
			options.onSettingsMutated();
			renderList();
		});
	});

	renderList();
}

function renderSubImageBedCard(
	containerEl: HTMLElement,
	subImageBed: SubImageBedSettings,
	index: number,
	total: number,
	options: SubImageBedsSectionOptions,
	rerenderList: () => void
): void {
	const { app, plugin, onSettingsMutated } = options;
	const card = containerEl.createDiv({ cls: "picbutler-sub-imagebed-card" });
	card.toggleClass("is-disabled", !subImageBed.enabled);

	const headerSetting = new Setting(card)
		.setName(subImageBed.name || "Sub-imagebed")
		.setDesc(getSubImageBedSummary(subImageBed));

	// Reorder buttons (only shown when there is more than 1 sub-imagebed)
	if (total > 1) {
		headerSetting.addExtraButton((btn) =>
			btn
				.setIcon("arrow-up")
				.setTooltip("Move up")
				.setDisabled(index === 0)
				.onClick(() => {
					if (index <= 0) {
						return;
					}
					const beds = plugin.settings.subImageBeds;
					const prev = beds[index - 1];
					const curr = beds[index];
					if (!prev || !curr) {
						return;
					}
					beds[index - 1] = curr;
					beds[index] = prev;
					void plugin.saveSettings().then(() => {
						onSettingsMutated();
						rerenderList();
					});
				})
		);
		headerSetting.addExtraButton((btn) =>
			btn
				.setIcon("arrow-down")
				.setTooltip("Move down")
				.setDisabled(index === total - 1)
				.onClick(() => {
					if (index >= total - 1) {
						return;
					}
					const beds = plugin.settings.subImageBeds;
					const curr = beds[index];
					const next = beds[index + 1];
					if (!curr || !next) {
						return;
					}
					beds[index] = next;
					beds[index + 1] = curr;
					void plugin.saveSettings().then(() => {
						onSettingsMutated();
						rerenderList();
					});
				})
		);
	}

	headerSetting
		.addToggle((toggle) =>
			toggle.setValue(subImageBed.enabled).onChange(async (value) => {
				subImageBed.enabled = value;
				card.toggleClass("is-disabled", !value);
				syncHeaderMeta();
				await plugin.saveSettings();
				onSettingsMutated();
			})
		)
		.addButton((button) =>
			button
				.setButtonText("Remove")
				.setWarning()
				.onClick(() => {
					const label = subImageBed.name.trim() || subImageBed.path.trim() || "this sub-imagebed";
					new ConfirmationModal(
						app,
						`Remove sub-imagebed "${label}" and its collection rules? Existing files in the folder will not be deleted.`,
						async () => {
							plugin.settings.subImageBeds = plugin.settings.subImageBeds.filter(
								(item) => item.id !== subImageBed.id
							);
							await plugin.saveSettings();
							onSettingsMutated();
							rerenderList();
						}
					).open();
				})
		);

	headerSetting.settingEl.addClass("picbutler-sub-imagebed-card-header");
	headerSetting.settingEl.addClass("picbutler-sub-imagebed-card-header-clickable");
	headerSetting.settingEl.setAttribute("aria-expanded", String(!subImageBed.collapsed));
	headerSetting.nameEl.addClass("picbutler-sub-imagebed-title");
	headerSetting.infoEl.addClass("picbutler-sub-imagebed-header-info");

	// Rebuild nameEl with a stable title span + chevron so we can update text without recreating chevron
	headerSetting.nameEl.empty();
	const titleTextEl = headerSetting.nameEl.createSpan({
		text: subImageBed.name || "Sub-imagebed",
	});
	const chevron = headerSetting.nameEl.createSpan({
		cls: `picbutler-sub-imagebed-chevron${subImageBed.collapsed ? " is-collapsed" : ""}`,
	});
	setIcon(chevron, "chevron-down");

	const badgeRow = headerSetting.infoEl.createDiv({ cls: "picbutler-sub-imagebed-header-badges" });

	const syncHeaderMeta = (): void => {
		titleTextEl.setText(subImageBed.name.trim() || "Sub-imagebed");
		headerSetting.descEl.setText(getSubImageBedSummary(subImageBed));
		badgeRow.empty();
		badgeRow.createSpan({
			text: subImageBed.enabled ? "Enabled" : "Disabled",
			cls: `picbutler-sub-imagebed-header-badge ${subImageBed.enabled ? "is-enabled" : "is-disabled"}`,
		});
		const ruleCount = getActiveCollectionRuleCount(subImageBed);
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
	};

	syncHeaderMeta();

	const content = card.createDiv({
		cls: `picbutler-sub-imagebed-card-content${subImageBed.collapsed ? " is-collapsed" : ""}`,
	});

	headerSetting.settingEl.addEventListener("click", (event) => {
		const target = event.target;
		if (!(target instanceof HTMLElement) || target.closest(".setting-item-control")) {
			return;
		}
		subImageBed.collapsed = !subImageBed.collapsed;
		headerSetting.settingEl.setAttribute("aria-expanded", String(!subImageBed.collapsed));
		chevron.toggleClass("is-collapsed", Boolean(subImageBed.collapsed));
		content.toggleClass("is-collapsed", Boolean(subImageBed.collapsed));
		void plugin.saveSettings(false);
	});

	const body = content.createDiv({ cls: "picbutler-sub-imagebed-card-body" });
	renderSubImageBedBasics(body, subImageBed, options, syncHeaderMeta);
	renderSubImageBedCollectionRules(body, subImageBed, options, syncHeaderMeta);
	renderSubImageBedProtection(body, subImageBed, options, syncHeaderMeta);
}

function renderSubImageBedBasics(
	containerEl: HTMLElement,
	subImageBed: SubImageBedSettings,
	options: SubImageBedsSectionOptions,
	syncHeaderMeta: () => void
): void {
	const { app, plugin, onSettingsMutated } = options;
	const section = containerEl.createDiv({ cls: "picbutler-sub-imagebed-panel" });
	new Setting(section).setName("Destination").setHeading();

	const fields = section.createDiv({ cls: "picbutler-sub-imagebed-fields" });

	// Name field
	const nameField = fields.createDiv({ cls: "picbutler-sub-imagebed-field" });
	nameField.createEl("label", { text: "Name", cls: "picbutler-sub-imagebed-field-label" });
	nameField.createEl("span", {
		text: "Used to identify this sub-imagebed in settings and the image bed view.",
		cls: "picbutler-sub-imagebed-field-desc",
	});
	const nameInput = nameField.createEl("input", {
		type: "text",
		cls: "picbutler-sub-imagebed-field-input",
		placeholder: "For example: Papers",
		value: subImageBed.name,
	});
	nameInput.addEventListener("input", () => {
		subImageBed.name = nameInput.value.trim();
		syncHeaderMeta();
	});
	nameInput.addEventListener("change", () => {
		void (async () => {
			subImageBed.name = nameInput.value.trim();
			syncHeaderMeta();
			await plugin.saveSettings();
			onSettingsMutated();
		})();
	});

	// Path field
	const pathField = fields.createDiv({ cls: "picbutler-sub-imagebed-field" });
	pathField.createEl("label", { text: "Path", cls: "picbutler-sub-imagebed-field-label" });
	pathField.createEl("span", {
		text: "Files routed here are stored in this folder.",
		cls: "picbutler-sub-imagebed-field-desc",
	});
	const pathInput = pathField.createEl("input", {
		type: "text",
		cls: "picbutler-sub-imagebed-field-input",
		placeholder: "For example: Papers/_assets",
		value: subImageBed.path,
	});
	const pathError = pathField.createDiv({ cls: "picbutler-field-error is-hidden" });

	const commitPath = async (): Promise<void> => {
		const raw = pathInput.value.trim();
		const validated = validateImageBedPath(raw);
		if (raw !== validated) {
			pathError.setText(`Path cannot be empty, absolute, or contain '..'. Reset to "${validated}".`);
			pathError.removeClass("is-hidden");
			pathInput.addClass("is-invalid");
		} else {
			pathError.addClass("is-hidden");
			pathInput.removeClass("is-invalid");
		}
		subImageBed.path = validated;
		pathInput.value = validated;
		syncHeaderMeta();
		await plugin.saveSettings();
		onSettingsMutated();
	};
	new FolderSuggest(app, pathInput, () => void commitPath());
	pathInput.addEventListener("input", () => {
		pathError.addClass("is-hidden");
		pathInput.removeClass("is-invalid");
	});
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

function renderSubImageBedCollectionRules(
	containerEl: HTMLElement,
	subImageBed: SubImageBedSettings,
	options: SubImageBedsSectionOptions,
	syncHeaderMeta: () => void
): void {
	const { plugin, onSettingsMutated } = options;
	const section = containerEl.createDiv({ cls: "picbutler-sub-imagebed-panel" });
	const header = section.createDiv({ cls: "picbutler-sub-imagebed-panel-header" });
	new Setting(header).setName("Collect files").setHeading();
	header.createEl("span", {
		text: "Rules are checked top to bottom. Any match routes into this sub-imagebed, and each rule can limit which media it applies to.",
	});

	const rulesHost = section.createDiv({ cls: "picbutler-rules-host" });

	const renderRules = (): void => {
		rulesHost.empty();
		const rules = subImageBed.collectionRules;
		for (const [index, rule] of rules.entries()) {
			const ruleRow = rulesHost.createDiv({ cls: "picbutler-rule-row" });

			// Rule header: number + reorder + remove
			const ruleHeader = ruleRow.createDiv({ cls: "picbutler-rule-header" });
			ruleHeader.createEl("span", { cls: "picbutler-rule-number", text: `Rule ${index + 1}` });

			const headerActions = ruleHeader.createDiv({ cls: "picbutler-rule-header-actions" });
			if (rules.length > 1) {
				const upBtn = headerActions.createEl("button", {
					cls: "picbutler-rule-action-btn",
					attr: { "aria-label": "Move rule up", title: "Move up" },
				});
				setIcon(upBtn, "arrow-up");
				upBtn.disabled = index === 0;
				upBtn.addEventListener("click", () => {
					if (index <= 0) {
						return;
					}
					const prev = rules[index - 1];
					if (!prev) {
						return;
					}
					rules[index - 1] = rule;
					rules[index] = prev;
					void plugin.saveSettings().then(() => {
						onSettingsMutated();
						renderRules();
					});
				});

				const downBtn = headerActions.createEl("button", {
					cls: "picbutler-rule-action-btn",
					attr: { "aria-label": "Move rule down", title: "Move down" },
				});
				setIcon(downBtn, "arrow-down");
				downBtn.disabled = index === rules.length - 1;
				downBtn.addEventListener("click", () => {
					if (index >= rules.length - 1) {
						return;
					}
					const next = rules[index + 1];
					if (!next) {
						return;
					}
					rules[index] = next;
					rules[index + 1] = rule;
					void plugin.saveSettings().then(() => {
						onSettingsMutated();
						renderRules();
					});
				});
			}

			const removeBtn = headerActions.createEl("button", {
				cls: "picbutler-rule-remove",
				attr: { "aria-label": "Remove rule", title: "Remove rule" },
			});
			setIcon(removeBtn, "trash-2");
			removeBtn.disabled = rules.length <= 1;
			removeBtn.addEventListener("click", () => {
				void (async () => {
					rules.splice(index, 1);
					syncHeaderMeta();
					await plugin.saveSettings();
					onSettingsMutated();
					renderRules();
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

			const scopeWrapper = configRow.createDiv({ cls: "picbutler-rule-select-wrapper" });
			scopeWrapper.createEl("label", { text: "Media", cls: "picbutler-rule-select-label" });
			const scopeSelect = scopeWrapper.createEl("select", { cls: "dropdown" });
			for (const [value, label] of Object.entries(SUB_IMAGE_BED_MEDIA_SCOPE_LABELS)) {
				scopeSelect.createEl("option", { text: label, value });
			}
			scopeSelect.value = rule.mediaScope;

			// Pattern row
			const patternRow = ruleRow.createDiv({ cls: "picbutler-rule-pattern" });
			const patternInput = patternRow.createEl("input", {
				type: "text",
				cls: "picbutler-rule-pattern-input",
				placeholder: getCollectionRulePlaceholder(rule.type),
				value: rule.pattern,
			});
			const patternError = patternRow.createDiv({ cls: "picbutler-field-error is-hidden" });

			const checkPatternValidity = (): void => {
				if (rule.type === "name") {
					const err = validateRegexPattern(patternInput.value);
					if (err) {
						patternError.setText(`Invalid regex: ${err}`);
						patternError.removeClass("is-hidden");
						patternInput.addClass("is-invalid");
						return;
					}
				}
				patternError.addClass("is-hidden");
				patternInput.removeClass("is-invalid");
			};
			checkPatternValidity();

			matchSelect.addEventListener("change", () => {
				void (async () => {
					rule.type = matchSelect.value as SubImageBedMatcherType;
					patternInput.placeholder = getCollectionRulePlaceholder(rule.type);
					checkPatternValidity();
					await plugin.saveSettings();
					onSettingsMutated();
				})();
			});

			patternInput.addEventListener("input", () => {
				rule.pattern = patternInput.value.trim();
				checkPatternValidity();
				syncHeaderMeta();
			});
			patternInput.addEventListener("change", () => {
				void (async () => {
					rule.pattern = patternInput.value.trim();
					checkPatternValidity();
					syncHeaderMeta();
					await plugin.saveSettings();
					onSettingsMutated();
				})();
			});

			// Extensions row (shown only when mediaScope === "custom")
			const extHost = ruleRow.createDiv({ cls: "picbutler-rule-extensions-host" });
			const renderExtRow = (): void => {
				extHost.empty();
				if (rule.mediaScope !== "custom") {
					return;
				}
				const extRow = extHost.createDiv({ cls: "picbutler-rule-extensions" });
				extRow.createEl("span", { cls: "picbutler-rule-ext-label", text: "Extensions" });
				const extInput = extRow.createEl("input", {
					type: "text",
					cls: "picbutler-rule-ext-input",
					placeholder: "png, jpg, webp",
					value: rule.extensions.join(", "),
				});
				const extError = extHost.createDiv({ cls: "picbutler-field-error is-hidden" });
				extInput.addEventListener("change", () => {
					void (async () => {
						const parsed = parseAllowedExtensions(extInput.value);
						if (parsed.invalid.length > 0) {
							extError.setText(`Ignored invalid extensions: ${parsed.invalid.join(", ")}.`);
							extError.removeClass("is-hidden");
						} else {
							extError.addClass("is-hidden");
						}
						rule.extensions = parsed.extensions;
						extInput.value = parsed.extensions.join(", ");
						await plugin.saveSettings();
						onSettingsMutated();
					})();
				});
			};
			renderExtRow();

			scopeSelect.addEventListener("change", () => {
				void (async () => {
					rule.mediaScope = scopeSelect.value as SubImageBedMediaScopeType;
					if (rule.mediaScope !== "custom") {
						rule.extensions = [];
					}
					renderExtRow();
					await plugin.saveSettings();
					onSettingsMutated();
				})();
			});
		}
	};

	renderRules();

	const addRuleRow = section.createDiv({ cls: "picbutler-rule-add-row" });
	const addBtn = addRuleRow.createEl("button", {
		text: "Add rule",
		cls: "mod-cta",
	});
	addBtn.addEventListener("click", () => {
		void (async () => {
			subImageBed.collectionRules.push({
				type: "note",
				pattern: "",
				mediaScope: "images",
				extensions: [],
			});
			await plugin.saveSettings();
			onSettingsMutated();
			renderRules();
		})();
	});
}

function renderSubImageBedProtection(
	containerEl: HTMLElement,
	subImageBed: SubImageBedSettings,
	options: SubImageBedsSectionOptions,
	syncHeaderMeta: () => void
): void {
	const { plugin, onSettingsMutated } = options;
	const section = containerEl.createDiv({ cls: "picbutler-sub-imagebed-panel" });
	const header = section.createDiv({ cls: "picbutler-sub-imagebed-panel-header" });
	new Setting(header).setName("Protection").setHeading();
	header.createEl("span", {
		text: "Optional patterns that should be ignored before this sub-imagebed collects files.",
	});

	const fields = section.createDiv({ cls: "picbutler-sub-imagebed-fields" });
	const patternField = fields.createDiv({ cls: "picbutler-sub-imagebed-field" });
	patternField.createEl("label", {
		text: "Protected file patterns",
		cls: "picbutler-sub-imagebed-field-label",
	});
	patternField.createEl("span", {
		text: "Use comma-separated file path patterns.",
		cls: "picbutler-sub-imagebed-field-desc",
	});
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
			syncHeaderMeta();
			await plugin.saveSettings();
			onSettingsMutated();
		})();
	});
}

function getSubImageBedSummary(subImageBed: SubImageBedSettings): string {
	return subImageBed.path.trim() || "No path set";
}

function getActiveCollectionRuleCount(subImageBed: SubImageBedSettings): number {
	return subImageBed.collectionRules.filter((rule) => rule.pattern.trim().length > 0).length;
}

function getCollectionRulePlaceholder(type: SubImageBedMatcherType): string {
	if (type === "note") {
		return "For example: Papers/**";
	}
	if (type === "path") {
		return "For example: Inbox/**";
	}
	return "For example: ^paper-.*";
}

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
	"all-supported": "All media",
	custom: "Custom ext",
};

export interface SubImageBedsSectionOptions {
	app: App;
	plugin: PicButlerPlugin;
	onSettingsMutated: () => void;
}

/**
 * Renders the Sub-imagebeds management section with a flat, Obsidian-native layout,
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
		text: "Extra destinations checked from top to bottom. Unmatched files route to the main image bed.",
	});

	const listHost = section.createDiv({ cls: "picbutler-sub-imagebed-host" });

	const renderList = (): void => {
		listHost.empty();
		const beds = plugin.settings.subImageBeds;
		if (beds.length === 0) {
			const emptyState = listHost.createDiv({ cls: "picbutler-sub-imagebed-empty" });
			emptyState.createEl("span", {
				text: "No sub-imagebeds configured. All files route to the main image bed.",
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
		.addExtraButton((btn) =>
			btn
				.setIcon("trash-2")
				.setTooltip("Remove sub-imagebed")
				.onClick(() => {
					const label = subImageBed.name.trim() || subImageBed.path.trim() || "this sub-imagebed";
					new ConfirmationModal(
						app,
						`Remove sub-imagebed “${label}” and its collection rules? Existing files in the folder will not be deleted.`,
						async () => {
							plugin.settings.subImageBeds = plugin.settings.subImageBeds.filter(
								(item) => item.id !== subImageBed.id
							);
							await plugin.saveSettings();
							onSettingsMutated();
							rerenderList();
						},
						undefined,
						{ title: "Remove sub-imagebed", confirmText: "Remove", isDanger: true }
					).open();
				})
		);

	headerSetting.settingEl.addClass("picbutler-sub-imagebed-card-header");
	headerSetting.settingEl.addClass("picbutler-sub-imagebed-card-header-clickable");
	headerSetting.settingEl.setAttribute("aria-expanded", String(!subImageBed.collapsed));
	headerSetting.nameEl.addClass("picbutler-sub-imagebed-title");
	headerSetting.infoEl.addClass("picbutler-sub-imagebed-header-info");

	headerSetting.nameEl.empty();
	const chevron = headerSetting.nameEl.createSpan({
		cls: `picbutler-sub-imagebed-chevron${subImageBed.collapsed ? " is-collapsed" : ""}`,
	});
	setIcon(chevron, "chevron-down");
	const titleTextEl = headerSetting.nameEl.createSpan({
		text: subImageBed.name || "Sub-imagebed",
	});

	const syncHeaderMeta = (): void => {
		titleTextEl.setText(subImageBed.name.trim() || "Sub-imagebed");
		const ruleCount = getActiveCollectionRuleCount(subImageBed);
		const parts = [getSubImageBedSummary(subImageBed), `${ruleCount} rule${ruleCount === 1 ? "" : "s"}`];
		if (subImageBed.protectedPatterns.length > 0) {
			parts.push(`${subImageBed.protectedPatterns.length} protected`);
		}
		if (!subImageBed.enabled) {
			parts.push("Disabled");
		}
		headerSetting.descEl.setText(parts.join(" · "));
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
	const section = containerEl.createDiv({ cls: "picbutler-sub-imagebed-group" });
	const fields = section.createDiv({ cls: "picbutler-sub-imagebed-basics-grid" });

	const nameField = fields.createDiv({ cls: "picbutler-sub-imagebed-field" });
	nameField.createEl("label", { text: "Name", cls: "picbutler-sub-imagebed-field-label" });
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

	const pathField = fields.createDiv({ cls: "picbutler-sub-imagebed-field" });
	pathField.createEl("label", { text: "Folder path", cls: "picbutler-sub-imagebed-field-label" });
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
	const section = containerEl.createDiv({ cls: "picbutler-sub-imagebed-group has-divider" });
	const header = section.createDiv({ cls: "picbutler-sub-imagebed-group-header" });
	header.createSpan({ text: "Collection rules", cls: "picbutler-sub-imagebed-group-title" });
	const addBtn = header.createEl("button", {
		text: "Add rule",
		cls: "picbutler-rule-add-inline",
	});

	const rulesHost = section.createDiv({ cls: "picbutler-rules-host" });

	const renderRules = (): void => {
		rulesHost.empty();
		const rules = subImageBed.collectionRules;
		for (const [index, rule] of rules.entries()) {
			const ruleRow = rulesHost.createDiv({ cls: "picbutler-rule-row" });
			const mainLine = ruleRow.createDiv({ cls: "picbutler-rule-line" });

			const matchSelect = mainLine.createEl("select", {
				cls: "dropdown picbutler-rule-match-select",
				attr: { "aria-label": "Match type" },
			});
			for (const [value, label] of Object.entries(SUB_IMAGE_BED_MATCHER_LABELS)) {
				matchSelect.createEl("option", { text: label, value });
			}
			matchSelect.value = rule.type;

			const patternInput = mainLine.createEl("input", {
				type: "text",
				cls: "picbutler-rule-pattern-input",
				placeholder: getCollectionRulePlaceholder(rule.type),
				value: rule.pattern,
				attr: { "aria-label": "Match pattern" },
			});

			const scopeSelect = mainLine.createEl("select", {
				cls: "dropdown picbutler-rule-scope-select",
				attr: { "aria-label": "Media scope" },
			});
			for (const [value, label] of Object.entries(SUB_IMAGE_BED_MEDIA_SCOPE_LABELS)) {
				scopeSelect.createEl("option", { text: label, value });
			}
			scopeSelect.value = rule.mediaScope;

			const actions = mainLine.createDiv({ cls: "picbutler-rule-header-actions" });
			if (rules.length > 1) {
				const upBtn = actions.createEl("button", {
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

				const downBtn = actions.createEl("button", {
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

			const removeBtn = actions.createEl("button", {
				cls: "picbutler-rule-remove",
				attr: { "aria-label": "Remove rule", title: "Remove rule" },
			});
			setIcon(removeBtn, "x");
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

			const patternError = ruleRow.createDiv({ cls: "picbutler-field-error is-hidden" });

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

	renderRules();
}

function renderSubImageBedProtection(
	containerEl: HTMLElement,
	subImageBed: SubImageBedSettings,
	options: SubImageBedsSectionOptions,
	syncHeaderMeta: () => void
): void {
	const { plugin, onSettingsMutated } = options;
	const section = containerEl.createDiv({ cls: "picbutler-sub-imagebed-group has-divider" });
	const patternField = section.createDiv({ cls: "picbutler-sub-imagebed-field" });
	patternField.createEl("label", {
		text: "Protected file patterns (optional)",
		cls: "picbutler-sub-imagebed-field-label",
	});
	const patternInput = patternField.createEl("input", {
		type: "text",
		cls: "picbutler-sub-imagebed-field-input",
		placeholder: "Comma-separated globs, e.g. Papers/Templates/**",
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
		return "Papers/**";
	}
	if (type === "path") {
		return "Inbox/**";
	}
	return "^paper-.*";
}

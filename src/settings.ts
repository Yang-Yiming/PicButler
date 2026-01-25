import { App, PluginSettingTab, Setting, Notice } from "obsidian";
import PicButlerPlugin from "./main";
import { FolderSuggest } from "./ui/folder-suggest";
import { validateImageBedPath, validateNamingRule } from "./utils/validation";

export interface PicButlerSettings {
	imageBedPath: string;
	namingRule: string;
	autoProcessPasted: boolean;
	allowedExtensions: string[];
	enableGui: boolean;
}

export const DEFAULT_SETTINGS: PicButlerSettings = {
	imageBedPath: "PicButler",
	namingRule: "{{date}}_{{originalname}}",
	autoProcessPasted: true,
	allowedExtensions: ["png", "jpg", "jpeg", "gif", "svg", "webp", "mp4", "webm", "ogg", "mp3", "wav", "pdf"],
	enableGui: true,
};

export class PicButlerSettingTab extends PluginSettingTab {
	plugin: PicButlerPlugin;

	constructor(app: App, plugin: PicButlerPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	display(): void {
		const { containerEl } = this;

		containerEl.empty();
		containerEl.createEl("h2", { text: "PicButler Settings" });

		new Setting(containerEl)
			.setName("Enable GUI")
			.setDesc("Enable the image bed GUI in the left sidebar.")
			.addToggle((toggle) =>
				toggle
					.setValue(this.plugin.settings.enableGui)
					.onChange(async (value) => {
						this.plugin.settings.enableGui = value;
						await this.plugin.saveSettings();
					})
			);

		new Setting(containerEl)
			.setName("Image Bed Path")
			.setDesc("The folder where PicButler will store your media files.")
			.addText((text) => {
				new FolderSuggest(this.app, text.inputEl);
				text.setPlaceholder("e.g. PicButler")
					.setValue(this.plugin.settings.imageBedPath)
					.onChange(async (value) => {
						const validated = validateImageBedPath(value);
						if (validated !== value) {
							new Notice("Invalid image bed path. Using default.");
							text.setValue(validated);
						}
						this.plugin.settings.imageBedPath = validated;
						await this.plugin.saveSettings();
					});
			});

		new Setting(containerEl)
			.setName("Naming Rule")
			.setDesc("The rule for renaming files. Use / for subfolders. Placeholders: {{date}}, {{time}}, {{originalname}}, {{notename}}, {{rand}}.")
			.addText((text) =>
				text
					.setPlaceholder("{{date}}_{{originalname}}")
					.setValue(this.plugin.settings.namingRule)
					.onChange(async (value) => {
						const validated = validateNamingRule(value);
						if (validated !== value) {
							new Notice("Invalid naming rule. Using default.");
							text.setValue(validated);
						}
						this.plugin.settings.namingRule = validated;
						await this.plugin.saveSettings();
					})
			);

		new Setting(containerEl)
			.setName("Auto-process Pasted Images")
			.setDesc("Automatically rename and move images when they are pasted into a note.")
			.addToggle((toggle) =>
				toggle
					.setValue(this.plugin.settings.autoProcessPasted)
					.onChange(async (value) => {
						this.plugin.settings.autoProcessPasted = value;
						await this.plugin.saveSettings();
					})
			);

		new Setting(containerEl)
			.setName("Allowed Extensions")
			.setDesc("Comma-separated list of file extensions to handle.")
			.addText((text) =>
				text
					.setPlaceholder("png,jpg,jpeg...")
					.setValue(this.plugin.settings.allowedExtensions.join(","))
					.onChange(async (value) => {
						this.plugin.settings.allowedExtensions = value.split(",").map(s => s.trim()).filter(s => s !== "");
						await this.plugin.saveSettings();
					})
			);
	}
}

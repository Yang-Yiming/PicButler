import { App, PluginSettingTab, Setting, Notice } from "obsidian";
import PicButlerPlugin from "./main";
import { FolderSuggest } from "./ui/folder-suggest";
import { validateImageBedPath, validateNamingRule } from "./utils/validation";
import { LogLevel } from "./utils/logger";

export interface PicButlerSettings {
	imageBedPath: string;
	namingRule: string;
	autoProcessPasted: boolean;
	allowedExtensions: string[];
	enableGui: boolean;
	logLevel: LogLevel;
	safetyBufferMinutes: number;
	useSystemTrash: boolean;
	excludePatterns: string[];
}

export const DEFAULT_SETTINGS: PicButlerSettings = {
	imageBedPath: "PicButler",
	namingRule: "{{date}}_{{originalname}}",
	autoProcessPasted: true,
	allowedExtensions: ["png", "jpg", "jpeg", "gif", "svg", "webp", "mp4", "webm", "ogg", "mp3", "wav", "pdf"],
	enableGui: true,
	logLevel: LogLevel.WARN,
	safetyBufferMinutes: 1,
	useSystemTrash: false,
	excludePatterns: [],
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

		// --- Organization Section ---
		containerEl.createEl("h3", { text: "Organization" });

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
							new Notice(`PicButler: Image bed path cannot contain '..' or be absolute — reset to '${validated}'.`);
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
							new Notice(`PicButler: Naming rule cannot contain '..' — reset to '${validated}'.`);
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
			.setDesc("Comma-separated list of file extensions to handle (letters and numbers only, no dots).")
			.addText((text) =>
				text
					.setPlaceholder("png,jpg,jpeg...")
					.setValue(this.plugin.settings.allowedExtensions.join(","))
					.onChange(async (value) => {
						const extensions = value
							.split(",")
							.map(s => s.trim().replace(/^\./, "").toLowerCase())
							.filter(s => /^[a-zA-Z0-9]{1,10}$/.test(s));
						if (extensions.length === 0) {
							new Notice("PicButler: No valid extensions found. Keeping current settings.");
							return;
						}
						this.plugin.settings.allowedExtensions = extensions;
						await this.plugin.saveSettings();
					})
			);

		new Setting(containerEl)
			.setName("Exclude Patterns")
			.setDesc("Comma-separated glob patterns for files to exclude from organization (e.g., Archive/**, Templates/**). Files matching these patterns won't be auto-organized.")
			.addText((text) =>
				text
					.setPlaceholder("Archive/**, Templates/**")
					.setValue(this.plugin.settings.excludePatterns.join(", "))
					.onChange(async (value) => {
						this.plugin.settings.excludePatterns = value
							.split(",")
							.map(s => s.trim())
							.filter(s => s !== "");
						await this.plugin.saveSettings();
					})
			);

		// --- Safety Section ---
		containerEl.createEl("h3", { text: "Safety" });

		new Setting(containerEl)
			.setName("Safety Buffer")
			.setDesc("Minutes to wait before allowing deletion of recently modified files (prevents accidental deletion during active editing).")
			.addText((text) =>
				text
					.setPlaceholder("1")
					.setValue(String(this.plugin.settings.safetyBufferMinutes))
					.onChange(async (value) => {
						const minutes = parseInt(value);
						if (!isNaN(minutes) && minutes >= 0 && minutes <= 60) {
							this.plugin.settings.safetyBufferMinutes = minutes;
							await this.plugin.saveSettings();
						} else {
							new Notice("PicButler: Safety buffer must be between 0 and 60 minutes.");
						}
					})
			);

		new Setting(containerEl)
			.setName("Use System Trash")
			.setDesc("When enabled, deleted files go to the system trash. When disabled, files go to Obsidian's .trash folder (safer, recoverable within the vault).")
			.addToggle((toggle) =>
				toggle
					.setValue(this.plugin.settings.useSystemTrash)
					.onChange(async (value) => {
						this.plugin.settings.useSystemTrash = value;
						await this.plugin.saveSettings();
					})
			);

		// --- Display Section ---
		containerEl.createEl("h3", { text: "Display" });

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
			.setName("Log Level")
			.setDesc("Control the verbosity of logging. Debug shows all messages, Error shows only errors.")
			.addDropdown((dropdown) =>
				dropdown
					.addOption(String(LogLevel.DEBUG), "Debug")
					.addOption(String(LogLevel.INFO), "Info")
					.addOption(String(LogLevel.WARN), "Warning")
					.addOption(String(LogLevel.ERROR), "Error")
					.addOption(String(LogLevel.NONE), "None")
					.setValue(String(this.plugin.settings.logLevel))
					.onChange(async (value) => {
						this.plugin.settings.logLevel = parseInt(value) as LogLevel;
						await this.plugin.saveSettings();
					})
			);
	}
}

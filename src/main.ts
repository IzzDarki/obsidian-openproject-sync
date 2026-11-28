import { Plugin, requestUrl } from 'obsidian';
import { OpenProjectClient } from './api/openproject-client';
import { registerCommands } from './commands';
import {
	DEFAULT_SETTINGS,
	EMPTY_METADATA_CACHE,
	OpenProjectSyncSettings,
} from './settings';
import { OpenProjectSettingTab } from './ui/settings-tab';

export default class OpenProjectSyncPlugin extends Plugin {
	settings!: OpenProjectSyncSettings;
	client!: OpenProjectClient;

	async onload(): Promise<void> {
		await this.loadSettings();

		this.client = new OpenProjectClient({
			getBaseUrl: () => this.settings.baseUrl,
			getApiToken: () =>
				this.settings.apiKeySecretId
					? this.app.secretStorage.getSecret(this.settings.apiKeySecretId)
					: null,
			requester: (params) => requestUrl({ ...params, throw: false }),
		});

		registerCommands(this);
		this.addSettingTab(new OpenProjectSettingTab(this.app, this));
	}

	onunload(): void {}

	async loadSettings(): Promise<void> {
		const loaded = (await this.loadData()) as Partial<OpenProjectSyncSettings> | null;
		this.settings = Object.assign({}, DEFAULT_SETTINGS, loaded);
		this.settings.cachedMetadata = Object.assign(
			{},
			EMPTY_METADATA_CACHE,
			loaded?.cachedMetadata,
		);
		if (!Array.isArray(this.settings.filters)) {
			this.settings.filters = [...DEFAULT_SETTINGS.filters];
		}
		if (!Array.isArray(this.settings.mappings)) {
			this.settings.mappings = [...DEFAULT_SETTINGS.mappings];
		}
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
	}
}

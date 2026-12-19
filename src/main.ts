import { Notice, Plugin, requestUrl } from 'obsidian';
import { OpenProjectClient } from './api/openproject-client';
import { registerCommands } from './commands';
import {
	EMPTY_METADATA_CACHE,
	OpenProjectSyncSettings,
	normalizeSettings,
} from './settings';
import { NoteStore } from './sync/note-store';
import { SyncEngine, SyncStatusUpdate } from './sync/sync-engine';
import { OpenProjectMetadataCache, SyncRunResult } from './types';
import { OpenProjectSettingTab } from './ui/settings-tab';

export default class OpenProjectSyncPlugin extends Plugin {
	settings!: OpenProjectSyncSettings;
	metadataCache: OpenProjectMetadataCache = { ...EMPTY_METADATA_CACHE };
	client!: OpenProjectClient;
	syncEngine!: SyncEngine;
	private statusBarEl!: HTMLElement;
	private syncIntervalId: number | null = null;
	private isUnloading = false;

	async onload(): Promise<void> {
		// Restore settings first so the client, engine, and scheduler all use normalized values.
		await this.loadSettings();

		this.client = new OpenProjectClient({
			getBaseUrl: () => this.settings.baseUrl,
			getApiToken: () =>
				this.settings.apiKeySecretId
					? this.app.secretStorage.getSecret(this.settings.apiKeySecretId)
					: null,
			allowInsecureHttp: () => this.settings.allowInsecureHttp,
			shouldLogApiRequests: () => this.settings.logApiRequests,
			requester: (params) => requestUrl({ ...params, throw: false }),
		});

		this.statusBarEl = this.addStatusBarItem();
		this.statusBarEl.setText('OpenProject: Ready');
		this.syncEngine = new SyncEngine(
			this.client,
			new NoteStore(this.app),
			() => this.settings,
			(update) => this.updateSyncStatus(update),
		);
		registerCommands(this);
		this.addRibbonIcon('kanban', 'Sync OpenProject work packages now', () => {
			void this.runManualSync();
		});
		this.updateAutoSyncInterval();
		if (this.settings.syncOnStartup) {
			this.app.workspace.onLayoutReady(() => {
				// Defer startup network access until Obsidian has finished loading the vault.
				if (!this.isUnloading)
					void this.runScheduledSync();
			});
		}
		this.addSettingTab(new OpenProjectSettingTab(this.app, this));
	}

	onunload(): void {
		this.isUnloading = true;
		if (this.syncIntervalId !== null) {
			window.clearInterval(this.syncIntervalId);
		}
	}

	async loadSettings(): Promise<void> {
		const loaded = (await this.loadData()) as Partial<OpenProjectSyncSettings> | null;
		this.settings = normalizeSettings(loaded);
		if (
			loaded &&
			Object.prototype.hasOwnProperty.call(loaded, 'cachedMetadata')
		) {
			await this.saveSettings();
		}
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
	}

	/**
	 * Applies the current interval immediately, including when changed in settings.
	 * Obsidian also tracks the timer through registerInterval and clears it on unload.
	 */
	updateAutoSyncInterval(): void {
		if (this.syncIntervalId !== null) {
			window.clearInterval(this.syncIntervalId);
			this.syncIntervalId = null;
		}
		const intervalMinutes = this.settings.autoSyncIntervalMinutes;
		if (!this.settings.periodicSyncEnabled || intervalMinutes <= 0) return;
		this.syncIntervalId = this.registerInterval(
			window.setInterval(() => {
				void this.runScheduledSync();
			}, intervalMinutes * 60_000),
		);
	}

	/**
	 * Runs a user-requested sync and reports its outcome.
	 * Scheduled runs use the status bar instead to avoid repeated interruption notices.
	 */
	async runManualSync(filterGroupId?: string): Promise<void> {
		const result = await this.syncEngine.sync(filterGroupId);
		if (result.status === 'already-running') {
			new Notice('OpenProject sync is already running.');
			return;
		}
		if (result.status === 'no-filters') {
			new Notice('No enabled OpenProject filter groups are available.');
			return;
		}
		new Notice(this.describeSyncResult(result));
	}

	private async runScheduledSync(): Promise<void> {
		if (this.isUnloading) return;
		await this.syncEngine.sync();
	}

	private updateSyncStatus(update: SyncStatusUpdate): void {
		if (update.status === 'running') {
			this.statusBarEl.setText('OpenProject: Syncing…');
		} else if (update.completedAt) {
			const label = update.status === 'success' ? 'Synced' : `Sync ${update.status}`;
			this.statusBarEl.setText(
				`OpenProject: ${label} ${new Date(update.completedAt).toLocaleTimeString()}`,
			);
		} else if (update.status !== 'already-running') {
			this.statusBarEl.setText(`OpenProject: Sync ${update.status}`);
		}
		this.statusBarEl.setAttr('title', update.message);
	}

	private describeSyncResult(result: SyncRunResult): string {
		const { created, updated, renamed, pruned } = result.counts;
		const summary = `OpenProject sync ${result.status}: ${created} created, ${updated} updated, ${renamed} renamed, ${pruned} pruned.`;
		const errors = result.filters
			.filter((filter) => filter.error)
			.map((filter) => `${filter.filterGroupName}: ${filter.error}`);
		return errors.length ? `${summary} ${errors.join(' ')}` : summary;
	}
}

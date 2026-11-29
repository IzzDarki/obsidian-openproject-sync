import { FuzzySuggestModal, Notice } from 'obsidian';
import type OpenProjectSyncPlugin from '../main';
import type { SyncFilterRule } from '../types';

/** Registers user-facing sync actions and the existing connection test command. */
export function registerCommands(plugin: OpenProjectSyncPlugin): void {
	plugin.addCommand({
		id: 'sync-all-filters',
		name: 'Sync all filters now',
		callback: () => plugin.runManualSync(),
	});

	plugin.addCommand({
		id: 'sync-specific-filter',
		name: 'Sync specific filter',
		callback: () => {
			const filters = plugin.settings.filters.filter((filter) => filter.enabled);
			if (filters.length === 0) {
				new Notice('No enabled OpenProject sync filters are available.');
				return;
			}
			new FilterSyncModal(plugin, filters).open();
		},
	});

	plugin.addCommand({
		id: 'test-connection',
		name: 'Test OpenProject connection',
		callback: async () => {
			const result = await plugin.client.fetchMetadata();
			await result.match(
				async (metadata) => {
					plugin.settings.cachedMetadata = metadata;
					await plugin.saveSettings();
					new Notice(
						`Connected to OpenProject as ${metadata.currentUserName ?? 'user'} (${metadata.projects.length} projects).`,
					);
				},
				(err) => {
					new Notice(`OpenProject connection failed: ${err.message}`);
					return Promise.resolve();
				},
			);
		},
	});
}

/** Lets the user select one enabled filter without registering stale per-filter commands. */
class FilterSyncModal extends FuzzySuggestModal<SyncFilterRule> {
	constructor(
		private readonly plugin: OpenProjectSyncPlugin,
		private readonly filters: SyncFilterRule[],
	) {
		super(plugin.app);
	}

	getItems(): SyncFilterRule[] {
		return this.filters;
	}

	getItemText(filter: SyncFilterRule): string {
		return filter.name;
	}

	onChooseItem(filter: SyncFilterRule): void {
		void this.plugin.runManualSync(filter.id);
	}
}

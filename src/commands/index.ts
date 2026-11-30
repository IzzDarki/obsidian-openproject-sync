import { FuzzySuggestModal, Notice } from 'obsidian';
import type OpenProjectSyncPlugin from '../main';
import type { SyncFilterGroup } from '../types';

/** Registers user-facing sync actions and the existing connection test command. */
export function registerCommands(plugin: OpenProjectSyncPlugin): void {
	plugin.addCommand({
		id: 'sync-all-filters',
		name: 'Sync all filters now',
		callback: () => plugin.runManualSync(),
	});

	plugin.addCommand({
		id: 'sync-specific-filter',
		name: 'Sync specific filter group',
		callback: () => {
			const filterGroups = plugin.settings.filterGroups.filter((group) => group.enabled);
			if (filterGroups.length === 0) {
				new Notice('No enabled OpenProject filter groups are available.');
				return;
			}
			new FilterGroupSyncModal(plugin, filterGroups).open();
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
						`Connected to OpenProject as ${metadata.currentUserName ?? 'user'} (${metadata.projects.length} projects).${metadata.warnings?.length ? ` Some filter options may be incomplete: ${metadata.warnings.join(' ')}` : ''}`,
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

/** Lets the user select one enabled filter group without stale per-group commands. */
class FilterGroupSyncModal extends FuzzySuggestModal<SyncFilterGroup> {
	constructor(
		private readonly plugin: OpenProjectSyncPlugin,
		private readonly filterGroups: SyncFilterGroup[],
	) {
		super(plugin.app);
	}

	getItems(): SyncFilterGroup[] {
		return this.filterGroups;
	}

	getItemText(filterGroup: SyncFilterGroup): string {
		return `${filterGroup.name} (${filterGroup.alternatives.length} OR alternatives)`;
	}

	onChooseItem(filterGroup: SyncFilterGroup): void {
		void this.plugin.runManualSync(filterGroup.id);
	}
}

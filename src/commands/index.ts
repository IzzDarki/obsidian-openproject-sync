import { Notice } from 'obsidian';
import type OpenProjectSyncPlugin from '../main';

export function registerCommands(plugin: OpenProjectSyncPlugin): void {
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

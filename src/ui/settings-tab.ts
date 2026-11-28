import { App, Notice, PluginSettingTab, SecretComponent, Setting } from 'obsidian';
import type OpenProjectSyncPlugin from '../main';
import {
	createDefaultFilter,
	getCategoriesForProjects,
	getTypesForProjects,
	validateFilterFolders,
} from '../settings';
import { FilterStatusScope, SyncFilterRule } from '../types';

export class OpenProjectSettingTab extends PluginSettingTab {
	private readonly plugin: OpenProjectSyncPlugin;

	constructor(app: App, plugin: OpenProjectSyncPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();

		this.renderConnectionSection(containerEl);
		this.renderSyncDirectionSection(containerEl);
		this.renderFiltersSection(containerEl);
	}

	private renderConnectionSection(containerEl: HTMLElement): void {
		new Setting(containerEl).setName('Connection').setHeading();

		new Setting(containerEl)
			.setName('Instance URL')
			.setDesc('Base URL of your OpenProject instance, without a trailing slash.')
			.addText((text) =>
				text
					.setPlaceholder('https://community.openproject.org')
					.setValue(this.plugin.settings.baseUrl)
					.onChange(async (value) => {
						this.plugin.settings.baseUrl = value.trim();
						await this.plugin.saveSettings();
					}),
			);

		const tokenSetting = new Setting(containerEl)
			.setName('API token')
			.setDesc(
				'Select or create a secret containing your OpenProject API token (My account → Access tokens).',
			);
		new SecretComponent(this.app, tokenSetting.controlEl)
			.setValue(this.plugin.settings.apiKeySecretId)
			.onChange(async (value) => {
				this.plugin.settings.apiKeySecretId = value ?? '';
				await this.plugin.saveSettings();
			});

		const cache = this.plugin.settings.cachedMetadata;
		const metadataDesc = cache.lastFetchedAt
			? `Connected as ${cache.currentUserName ?? 'unknown'} · ${cache.projects.length} projects, ${cache.types.length} types, ${cache.statuses.length} statuses, ${cache.categories.length} categories.`
			: 'Verify credentials and load projects, types, statuses, and categories for filter selection.';

		new Setting(containerEl)
			.setName('Test connection and refresh metadata')
			.setDesc(metadataDesc)
			.addButton((button) =>
				button
					.setButtonText('Test & refresh')
					.setCta()
					.onClick(async () => {
						button.setDisabled(true);
						button.setButtonText('Testing...');
						try {
							const result = await this.plugin.client.fetchMetadata();
							await result.match(
								async (metadata) => {
									this.plugin.settings.cachedMetadata = metadata;
									await this.plugin.saveSettings();
									new Notice(
										`Connected to OpenProject as ${metadata.currentUserName ?? 'user'} (${metadata.projects.length} projects).`,
									);
									this.display();
								},
								(err) => {
									new Notice(
										`OpenProject connection failed: ${err.message}`,
									);
									return Promise.resolve();
								},
							);
						} finally {
							button.setDisabled(false);
							button.setButtonText('Test & refresh');
						}
					}),
			);
	}

	private renderSyncDirectionSection(containerEl: HTMLElement): void {
		new Setting(containerEl).setName('Sync behavior').setHeading();

		new Setting(containerEl)
			.setName('Sync from OpenProject to vault')
			.setDesc('Pull matching work packages into their filter folders.')
			.addToggle((toggle) =>
				toggle
					.setValue(this.plugin.settings.pullEnabled)
					.onChange(async (value) => {
						this.plugin.settings.pullEnabled = value;
						await this.plugin.saveSettings();
					}),
			);

		new Setting(containerEl)
			.setName('Sync from vault to OpenProject')
			.setDesc(
				'Push local frontmatter changes back to OpenProject (available in Milestone 4).',
			)
			.addToggle((toggle) =>
				toggle
					.setValue(this.plugin.settings.pushEnabled)
					.setDisabled(true)
					.onChange(async (value) => {
						this.plugin.settings.pushEnabled = value;
						await this.plugin.saveSettings();
					}),
			);

		new Setting(containerEl)
			.setName('Periodic sync interval (minutes)')
			.setDesc('Set to 0 to disable automatic background syncing.')
			.addText((text) =>
				text
					.setPlaceholder('15')
					.setValue(String(this.plugin.settings.autoSyncIntervalMinutes))
					.onChange(async (value) => {
						const parsed = Number.parseInt(value, 10);
						this.plugin.settings.autoSyncIntervalMinutes =
							Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
						await this.plugin.saveSettings();
					}),
			);
	}

	private renderFiltersSection(containerEl: HTMLElement): void {
		new Setting(containerEl)
			.setName('Sync filters')
			.setHeading()
			.setDesc(
				'Each filter syncs matching OpenProject work packages into its own dedicated folder.',
			)
			.addButton((button) =>
				button.setButtonText('Add filter').onClick(async () => {
					const nextIndex = this.plugin.settings.filters.length + 1;
					this.plugin.settings.filters.push(createDefaultFilter(nextIndex));
					await this.plugin.saveSettings();
					this.display();
				}),
			);

		const folderIssues = validateFilterFolders(this.plugin.settings.filters);
		const issueByFilterId = new Map(
			folderIssues.map((issue) => [issue.filterId, issue.message]),
		);

		for (const filter of this.plugin.settings.filters) {
			this.renderFilterCard(
				containerEl,
				filter,
				issueByFilterId.get(filter.id),
			);
		}
	}

	private renderFilterCard(
		containerEl: HTMLElement,
		filter: SyncFilterRule,
		folderIssue?: string,
	): void {
		const cardEl = containerEl.createDiv({ cls: 'openproject-filter-card' });

		new Setting(cardEl)
			.setName('Filter')
			.addText((text) =>
				text
					.setPlaceholder('Filter name')
					.setValue(filter.name)
					.onChange(async (value) => {
						filter.name = value;
						await this.plugin.saveSettings();
					}),
			)
			.addToggle((toggle) =>
				toggle
					.setTooltip('Enable or disable this filter')
					.setValue(filter.enabled)
					.onChange(async (value) => {
						filter.enabled = value;
						await this.plugin.saveSettings();
						this.display();
					}),
			)
			.addExtraButton((button) =>
				button
					.setIcon('trash')
					.setTooltip('Delete filter')
					.onClick(async () => {
						this.plugin.settings.filters =
							this.plugin.settings.filters.filter((f) => f.id !== filter.id);
						await this.plugin.saveSettings();
						this.display();
					}),
			);

		if (folderIssue) {
			cardEl.createDiv({
				cls: 'openproject-filter-warning',
				text: folderIssue,
			});
		}

		new Setting(cardEl)
			.setName('Target folder')
			.setDesc('Vault folder where notes for this filter are stored.')
			.addText((text) =>
				text
					.setPlaceholder('OpenProject/Assigned')
					.setValue(filter.targetFolder)
					.onChange(async (value) => {
						filter.targetFolder = value;
						await this.plugin.saveSettings();
					}),
			);

		const cache = this.plugin.settings.cachedMetadata;

		this.renderIdMultiSelect(
			cardEl,
			'Projects',
			cache.projects.map((p) => ({ id: p.id, label: p.name })),
			filter.projectIds,
			() => {
				if (filter.projectIds.length > 0) {
					const validTypeIds = new Set(
						getTypesForProjects(cache, filter.projectIds).map((t) => t.id),
					);
					filter.typeIds = filter.typeIds.filter((id) => validTypeIds.has(id));

					const validCategoryIds = new Set(
						getCategoriesForProjects(cache, filter.projectIds).map(
							(c) => c.id,
						),
					);
					filter.categoryIds = filter.categoryIds.filter((id) =>
						validCategoryIds.has(id),
					);
				}
				void this.plugin.saveSettings().then(() => {
					this.display();
				});
			},
		);

		new Setting(cardEl)
			.setName('Assigned to me')
			.setDesc('Only include work packages assigned to the authenticated user.')
			.addToggle((toggle) =>
				toggle.setValue(filter.assignedToMe).onChange(async (value) => {
					filter.assignedToMe = value;
					await this.plugin.saveSettings();
				}),
			);

		new Setting(cardEl)
			.setName('Status scope')
			.addDropdown((dropdown) =>
				dropdown
					.addOption('open', 'Open only')
					.addOption('closed', 'Closed only')
					.addOption('all', 'All statuses')
					.addOption('custom', 'Custom status selection')
					.setValue(filter.statusScope)
					.onChange(async (value) => {
						filter.statusScope = value as FilterStatusScope;
						await this.plugin.saveSettings();
						this.display();
					}),
			);

		if (filter.statusScope === 'custom') {
			this.renderIdMultiSelect(
				cardEl,
				'Statuses',
				cache.statuses.map((s) => ({ id: s.id, label: s.name })),
				filter.statusIds,
			);
		}

		const relevantTypes = getTypesForProjects(cache, filter.projectIds);
		this.renderIdMultiSelect(
			cardEl,
			'Types',
			relevantTypes.map((t) => ({ id: t.id, label: t.name })),
			filter.typeIds,
		);

		const relevantCategories = getCategoriesForProjects(
			cache,
			filter.projectIds,
		);
		this.renderIdMultiSelect(
			cardEl,
			'Categories',
			relevantCategories.map((c) => ({
				id: c.id,
				label:
					filter.projectIds.length !== 1 && c.projectName
						? `${c.name} (${c.projectName})`
						: c.name,
			})),
			filter.categoryIds,
		);

		new Setting(cardEl)
			.setName('Custom filters JSON (optional)')
			.setDesc(
				'Additional OpenProject API v3 filter array, e.g. [{"priority":{"operator":"=","values":["8"]}}].',
			)
			.addTextArea((area) =>
				area
					.setPlaceholder('[]')
					.setValue(filter.customFiltersJson)
					.onChange(async (value) => {
						filter.customFiltersJson = value;
						await this.plugin.saveSettings();
					}),
			);
	}

	private renderIdMultiSelect(
		containerEl: HTMLElement,
		label: string,
		options: Array<{ id: number; label: string }>,
		selectedIds: number[],
		onChanged?: () => void,
	): void {
		const setting = new Setting(containerEl).setName(label);

		if (options.length === 0) {
			setting.setDesc(
				this.plugin.settings.cachedMetadata.lastFetchedAt
					? 'No options available for the selected project(s).'
					: 'Run "Test & refresh" above to load available options from OpenProject.',
			);
			return;
		}

		setting.setDesc(
			selectedIds.length === 0
				? 'All (no restriction)'
				: `${selectedIds.length} of ${options.length} selected`,
		);

		const unselected = options.filter((opt) => !selectedIds.includes(opt.id));

		setting.addDropdown((dropdown) => {
			dropdown.addOption('', '+ Add...');
			for (const opt of unselected) {
				dropdown.addOption(String(opt.id), opt.label);
			}
			dropdown.onChange((val) => {
				if (!val) return;
				const id = Number.parseInt(val, 10);
				if (!selectedIds.includes(id)) {
					selectedIds.push(id);
					if (onChanged) {
						onChanged();
					} else {
						void this.plugin.saveSettings().then(() => this.display());
					}
				}
			});
		});

		if (selectedIds.length > 0) {
			setting.addExtraButton((btn) => {
				btn.setIcon('x')
					.setTooltip('Clear all')
					.onClick(() => {
						selectedIds.length = 0;
						if (onChanged) {
							onChanged();
						} else {
							void this.plugin.saveSettings().then(() => this.display());
						}
					});
			});

			const pillsContainer = containerEl.createDiv({
				cls: 'openproject-pill-list',
			});

			const optionMap = new Map(options.map((opt) => [opt.id, opt.label]));
			for (const id of selectedIds) {
				const optLabel = optionMap.get(id) ?? `ID ${id}`;
				const pill = pillsContainer.createSpan({ cls: 'openproject-pill' });
				pill.createSpan({ text: optLabel });
				const removeBtn = pill.createSpan({
					cls: 'openproject-pill-remove',
					text: '×',
				});
				removeBtn.addEventListener('click', () => {
					const idx = selectedIds.indexOf(id);
					if (idx !== -1) {
						selectedIds.splice(idx, 1);
						if (onChanged) {
							onChanged();
						} else {
							void this.plugin
								.saveSettings()
								.then(() => this.display());
						}
					}
				});
			}
		}
	}
}

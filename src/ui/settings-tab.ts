import {
	App,
	Notice,
	PluginSettingTab,
	SecretComponent,
	Setting,
	type SettingDefinitionItem,
} from 'obsidian';
import type OpenProjectSyncPlugin from '../main';
import {
	createDefaultFilterGroup,
	createDefaultFilterRule,
	DEFAULT_MAPPINGS,
	getCategoriesForProjects,
	getTypesForProjects,
	validateFilterFolders,
} from '../settings';
import {
	AttributeMappingRule,
	FilterStatusScope,
	OpenProjectAttributeKey,
	SyncFilterGroup,
	SyncFilterRule,
	ValueTransformType,
} from '../types';

type SettingControlKey =
	| 'baseUrl'
	| 'pullEnabled'
	| 'autoSyncIntervalMinutes'
	| 'syncOnStartup'
	| 'filenameTemplate'
	| 'anchorProperty';

export class OpenProjectSettingTab extends PluginSettingTab {
	private readonly plugin: OpenProjectSyncPlugin;

	constructor(app: App, plugin: OpenProjectSyncPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	override getSettingDefinitions(): SettingDefinitionItem<SettingControlKey>[] {
		return [
			{
				type: 'group',
				heading: 'Connection',
				items: [
					{
						name: 'Instance URL',
						desc: 'Base URL of your OpenProject instance, without a trailing slash.',
						control: {
							type: 'text',
							key: 'baseUrl',
							defaultValue: '',
							placeholder: 'https://community.openproject.org',
						},
					},
					{
						name: 'API token',
						desc: 'Select or create a secret containing your OpenProject API token (My account → Access tokens).',
						render: (setting) => this.renderApiTokenSetting(setting),
					},
					{
						name: 'Test connection and refresh metadata',
						desc: this.getMetadataDescription(),
						aliases: ['projects', 'types', 'statuses', 'categories'],
						render: (setting) => this.renderMetadataRefreshSetting(setting),
					},
				],
			},
			{
				type: 'group',
				heading: 'Sync behavior',
				items: [
					{
						name: 'Sync from OpenProject to vault',
						desc: 'Pull matching work packages into their filter-group folders.',
						control: {
							type: 'toggle',
							key: 'pullEnabled',
							defaultValue: true,
						},
					},
					{
						name: 'Periodic sync interval (minutes)',
						desc: 'Set to 0 to disable automatic background syncing.',
						control: {
							type: 'number',
							key: 'autoSyncIntervalMinutes',
							defaultValue: 15,
							min: 0,
							step: 1,
						},
					},
					{
						name: 'Sync on startup',
						desc: 'Start a pull sync when the vault has finished loading.',
						control: {
							type: 'toggle',
							key: 'syncOnStartup',
							defaultValue: false,
						},
					},
					{
						name: 'Filename template',
						desc: 'Use {{id}} and {{subject}}. Invalid filename characters are replaced.',
						control: {
							type: 'text',
							key: 'filenameTemplate',
							defaultValue: '{{id}} - {{subject}}',
							placeholder: '{{id}} - {{subject}}',
						},
					},
					{
						name: 'Anchor frontmatter property',
						desc: 'Frontmatter property used to link notes to OpenProject work package IDs.',
						control: {
							type: 'text',
							key: 'anchorProperty',
							defaultValue: 'openproject_id',
							placeholder: 'openproject_id',
						},
					},
				],
			},
			{
				type: 'group',
				heading: 'Attribute mapping',
				items: [
					{
						name: 'Mapping rules',
						desc: 'Configure how OpenProject attributes map to note frontmatter properties.',
						aliases: ['frontmatter', 'transform', 'value map'],
						render: (setting) =>
							this.renderDefinitionSection(setting, (container) =>
								this.renderMappingsSection(container),
							),
					},
				],
			},
			{
				type: 'group',
				heading: 'Sync filters',
				items: [
					{
						name: 'Filter configuration',
						desc: 'Configure which work packages to sync and where their notes are stored.',
						aliases: ['projects', 'statuses', 'categories', 'target folder'],
						render: (setting) =>
							this.renderDefinitionSection(setting, (container) =>
								this.renderFiltersSection(container),
							),
					},
				],
			},
		];
	}

	override getControlValue(key: string): unknown {
		switch (key) {
			case 'baseUrl':
				return this.plugin.settings.baseUrl;
			case 'pullEnabled':
				return this.plugin.settings.pullEnabled;
			case 'autoSyncIntervalMinutes':
				return this.plugin.settings.autoSyncIntervalMinutes;
			case 'syncOnStartup':
				return this.plugin.settings.syncOnStartup;
			case 'filenameTemplate':
				return this.plugin.settings.filenameTemplate;
			case 'anchorProperty':
				return this.plugin.settings.anchorProperty;
			default:
				return super.getControlValue(key);
		}
	}

	override async setControlValue(key: string, value: unknown): Promise<void> {
		switch (key) {
			case 'baseUrl':
				if (typeof value !== 'string') throw new TypeError('Instance URL must be text.');
				this.plugin.settings.baseUrl = value.trim();
				break;
			case 'pullEnabled':
				if (typeof value !== 'boolean') throw new TypeError('Pull sync must be enabled or disabled.');
				this.plugin.settings.pullEnabled = value;
				break;
			case 'autoSyncIntervalMinutes':
				if (typeof value !== 'number' || !Number.isFinite(value)) {
					throw new TypeError('Sync interval must be a number.');
				}
				this.plugin.settings.autoSyncIntervalMinutes = Math.max(0, value);
				break;
			case 'syncOnStartup':
				if (typeof value !== 'boolean') throw new TypeError('Startup sync must be enabled or disabled.');
				this.plugin.settings.syncOnStartup = value;
				break;
			case 'filenameTemplate':
				if (typeof value !== 'string') throw new TypeError('Filename template must be text.');
				this.plugin.settings.filenameTemplate =
					value.trim() || '{{id}} - {{subject}}';
				break;
			case 'anchorProperty':
				if (typeof value !== 'string') throw new TypeError('Anchor property must be text.');
				this.plugin.settings.anchorProperty = value.trim() || 'openproject_id';
				break;
			default:
				await super.setControlValue(key, value);
				return;
		}
		await this.plugin.saveSettings();
		if (key === 'autoSyncIntervalMinutes') {
			this.plugin.updateAutoSyncInterval();
		}
	}

	private renderApiTokenSetting(setting: Setting): void {
		new SecretComponent(this.app, setting.controlEl)
			.setValue(this.plugin.settings.apiKeySecretId)
			.onChange(async (value) => {
				this.plugin.settings.apiKeySecretId = value ?? '';
				await this.plugin.saveSettings();
			});
	}

	private getMetadataDescription(): string {
		const cache = this.plugin.settings.cachedMetadata;
		return cache.lastFetchedAt
			? `Connected as ${cache.currentUserName ?? 'unknown'} · ${cache.projects.length} projects, ${cache.types.length} types, ${cache.statuses.length} statuses, ${cache.categories.length} categories.${cache.warnings?.length ? ' Category data could not be fully loaded.' : ''}`
			: 'Verify credentials and load projects, types, statuses, and categories for filter selection.';
	}

	private renderMetadataRefreshSetting(setting: Setting): void {
		setting.setDesc(this.getMetadataDescription())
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
									const warnings = metadata.warnings?.length
										? ` Category filters may be incomplete: ${metadata.warnings.join(' ')}`
										: '';
									new Notice(
										`Connected to OpenProject as ${metadata.currentUserName ?? 'user'} (${metadata.projects.length} projects).${warnings}`,
									);
									this.update();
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

	private renderDefinitionSection(
		setting: Setting,
		renderSection: (containerEl: HTMLElement) => void,
	): () => void {
		const container = setting.settingEl;
		container.empty();
		container.removeClass('setting-item');
		container.addClass('openproject-settings-section');
		renderSection(container);
		return () => container.empty();
	}

	private renderMappingsSection(containerEl: HTMLElement): void {
		const headingSetting = new Setting(containerEl)
			.setDesc(
				'Configure how OpenProject work package attributes map to note frontmatter properties.',
			);

		headingSetting
			.addButton((btn) =>
				btn.setButtonText('+ Add rule').onClick(async () => {
					this.plugin.settings.mappings.push({
						id: `rule-${Date.now()}`,
						opAttribute: '' as OpenProjectAttributeKey,
						frontmatterKey: '',
						direction: 'pull_only',
						transform: 'passthrough',
					});
					await this.plugin.saveSettings();
					this.update();
				}),
			)
			.addButton((btn) =>
				btn.setButtonText('Reset to defaults').onClick(async () => {
					this.plugin.settings.mappings = [...DEFAULT_MAPPINGS];
					await this.plugin.saveSettings();
					this.update();
				}),
			);

		for (const rule of this.plugin.settings.mappings) {
			this.renderMappingRow(containerEl, rule);
		}
	}

	private renderMappingRow(
		containerEl: HTMLElement,
		rule: AttributeMappingRule,
	): void {
		const row = new Setting(containerEl).setClass('openproject-mapping-row');

		const opAttributes: OpenProjectAttributeKey[] = [
			'subject',
			'status',
			'type',
			'priority',
			'project',
			'category',
			'assignee',
			'startDate',
			'dueDate',
			'estimatedTime',
			'spentTime',
			'percentageDone',
			'author',
			'version',
			'createdAt',
			'updatedAt',
			'url',
			'id',
		];

		row.addDropdown((dropdown) => {
			for (const attr of opAttributes) {
				dropdown.addOption(attr, attr);
			}
			dropdown.setValue(rule.opAttribute).onChange(async (val) => {
				rule.opAttribute = val as OpenProjectAttributeKey;
				await this.plugin.saveSettings();
			});
		});

		row.addText((text) =>
			text
				.setPlaceholder('frontmatter key')
				.setValue(rule.frontmatterKey)
				.onChange(async (val) => {
					rule.frontmatterKey = val.trim();
					await this.plugin.saveSettings();
				}),
		);

		row.addDropdown((dropdown) => {
			dropdown
				.addOption('passthrough', 'As-is')
				.addOption('date', 'Date (YYYY-MM-DD)')
				.addOption('datetime', 'Date & Time (ISO)')
				.addOption('transition_datetime', 'Transition Date & Time')
				.addOption('duration_hours', 'Duration in hours')
				.addOption('boolean_status', 'Is closed (boolean)')
				.addOption('map', 'Custom value map')
				.setValue(rule.transform)
				.onChange(async (val) => {
					rule.transform = val as ValueTransformType;
					await this.plugin.saveSettings();
					this.update();
				});
		});

		row.addExtraButton((btn) =>
			btn
				.setIcon('trash')
				.setTooltip('Delete mapping')
				.onClick(async () => {
					this.plugin.settings.mappings =
						this.plugin.settings.mappings.filter((m) => m.id !== rule.id);
					await this.plugin.saveSettings();
					this.update();
				}),
		);

		if (rule.transform === 'transition_datetime') {
			const tcContainer = containerEl.createDiv({
				cls: 'openproject-value-map',
			});
			new Setting(tcContainer)
				.setName('Trigger values')
				.setDesc(
					'Write the timestamp when the selected attribute equals any of these values (OR logic, case-insensitive). ' +
					'Enter comma-separated values, e.g. "Closed, Rejected".',
				)
				.addText((text) => {
					const currentValues = (rule.triggerValues ?? []).join(', ');
					text
						.setPlaceholder('e.g. Closed, Rejected')
						.setValue(currentValues)
						.onChange(async (val) => {
							rule.triggerValues = val
								.split(',')
								.map((v) => v.trim())
								.filter((v) => v.length > 0);
							await this.plugin.saveSettings();
						});
				});
		}

		if (rule.transform === 'map') {
			const mapContainer = containerEl.createDiv({
				cls: 'openproject-value-map',
			});
			new Setting(mapContainer)
				.setName('Value mapping table (JSON)')
				.setDesc('Format: {"OpenProject Value": "Note Value"}')
				.addTextArea((area) =>
					area
						.setPlaceholder('{"In progress": "doing"}')
						.setValue(
							rule.valueMap ? JSON.stringify(rule.valueMap, null, 2) : '',
						)
						.onChange(async (val) => {
							try {
								const parsed: unknown = val.trim() ? JSON.parse(val) : {};
								if (
									parsed &&
									typeof parsed === 'object' &&
									!Array.isArray(parsed)
								) {
									rule.valueMap = parsed as Record<string, string>;
									await this.plugin.saveSettings();
								}
							} catch {
								// invalid json while typing; ignore
							}
						}),
				);
		}
	}

	private renderFiltersSection(containerEl: HTMLElement): void {
		new Setting(containerEl)
			.setDesc(
				'Each group syncs the union of its alternatives (OR) into one folder. Criteria within an alternative are combined (AND).',
			)
			.addButton((button) =>
				button.setButtonText('Add filter group').onClick(async () => {
					const nextIndex = this.plugin.settings.filterGroups.length + 1;
					this.plugin.settings.filterGroups.push(
						createDefaultFilterGroup(nextIndex),
					);
					await this.plugin.saveSettings();
					this.update();
				}),
			);

		const folderIssues = validateFilterFolders(
			this.plugin.settings.filterGroups,
		);
		const issueByFilterId = new Map(
			folderIssues.map((issue) => [issue.filterGroupId, issue.message]),
		);

		for (const filterGroup of this.plugin.settings.filterGroups) {
			this.renderFilterGroup(
				containerEl,
				filterGroup,
				issueByFilterId.get(filterGroup.id),
			);
		}
	}

	private renderFilterGroup(
		containerEl: HTMLElement,
		filterGroup: SyncFilterGroup,
		folderIssue?: string,
	): void {
		const cardEl = containerEl.createDiv({ cls: 'openproject-filter-card' });

		const headerSetting = new Setting(cardEl)
			.setHeading()
			.setName(filterGroup.name.trim() || 'Untitled filter group')
			.setDesc(
				filterGroup.enabled
					? `Syncing ${filterGroup.alternatives.length} OR alternatives to "${filterGroup.targetFolder || '(no folder)'}"`
					: 'Filter group is disabled',
			);

		headerSetting.addToggle((toggle) =>
			toggle
				.setTooltip('Enable or disable this filter group')
				.setValue(filterGroup.enabled)
				.onChange(async (value) => {
					filterGroup.enabled = value;
					await this.plugin.saveSettings();
					this.update();
				}),
		);

		headerSetting.addExtraButton((button) =>
			button
				.setIcon('trash')
				.setTooltip('Delete filter group')
				.onClick(async () => {
					this.plugin.settings.filterGroups =
						this.plugin.settings.filterGroups.filter(
							(group) => group.id !== filterGroup.id,
						);
					await this.plugin.saveSettings();
					this.update();
				}),
		);

		if (folderIssue) {
			cardEl.createDiv({
				cls: 'openproject-filter-warning',
				text: folderIssue,
			});
		}

		new Setting(cardEl)
			.setName('Group name')
			.setDesc('Descriptive label for this OR group.')
			.addText((text) =>
				text
					.setPlaceholder('e.g. Tasks for my teams')
					.setValue(filterGroup.name)
					.onChange(async (value) => {
						filterGroup.name = value;
						await this.plugin.saveSettings();
						headerSetting.setName(value.trim() || 'Untitled filter group');
					}),
			);

		new Setting(cardEl)
			.setName('Target folder')
			.setDesc('Vault folder shared by all alternatives in this group.')
			.addText((text) =>
				text
					.setPlaceholder('OpenProject/Tasks')
					.setValue(filterGroup.targetFolder)
					.onChange(async (value) => {
						filterGroup.targetFolder = value;
						await this.plugin.saveSettings();
						headerSetting.setDesc(
							filterGroup.enabled
								? `Syncing ${filterGroup.alternatives.length} OR alternatives to "${value.trim() || '(no folder)'}"`
								: 'Filter group is disabled',
						);
					}),
			);

		new Setting(cardEl)
			.setName('Alternative filters')
			.setDesc(
				'Work packages matching any alternative are synced. Add alternatives to combine different queries with OR.',
			)
			.addButton((button) =>
				button.setButtonText('Add alternative').onClick(async () => {
					const nextIndex = filterGroup.alternatives.length + 1;
					const first = filterGroup.alternatives[0];
					const alternative = first
						? {
								...first,
								id: `filter-rule-${Date.now()}-${nextIndex}`,
								name: `Alternative ${nextIndex}`,
								statusIds: [...first.statusIds],
								projectIds: [...first.projectIds],
								typeIds: [...first.typeIds],
								categoryIds: [...first.categoryIds],
							}
						: createDefaultFilterRule(nextIndex);
					filterGroup.alternatives.push(alternative);
					await this.plugin.saveSettings();
					this.update();
				}),
			);

		for (let index = 0; index < filterGroup.alternatives.length; index++) {
			const alternative = filterGroup.alternatives[index];
			if (!alternative) continue;
			this.renderFilterAlternative(
				cardEl,
				filterGroup,
				alternative,
				index,
			);
		}
	}

	private renderFilterAlternative(
		groupEl: HTMLElement,
		filterGroup: SyncFilterGroup,
		alternative: SyncFilterRule,
		index: number,
	): void {
		const alternativeEl = groupEl.createDiv({
			cls: 'openproject-filter-alternative',
		});
		const alternativeHeader = new Setting(alternativeEl)
			.setHeading()
			.setName(alternative.name.trim() || `Alternative ${index + 1}`)
			.setDesc('Criteria in this alternative are combined with AND.');
		if (filterGroup.alternatives.length > 1) {
			alternativeHeader.addExtraButton((button) =>
				button
					.setIcon('trash')
					.setTooltip('Remove alternative')
					.onClick(async () => {
						filterGroup.alternatives =
							filterGroup.alternatives.filter(
								(rule) => rule.id !== alternative.id,
							);
						await this.plugin.saveSettings();
						this.update();
					}),
			);
		}

		new Setting(alternativeEl)
			.setName('Alternative name')
			.addText((text) =>
				text
					.setPlaceholder(`Alternative ${index + 1}`)
					.setValue(alternative.name)
					.onChange(async (value) => {
						alternative.name = value;
						await this.plugin.saveSettings();
						alternativeHeader.setName(
							value.trim() || `Alternative ${index + 1}`,
						);
					}),
			);

		this.renderFilterCriteria(alternativeEl, alternative);
	}

	private renderFilterCriteria(
		cardEl: HTMLElement,
		filter: SyncFilterRule,
	): void {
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
					this.update();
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
						this.update();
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

		const relevantCategories =
			filter.projectIds.length === 1
				? getCategoriesForProjects(cache, filter.projectIds)
				: [];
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
			undefined,
			filter.projectIds.length === 1
				? undefined
				: 'Category filters require exactly one selected project. Select one project or clear the category selection.',
		);

		new Setting(cardEl)
			.setName('Custom filters JSON (optional)')
			.setDesc(
				'Additional OpenProject API v3 criteria for this alternative, e.g. [{"priority":{"operator":"=","values":["8"]}}].',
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
		emptyDescription?: string,
	): void {
		const setting = new Setting(containerEl).setName(label);

		if (options.length === 0) {
			setting.setDesc(
				emptyDescription ??
					(this.plugin.settings.cachedMetadata.lastFetchedAt
						? 'No options available for the selected project(s).'
						: 'Run "Test & refresh" above to load available options from OpenProject.'),
			);
			if (selectedIds.length > 0) {
				setting.addButton((button) =>
					button.setButtonText('Clear selection').onClick(async () => {
						selectedIds.length = 0;
						if (onChanged) {
							onChanged();
						} else {
							await this.plugin.saveSettings();
							this.update();
						}
					}),
				);
			}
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
						void this.plugin.saveSettings().then(() => this.update());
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
							void this.plugin.saveSettings().then(() => this.update());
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
								.then(() => this.update());
						}
					}
				});
			}
		}
	}
}

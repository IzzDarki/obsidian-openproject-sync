import {
	App,
	Modal,
	Notice,
	PluginSettingTab,
	SecretComponent,
	Setting,
	SettingPage,
	type SettingDefinitionItem,
	type SettingDefinitionPage,
} from 'obsidian';
import type OpenProjectSyncPlugin from '../main';
import {
	createDefaultFilterGroup,
	createDefaultFilterRule,
	createDefaultTaggingRule,
	DEFAULT_MAPPINGS,
	getCategoriesForProjects,
	getTypesForProjects,
	NOTETASKS_MAPPINGS,
	validateFilterFolders,
} from '../settings';
import {
	AttributeMappingRule,
	FilterDateScope,
	FilterStatusScope,
	OpenProjectAttributeKey,
	SyncFilterGroup,
	SyncFilterRule,
	TaggingItem,
	TaggingRule,
	ValueTransformType,
} from '../types';

type SettingControlKey =
	| 'baseUrl'
	| 'periodicSyncEnabled'
	| 'autoSyncIntervalMinutes'
	| 'syncOnStartup'
	| 'logApiRequests'
	| 'filenameTemplate'
	| 'anchorProperty';

// The runtime supports page IDs, but the installed Obsidian typings omit them.
type SettingDefinitionPageWithId =
	SettingDefinitionPage<SettingControlKey> & { id: string };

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
						name: 'Allow insecure HTTP',
						desc: 'HTTP does not encrypt your API token or work-package data.',
						render: (setting) => this.renderInsecureHttpSetting(setting),
					},
					{
						name: 'API Token',
						desc: 'Select or create a secret containing your OpenProject API token (My account → Access tokens).',
						render: (setting) => this.renderApiTokenSetting(setting),
					},
					{
						name: 'Test Connection and Refresh Metadata',
						desc: this.getMetadataDescription(),
						aliases: ['projects', 'types', 'statuses', 'categories'],
						render: (setting) => this.renderMetadataRefreshSetting(setting),
					},
				],
			},
			{
				type: 'group',
				heading: 'Sync Behavior',
				items: [
					{
						name: 'Periodic Sync',
						desc: 'Automatically sync at the interval below.',
						control: {
							type: 'toggle',
							key: 'periodicSyncEnabled',
							defaultValue: false,
						},
					},
					{
						name: 'Periodic Sync Interval (Minutes)',
						desc: 'How often to sync automatically.',
						visible: () => this.plugin.settings.periodicSyncEnabled,
						control: {
							type: 'number',
							key: 'autoSyncIntervalMinutes',
							defaultValue: 15,
							min: 1,
							step: 1,
						},
					},
					{
						name: 'Sync on Startup',
						desc: 'Start a pull sync when the vault has finished loading.',
						control: {
							type: 'toggle',
							key: 'syncOnStartup',
							defaultValue: false,
						},
					},
					{
						name: 'Filename Template',
						desc: 'Use {{id}} and {{subject}}. Invalid filename characters are replaced.',
						control: {
							type: 'text',
							key: 'filenameTemplate',
							defaultValue: '{{id}} - {{subject}}',
							placeholder: '{{id}} - {{subject}}',
						},
					},
					{
						name: 'Anchor Frontmatter Property',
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
				heading: 'Attribute Mapping',
				items: [
					{
						name: 'Mapping Rules',
						desc: 'Configure how OpenProject attributes map to note frontmatter properties.',
						aliases: ['frontmatter', 'transform', 'value map'],
						render: (setting) =>
							this.renderDefinitionSection(setting, (container) =>
								this.renderMappingsSection(container),
							),
					},
				],
			},
			this.getTaggingListDefinition(),
			this.getFilterListDefinition(),
			{
				type: 'page',
				name: 'Advanced',
				desc: 'Optional diagnostics and advanced settings.',
				items: [
					{
						type: 'group',
						heading: 'Diagnostics',
						items: [
							{
								name: 'Log API Requests',
								desc: 'Print each OpenProject API request method and URL to the developer console. Authorization headers and API tokens are not logged.',
								control: {
									type: 'toggle',
									key: 'logApiRequests',
									defaultValue: false,
								},
							},
						],
					},
				],
			},
		];
	}

	override getControlValue(key: string): unknown {
		switch (key) {
			case 'baseUrl':
				return this.plugin.settings.baseUrl;
			case 'periodicSyncEnabled':
				return this.plugin.settings.periodicSyncEnabled;
			case 'autoSyncIntervalMinutes':
				return this.plugin.settings.autoSyncIntervalMinutes;
			case 'syncOnStartup':
				return this.plugin.settings.syncOnStartup;
			case 'logApiRequests':
				return this.plugin.settings.logApiRequests;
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
			case 'periodicSyncEnabled':
				if (typeof value !== 'boolean') throw new TypeError('Periodic sync must be enabled or disabled.');
				this.plugin.settings.periodicSyncEnabled = value;
				break;
			case 'autoSyncIntervalMinutes':
				if (typeof value !== 'number' || !Number.isFinite(value)) {
					throw new TypeError('Sync interval must be a number.');
				}
				this.plugin.settings.autoSyncIntervalMinutes = Math.max(
					1,
					Math.floor(value),
				);
				break;
			case 'syncOnStartup':
				if (typeof value !== 'boolean') throw new TypeError('Startup sync must be enabled or disabled.');
				this.plugin.settings.syncOnStartup = value;
				break;
			case 'logApiRequests':
				if (typeof value !== 'boolean') throw new TypeError('API request logging must be enabled or disabled.');
				this.plugin.settings.logApiRequests = value;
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
		if (key === 'periodicSyncEnabled' || key === 'autoSyncIntervalMinutes') {
			this.plugin.updateAutoSyncInterval();
		}
		if (key === 'periodicSyncEnabled') this.update();
	}

	private formatAttributeLabel(attribute: OpenProjectAttributeKey): string {
		if (attribute === 'id') return 'ID';
		if (attribute === 'url') return 'URL';
		return attribute
			.replace(/([a-z0-9])([A-Z])/g, '$1 $2')
			.replace(/^./, (firstLetter) => firstLetter.toUpperCase());
	}

	private renderApiTokenSetting(setting: Setting): void {
		new SecretComponent(this.app, setting.controlEl)
			.setValue(this.plugin.settings.apiKeySecretId)
			.onChange(async (value) => {
				this.plugin.settings.apiKeySecretId = value ?? '';
				await this.plugin.saveSettings();
			});
	}

	private renderInsecureHttpSetting(setting: Setting): void {
		setting.setDesc(
			'HTTP does not encrypt your API token or work-package data.',
		);
		setting.addToggle((component) =>
			component
				.setValue(this.plugin.settings.allowInsecureHttp)
				.onChange((enabled) => {
					if (enabled) {
						component.setValue(false);
						this.confirmInsecureHttpConsent();
					} else {
						void this.setInsecureHttpAllowed(false);
					}
				}),
		);
	}

	private confirmInsecureHttpConsent(): void {
		const modal = new Modal(this.app);
		modal.setTitle('Allow insecure HTTP?');
		modal.contentEl.createEl('p', {
			text: 'HTTP does not encrypt your API token or work-package data. Anyone able to observe the connection may read them. Only continue if you understand the risk.',
		});

		new Setting(modal.contentEl)
			.addButton((button) =>
				button.setButtonText('Cancel').onClick(() => modal.close()),
			)
			.addButton((button) =>
				button
					.setButtonText('Allow HTTP')
					.setCta()
					.onClick(() => {
						modal.close();
						void this.setInsecureHttpAllowed(true);
					}),
			);

		modal.open();
	}

	private async setInsecureHttpAllowed(allowed: boolean): Promise<void> {
		const previousValue = this.plugin.settings.allowInsecureHttp;
		this.plugin.settings.allowInsecureHttp = allowed;
		try {
			await this.plugin.saveSettings();
			this.update();
		} catch (error) {
			this.plugin.settings.allowInsecureHttp = previousValue;
			const message = error instanceof Error ? error.message : 'Unknown error';
			new Notice(`Failed to update HTTP permission: ${message}`);
			this.update();
		}
	}

	private getMetadataDescription(): string {
		const cache = this.plugin.settings.cachedMetadata;
		return cache.lastFetchedAt
			? `Connected as ${cache.currentUserName ?? 'unknown'} · ${cache.projects.length} projects, ${cache.types.length} types, ${cache.statuses.length} statuses, ${cache.categories.length} categories.${cache.warnings?.length ? ' Some filter options may be incomplete.' : ''}`
			: 'Verify credentials and load projects, assignees, types, statuses, and categories for filter selection.';
	}

	private renderMetadataRefreshSetting(setting: Setting): void {
		setting.setDesc(this.getMetadataDescription())
			.addButton((button) =>
				button
					.setButtonText('Test & Refresh')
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
										? ` Some filter options may be incomplete: ${metadata.warnings.join(' ')}`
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
							button.setButtonText('Test & Refresh');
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
				btn.setButtonText('+ Add Rule').onClick(async () => {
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
				btn.setButtonText('Reset / Apply Preset').onClick(() =>
					this.openMappingPresetModal(),
				),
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
			'responsible',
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
				dropdown.addOption(attr, this.formatAttributeLabel(attr));
			}
			dropdown.setValue(rule.opAttribute).onChange(async (val) => {
				rule.opAttribute = val as OpenProjectAttributeKey;
				await this.plugin.saveSettings();
			});
		});

		row.addText((text) =>
			text
				.setPlaceholder('Frontmatter Key')
				.setValue(rule.frontmatterKey)
				.onChange(async (val) => {
					rule.frontmatterKey = val.trim();
					await this.plugin.saveSettings();
				}),
		);

		row.addDropdown((dropdown) => {
			dropdown
				.addOption('passthrough', 'As-Is')
				.addOption('date', 'Date (YYYY-MM-DD)')
				.addOption('datetime', 'Date & Time (ISO)')
				.addOption('transition_datetime', 'Transition Date & Time')
				.addOption('duration_hours', 'Duration in Hours')
				.addOption('boolean_status', 'Is Closed (Boolean)')
				.addOption('map', 'Custom Value Map')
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
				.setTooltip('Delete Mapping')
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
				.setName('Trigger Values')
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
				.setName('Value Mapping Table (JSON)')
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

	private getTaggingListDefinition(): SettingDefinitionItem<SettingControlKey> {
		const rules = this.plugin.settings.taggingRules;
		return {
			type: 'list',
			heading: 'Tagging',
			emptyState: 'No tagging rules yet. Add a rule to add tags or links to synced notes.',
			addItem: {
				name: 'Add Tagging Rule',
				action: () => {
					rules.push(createDefaultTaggingRule(rules.length + 1));
					this.persistSettingsListChanges();
				},
			},
			onDelete: (index) => {
				const rule = rules[index];
				if (rule) this.requestTaggingRuleDeletion(rule.id);
			},
			onReorder: (oldIndex, newIndex) => {
				const [rule] = rules.splice(oldIndex, 1);
				if (rule) {
					rules.splice(newIndex, 0, rule);
					this.persistSettingsListChanges();
				}
			},
			items: rules.map((rule): SettingDefinitionPageWithId => ({
				type: 'page',
				id: `tagging-${rule.id}`,
				name: rule.name.trim() || 'Untitled Tagging Rule',
				desc: this.summarizeTaggingItems(rule.items),
				items: this.getTaggingRulePageItems(rule),
			})),
		};
	}

	private getTaggingRulePageItems(
		rule: TaggingRule,
	): SettingDefinitionItem<SettingControlKey>[] {
		return [
			{
				name: 'Rule name',
				render: (setting) => {
					setting.addText((text) =>
						text
							.setPlaceholder('e.g. Team tasks')
							.setValue(rule.name)
							.onChange(async (value) => {
								rule.name = value;
								await this.plugin.saveSettings();
								this.update();
							}),
					);
				},
			},
			this.getTaggingItemsDefinition(rule),
			this.getFilterAlternativesDefinition(
				rule.alternatives,
				(alternativeId) =>
					this.requestTaggingFilterRuleDeletion(rule.id, alternativeId),
				'Match Any of These Rules',
			),
			{
				name: 'Delete Tagging Rule',
				desc: 'Remove this rule and its OR filter rules.',
				render: (setting) => {
					setting.addButton((button) =>
						button
							.setButtonText('Delete Tagging Rule')
							.setIcon('trash')
							.setDestructive()
							.onClick(() => this.requestTaggingRuleDeletion(rule.id)),
					);
				},
			},
		];
	}

	private getTaggingItemsDefinition(
		rule: TaggingRule,
	): SettingDefinitionItem<SettingControlKey> {
		return {
			type: 'list',
			heading: 'Tags and wikilinks',
			emptyState: 'No output items. Add a tag or wikilink.',
			addItem: {
				name: 'Add item',
				action: () => {
					rule.items.push({ type: 'tag', value: '' });
					this.persistSettingsListChanges();
				},
			},
			onDelete: (index) => {
				rule.items.splice(index, 1);
				this.persistSettingsListChanges();
			},
			onReorder: (oldIndex, newIndex) => {
				const [item] = rule.items.splice(oldIndex, 1);
				if (item) {
					rule.items.splice(newIndex, 0, item);
					this.persistSettingsListChanges();
				}
			},
			items: rule.items.map((item, index): SettingDefinitionPageWithId => ({
				type: 'page',
				id: `tagging-item-${rule.id}-${index}`,
				name:
					item.type === 'tag'
						? `#${item.value.replace(/^#+/, '') || 'empty tag'}`
						: `[[${item.value.replace(/^\[\[|\]\]$/g, '') || 'empty link'}]]`,
				items: [
					{
						name: 'Item type',
						render: (setting) => {
							setting.addDropdown((dropdown) =>
								dropdown
									.addOption('tag', 'Tag')
									.addOption('link', 'Wikilink')
									.setValue(item.type)
									.onChange(async (value) => {
										item.type = value as TaggingItem['type'];
										await this.plugin.saveSettings();
										this.update();
									}),
							);
						},
					},
					{
						name: item.type === 'tag' ? 'Tag' : 'Wikilink target',
						desc:
							item.type === 'tag'
								? 'Enter a tag with or without the leading #.'
								: 'Enter a note target, with or without [[brackets]].',
						render: (setting) => {
							setting.addText((text) =>
								text
									.setPlaceholder(item.type === 'tag' ? 'project/team' : 'Project note')
									.setValue(item.value)
									.onChange(async (value) => {
										item.value = value;
										await this.plugin.saveSettings();
										this.update();
									}),
							);
						},
					},
				],
			})),
		};
	}

	private summarizeTaggingItems(items: TaggingItem[]): string {
		const rendered = items
			.map((item) =>
				item.type === 'tag'
					? `#${item.value.replace(/^#+/, '').trim()}`
					: `[[${item.value.replace(/^\[\[|\]\]$/g, '').trim()}]]`,
			)
			.filter((item) => item !== '#' && item !== '[[]]');
		return rendered.length ? rendered.join(' · ') : 'No tags or links configured';
	}

	private requestTaggingRuleDeletion(ruleId: string): void {
		const rule = this.plugin.settings.taggingRules.find(
			(candidate) => candidate.id === ruleId,
		);
		if (!rule) return;
		this.confirmDeletion(
			'Delete tagging rule?',
			`Delete "${rule.name.trim() || 'Untitled Tagging Rule'}" and its filter rules? This cannot be undone.`,
			'Delete Rule',
			() => {
				const index = this.plugin.settings.taggingRules.findIndex(
					(candidate) => candidate.id === ruleId,
				);
				if (index !== -1) {
					this.plugin.settings.taggingRules.splice(index, 1);
					this.persistSettingsListChanges();
				}
			},
		);
	}

	private requestTaggingFilterRuleDeletion(
		taggingRuleId: string,
		filterRuleId: string,
	): void {
		const rule = this.plugin.settings.taggingRules.find(
			(candidate) => candidate.id === taggingRuleId,
		);
		const alternative = rule?.alternatives.find(
			(candidate) => candidate.id === filterRuleId,
		);
		if (!rule || !alternative) return;
		this.confirmDeletion(
			'Delete OR rule?',
			'Remove this alternative from the tagging rule? This cannot be undone.',
			'Delete OR rule',
			() => {
				const index = rule.alternatives.findIndex(
					(candidate) => candidate.id === filterRuleId,
				);
				if (index !== -1) {
					rule.alternatives.splice(index, 1);
					this.persistSettingsListChanges();
				}
			},
		);
	}

	private getFilterAlternativesDefinition(
		alternatives: SyncFilterRule[],
		requestDeletion: (ruleId: string) => void,
		heading: string,
	): SettingDefinitionItem<SettingControlKey> {
		return {
			type: 'list',
			heading,
			emptyState: 'No rules yet. Add a rule to make this configuration usable.',
			addItem: {
				name: 'Add Rule',
				action: () => {
					const nextIndex = alternatives.length + 1;
					const first = alternatives[0];
					const rule = first
						? cloneFilterRule(first, nextIndex)
						: createDefaultFilterRule(nextIndex);
					alternatives.push(rule);
					this.persistSettingsListChanges();
				},
			},
			onDelete: (index) => {
				const alternative = alternatives[index];
				if (alternative) requestDeletion(alternative.id);
			},
			onReorder: (oldIndex, newIndex) => {
				const [alternative] = alternatives.splice(oldIndex, 1);
				if (alternative) {
					alternatives.splice(newIndex, 0, alternative);
					this.persistSettingsListChanges();
				}
			},
			items: alternatives.map(
				(alternative): SettingDefinitionPageWithId => ({
					type: 'page',
					id: `filter-rule-${alternative.id}`,
					name: this.summarizeFilterRule(alternative),
					page: () => {
						let page: FilterRuleSettingPage;
						page = new FilterRuleSettingPage(
							'Edit Filter Rule',
							(containerEl) =>
								this.renderFilterCriteria(
									containerEl,
									alternative,
									() => {
										page.display();
										this.update();
									},
									() => requestDeletion(alternative.id),
								),
							() => this.update(),
						);
						return page;
					},
				}),
			),
		};
	}

	private getFilterListDefinition(): SettingDefinitionItem<SettingControlKey> {
		const filterGroups = this.plugin.settings.filterGroups;
		const folderIssues = new Map(
			validateFilterFolders(filterGroups).map((issue) => [
				issue.filterGroupId,
				issue.message,
			]),
		);

		return {
			type: 'list',
			heading: 'Sync Filters',
			emptyState: 'No filters yet. Add a filter to choose what to sync.',
			addItem: {
				name: 'Add Filter',
				action: () => {
					filterGroups.push(
						createDefaultFilterGroup(filterGroups.length + 1),
					);
					this.persistSettingsListChanges();
				},
			},
			onDelete: (index) => {
				const filterGroup = filterGroups[index];
				if (filterGroup) {
					this.requestFilterGroupDeletion(filterGroup.id);
				}
			},
			onReorder: (oldIndex, newIndex) => {
				const [movedFilter] = filterGroups.splice(oldIndex, 1);
				if (movedFilter) {
					filterGroups.splice(newIndex, 0, movedFilter);
					this.persistSettingsListChanges();
				}
			},
			items: filterGroups.map((filterGroup): SettingDefinitionPageWithId => {
				const folderIssue = folderIssues.get(filterGroup.id);

				return {
					type: 'page',
					id: `filter-${filterGroup.id}`,
					name: filterGroup.name.trim() || 'Untitled Filter',
					desc: filterGroup.targetFolder || 'No target folder set',
					displayValue: filterGroup.enabled ? 'Enabled' : 'Disabled',
					status:
						folderIssue || filterGroup.alternatives.length === 0
							? 'warning'
							: null,
					items: this.getFilterPageItems(filterGroup),
				};
			}),
		};
	}

	private getFilterPageItems(
		filterGroup: SyncFilterGroup,
	): SettingDefinitionItem<SettingControlKey>[] {
		return [
			{
				name: 'Enable Filter',
				desc: 'Include this filter when syncing all filters.',
				render: (setting) => {
					setting.addToggle((toggle) =>
						toggle
							.setValue(filterGroup.enabled)
							.onChange(async (enabled) => {
								filterGroup.enabled = enabled;
								await this.plugin.saveSettings();
								this.update();
							}),
					);
				},
			},
			{
				name: 'Filter Name',
				render: (setting) => {
					setting.addText((text) =>
						text
							.setPlaceholder('e.g. Tasks for my teams')
							.setValue(filterGroup.name)
							.onChange(async (name) => {
								filterGroup.name = name;
								await this.plugin.saveSettings();
								this.update();
							}),
					);
				},
			},
			{
				name: 'Target Folder',
				desc: 'Vault folder where notes matching any OR rule will be saved.',
				render: (setting) => {
					setting.addText((text) =>
						text
							.setPlaceholder('OpenProject/Tasks')
							.setValue(filterGroup.targetFolder)
							.onChange(async (folder) => {
								filterGroup.targetFolder = folder;
								await this.plugin.saveSettings();
								this.update();
							}),
					);
				},
			},
			this.getFilterAlternativesDefinition(
				filterGroup.alternatives,
				(alternativeId) =>
					this.requestFilterRuleDeletion(filterGroup.id, alternativeId),
				'Match Any of These Rules',
			),
			{
				name: 'Delete Filter',
				desc: 'Remove this filter and all its OR rules.',
				render: (setting) => {
					setting.addButton((button) =>
						button
							.setButtonText('Delete Filter')
							.setIcon('trash')
							.setDestructive()
							.onClick(() =>
								this.requestFilterGroupDeletion(filterGroup.id),
							),
					);
				},
			},
		];
	}

	private summarizeFilterRule(rule: SyncFilterRule): string {
		const cache = this.plugin.settings.cachedMetadata;
		const parts: string[] = [];
		const getNames = (
			ids: number[],
			items: Array<{ id: number; name: string }>,
		): string[] =>
			ids.map((id) => items.find((item) => item.id === id)?.name ?? `ID ${id}`);

		const projects = getNames(rule.projectIds, cache.projects);
		if (projects.length > 0) {
			parts.push(
				`${projects.length === 1 ? 'Project' : 'Projects'}: ${projects.join(', ')}`,
			);
		}

		const types = getNames(rule.typeIds, cache.types);
		if (types.length > 0) parts.push(`Types: ${types.join(', ')}`);

		const categories = getNames(rule.categoryIds, cache.categories);
		if (categories.length > 0) {
			parts.push(`Categories: ${categories.join(', ')}`);
		}

		if (rule.statusScope === 'open') {
			parts.push('Open Only');
		} else if (rule.statusScope === 'closed') {
			parts.push('Closed Only');
		} else if (rule.statusScope === 'custom') {
			const statuses = getNames(rule.statusIds, cache.statuses);
			parts.push(
				statuses.length > 0
					? `Statuses: ${statuses.join(', ')}`
					: 'No Statuses Selected',
			);
		}

		const dateScopeLabels: Record<FilterDateScope, string> = {
			scheduled_today: 'Scheduled Today',
			scheduled_in_future: 'Scheduled in the Future',
			overdue: 'Overdue',
			undated: 'Undated',
		};
		for (const dateScope of rule.dateScopes) {
			parts.push(dateScopeLabels[dateScope]);
		}

		const ruleProjectId =
			rule.projectIds.length === 1 ? rule.projectIds[0] : undefined;
		const ruleAssignees =
			ruleProjectId === undefined
				? []
				: (cache.assigneesByProjectId[ruleProjectId] ?? []);
		const assignees = rule.assigneeValues.map((value) =>
			value === 'me'
				? 'Me'
				: (ruleAssignees.find((assignee) => assignee.id === value)?.name ??
					`ID ${value}`),
		);
		if (assignees.length > 0) {
			parts.push(`Assignees: ${assignees.join(', ')}`);
		}
		const responsiblePeople = rule.responsibleValues?.map((value) =>
			value === 'me'
				? 'Me'
				: (ruleAssignees.find((person) => person.id === value)?.name ??
					`ID ${value}`),
		);
		if (responsiblePeople && responsiblePeople.length > 0) {
			parts.push(`Responsible: ${responsiblePeople.join(', ')}`);
		}
		if (rule.customFiltersJson.trim()) parts.push('Custom API Conditions');

		return parts.length > 0 ? parts.join(' · ') : 'All Work Packages';
	}

	private persistSettingsListChanges(): void {
		void this.plugin.saveSettings().then(
			() => this.update(),
			(error: unknown) => {
				const message =
					error instanceof Error ? error.message : 'Unknown error';
				new Notice(`Failed to save filter changes: ${message}`);
				this.update();
			},
		);
	}

	private requestFilterGroupDeletion(filterGroupId: string): void {
		const filterGroup = this.plugin.settings.filterGroups.find(
			(group) => group.id === filterGroupId,
		);
		if (!filterGroup) return;

		const name = filterGroup.name.trim() || 'Untitled Filter';
		this.confirmDeletion(
			'Delete filter?',
			`Delete "${name}" and all its OR rules? This cannot be undone.`,
			'Delete Filter',
			() => {
				const index = this.plugin.settings.filterGroups.findIndex(
					(group) => group.id === filterGroupId,
				);
				if (index !== -1) {
					this.plugin.settings.filterGroups.splice(index, 1);
					this.persistSettingsListChanges();
				}
			},
		);
	}

	private requestFilterRuleDeletion(
		filterGroupId: string,
		filterRuleId: string,
	): void {
		const filterGroup = this.plugin.settings.filterGroups.find(
			(group) => group.id === filterGroupId,
		);
		if (!filterGroup) return;
		const alternative = filterGroup.alternatives.find(
			(rule) => rule.id === filterRuleId,
		);
		if (!alternative) return;

		this.confirmDeletion(
			'Delete OR rule?',
			'Remove this alternative from the filter? This cannot be undone.',
			'Delete OR rule',
			() => {
				const currentGroup = this.plugin.settings.filterGroups.find(
					(group) => group.id === filterGroupId,
				);
				const index =
					currentGroup?.alternatives.findIndex(
						(rule) => rule.id === filterRuleId,
					) ?? -1;
				if (currentGroup && index !== -1) {
					currentGroup.alternatives.splice(index, 1);
					this.persistSettingsListChanges();
				}
			},
		);
	}

	private openMappingPresetModal(): void {
		const modal = new Modal(this.app);
		let selectedPreset = 'defaults';

		modal.setTitle('Reset / Apply Preset');
		modal.contentEl.createEl('p', {
			text: 'Replace all current mapping rules with the selected preset?',
		});

		new Setting(modal.contentEl)
			.setName('Preset')
			.addDropdown((dropdown) =>
				dropdown
					.addOption('defaults', 'Defaults')
					.addOption('notetasks', 'NoteTasks Compatible')
					.setValue(selectedPreset)
					.onChange((value) => {
						selectedPreset = value;
					}),
			);

		new Setting(modal.contentEl)
			.addButton((button) =>
				button.setButtonText('Cancel').onClick(() => modal.close()),
			)
			.addButton((button) =>
				button
					.setButtonText('Apply Preset')
					.setCta()
					.onClick(async () => {
						const preset =
							selectedPreset === 'notetasks'
								? NOTETASKS_MAPPINGS
								: DEFAULT_MAPPINGS;
						this.plugin.settings.mappings = preset.map((mapping) => ({
							...mapping,
							triggerValues: mapping.triggerValues
								? [...mapping.triggerValues]
								: undefined,
						}));
						await this.plugin.saveSettings();
						modal.close();
						this.update();
					}),
			);

		modal.open();
	}

	private confirmDeletion(
		title: string,
		message: string,
		confirmText: string,
		onConfirm: () => void,
	): void {
		const modal = new Modal(this.app);
		modal.setTitle(title);
		modal.contentEl.createEl('p', { text: message });

		new Setting(modal.contentEl)
			.addButton((button) =>
				button.setButtonText('Cancel').onClick(() => modal.close()),
			)
			.addButton((button) =>
				button
					.setButtonText(confirmText)
					.setDestructive()
					.onClick(() => {
						modal.close();
						onConfirm();
					}),
			);

		modal.open();
	}

	private renderFilterCriteria(
		cardEl: HTMLElement,
		filter: SyncFilterRule,
		refreshPage: () => void,
		deleteRule: () => void,
	): void {
		const cache = this.plugin.settings.cachedMetadata;

		this.renderMultiSelect(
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
				const validAssigneeIds = new Set(
					filter.projectIds.length === 1
						? (cache.assigneesByProjectId[filter.projectIds[0] ?? -1] ?? []).map(
								(assignee) => assignee.id,
							)
						: [],
				);
				filter.assigneeValues = filter.assigneeValues.filter(
					(value) => value === 'me' || validAssigneeIds.has(value),
				);
				filter.responsibleValues = (filter.responsibleValues ?? []).filter(
					(value) => value === 'me' || validAssigneeIds.has(value),
				);
				void this.plugin.saveSettings().then(() => {
					refreshPage();
				});
			},
			undefined,
			refreshPage,
		);

		const assigneeProjectId =
			filter.projectIds.length === 1 ? filter.projectIds[0] : undefined;
		const availableAssignees =
			assigneeProjectId === undefined
				? []
				: cache.assigneesByProjectId[assigneeProjectId];
		const assigneeDescription =
			assigneeProjectId === undefined
				? 'Select exactly one project to choose other assignees. Me is always available.'
				: availableAssignees === undefined
					? 'Assignees could not be loaded for this project. Me is still available.'
					: availableAssignees.filter(
								(assignee) => assignee.id !== cache.currentUserId,
							).length === 0
						? 'No other assignees are available for this project.'
						: undefined;
		const assigneeOptions: Array<{ id: number | 'me'; label: string }> = [
			{ id: 'me', label: 'Me' },
			...(availableAssignees ?? [])
				.filter((assignee) => assignee.id !== cache.currentUserId)
				.map((assignee) => ({
					id: assignee.id,
					label: assignee.name,
				})),
		];
		this.renderMultiSelect(
			cardEl,
			'Assignees',
			assigneeOptions,
			filter.assigneeValues,
			undefined,
			assigneeDescription,
			refreshPage,
		);

		this.renderMultiSelect(
			cardEl,
			'Responsible',
			assigneeOptions,
			filter.responsibleValues ?? [],
			undefined,
			assigneeDescription,
			refreshPage,
		);

		this.renderMultiSelect(
			cardEl,
			'Date Phases',
			[
				{ id: 'scheduled_today', label: 'Scheduled Today' },
				{ id: 'scheduled_in_future', label: 'Scheduled in the Future' },
				{ id: 'overdue', label: 'Overdue' },
				{ id: 'undated', label: 'Undated' },
			],
			filter.dateScopes,
			undefined,
			undefined,
			refreshPage,
		);

		new Setting(cardEl)
			.setName('Status Scope')
			.addDropdown((dropdown) =>
				dropdown
					.addOption('open', 'Open Only')
					.addOption('closed', 'Closed Only')
					.addOption('all', 'All Statuses')
					.addOption('custom', 'Custom Status Selection')
					.setValue(filter.statusScope)
					.onChange(async (value) => {
						filter.statusScope = value as FilterStatusScope;
						await this.plugin.saveSettings();
						refreshPage();
					}),
			);

		if (filter.statusScope === 'custom') {
			this.renderMultiSelect(
				cardEl,
				'Statuses',
				cache.statuses.map((s) => ({ id: s.id, label: s.name })),
				filter.statusIds,
				undefined,
				undefined,
				refreshPage,
			);
		}

		const relevantTypes = getTypesForProjects(cache, filter.projectIds);
		this.renderMultiSelect(
			cardEl,
			'Types',
			relevantTypes.map((t) => ({ id: t.id, label: t.name })),
			filter.typeIds,
			undefined,
			undefined,
			refreshPage,
		);

		const relevantCategories =
			filter.projectIds.length === 1
				? getCategoriesForProjects(cache, filter.projectIds)
				: [];
		this.renderMultiSelect(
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
			refreshPage,
		);

		new Setting(cardEl)
			.setName('Custom Filters JSON (Optional)')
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

		new Setting(cardEl)
			.setName('Delete OR rule')
			.setDesc('Remove this alternative from the filter.')
			.addButton((button) =>
				button
					.setButtonText('Delete OR rule')
					.setIcon('trash')
					.setDestructive()
					.onClick(deleteRule),
			);
	}

	private renderMultiSelect<T extends string | number>(
		containerEl: HTMLElement,
		label: string,
		options: Array<{ id: T; label: string }>,
		selectedValues: T[],
		onChanged?: () => void,
		description?: string,
		refreshPage: () => void = () => this.update(),
	): void {
		const setting = new Setting(containerEl).setName(label);

		if (options.length === 0) {
			setting.setDesc(
				description ??
					(this.plugin.settings.cachedMetadata.lastFetchedAt
						? 'No options available for the selected project(s).'
						: 'Run "Test & Refresh" above to load available options from OpenProject.'),
			);
			if (selectedValues.length > 0) {
				setting.addButton((button) =>
					button.setButtonText('Clear Selection').onClick(async () => {
						selectedValues.length = 0;
						if (onChanged) {
							onChanged();
						} else {
							await this.plugin.saveSettings();
							refreshPage();
						}
					}),
				);
			}
			return;
		}

		setting.setDesc(
			description ??
				(selectedValues.length === 0
					? 'All (no restriction)'
					: `${selectedValues.length} of ${options.length} selected`),
		);

		const unselected = options.filter(
			(opt) => !selectedValues.includes(opt.id),
		);

		setting.addDropdown((dropdown) => {
			dropdown.addOption('', '+ Add...');
			for (const opt of unselected) {
				dropdown.addOption(String(opt.id), opt.label);
			}
			dropdown.onChange((val) => {
				if (!val) return;
				const option = options.find((opt) => String(opt.id) === val);
				if (option && !selectedValues.includes(option.id)) {
					selectedValues.push(option.id);
					if (onChanged) {
						onChanged();
					} else {
						void this.plugin.saveSettings().then(refreshPage);
					}
				}
			});
		});

		if (selectedValues.length > 0) {
			setting.addExtraButton((btn) => {
				btn.setIcon('x')
					.setTooltip('Clear All')
					.onClick(() => {
						selectedValues.length = 0;
						if (onChanged) {
							onChanged();
						} else {
							void this.plugin.saveSettings().then(refreshPage);
						}
					});
			});

			const pillsContainer = containerEl.createDiv({
				cls: 'openproject-pill-list',
			});

			const optionMap = new Map(
				options.map((opt) => [String(opt.id), opt.label]),
			);
			for (const value of selectedValues) {
				const optLabel = optionMap.get(String(value)) ?? `ID ${value}`;
				const pill = pillsContainer.createSpan({ cls: 'openproject-pill' });
				pill.createSpan({ text: optLabel });
				const removeBtn = pill.createSpan({
					cls: 'openproject-pill-remove',
					text: '×',
				});
				removeBtn.addEventListener('click', () => {
					const idx = selectedValues.indexOf(value);
					if (idx !== -1) {
						selectedValues.splice(idx, 1);
						if (onChanged) {
							onChanged();
						} else {
							void this.plugin.saveSettings().then(refreshPage);
						}
					}
				});
			}
		}
	}
}

function cloneFilterRule(rule: SyncFilterRule, index: number): SyncFilterRule {
	return {
		...rule,
		id: `filter-rule-${Date.now()}-${index}`,
		name: `Alternative ${index}`,
		assigneeValues: [...rule.assigneeValues],
		responsibleValues: [...(rule.responsibleValues ?? [])],
		statusIds: [...rule.statusIds],
		projectIds: [...rule.projectIds],
		typeIds: [...rule.typeIds],
		categoryIds: [...rule.categoryIds],
		dateScopes: [...rule.dateScopes],
	};
}

class FilterRuleSettingPage extends SettingPage {
	constructor(
		title: string,
		private readonly renderFilter: (containerEl: HTMLElement) => void,
		private readonly onHide: () => void,
	) {
		super();
		this.title = title;
	}

	display(): void {
		this.containerEl.empty();
		this.renderFilter(this.containerEl);
	}

	hide(): void {
		super.hide();
		this.onHide();
	}
}

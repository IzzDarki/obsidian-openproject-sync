import {
	AttributeMappingRule,
	FilterFolderIssue,
	OpenProjectCategory,
	OpenProjectMetadataCache,
	OpenProjectType,
	SyncFilterGroup,
	SyncFilterRule,
	TaggingRule,
} from './types';

export interface OpenProjectSyncSettings {
	baseUrl: string;
	apiKeySecretId: string;
	periodicSyncEnabled: boolean;
	pushEnabled: boolean;
	anchorProperty: string;
	filenameTemplate: string;
	autoSyncIntervalMinutes: number;
	syncOnStartup: boolean;
	logApiRequests: boolean;
	allowInsecureHttp: boolean;
	filterGroups: SyncFilterGroup[];
	mappings: AttributeMappingRule[];
	taggingRules: TaggingRule[];
	cachedMetadata: OpenProjectMetadataCache;
}

export const EMPTY_METADATA_CACHE: OpenProjectMetadataCache = {
	lastFetchedAt: null,
	currentUserId: null,
	currentUserName: null,
	assigneesByProjectId: {},
	projects: [],
	types: [],
	statuses: [],
	priorities: [],
	categories: [],
	projectTypeIds: {},
	warnings: [],
};

export function createDefaultFilterRule(index = 1): SyncFilterRule {
	return {
		id: `filter-rule-${Date.now()}-${index}`,
		name: index === 1 ? 'Assigned to me' : `Alternative ${index}`,
		assigneeValues: index === 1 ? ['me'] : [],
		responsibleValues: [],
		statusScope: 'open',
		dateScopes: [],
		statusIds: [],
		projectIds: [],
		typeIds: [],
		categoryIds: [],
		customFiltersJson: '',
	};
}

export function createDefaultFilterGroup(index = 1): SyncFilterGroup {
	const name = index === 1 ? 'Assigned to me' : `Filter group ${index}`;
	const alternative = createDefaultFilterRule(index);
	alternative.name = name;
	return {
		id: `filter-group-${Date.now()}-${index}`,
		name,
		enabled: true,
		targetFolder:
			index === 1 ? 'OpenProject/Assigned' : `OpenProject/Filter-${index}`,
		alternatives: [alternative],
	};
}

export function createDefaultTaggingRule(index = 1): TaggingRule {
	const alternative = createDefaultFilterRule(index);
	alternative.name = `Alternative ${index}`;
	return {
		id: `tagging-rule-${Date.now()}-${index}`,
		name: `Tagging rule ${index}`,
		items: [],
		alternatives: [alternative],
	};
}

export const DEFAULT_MAPPINGS: AttributeMappingRule[] = [
	{
		id: 'rule-subject',
		opAttribute: 'subject',
		frontmatterKey: 'Title',
		direction: 'pull_only',
		transform: 'passthrough',
	},
	{
		id: 'rule-status',
		opAttribute: 'status',
		frontmatterKey: 'Status',
		direction: 'pull_only',
		transform: 'passthrough',
	},
	{
		id: 'rule-type',
		opAttribute: 'type',
		frontmatterKey: 'Type',
		direction: 'pull_only',
		transform: 'passthrough',
	},
	{
		id: 'rule-priority',
		opAttribute: 'priority',
		frontmatterKey: 'Priority',
		direction: 'pull_only',
		transform: 'passthrough',
	},
	{
		id: 'rule-project',
		opAttribute: 'project',
		frontmatterKey: 'Project',
		direction: 'pull_only',
		transform: 'passthrough',
	},
	{
		id: 'rule-category',
		opAttribute: 'category',
		frontmatterKey: 'Category',
		direction: 'pull_only',
		transform: 'passthrough',
	},
	{
		id: 'rule-assignee',
		opAttribute: 'assignee',
		frontmatterKey: 'Assignee',
		direction: 'pull_only',
		transform: 'passthrough',
	},
	{
		id: 'rule-responsible',
		opAttribute: 'responsible',
		frontmatterKey: 'Responsible',
		direction: 'pull_only',
		transform: 'passthrough',
	},
	{
		id: 'rule-startDate',
		opAttribute: 'startDate',
		frontmatterKey: 'Start',
		direction: 'pull_only',
		transform: 'date',
	},
	{
		id: 'rule-dueDate',
		opAttribute: 'dueDate',
		frontmatterKey: 'Due',
		direction: 'pull_only',
		transform: 'date',
	},
	{
		id: 'rule-url',
		opAttribute: 'url',
		frontmatterKey: 'OpenProject URL',
		direction: 'pull_only',
		transform: 'passthrough',
	},
	{
		id: 'rule-done',
		opAttribute: 'status',
		frontmatterKey: 'Closed',
		direction: 'pull_only',
		transform: 'transition_datetime',
		triggerValues: ['Closed'],
	},
	{
		id: 'rule-cancelled',
		opAttribute: 'status',
		frontmatterKey: 'Rejected',
		direction: 'pull_only',
		transform: 'transition_datetime',
		triggerValues: ['Rejected'],
	},
];

export const NOTETASKS_MAPPINGS: AttributeMappingRule[] = [
	...DEFAULT_MAPPINGS.map((mapping) => ({
		...mapping,
		triggerValues: mapping.triggerValues
			? [...mapping.triggerValues]
			: undefined,
	})),
].map((mapping) => {
	if (mapping.opAttribute === 'startDate') {
		return { ...mapping, frontmatterKey: 'Planned' };
	}
	if (mapping.opAttribute === 'dueDate') {
		return { ...mapping, frontmatterKey: 'Due', transform: 'datetime' };
	}
	if (mapping.opAttribute === 'status' && mapping.id === 'rule-done') {
		return { ...mapping, frontmatterKey: 'Done' };
	}
	if (mapping.opAttribute === 'status' && mapping.id === 'rule-cancelled') {
		return { ...mapping, frontmatterKey: 'Cancelled' };
	}
	return mapping;
});

export const DEFAULT_SETTINGS: OpenProjectSyncSettings = {
	baseUrl: '',
	apiKeySecretId: '',
	periodicSyncEnabled: false,
	pushEnabled: false,
	anchorProperty: 'openproject_id',
	filenameTemplate: '{{id}} - {{subject}}',
	autoSyncIntervalMinutes: 15,
	syncOnStartup: false,
	logApiRequests: false,
	allowInsecureHttp: false,
	filterGroups: [
		{
			id: 'default-assigned',
			name: 'Assigned to me',
			enabled: true,
			targetFolder: 'OpenProject/Assigned',
			alternatives: [
				{
					id: 'default-assigned-alternative',
					name: 'Assigned to me',
					assigneeValues: ['me'],
					responsibleValues: [],
					statusScope: 'open',
					dateScopes: [],
					statusIds: [],
					projectIds: [],
					typeIds: [],
					categoryIds: [],
					customFiltersJson: '',
				},
			],
		},
	],
	mappings: [...DEFAULT_MAPPINGS],
	taggingRules: [],
	cachedMetadata: { ...EMPTY_METADATA_CACHE },
};

/**
 * Builds a complete settings object using defaults for unset top-level values.
 *
 * The nested metadata cache is merged separately.
 */
export function normalizeSettings(
	loaded: Partial<OpenProjectSyncSettings> | null,
): OpenProjectSyncSettings {
	const currentSettings = loaded ?? {};
	const settings = Object.assign({}, DEFAULT_SETTINGS, currentSettings);
	settings.cachedMetadata = Object.assign(
		{},
		EMPTY_METADATA_CACHE,
		currentSettings.cachedMetadata,
	);
	settings.filterGroups = Array.isArray(currentSettings.filterGroups)
		? currentSettings.filterGroups.map((group) => ({
				...group,
				alternatives: group.alternatives.map((alternative) => ({
					...alternative,
					assigneeValues: Array.isArray(alternative.assigneeValues)
						? [...alternative.assigneeValues]
						: [],
					responsibleValues: Array.isArray(alternative.responsibleValues)
						? [...alternative.responsibleValues]
						: [],
					dateScopes: Array.isArray(alternative.dateScopes)
						? [...alternative.dateScopes]
						: [],
				})),
			}))
		: DEFAULT_SETTINGS.filterGroups.map((group) => ({
				...group,
				alternatives: group.alternatives.map((alternative) => ({
					...alternative,
					assigneeValues: [...alternative.assigneeValues],
					responsibleValues: [...alternative.responsibleValues],
					statusIds: [...alternative.statusIds],
					projectIds: [...alternative.projectIds],
					typeIds: [...alternative.typeIds],
					categoryIds: [...alternative.categoryIds],
					dateScopes: [...alternative.dateScopes],
				})),
			}));
	settings.mappings = Array.isArray(currentSettings.mappings)
		? currentSettings.mappings
		: [...DEFAULT_SETTINGS.mappings];
	settings.taggingRules = Array.isArray(currentSettings.taggingRules)
		? currentSettings.taggingRules.map((rule) => ({
				...rule,
				items: Array.isArray(rule.items)
					? rule.items
							.filter(
								(item) =>
									item &&
									(item.type === 'tag' || item.type === 'link') &&
									typeof item.value === 'string',
							)
							.map((item) => ({ ...item }))
					: [],
				alternatives: Array.isArray(rule.alternatives)
					? rule.alternatives.map((alternative) => ({
							...alternative,
							assigneeValues: Array.isArray(alternative.assigneeValues)
								? [...alternative.assigneeValues]
								: [],
							responsibleValues: Array.isArray(alternative.responsibleValues)
								? [...alternative.responsibleValues]
								: [],
							dateScopes: Array.isArray(alternative.dateScopes)
								? [...alternative.dateScopes]
								: [],
							statusIds: Array.isArray(alternative.statusIds)
								? [...alternative.statusIds]
								: [],
							projectIds: Array.isArray(alternative.projectIds)
								? [...alternative.projectIds]
								: [],
							typeIds: Array.isArray(alternative.typeIds)
								? [...alternative.typeIds]
								: [],
							categoryIds: Array.isArray(alternative.categoryIds)
								? [...alternative.categoryIds]
								: [],
						}))
					: [],
			}))
		: [];
	settings.anchorProperty = settings.anchorProperty.trim() || 'openproject_id';
	settings.filenameTemplate =
		settings.filenameTemplate.trim() || DEFAULT_SETTINGS.filenameTemplate;
	settings.periodicSyncEnabled =
		typeof currentSettings.periodicSyncEnabled === 'boolean'
			? currentSettings.periodicSyncEnabled
			: DEFAULT_SETTINGS.periodicSyncEnabled;
	settings.autoSyncIntervalMinutes = Number.isFinite(
		settings.autoSyncIntervalMinutes,
	)
		? Math.max(1, Math.floor(settings.autoSyncIntervalMinutes))
		: DEFAULT_SETTINGS.autoSyncIntervalMinutes;
	settings.logApiRequests =
		typeof currentSettings.logApiRequests === 'boolean'
			? currentSettings.logApiRequests
			: DEFAULT_SETTINGS.logApiRequests;
	settings.allowInsecureHttp =
		typeof currentSettings.allowInsecureHttp === 'boolean'
			? currentSettings.allowInsecureHttp
			: DEFAULT_SETTINGS.allowInsecureHttp;
	return settings;
}

/**
 * Returns a canonical vault-relative folder path.
 *
 * Leading/trailing slashes and whitespace are removed, and repeated separators
 * collapse to one slash so equivalent paths compare consistently in validation
 * and reconciliation.
 */
export function normalizeFolderPath(folder: string): string {
	return folder.trim().replace(/^\/+|\/+$/g, '').replace(/\/+/g, '/');
}

/**
 * Validates that every enabled filter group has a non-empty, non-overlapping target folder.
 */
export function validateFilterFolders(
	filterGroups: SyncFilterGroup[],
): FilterFolderIssue[] {
	const issues: FilterFolderIssue[] = [];
	const normalized = filterGroups
		.filter((group) => group.enabled)
		.map((f) => ({
			id: f.id,
			name: f.name,
			path: normalizeFolderPath(f.targetFolder),
		}));

	for (const entry of normalized) {
		if (!entry.path) {
			issues.push({
				filterGroupId: entry.id,
				message: `Filter group "${entry.name}" needs a target folder.`,
			});
		}
	}

	for (let i = 0; i < normalized.length; i++) {
		const a = normalized[i];
		if (!a || !a.path) continue;

		for (let j = i + 1; j < normalized.length; j++) {
			const b = normalized[j];
			if (!b || !b.path) continue;

			if (a.path === b.path) {
				issues.push({
					filterGroupId: b.id,
					message: `Target folder "${b.path}" is already used by filter group "${a.name}".`,
				});
			} else if (
				a.path.startsWith(`${b.path}/`) ||
				b.path.startsWith(`${a.path}/`)
			) {
				issues.push({
					filterGroupId: b.id,
					message: `Target folder "${b.path}" overlaps with "${a.path}" ("${a.name}").`,
				});
			}
		}
	}

	return issues;
}

/**
 * Returns types relevant to the selected project IDs (or all types when none are selected).
 */
export function getTypesForProjects(
	cache: OpenProjectMetadataCache,
	projectIds: number[],
): OpenProjectType[] {
	if (projectIds.length === 0 || !cache.projectTypeIds) {
		return cache.types;
	}
	const allowedTypeIds = new Set<number>();
	let hasMappingForAnySelected = false;
	for (const projectId of projectIds) {
		const ids = cache.projectTypeIds[projectId];
		if (ids) {
			hasMappingForAnySelected = true;
			for (const id of ids) {
				allowedTypeIds.add(id);
			}
		}
	}
	if (!hasMappingForAnySelected) {
		return cache.types;
	}
	return cache.types.filter((t) => allowedTypeIds.has(t.id));
}

/**
 * Returns categories relevant to the selected project IDs (or all categories when none are selected).
 */
export function getCategoriesForProjects(
	cache: OpenProjectMetadataCache,
	projectIds: number[],
): OpenProjectCategory[] {
	if (projectIds.length === 0) {
		return cache.categories;
	}
	const selected = new Set(projectIds);
	return cache.categories.filter(
		(c) => c.projectId !== undefined && selected.has(c.projectId),
	);
}

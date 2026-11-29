import {
	AttributeMappingRule,
	FilterFolderIssue,
	OpenProjectCategory,
	OpenProjectMetadataCache,
	OpenProjectType,
	SyncFilterGroup,
	SyncFilterRule,
} from './types';

export interface OpenProjectSyncSettings {
	baseUrl: string;
	apiKeySecretId: string;
	pullEnabled: boolean;
	pushEnabled: boolean;
	anchorProperty: string;
	filenameTemplate: string;
	autoSyncIntervalMinutes: number;
	syncOnStartup: boolean;
	filterGroups: SyncFilterGroup[];
	mappings: AttributeMappingRule[];
	cachedMetadata: OpenProjectMetadataCache;
}

type LegacySyncFilterRule = SyncFilterRule & {
	enabled?: boolean;
	targetFolder?: string;
};

type LoadedOpenProjectSyncSettings = Partial<OpenProjectSyncSettings> & {
	filters?: LegacySyncFilterRule[];
};

export const EMPTY_METADATA_CACHE: OpenProjectMetadataCache = {
	lastFetchedAt: null,
	currentUserName: null,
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
		assignedToMe: index === 1,
		statusScope: 'open',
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
		id: 'rule-startDate',
		opAttribute: 'startDate',
		frontmatterKey: 'Planned',
		direction: 'pull_only',
		transform: 'date',
	},
	{
		id: 'rule-dueDate',
		opAttribute: 'dueDate',
		frontmatterKey: 'Due',
		direction: 'pull_only',
		transform: 'datetime',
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
		frontmatterKey: 'Done',
		direction: 'pull_only',
		transform: 'transition_datetime',
		triggerValues: ['Closed'],
	},
	{
		id: 'rule-cancelled',
		opAttribute: 'status',
		frontmatterKey: 'Cancelled',
		direction: 'pull_only',
		transform: 'transition_datetime',
		triggerValues: ['Rejected'],
	},
];

export const DEFAULT_SETTINGS: OpenProjectSyncSettings = {
	baseUrl: '',
	apiKeySecretId: '',
	pullEnabled: true,
	pushEnabled: false,
	anchorProperty: 'openproject_id',
	filenameTemplate: '{{id}} - {{subject}}',
	autoSyncIntervalMinutes: 15,
	syncOnStartup: false,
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
					assignedToMe: true,
					statusScope: 'open',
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
	cachedMetadata: { ...EMPTY_METADATA_CACHE },
};

/**
 * Builds a complete settings object from possibly older or incomplete plugin data.
 *
 * Top-level values from storage override defaults. The nested metadata cache is
 * merged separately so newly added cache fields receive defaults too. Missing
 * filter and mapping lists are restored, blank anchor/template values use their
 * standard values, and an invalid or negative sync interval cannot disable the
 * scheduler accidentally.
 */
export function normalizeSettings(
	loaded: LoadedOpenProjectSyncSettings | null,
): OpenProjectSyncSettings {
	const { filters: legacyFilters, ...currentSettings } = loaded ?? {};
	const settings = Object.assign({}, DEFAULT_SETTINGS, currentSettings);
	settings.cachedMetadata = Object.assign(
		{},
		EMPTY_METADATA_CACHE,
		currentSettings.cachedMetadata,
	);
	settings.filterGroups = Array.isArray(currentSettings.filterGroups)
		? currentSettings.filterGroups
		: Array.isArray(legacyFilters)
			? legacyFilters.map(migrateLegacyFilter)
			: DEFAULT_SETTINGS.filterGroups.map((group) => ({
					...group,
					alternatives: group.alternatives.map((alternative) => ({
						...alternative,
						statusIds: [...alternative.statusIds],
						projectIds: [...alternative.projectIds],
						typeIds: [...alternative.typeIds],
						categoryIds: [...alternative.categoryIds],
					})),
				}));
	settings.mappings = Array.isArray(currentSettings.mappings)
		? currentSettings.mappings
		: [...DEFAULT_SETTINGS.mappings];
	settings.anchorProperty = settings.anchorProperty.trim() || 'openproject_id';
	settings.filenameTemplate =
		settings.filenameTemplate.trim() || DEFAULT_SETTINGS.filenameTemplate;
	settings.autoSyncIntervalMinutes = Number.isFinite(
		settings.autoSyncIntervalMinutes,
	)
		? Math.max(0, settings.autoSyncIntervalMinutes)
		: DEFAULT_SETTINGS.autoSyncIntervalMinutes;
	return settings;
}

function migrateLegacyFilter(
	filter: LegacySyncFilterRule,
	index: number,
): SyncFilterGroup {
	const { id, name, enabled, targetFolder, ...rule } = filter;
	return {
		id,
		name,
		enabled: enabled ?? true,
		targetFolder: targetFolder ?? `OpenProject/Filter-${index + 1}`,
		alternatives: [{ ...rule, id: `${id}-alternative`, name }],
	};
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

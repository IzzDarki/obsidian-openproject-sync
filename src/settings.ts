import {
	AttributeMappingRule,
	FilterFolderIssue,
	OpenProjectCategory,
	OpenProjectMetadataCache,
	OpenProjectType,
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
	filters: SyncFilterRule[];
	mappings: AttributeMappingRule[];
	cachedMetadata: OpenProjectMetadataCache;
}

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

export function createDefaultFilter(index = 1): SyncFilterRule {
	return {
		id: `filter-${Date.now()}-${index}`,
		name: index === 1 ? 'Assigned to me' : `Filter ${index}`,
		enabled: true,
		targetFolder: index === 1 ? 'OpenProject/Assigned' : `OpenProject/Filter-${index}`,
		assignedToMe: index === 1,
		statusScope: 'open',
		statusIds: [],
		projectIds: [],
		typeIds: [],
		categoryIds: [],
		customFiltersJson: '',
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
	filters: [
		{
			id: 'default-assigned',
			name: 'Assigned to me',
			enabled: true,
			targetFolder: 'OpenProject/Assigned',
			assignedToMe: true,
			statusScope: 'open',
			statusIds: [],
			projectIds: [],
			typeIds: [],
			categoryIds: [],
			customFiltersJson: '',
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
	loaded: Partial<OpenProjectSyncSettings> | null,
): OpenProjectSyncSettings {
	const settings = Object.assign({}, DEFAULT_SETTINGS, loaded);
	settings.cachedMetadata = Object.assign(
		{},
		EMPTY_METADATA_CACHE,
		loaded?.cachedMetadata,
	);
	settings.filters = Array.isArray(loaded?.filters)
		? loaded.filters
		: [...DEFAULT_SETTINGS.filters];
	settings.mappings = Array.isArray(loaded?.mappings)
		? loaded.mappings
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
 * Validates that every enabled filter has a non-empty, non-overlapping target folder.
 */
export function validateFilterFolders(
	filters: SyncFilterRule[],
): FilterFolderIssue[] {
	const issues: FilterFolderIssue[] = [];
	const normalized = filters
		.filter((f) => f.enabled)
		.map((f) => ({
			id: f.id,
			name: f.name,
			path: normalizeFolderPath(f.targetFolder),
		}));

	for (const entry of normalized) {
		if (!entry.path) {
			issues.push({
				filterId: entry.id,
				message: `Filter "${entry.name}" needs a target folder.`,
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
					filterId: b.id,
					message: `Target folder "${b.path}" is already used by filter "${a.name}".`,
				});
			} else if (
				a.path.startsWith(`${b.path}/`) ||
				b.path.startsWith(`${a.path}/`)
			) {
				issues.push({
					filterId: b.id,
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

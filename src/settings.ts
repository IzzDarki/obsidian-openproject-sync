import {
	FilterFolderIssue,
	OpenProjectMetadataCache,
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
	cachedMetadata: { ...EMPTY_METADATA_CACHE },
};

/**
 * Normalizes a vault folder path (trims whitespace and leading/trailing slashes).
 */
export function normalizeFolderPath(folder: string): string {
	return folder.trim().replace(/^\/+|\/+$/g, '');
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

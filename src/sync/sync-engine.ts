import { OpenProjectClient } from '../api/openproject-client';
import { OpenProjectSyncSettings, normalizeFolderPath, validateFilterFolders } from '../settings';
import {
	FilterSyncResult,
	OpenProjectMetadataCache,
	OpenProjectWorkPackage,
	SyncCounts,
	SyncFilterGroup,
	SyncRunResult,
	SyncRunStatus,
	TaggingItem,
	TaggingRule,
} from '../types';
import { NoteStore } from './note-store';
import {
	formatTaggingItems,
	getTaggingItemText,
} from '../util/tagging-items';

export interface SyncStatusUpdate {
	status: SyncRunStatus;
	message: string;
	completedAt?: string;
}

/**
 * Coordinates pull-only sync runs.
 *
 * Filter groups run sequentially because each owns a separate folder. A lock rejects
 * overlapping manual, startup, or scheduled runs; an individual filter failure
 * is recorded and does not prevent later filters from running.
 */
export class SyncEngine {
	private running = false;

	constructor(
		private readonly client: Pick<OpenProjectClient, 'fetchWorkPackages' | 'fetchStatuses'>,
		private readonly noteStore: Pick<NoteStore, 'reconcile'>,
		private readonly getSettings: () => OpenProjectSyncSettings,
		private readonly onStatusChange: (update: SyncStatusUpdate) => void = () => {},
	) {}

	/**
	 * Syncs every enabled filter group, or only the group with the given ID.
	 *
	 * Folder conflicts are rejected before contacting OpenProject, since two
	 * groups writing overlapping trees could otherwise prune each other's notes.
	 * A group's notes are reconciled only after all of its alternative queries succeed.
	 *
	 * @param filterGroupId Optional ID restricting this run to one enabled group.
	 * @returns Per-group errors and aggregate counts, or a disabled/no-op status.
	 */
	async sync(filterGroupId?: string): Promise<SyncRunResult> {
		const startedAt = new Date().toISOString();
		if (this.running) {
			return this.result('already-running', startedAt, [], emptyCounts());
		}

		const settings = this.getSettings();

		const filterGroups = filterGroupId
			? settings.filterGroups.filter((group) => group.id === filterGroupId && group.enabled)
			: settings.filterGroups.filter((group) => group.enabled);
		if (filterGroups.length === 0) {
			const result = this.result('no-filters', startedAt, [], emptyCounts());
			this.onStatusChange({
				status: result.status,
				completedAt: result.completedAt,
				message: 'No enabled filter groups.',
			});
			return result;
		}

		// Set the lock before the first awaited request so concurrent callers cannot race.
		this.running = true;
		this.onStatusChange({ status: 'running', message: 'Syncing OpenProject…' });
		const filterResults: FilterSyncResult[] = [];
		const folderErrors = findFolderErrors(settings.filterGroups);
		try {
			let metadata: Pick<OpenProjectMetadataCache, 'statuses'> = {
				statuses: [],
			};
			let statusError: string | null = null;
			if (
				settings.mappings.some(
					(mapping) =>
						mapping.transform === 'boolean_status' &&
						mapping.direction !== 'push_only' &&
						mapping.frontmatterKey.trim(),
				)
			) {
				const statusesResult = await this.client.fetchStatuses();
				if (statusesResult.isFailure()) {
					statusError = `Could not load statuses for the “Is Closed” mapping: ${getErrorMessage(statusesResult.value)}.`;
				} else {
					metadata = { statuses: statusesResult.getOrThrow() };
				}
			}
			const tagging = statusError
				? { itemsByWorkPackageId: new Map<number, TaggingItem[]>() }
				: await this.getTaggingItems(settings.taggingRules ?? []);
			for (const filterGroup of filterGroups) {
				const folderError = folderErrors.get(filterGroup.id);
				if (folderError) {
					filterResults.push({
						filterGroupId: filterGroup.id,
						filterGroupName: filterGroup.name,
						error: folderError,
					});
					continue;
				}

				if (filterGroup.alternatives.length === 0) {
					filterResults.push({
						filterGroupId: filterGroup.id,
						filterGroupName: filterGroup.name,
						error: `Filter group "${filterGroup.name}" must contain at least one alternative.`,
					});
					continue;
				}

				if (statusError) {
					filterResults.push({
						filterGroupId: filterGroup.id,
						filterGroupName: filterGroup.name,
						error: `${statusError} No notes in this group were reconciled or pruned.`,
					});
					continue;
				}

				if (tagging.error) {
					filterResults.push({
						filterGroupId: filterGroup.id,
						filterGroupName: filterGroup.name,
						error: `${tagging.error} No notes in this group were reconciled or pruned.`,
					});
					continue;
				}

				try {
					const packagesById = new Map<number, OpenProjectWorkPackage>();
					let alternativeError: string | null = null;
					for (
						let alternativeIndex = 0;
						alternativeIndex < filterGroup.alternatives.length;
						alternativeIndex++
					) {
						const alternative = filterGroup.alternatives[alternativeIndex];
						if (!alternative) continue;
						const packagesResult =
							await this.client.fetchWorkPackages(alternative);
						if (packagesResult.isFailure()) {
							alternativeError =
								`OR option ${alternativeIndex + 1} failed: ${getErrorMessage(packagesResult.value)}`;
							break;
						}
						for (const workPackage of packagesResult.getOrThrow()) {
							if (!packagesById.has(workPackage.id)) {
								packagesById.set(workPackage.id, workPackage);
							}
						}
					}

					if (alternativeError) {
						filterResults.push({
							filterGroupId: filterGroup.id,
							filterGroupName: filterGroup.name,
							error: `${alternativeError} No notes in this group were reconciled or pruned.`,
						});
						continue;
					}

					// Reconcile once against the union so alternatives behave as OR.
					const counts = await this.noteStore.reconcile(
						filterGroup,
						Array.from(packagesById.values()),
						settings,
						tagging.itemsByWorkPackageId,
						metadata,
					);
					filterResults.push({
						filterGroupId: filterGroup.id,
						filterGroupName: filterGroup.name,
						counts,
					});
				} catch (error) {
					filterResults.push({
						filterGroupId: filterGroup.id,
						filterGroupName: filterGroup.name,
						error: getErrorMessage(error),
					});
				}
			}
		} finally {
			this.running = false;
		}

		const counts = filterResults.reduce(
			(total, result) => addCounts(total, result.counts),
			emptyCounts(),
		);
		const failedCount = filterResults.filter((result) => result.error).length;
		// Distinguish total failure from a partial run so UI can report useful status.
		const status: SyncRunStatus =
			failedCount === 0
				? 'success'
				: failedCount === filterResults.length
					? 'error'
					: 'partial';
		const completedAt = new Date().toISOString();
		const result: SyncRunResult = {
			status,
			startedAt,
			completedAt,
			filters: filterResults,
			counts,
		};
		this.onStatusChange({
			status,
			completedAt,
			message: summarizeResult(result),
		});
		return result;
	}

	/**
	 * Resolves global tagging rules independently of the folder filters, then
	 * maps each matched work-package ID to the ordered, deduplicated output that
	 * NoteStore should manage on its note. Alternatives within a rule are ORed.
	 * A query failure is returned so sync can avoid reconciling notes with
	 * incomplete tagging results.
	 */
	private async getTaggingItems(
		taggingRules: TaggingRule[],
	): Promise<{
		itemsByWorkPackageId: Map<number, TaggingItem[]>;
		error?: string;
	}> {
		const matchedIdsByRule = new Map<string, Set<number>>();
		for (let ruleIndex = 0; ruleIndex < taggingRules.length; ruleIndex++) {
			const rule = taggingRules[ruleIndex];
			if (!rule) continue;
			if (!rule.items.some((item) => getTaggingItemText(item))) continue;
			const ruleLabel = formatTaggingItems(rule.items);
			const matchedIds = new Set<number>();
			for (let index = 0; index < rule.alternatives.length; index++) {
				const alternative = rule.alternatives[index];
				if (!alternative) continue;
				const result = await this.client.fetchWorkPackages(alternative);
				if (result.isFailure()) {
					return {
						itemsByWorkPackageId: new Map(),
						error: `Tagging rule "${ruleLabel}" OR option ${index + 1} failed: ${getErrorMessage(result.value)}.`,
					};
				}
				for (const workPackage of result.getOrThrow()) {
					matchedIds.add(workPackage.id);
				}
			}
			matchedIdsByRule.set(rule.id, matchedIds);
		}

		const itemsByWorkPackageId = new Map<number, TaggingItem[]>();
		const seenByWorkPackageId = new Map<number, Set<string>>();
		for (const rule of taggingRules) {
			const matchedIds = matchedIdsByRule.get(rule.id);
			if (!matchedIds) continue;
			for (const id of matchedIds) {
				const items = itemsByWorkPackageId.get(id) ?? [];
				const seen = seenByWorkPackageId.get(id) ?? new Set<string>();
				for (const item of rule.items) {
					const text = getTaggingItemText(item);
					if (!text || seen.has(text)) continue;
					items.push(item);
					seen.add(text);
				}
				itemsByWorkPackageId.set(id, items);
				seenByWorkPackageId.set(id, seen);
			}
		}
		return { itemsByWorkPackageId };
	}

	private result(
		status: SyncRunResult['status'],
		startedAt: string,
		filters: FilterSyncResult[],
		counts: SyncCounts,
	): SyncRunResult {
		return {
			status,
			startedAt,
			completedAt: new Date().toISOString(),
			filters,
			counts,
		};
	}
}

/**
 * Marks both filters invalid for any overlap; allowing either one to prune would
 * make ownership of notes in the shared subtree ambiguous.
 */
function findFolderErrors(filterGroups: SyncFilterGroup[]): Map<string, string> {
	const errors = new Map(
		validateFilterFolders(filterGroups).map((issue) => [issue.filterGroupId, issue.message]),
	);
	const enabled = filterGroups
		.filter((group) => group.enabled)
		.map((filter) => ({
			filter,
			path: normalizeFolderPath(filter.targetFolder),
		}));
	for (const entry of enabled) {
		if (
			!entry.path ||
			entry.path.includes('\\') ||
			entry.path.includes('\0') ||
			entry.path.split('/').some((part) => !part || part === '.' || part === '..')
		) {
			errors.set(entry.filter.id, `Filter group "${entry.filter.name}" has an invalid target folder.`);
		}
	}
	for (let i = 0; i < enabled.length; i++) {
		const a = enabled[i];
		if (!a) continue;
		for (let j = i + 1; j < enabled.length; j++) {
			const b = enabled[j];
			if (!b || !a.path || !b.path) continue;
			if (
				a.path === b.path ||
				a.path.startsWith(`${b.path}/`) ||
				b.path.startsWith(`${a.path}/`)
			) {
				const message = `Filter groups "${a.filter.name}" and "${b.filter.name}" have overlapping target folders.`;
				errors.set(a.filter.id, message);
				errors.set(b.filter.id, message);
			}
		}
	}
	return errors;
}

function emptyCounts(): SyncCounts {
	return { created: 0, updated: 0, renamed: 0, pruned: 0 };
}

function addCounts(total: SyncCounts, next?: SyncCounts): SyncCounts {
	if (!next) return total;
	total.created += next.created;
	total.updated += next.updated;
	total.renamed += next.renamed;
	total.pruned += next.pruned;
	return total;
}

function summarizeResult(result: SyncRunResult): string {
	const { created, updated, renamed, pruned } = result.counts;
	const failures = result.filters.filter((filter) => filter.error);
	const summary = `Created ${created}, updated ${updated}, renamed ${renamed}, pruned ${pruned}.`;
	return failures.length
		? `${summary} ${failures.length} filter${failures.length === 1 ? '' : 's'} failed.`
		: summary;
}

function getErrorMessage(error: unknown): string {
	if (error instanceof Error) return error.message;
	if (typeof error === 'string') return error;
	return 'An unknown sync error occurred.';
}

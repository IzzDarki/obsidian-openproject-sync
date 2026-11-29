import { OpenProjectClient } from '../api/openproject-client';
import { OpenProjectSyncSettings, normalizeFolderPath, validateFilterFolders } from '../settings';
import {
	FilterSyncResult,
	OpenProjectWorkPackage,
	SyncCounts,
	SyncFilterRule,
	SyncRunResult,
	SyncRunStatus,
} from '../types';
import { NoteStore } from './note-store';

export interface SyncStatusUpdate {
	status: SyncRunStatus;
	message: string;
	completedAt?: string;
}

/**
 * Coordinates pull-only sync runs.
 *
 * Filters run sequentially because each owns a separate folder. A lock rejects
 * overlapping manual, startup, or scheduled runs; an individual filter failure
 * is recorded and does not prevent later filters from running.
 */
export class SyncEngine {
	private running = false;

	constructor(
		private readonly client: Pick<OpenProjectClient, 'fetchWorkPackages'>,
		private readonly noteStore: Pick<NoteStore, 'reconcile'>,
		private readonly getSettings: () => OpenProjectSyncSettings,
		private readonly onStatusChange: (update: SyncStatusUpdate) => void = () => {},
	) {}

	/**
	 * Syncs every enabled filter, or only the enabled filter with the given ID.
	 *
	 * Folder conflicts are rejected before contacting OpenProject, since two
	 * filters writing overlapping trees could otherwise prune each other's notes.
	 * A filter's notes are reconciled only after its complete API result succeeds.
	 *
	 * @param filterId Optional ID restricting this run to one enabled filter.
	 * @returns Per-filter errors and aggregate counts, or a disabled/no-op status.
	 */
	async sync(filterId?: string): Promise<SyncRunResult> {
		const startedAt = new Date().toISOString();
		if (this.running) {
			return this.result('already-running', startedAt, [], emptyCounts());
		}

		const settings = this.getSettings();
		if (!settings.pullEnabled) {
			const result = this.result('disabled', startedAt, [], emptyCounts());
			this.onStatusChange({
				status: result.status,
				completedAt: result.completedAt,
				message: 'Pull sync is disabled.',
			});
			return result;
		}

		const filters = filterId
			? settings.filters.filter((filter) => filter.id === filterId && filter.enabled)
			: settings.filters.filter((filter) => filter.enabled);
		if (filters.length === 0) {
			const result = this.result('no-filters', startedAt, [], emptyCounts());
			this.onStatusChange({
				status: result.status,
				completedAt: result.completedAt,
				message: 'No enabled sync filters.',
			});
			return result;
		}

		// Set the lock before the first awaited request so concurrent callers cannot race.
		this.running = true;
		this.onStatusChange({ status: 'running', message: 'Syncing OpenProject…' });
		const filterResults: FilterSyncResult[] = [];
		const folderErrors = findFolderErrors(settings.filters);
		try {
			for (const filter of filters) {
				const folderError = folderErrors.get(filter.id);
				if (folderError) {
					filterResults.push({
						filterId: filter.id,
						filterName: filter.name,
						error: folderError,
					});
					continue;
				}

				try {
					const packagesResult = await this.client.fetchWorkPackages(filter);
					if (packagesResult.isFailure()) {
						const error = packagesResult.value;
						filterResults.push({
							filterId: filter.id,
							filterName: filter.name,
							error: getErrorMessage(error),
						});
						continue;
					}

					// The API client returns only after all pages have loaded successfully.
					const counts = await this.noteStore.reconcile(
						filter,
						packagesResult.value as OpenProjectWorkPackage[],
						settings,
					);
					filterResults.push({
						filterId: filter.id,
						filterName: filter.name,
						counts,
					});
				} catch (error) {
					filterResults.push({
						filterId: filter.id,
						filterName: filter.name,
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
function findFolderErrors(filters: SyncFilterRule[]): Map<string, string> {
	const errors = new Map(
		validateFilterFolders(filters).map((issue) => [issue.filterId, issue.message]),
	);
	const enabled = filters
		.filter((filter) => filter.enabled)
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
			errors.set(entry.filter.id, `Filter "${entry.filter.name}" has an invalid target folder.`);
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
				const message = `Filters "${a.filter.name}" and "${b.filter.name}" have overlapping target folders.`;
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

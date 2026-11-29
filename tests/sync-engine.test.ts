import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { OpenProjectApiError } from '../src/api/openproject-client';
import { DEFAULT_SETTINGS } from '../src/settings';
import { SyncEngine } from '../src/sync/sync-engine';
import {
	OpenProjectWorkPackage,
	SyncCounts,
	SyncFilterRule,
} from '../src/types';
import { failure, success } from '../src/util/result';

function makeFilter(
	id: string,
	targetFolder: string,
	enabled = true,
): SyncFilterRule {
	return {
		id,
		name: `Filter ${id}`,
		enabled,
		targetFolder,
		assignedToMe: false,
		statusScope: 'all',
		statusIds: [],
		projectIds: [],
		typeIds: [],
		categoryIds: [],
		customFiltersJson: '',
	};
}

function makePackage(id: number): OpenProjectWorkPackage {
	return {
		id,
		lockVersion: 1,
		subject: `Package ${id}`,
		_links: { self: { href: `/api/v3/work_packages/${id}` } },
	};
}

function makeSettings(filters: SyncFilterRule[]) {
	return { ...DEFAULT_SETTINGS, filters };
}

const oneCreated: SyncCounts = {
	created: 1,
	updated: 0,
	renamed: 0,
	pruned: 0,
};

void describe('SyncEngine', () => {
	void it('syncs enabled filters and continues after a filter API error', async () => {
		const filters = [
			makeFilter('one', 'OpenProject/One'),
			makeFilter('two', 'OpenProject/Two'),
		];
		const settings = makeSettings(filters);
		const fetched: string[] = [];
		const reconciled: number[][] = [];
		const engine = new SyncEngine(
			{
				fetchWorkPackages: async (filter) => {
					fetched.push(filter.id);
					return filter.id === 'one'
						? success<OpenProjectWorkPackage[], OpenProjectApiError>([makePackage(1)])
						: failure<OpenProjectWorkPackage[], OpenProjectApiError>(
								new OpenProjectApiError('API unavailable', 500),
							);
				},
			},
			{
				reconcile: async (_filter, packages) => {
					reconciled.push(packages.map((workPackage) => workPackage.id));
					return oneCreated;
				},
			},
			() => settings,
		);

		const result = await engine.sync();

		assert.deepEqual(fetched, ['one', 'two']);
		assert.deepEqual(reconciled, [[1]]);
		assert.equal(result.status, 'partial');
		assert.deepEqual(result.counts, oneCreated);
		assert.equal(result.filters[1]?.error, 'API unavailable');
	});

	void it('returns immediately when a sync is already running', async () => {
		const settings = makeSettings([makeFilter('one', 'OpenProject/One')]);
		let resolveFetch!: (
			result: ReturnType<typeof success<OpenProjectWorkPackage[], OpenProjectApiError>>,
		) => void;
		const fetchResult = new Promise<
			ReturnType<typeof success<OpenProjectWorkPackage[], OpenProjectApiError>>
		>((resolve) => {
			resolveFetch = resolve;
		});
		const engine = new SyncEngine(
			{ fetchWorkPackages: async () => fetchResult },
			{ reconcile: async () => oneCreated },
			() => settings,
		);

		const firstRun = engine.sync();
		await Promise.resolve();
		const secondRun = await engine.sync();
		resolveFetch(success<OpenProjectWorkPackage[], OpenProjectApiError>([]));
		const firstResult = await firstRun;

		assert.equal(secondRun.status, 'already-running');
		assert.equal(firstResult.status, 'success');
	});

	void it('does not call the API when pull sync is disabled', async () => {
		const settings = makeSettings([makeFilter('one', 'OpenProject/One')]);
		settings.pullEnabled = false;
		let fetchCount = 0;
		const engine = new SyncEngine(
			{
				fetchWorkPackages: async () => {
					fetchCount++;
					return success<OpenProjectWorkPackage[], OpenProjectApiError>([]);
				},
			},
			{ reconcile: async () => oneCreated },
			() => settings,
		);

		const result = await engine.sync();

		assert.equal(result.status, 'disabled');
		assert.equal(fetchCount, 0);
	});

	void it('skips all filters with overlapping target folders', async () => {
		const settings = makeSettings([
			makeFilter('parent', 'OpenProject'),
			makeFilter('child', 'OpenProject/Child'),
		]);
		let fetchCount = 0;
		const engine = new SyncEngine(
			{
				fetchWorkPackages: async () => {
					fetchCount++;
					return success<OpenProjectWorkPackage[], OpenProjectApiError>([]);
				},
			},
			{ reconcile: async () => oneCreated },
			() => settings,
		);

		const result = await engine.sync();

		assert.equal(result.status, 'error');
		assert.equal(fetchCount, 0);
		assert.equal(result.filters.length, 2);
		assert.ok(result.filters.every((filter) => filter.error?.includes('overlapping')));
	});
});

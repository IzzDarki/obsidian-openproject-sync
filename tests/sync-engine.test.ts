import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { OpenProjectApiError } from '../src/api/openproject-client';
import { DEFAULT_SETTINGS } from '../src/settings';
import { SyncEngine } from '../src/sync/sync-engine';
import {
	OpenProjectWorkPackage,
	SyncCounts,
	SyncFilterGroup,
	SyncFilterRule,
} from '../src/types';
import { failure, success } from '../src/util/result';

function makeRule(id: string): SyncFilterRule {
	return {
		id,
		name: `Alternative ${id}`,
		assignedToMe: false,
		statusScope: 'all',
		statusIds: [],
		projectIds: [],
		typeIds: [],
		categoryIds: [],
		customFiltersJson: '',
	};
}

function makeGroup(
	id: string,
	targetFolder: string,
	alternatives = [makeRule(id)],
	enabled = true,
): SyncFilterGroup {
	return {
		id,
		name: `Group ${id}`,
		enabled,
		targetFolder,
		alternatives,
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

function makeSettings(filterGroups: SyncFilterGroup[]) {
	return { ...DEFAULT_SETTINGS, filterGroups };
}

const oneCreated: SyncCounts = {
	created: 1,
	updated: 0,
	renamed: 0,
	pruned: 0,
};

void describe('SyncEngine', () => {
	void it('unions OR alternatives and continues after a different group API error', async () => {
		const groups = [
			makeGroup('union', 'OpenProject/Union', [
				makeRule('one'),
				makeRule('two'),
			]),
			makeGroup('failed', 'OpenProject/Failed', [makeRule('three')]),
		];
		const settings = makeSettings(groups);
		const fetched: string[] = [];
		const reconciled: number[][] = [];
		const engine = new SyncEngine(
			{
				fetchWorkPackages: async (filter) => {
					fetched.push(filter.id);
					if (filter.id === 'one') {
						return success<OpenProjectWorkPackage[], OpenProjectApiError>([
							makePackage(1),
							makePackage(2),
						]);
					}
					if (filter.id === 'two') {
						return success<OpenProjectWorkPackage[], OpenProjectApiError>([
							makePackage(2),
							makePackage(3),
						]);
					}
					return failure<OpenProjectWorkPackage[], OpenProjectApiError>(
						new OpenProjectApiError('API unavailable', 500),
					);
				},
			},
			{
				reconcile: async (_group, packages) => {
					reconciled.push(packages.map((workPackage) => workPackage.id));
					return oneCreated;
				},
			},
			() => settings,
		);

		const result = await engine.sync();

		assert.deepEqual(fetched, ['one', 'two', 'three']);
		assert.deepEqual(reconciled, [[1, 2, 3]]);
		assert.equal(result.status, 'partial');
		assert.deepEqual(result.counts, oneCreated);
		assert.equal(result.filters[1]?.error, 'Alternative "Alternative three" failed: API unavailable No notes in this group were reconciled or pruned.');
	});

	void it('does not reconcile or prune a group when one alternative fails', async () => {
		const group = makeGroup('union', 'OpenProject/Union', [
			makeRule('one'),
			makeRule('failed'),
		]);
		const engine = new SyncEngine(
			{
				fetchWorkPackages: async (filter) =>
					filter.id === 'one'
						? success<OpenProjectWorkPackage[], OpenProjectApiError>([
								makePackage(1),
							])
						: failure<OpenProjectWorkPackage[], OpenProjectApiError>(
								new OpenProjectApiError('API unavailable', 500),
							),
			},
			{
				reconcile: async () => {
					assert.fail('A partially fetched group must not be reconciled.');
				},
			},
			() => makeSettings([group]),
		);

		const result = await engine.sync();

		assert.equal(result.status, 'error');
		assert.match(result.filters[0]?.error ?? '', /No notes .* reconciled or pruned/);
	});

	void it('returns immediately when a sync is already running', async () => {
		const settings = makeSettings([makeGroup('one', 'OpenProject/One')]);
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
		const settings = makeSettings([makeGroup('one', 'OpenProject/One')]);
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

	void it('skips groups with overlapping target folders', async () => {
		const settings = makeSettings([
			makeGroup('parent', 'OpenProject'),
			makeGroup('child', 'OpenProject/Child'),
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
		assert.ok(
			result.filters.every((filterGroup) =>
				filterGroup.error?.includes('overlapping'),
			),
		);
	});
});

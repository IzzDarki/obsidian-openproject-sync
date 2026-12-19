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
		assigneeValues: [],
		responsibleValues: [],
		statusScope: 'all',
		dateScopes: [],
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
				fetchStatuses: async () =>
					success([]),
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
		assert.equal(result.filters[1]?.error, 'OR option 1 failed: API unavailable No notes in this group were reconciled or pruned.');
	});

	void it('fetches statuses once per sync for the Is Closed mapping', async () => {
		const settings = makeSettings([
			makeGroup('one', 'OpenProject/One'),
			makeGroup('two', 'OpenProject/Two'),
		]);
		settings.mappings = [
			{
				id: 'closed',
				opAttribute: 'status',
				frontmatterKey: 'Closed',
				direction: 'pull_only',
				transform: 'boolean_status',
			},
		];
		let statusFetchCount = 0;
		const receivedStatuses: boolean[] = [];
		const engine = new SyncEngine(
			{
				fetchStatuses: async () => {
					statusFetchCount++;
					return success([{ id: 1, name: 'Closed', isClosed: true }]);
				},
				fetchWorkPackages: async () =>
					success<OpenProjectWorkPackage[], OpenProjectApiError>([]),
			},
			{
				reconcile: async (_group, _packages, _settings, _items, metadata) => {
					receivedStatuses.push(metadata?.statuses[0]?.isClosed ?? false);
					return oneCreated;
				},
			},
			() => settings,
		);

		const result = await engine.sync();

		assert.equal(result.status, 'success');
		assert.equal(statusFetchCount, 1);
		assert.deepEqual(receivedStatuses, [true, true]);
	});

	void it('does not sync notes if statuses cannot be loaded for the Is Closed mapping', async () => {
		const settings = makeSettings([makeGroup('one', 'OpenProject/One')]);
		settings.mappings = [
			{
				id: 'closed',
				opAttribute: 'status',
				frontmatterKey: 'Closed',
				direction: 'pull_only',
				transform: 'boolean_status',
			},
		];
		let packagesFetched = false;
		const engine = new SyncEngine(
			{
				fetchStatuses: async () =>
					failure(
						new OpenProjectApiError('API unavailable', 500),
					),
				fetchWorkPackages: async () => {
					packagesFetched = true;
					return success<OpenProjectWorkPackage[], OpenProjectApiError>([]);
				},
			},
			{
				reconcile: async () => {
					assert.fail('Failed status lookup must not reconcile notes.');
				},
			},
			() => settings,
		);

		const result = await engine.sync();

		assert.equal(result.status, 'error');
		assert.equal(packagesFetched, false);
		assert.match(result.filters[0]?.error ?? '', /Could not load statuses/);
	});

	void it('does not reconcile or prune a group when one alternative fails', async () => {
		const group = makeGroup('union', 'OpenProject/Union', [
			makeRule('one'),
			makeRule('failed'),
		]);
		const engine = new SyncEngine(
			{
				fetchStatuses: async () => success([]),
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

	void it('applies global tagging rules with OR matches and rule-order deduplication', async () => {
		const group = makeGroup('sync', 'OpenProject/Sync');
		const settings = makeSettings([group]);
		settings.taggingRules = [
			{
				id: 'tag-a',
				items: [
					{ type: 'tag', value: 'team' },
					{ type: 'link', value: 'Roadmap' },
				],
				alternatives: [makeRule('tag-one'), makeRule('tag-two')],
			},
			{
				id: 'tag-b',
				items: [
					{ type: 'tag', value: '#team' },
					{ type: 'link', value: 'Decisions' },
					{ type: 'tag', value: 'urgent' },
				],
				alternatives: [makeRule('tag-three')],
			},
		];
		const fetched: string[] = [];
		let received: ReadonlyMap<number, { type: 'tag' | 'link'; value: string }[]> | undefined;
		const engine = new SyncEngine(
			{
				fetchStatuses: async () => success([]),
				fetchWorkPackages: async (filter) => {
					fetched.push(filter.id);
					const packages: Record<string, number[]> = {
						sync: [1, 2, 3],
						'tag-one': [1, 2],
						'tag-two': [2, 3],
						'tag-three': [2, 3],
					};
					return success<OpenProjectWorkPackage[], OpenProjectApiError>(
						(packages[filter.id] ?? []).map((id) => makePackage(id)),
					);
				},
			},
			{
				reconcile: async (_filter, _packages, _settings, items) => {
					received = items;
					return oneCreated;
				},
			},
			() => settings,
		);

		const result = await engine.sync();

		assert.equal(result.status, 'success');
		assert.deepEqual(fetched, ['tag-one', 'tag-two', 'tag-three', 'sync']);
		assert.deepEqual(received?.get(1), [
			{ type: 'tag', value: 'team' },
			{ type: 'link', value: 'Roadmap' },
		]);
		assert.deepEqual(received?.get(2), [
			{ type: 'tag', value: 'team' },
			{ type: 'link', value: 'Roadmap' },
			{ type: 'link', value: 'Decisions' },
			{ type: 'tag', value: 'urgent' },
		]);
		assert.deepEqual(received?.get(3), [
			{ type: 'tag', value: 'team' },
			{ type: 'link', value: 'Roadmap' },
			{ type: 'link', value: 'Decisions' },
			{ type: 'tag', value: 'urgent' },
		]);
	});

	void it('does not reconcile notes when a tagging OR alternative fails', async () => {
		const group = makeGroup('sync', 'OpenProject/Sync');
		const settings = makeSettings([group]);
		settings.taggingRules = [
			{
				id: 'tagging',
				items: [{ type: 'tag', value: 'team' }],
				alternatives: [makeRule('tag-failure')],
			},
		];
		let syncFilterFetched = false;
		const engine = new SyncEngine(
			{
				fetchStatuses: async () => success([]),
				fetchWorkPackages: async (filter) => {
					if (filter.id === 'tag-failure') {
						return failure<OpenProjectWorkPackage[], OpenProjectApiError>(
							new OpenProjectApiError('API unavailable', 500),
						);
					}
					syncFilterFetched = true;
					return success<OpenProjectWorkPackage[], OpenProjectApiError>([]);
				},
			},
			{
				reconcile: async () => {
					assert.fail('Failed tagging queries must not reconcile notes.');
				},
			},
			() => settings,
		);

		const result = await engine.sync();

		assert.equal(result.status, 'error');
		assert.equal(syncFilterFetched, false);
		assert.match(result.filters[0]?.error ?? '', /Tagging rule "#team" OR option 1 failed/);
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
			{
				fetchStatuses: async () => success([]),
				fetchWorkPackages: async () => fetchResult,
			},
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

	void it('skips groups with overlapping target folders', async () => {
		const settings = makeSettings([
			makeGroup('parent', 'OpenProject'),
			makeGroup('child', 'OpenProject/Child'),
		]);
		let fetchCount = 0;
		const engine = new SyncEngine(
			{
				fetchStatuses: async () => success([]),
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

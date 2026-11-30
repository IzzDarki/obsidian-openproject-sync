import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
	formatHoursToIsoDuration,
	normalizeDate,
	normalizeDateTime,
	parseIsoDurationToHours,
} from '../src/mapping/transformers';
import {
	extractOpAttribute,
	transformToObsidian,
	transformToOpenProject,
	workPackageToFrontmatter,
} from '../src/mapping/mapper';
import { EMPTY_METADATA_CACHE } from '../src/settings';
import { AttributeMappingRule, OpenProjectWorkPackage } from '../src/types';

void describe('mapping transformers', () => {
	void it('parses ISO 8601 durations to hours', () => {
		assert.equal(parseIsoDurationToHours('PT2H30M').getOrThrow(), 2.5);
		assert.equal(parseIsoDurationToHours('P1D').getOrThrow(), 24);
		assert.equal(parseIsoDurationToHours('PT45M').getOrThrow(), 0.75);
		assert.equal(parseIsoDurationToHours(null).getOrThrow(), null);
	});

	void it('formats hours to ISO 8601 duration', () => {
		assert.equal(formatHoursToIsoDuration(2.5).getOrThrow(), 'PT2H30M');
		assert.equal(formatHoursToIsoDuration(1).getOrThrow(), 'PT1H');
		assert.equal(formatHoursToIsoDuration(0).getOrThrow(), 'PT0M');
		assert.equal(formatHoursToIsoDuration(null).getOrThrow(), null);
	});

	void it('normalizes dates', () => {
		assert.equal(normalizeDate('2026-11-28T21:00:00Z').getOrThrow(), '2026-11-28');
		assert.equal(normalizeDate('2026-11-28').getOrThrow(), '2026-11-28');
		assert.equal(normalizeDate(null).getOrThrow(), null);
	});

	void it('normalizes date-times', () => {
		assert.equal(
			normalizeDateTime('2026-11-28T03:32:12Z').getOrThrow(),
			'2026-11-28T03:32:12',
		);
		assert.equal(
			normalizeDateTime('2026-11-28').getOrThrow(),
			'2026-11-28T00:00:00',
		);
		assert.equal(normalizeDateTime(null).getOrThrow(), null);
	});
});

void describe('mapper and presets', () => {
	const sampleWp: OpenProjectWorkPackage = {
		id: 42,
		lockVersion: 3,
		subject: 'Fix login issue',
		startDate: '2026-11-01',
		dueDate: '2026-11-10',
		estimatedTime: 'PT3H30M',
		spentTime: 'PT1H',
		percentageDone: 50,
		_links: {
			self: { href: '/api/v3/work_packages/42' },
			status: { href: '/api/v3/statuses/1', title: 'Closed' },
			type: { href: '/api/v3/types/2', title: 'Bug' },
			priority: { href: '/api/v3/priorities/3', title: 'High' },
			project: { href: '/api/v3/projects/10', title: 'Core App' },
			category: { href: '/api/v3/categories/5', title: 'Auth' },
			assignee: { href: '/api/v3/users/9', title: 'Alice' },
			responsible: { href: '/api/v3/users/10', title: 'Bob' },
		},
	};

	const metadata = {
		...EMPTY_METADATA_CACHE,
		statuses: [
			{ id: 1, name: 'Closed', isClosed: true },
			{ id: 2, name: 'In progress', isClosed: false },
		],
	};

	void it('extracts op attributes including derived URL', () => {
		assert.equal(extractOpAttribute(sampleWp, 'id'), 42);
		assert.equal(extractOpAttribute(sampleWp, 'status'), 'Closed');
		assert.equal(extractOpAttribute(sampleWp, 'assignee'), 'Alice');
		assert.equal(extractOpAttribute(sampleWp, 'responsible'), 'Bob');
		assert.equal(
			extractOpAttribute(sampleWp, 'url', 'https://op.example.com/'),
			'https://op.example.com/work_packages/42',
		);
	});

	void it('transforms boolean status for closed status', () => {
		const rule: AttributeMappingRule = {
			id: '1',
			opAttribute: 'status',
			frontmatterKey: 'completed',
			direction: 'both',
			transform: 'boolean_status',
		};
		const res = transformToObsidian('Closed', rule, sampleWp, metadata);
		assert.equal(res.getOrThrow(), true);
	});

	void it('transforms map values with fallback', () => {
		const rule: AttributeMappingRule = {
			id: '2',
			opAttribute: 'status',
			frontmatterKey: 'state',
			direction: 'both',
			transform: 'map',
			valueMap: { Closed: 'done', 'In progress': 'doing' },
		};
		assert.equal(
			transformToObsidian('Closed', rule, sampleWp, metadata).getOrThrow(),
			'done',
		);
		assert.equal(
			transformToOpenProject('done', rule).getOrThrow(),
			'Closed',
		);
	});

	void it('handles transition_datetime: sets timestamp on match and preserves existing value', () => {
		const closedWp: OpenProjectWorkPackage = {
			...sampleWp,
			updatedAt: '2026-11-28T14:30:00Z',
			_links: {
				...sampleWp._links,
				status: { href: '/api/v3/statuses/1', title: 'Closed' },
			},
		};

		const doneRule: AttributeMappingRule = {
			id: 'done-rule',
			opAttribute: 'status',
			frontmatterKey: 'Done',
			direction: 'pull_only',
			transform: 'transition_datetime',
			triggerValues: ['Closed'],
		};

		// 1. Initial transition: note has no Done yet -> uses wp.updatedAt
		const freshRes = transformToObsidian('Closed', doneRule, closedWp, metadata);
		assert.equal(freshRes.getOrThrow(), '2026-11-28T14:30:00');

		// 2. Note already has historical Done timestamp -> preserves existing value
		const existingFm = { Done: '2026-11-20T09:15:00' };
		const preservedRes = transformToObsidian(
			'Closed',
			doneRule,
			closedWp,
			metadata,
			existingFm,
		);
		assert.equal(preservedRes.getOrThrow(), '2026-11-20T09:15:00');

		// 3. Trigger value not matching current status -> produces null (omitted)
		const canceledRule: AttributeMappingRule = {
			id: 'canceled-rule',
			opAttribute: 'status',
			frontmatterKey: 'Canceled',
			direction: 'pull_only',
			transform: 'transition_datetime',
			triggerValues: ['Rejected'],
		};
		const canceledRes = transformToObsidian('Closed', canceledRule, closedWp, metadata);
		assert.equal(canceledRes.getOrThrow(), null);

		// 4. Multiple trigger values (OR logic): matches either
		const multiRule: AttributeMappingRule = {
			id: 'multi-rule',
			opAttribute: 'status',
			frontmatterKey: 'Closed At',
			direction: 'pull_only',
			transform: 'transition_datetime',
			triggerValues: ['Closed', 'Rejected'],
		};
		const rejectedWp: OpenProjectWorkPackage = {
			...closedWp,
			_links: { ...closedWp._links, status: { href: '/api/v3/statuses/2', title: 'Rejected' } },
		};
		assert.equal(transformToObsidian('Rejected', multiRule, rejectedWp, metadata).getOrThrow(), '2026-11-28T14:30:00');
		assert.equal(transformToObsidian('Closed', multiRule, closedWp, metadata).getOrThrow(), '2026-11-28T14:30:00');

		// 5. No trigger values configured -> never matches
		const emptyRule: AttributeMappingRule = {
			id: 'empty-rule',
			opAttribute: 'status',
			frontmatterKey: 'Done',
			direction: 'pull_only',
			transform: 'transition_datetime',
			triggerValues: [],
		};
		assert.equal(transformToObsidian('Closed', emptyRule, closedWp, metadata).getOrThrow(), null);
	});

	void it('maps complete work package to frontmatter record', () => {
		const rules: AttributeMappingRule[] = [
			{
				id: 'r1',
				opAttribute: 'subject',
				frontmatterKey: 'title',
				direction: 'both',
				transform: 'passthrough',
			},
			{
				id: 'r2',
				opAttribute: 'estimatedTime',
				frontmatterKey: 'estimate_hours',
				direction: 'both',
				transform: 'duration_hours',
			},
			{
				id: 'r3',
				opAttribute: 'status',
				frontmatterKey: 'done',
				direction: 'both',
				transform: 'boolean_status',
			},
			{
				id: 'r4',
				opAttribute: 'url',
				frontmatterKey: 'op_url',
				direction: 'pull_only',
				transform: 'passthrough',
			},
		];

		const fm = workPackageToFrontmatter(
			sampleWp,
			rules,
			'openproject_id',
			'https://op.example.com',
			metadata,
		);

		assert.deepEqual(fm, {
			openproject_id: 42,
			title: 'Fix login issue',
			estimate_hours: 3.5,
			done: true,
			op_url: 'https://op.example.com/work_packages/42',
		});
	});
});

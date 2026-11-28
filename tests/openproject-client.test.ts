import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
	buildWorkPackageFilters,
	normalizeBaseUrl,
	OpenProjectApiError,
	OpenProjectClient,
} from '../src/api/openproject-client';
import { createDefaultFilter } from '../src/settings';

void describe('normalizeBaseUrl', () => {
	void it('removes trailing slashes and whitespace', () => {
		assert.equal(
			normalizeBaseUrl('  https://op.example.com/// '),
			'https://op.example.com',
		);
	});
});

void describe('buildWorkPackageFilters', () => {
	void it('builds assignee, status, project, type, and category filters', () => {
		const filter = createDefaultFilter(1);
		filter.assignedToMe = true;
		filter.statusScope = 'open';
		filter.projectIds = [10, 20];
		filter.typeIds = [1];
		filter.categoryIds = [5];

		const result = buildWorkPackageFilters(filter);
		assert.equal(result.isSuccess(), true);
		assert.deepEqual(result.value, [
			{ assignee: { operator: '=', values: ['me'] } },
			{ status: { operator: 'o', values: [] } },
			{ project: { operator: '=', values: ['10', '20'] } },
			{ type: { operator: '=', values: ['1'] } },
			{ category: { operator: '=', values: ['5'] } },
		]);
	});

	void it('supports custom status IDs and custom JSON filters', () => {
		const filter = createDefaultFilter(1);
		filter.assignedToMe = false;
		filter.statusScope = 'custom';
		filter.statusIds = [7, 12];
		filter.customFiltersJson = '[{"priority":{"operator":"=","values":["8"]}}]';

		const result = buildWorkPackageFilters(filter);
		assert.equal(result.isSuccess(), true);
		assert.deepEqual(result.value, [
			{ status: { operator: '=', values: ['7', '12'] } },
			{ priority: { operator: '=', values: ['8'] } },
		]);
	});

	void it('returns failure Result with OpenProjectApiError on invalid custom JSON', () => {
		const filter = createDefaultFilter(1);
		filter.customFiltersJson = '{bad json';
		const result = buildWorkPackageFilters(filter);
		assert.equal(result.isFailure(), true);
		assert.ok(result.value instanceof OpenProjectApiError);
	});
});

void describe('OpenProjectClient', () => {
	void it('sends Basic Auth with apikey:<token> and paginates work packages', async () => {
		const requests: Array<{ url: string; auth?: string }> = [];

		const client = new OpenProjectClient({
			getBaseUrl: () => 'https://op.example.com/',
			getApiToken: () => 'secret-token-123',
			requester: async (params) => {
				requests.push({
					url: params.url,
					auth: params.headers?.Authorization,
				});

				if (params.url.includes('offset=1')) {
					return {
						status: 200,
						text: '',
						json: {
							_type: 'Collection',
							total: 2,
							count: 1,
							pageSize: 100,
							offset: 1,
							_embedded: {
								elements: [{ id: 1, lockVersion: 0, subject: 'First', _links: { self: { href: '/api/v3/work_packages/1' } } }],
							},
						},
					};
				}

				return {
					status: 200,
					text: '',
					json: {
						_type: 'Collection',
						total: 2,
						count: 1,
						pageSize: 100,
						offset: 2,
						_embedded: {
							elements: [{ id: 2, lockVersion: 1, subject: 'Second', _links: { self: { href: '/api/v3/work_packages/2' } } }],
						},
					},
				};
			},
		});

		const filter = createDefaultFilter(1);
		filter.assignedToMe = true;
		filter.statusScope = 'all';

		const result = await client.fetchWorkPackages(filter);
		assert.equal(result.isSuccess(), true);
		const workPackages = result.getOrThrow();
		assert.equal(workPackages.length, 2);
		assert.equal(workPackages[0]?.id, 1);
		assert.equal(workPackages[1]?.id, 2);
		assert.equal(
			requests[0]?.auth,
			`Basic ${Buffer.from('apikey:secret-token-123').toString('base64')}`,
		);
	});

	void it('returns failure Result with OpenProject API error message', async () => {
		const client = new OpenProjectClient({
			getBaseUrl: () => 'https://op.example.com',
			getApiToken: () => 'bad-token',
			requester: async () => ({
				status: 401,
				text: '',
				json: { _type: 'Error', message: 'You are not authenticated.' },
			}),
		});

		const result = await client.testConnection();
		assert.equal(result.isFailure(), true);
		assert.ok(result.value instanceof OpenProjectApiError);
		assert.match(
			result.value.message,
			/OpenProject API error \(401\): You are not authenticated\./,
		);
	});
});

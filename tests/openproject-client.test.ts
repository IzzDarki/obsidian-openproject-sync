import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
	buildWorkPackageFilterSets,
	normalizeBaseUrl,
	OpenProjectApiError,
	OpenProjectClient,
} from '../src/api/openproject-client';
import { createDefaultFilterRule } from '../src/settings';

void describe('normalizeBaseUrl', () => {
	void it('removes trailing slashes and whitespace', () => {
		assert.equal(
			normalizeBaseUrl('  https://op.example.com/// '),
			'https://op.example.com',
		);
	});
});

void describe('buildWorkPackageFilterSets', () => {
	void it('builds assignee, status, project, type, and category filters', () => {
		const filter = createDefaultFilterRule(1);
		filter.assigneeValues = ['me'];
		filter.statusScope = 'open';
		filter.projectIds = [10];
		filter.typeIds = [1];
		filter.categoryIds = [5];

		const result = buildWorkPackageFilterSets(filter);
		assert.equal(result.isSuccess(), true);
		assert.deepEqual(result.value, [
			[
				{ assignee: { operator: '=', values: ['me'] } },
				{ status: { operator: 'o', values: [] } },
				{ project: { operator: '=', values: ['10'] } },
				{ type: { operator: '=', values: ['1'] } },
				{ category: { operator: '=', values: ['5'] } },
			],
		]);
	});

	void it('matches any selected assignee, including Me', () => {
		const filter = createDefaultFilterRule(2);
		filter.assigneeValues = ['me', 17, 29];
		filter.statusScope = 'all';
		filter.projectIds = [10];

		const result = buildWorkPackageFilterSets(filter);

		assert.equal(result.isSuccess(), true);
		assert.deepEqual(result.value, [
			[
				{ assignee: { operator: '=', values: ['me', '17', '29'] } },
				{ project: { operator: '=', values: ['10'] } },
			],
		]);
	});

	void it('requires one project for specific assignee filters but allows Me globally', () => {
		const filter = createDefaultFilterRule(2);
		filter.assigneeValues = [17];
		filter.statusScope = 'all';

		const invalidResult = buildWorkPackageFilterSets(filter);
		assert.ok(invalidResult.isFailure());
		assert.ok(invalidResult.value instanceof OpenProjectApiError);
		const error = invalidResult.value;
		assert.match(error.message, /specific assignees/);

		filter.assigneeValues = ['me'];
		const meResult = buildWorkPackageFilterSets(filter);
		assert.deepEqual(meResult.getOrThrow(), [
			[{ assignee: { operator: '=', values: ['me'] } }],
		]);
	});

	void it('builds responsible filters with the same project scoping and Me behavior', () => {
		const filter = createDefaultFilterRule(2);
		filter.responsibleValues = [17, 29];
		filter.statusScope = 'all';

		const invalidResult = buildWorkPackageFilterSets(filter);
		assert.ok(invalidResult.isFailure());
		assert.ok(invalidResult.value instanceof OpenProjectApiError);
		assert.match(invalidResult.value.message, /specific responsible people/);

		filter.projectIds = [10];
		const result = buildWorkPackageFilterSets(filter);
		assert.deepEqual(result.getOrThrow(), [
			[
				{
					responsible: { operator: '=', values: ['17', '29'] },
				},
				{ project: { operator: '=', values: ['10'] } },
			],
		]);

		filter.responsibleValues = ['me'];
		filter.projectIds = [];
		assert.deepEqual(buildWorkPackageFilterSets(filter).getOrThrow(), [
			[{ responsible: { operator: '=', values: ['me'] } }],
		]);
	});

	void it('supports custom status IDs and custom JSON filters', () => {
		const filter = createDefaultFilterRule(1);
		filter.assigneeValues = [];
		filter.statusScope = 'custom';
		filter.statusIds = [7, 12];
		filter.customFiltersJson = '[{"priority":{"operator":"=","values":["8"]}}]';

		const result = buildWorkPackageFilterSets(filter);
		assert.equal(result.isSuccess(), true);
		assert.deepEqual(result.value, [
			[
				{ status: { operator: '=', values: ['7', '12'] } },
				{ priority: { operator: '=', values: ['8'] } },
			],
		]);
	});

	void it('filters overdue work packages by Due Date without adding a Status condition', () => {
		const filter = createDefaultFilterRule(1);
		filter.assigneeValues = [];
		filter.statusScope = 'all';
		filter.dateScopes = ['overdue'];

		const result = buildWorkPackageFilterSets(
			filter,
			new Date(2026, 10, 29, 12),
		);
		assert.equal(result.isSuccess(), true);
		assert.deepEqual(result.value, [
			[{ dueDate: { operator: '<d', values: ['2026-11-28'] } }],
		]);
	});

	void it('matches work packages scheduled today with either date missing', () => {
		const filter = createDefaultFilterRule(1);
		filter.assigneeValues = [];
		filter.statusScope = 'all';
		filter.dateScopes = ['scheduled_today'];

		const result = buildWorkPackageFilterSets(
			filter,
			new Date(2026, 10, 29, 12),
		);
		assert.equal(result.isSuccess(), true);
		assert.deepEqual(result.value, [
			[
				{ startDate: { operator: '<d', values: ['2026-11-29'] } },
				{ dueDate: { operator: '>d', values: ['2026-11-29'] } },
			],
			[
				{ startDate: { operator: '<d', values: ['2026-11-29'] } },
				{ dueDate: { operator: '!*', values: [] } },
			],
			[
				{ startDate: { operator: '!*', values: [] } },
				{ dueDate: { operator: '>d', values: ['2026-11-29'] } },
			],
		]);
	});

	void it('matches future-scheduled work packages with an optional Due Date', () => {
		const filter = createDefaultFilterRule(1);
		filter.assigneeValues = [];
		filter.statusScope = 'all';
		filter.dateScopes = ['scheduled_in_future'];

		const result = buildWorkPackageFilterSets(
			filter,
			new Date(2026, 10, 29, 12),
		);
		assert.equal(result.isSuccess(), true);
		assert.deepEqual(result.value, [
			[
				{ startDate: { operator: '>d', values: ['2026-11-30'] } },
				{ dueDate: { operator: '>d', values: ['2026-11-29'] } },
			],
			[
				{ startDate: { operator: '>d', values: ['2026-11-30'] } },
				{ dueDate: { operator: '!*', values: [] } },
			],
		]);
	});

	void it('matches work packages with neither Start Date nor Due Date', () => {
		const filter = createDefaultFilterRule(1);
		filter.assigneeValues = [];
		filter.statusScope = 'all';
		filter.dateScopes = ['undated'];

		const result = buildWorkPackageFilterSets(
			filter,
			new Date(2026, 10, 29, 12),
		);
		assert.equal(result.isSuccess(), true);
		assert.deepEqual(result.value, [
			[
				{ startDate: { operator: '!*', values: [] } },
				{ dueDate: { operator: '!*', values: [] } },
			],
		]);
	});

	void it('treats multiple selected date phases as OR branches', () => {
		const filter = createDefaultFilterRule(1);
		filter.assigneeValues = [];
		filter.statusScope = 'all';
		filter.dateScopes = ['scheduled_today', 'overdue'];

		const result = buildWorkPackageFilterSets(
			filter,
			new Date(2026, 10, 29, 12),
		);
		assert.equal(result.isSuccess(), true);
		const filterSets = result.getOrThrow();
		assert.equal(filterSets.length, 4);
		assert.deepEqual(filterSets[3], [
			{ dueDate: { operator: '<d', values: ['2026-11-28'] } },
		]);
	});

	void it('treats all selected date phases as no date restriction', () => {
		const filter = createDefaultFilterRule(1);
		filter.assigneeValues = [];
		filter.statusScope = 'all';
		filter.dateScopes = [
			'scheduled_today',
			'scheduled_in_future',
			'overdue',
			'undated',
		];

		const result = buildWorkPackageFilterSets(filter);

		assert.equal(result.isSuccess(), true);
		assert.deepEqual(result.value, [[]]);
	});

	void it('returns failure Result with OpenProjectApiError on invalid custom JSON', () => {
		const filter = createDefaultFilterRule(1);
		filter.customFiltersJson = '{bad json';
		const result = buildWorkPackageFilterSets(filter);
		assert.ok(result.isFailure());
		assert.ok(result.value instanceof OpenProjectApiError);
	});

	void it('requires exactly one project when a category filter is selected', () => {
		const filter = createDefaultFilterRule(1);
		filter.categoryIds = [5];

		const noProjectResult = buildWorkPackageFilterSets(filter);
		assert.equal(noProjectResult.isFailure(), true);
		assert.ok(noProjectResult.value instanceof OpenProjectApiError);
		assert.match(
			noProjectResult.value.message,
			/select exactly one project/,
		);

		filter.projectIds = [10, 20];
		const multipleProjectsResult = buildWorkPackageFilterSets(filter);
		assert.equal(multipleProjectsResult.isFailure(), true);
		assert.ok(multipleProjectsResult.value instanceof OpenProjectApiError);
		assert.match(
			multipleProjectsResult.value.message,
			/select exactly one project/,
		);
	});

	void it('requires one project for category filters in custom JSON', () => {
		const filter = createDefaultFilterRule(1);
		filter.customFiltersJson =
			'[{"category":{"operator":"=","values":["5"]}}]';

		const result = buildWorkPackageFilterSets(filter);
		assert.equal(result.isFailure(), true);
		assert.ok(result.value instanceof OpenProjectApiError);
		assert.match(result.value.message, /select exactly one project/);
	});
});

void describe('OpenProjectClient', () => {
	void it('blocks HTTP requests by default before reading the API token', async () => {
		let tokenRead = false;
		let requestCount = 0;
		const client = new OpenProjectClient({
			getBaseUrl: () => 'http://op.example.com',
			getApiToken: () => {
				tokenRead = true;
				return 'token';
			},
			requester: async () => {
				requestCount++;
				return { status: 200, text: '', json: { id: 7, name: 'Alex' } };
			},
		});

		const result = await client.testConnection();

		assert.ok(result.isFailure());
		assert.ok(result.value instanceof OpenProjectApiError);
		assert.match(result.value.message, /HTTP connections are blocked by default/);
		assert.equal(tokenRead, false);
		assert.equal(requestCount, 0);
	});

	void it('allows HTTP only when explicitly enabled and rejects other schemes', async () => {
		let requestCount = 0;
		const httpClient = new OpenProjectClient({
			getBaseUrl: () => 'http://op.example.com',
			getApiToken: () => 'token',
			allowInsecureHttp: () => true,
			requester: async () => {
				requestCount++;
				return { status: 200, text: '', json: { id: 7, name: 'Alex' } };
			},
		});
		assert.ok((await httpClient.testConnection()).isSuccess());
		assert.equal(requestCount, 1);

		const ftpClient = new OpenProjectClient({
			getBaseUrl: () => 'ftp://op.example.com',
			getApiToken: () => 'token',
			allowInsecureHttp: () => true,
			requester: async () => {
				requestCount++;
				return { status: 200, text: '', json: { id: 7, name: 'Alex' } };
			},
		});
		assert.ok((await ftpClient.testConnection()).isFailure());
		assert.equal(requestCount, 1);
	});

	void it('logs every metadata API request when request logging is enabled', async () => {
		const requestedUrls: string[] = [];
		const logged: unknown[][] = [];
		const originalDebug = console.debug;
		console.debug = (...args: unknown[]) => {
			logged.push(args);
		};

		try {
			const client = new OpenProjectClient({
				getBaseUrl: () => 'https://op.example.com',
				getApiToken: () => 'sensitive-test-token',
				shouldLogApiRequests: () => true,
				requester: async ({ url }) => {
					requestedUrls.push(url);
					if (url.endsWith('/api/v3/users/me')) {
						return {
							status: 200,
							text: '',
							json: { id: 7, name: 'Alex' },
						};
					}
					return {
						status: 200,
						text: '',
						json: {
							_type: 'Collection',
							total: 0,
							count: 0,
							_embedded: { elements: [] },
						},
					};
				},
			});

			const result = await client.fetchMetadata();
			assert.ok(result.isSuccess());
		} finally {
			console.debug = originalDebug;
		}

		assert.equal(logged.length, requestedUrls.length);
		assert.deepEqual(
			logged.map((args) => args[1]),
			requestedUrls.map((url) => ({ method: 'GET', url })),
		);
		assert.equal(JSON.stringify(logged).includes('sensitive-test-token'), false);
	});

	void it('loads project categories and types through workspace endpoints', async () => {
		const paths: string[] = [];
		const queryByPath = new Map<string, string>();
		const client = new OpenProjectClient({
			getBaseUrl: () => 'https://op.example.com',
			getApiToken: () => 'token',
			requester: async ({ url }) => {
				const parsedUrl = new URL(url);
				const path = parsedUrl.pathname;
				paths.push(path);
				queryByPath.set(path, parsedUrl.search);

				if (path === '/api/v3/users/me') {
					return {
						status: 200,
						text: '',
						json: { id: 7, name: 'Alex' },
					};
				}

				let elements: unknown[] = [];
				if (path === '/api/v3/projects') {
					elements = [
						{ id: 11, _type: 'Project', identifier: 'demo', name: 'Demo' },
						{ id: 22, _type: 'Program', identifier: 'program', name: 'Program' },
					];
				} else if (path === '/api/v3/workspaces/11/categories') {
					elements = [{ id: 5, name: 'Feature' }];
				} else if (path === '/api/v3/workspaces/11/types') {
					elements = [{ id: 2, name: 'Task' }];
				} else if (path === '/api/v3/workspaces/11/available_assignees') {
					elements = [
						{
							id: 7,
							firstName: 'Alex',
							lastName: 'Smith',
							login: 'alex',
						},
						{
							id: 8,
							firstName: 'Jordan',
							lastName: 'Jones',
							login: 'jordan',
						},
					];
				}

				return {
					status: 200,
					text: '',
					json: {
						_type: 'Collection',
						total: elements.length,
						count: elements.length,
						pageSize: 100,
						offset: 1,
						_embedded: { elements },
					},
				};
			},
		});

		const result = await client.fetchMetadata();

		assert.equal(result.isSuccess(), true);
		assert.deepEqual(
			result.getOrThrow().categories.map((category) => category.id),
			[5],
		);
		assert.deepEqual(
			result.getOrThrow().projects.map((project) => project.id),
			[11],
		);
		assert.equal(result.getOrThrow().currentUserId, 7);
		assert.deepEqual(result.getOrThrow().assigneesByProjectId[11], [
			{ id: 7, name: 'Alex Smith' },
			{ id: 8, name: 'Jordan Jones' },
		]);
		assert.ok(paths.includes('/api/v3/workspaces/11/categories'));
		assert.ok(paths.includes('/api/v3/workspaces/11/types'));
		assert.ok(paths.includes('/api/v3/workspaces/11/available_assignees'));
		assert.ok(!paths.includes('/api/v3/projects/11/categories'));
		assert.ok(!paths.includes('/api/v3/workspaces/22/categories'));
		for (const path of [
			'/api/v3/types',
			'/api/v3/statuses',
			'/api/v3/priorities',
			'/api/v3/workspaces/11/categories',
			'/api/v3/workspaces/11/types',
			'/api/v3/workspaces/11/available_assignees',
		]) {
			assert.equal(queryByPath.get(path), '');
		}
	});

	void it('keeps metadata refresh successful when category loading returns a server error', async () => {
		const client = new OpenProjectClient({
			getBaseUrl: () => 'https://op.example.com',
			getApiToken: () => 'token',
			requester: async ({ url }) => {
				const path = new URL(url).pathname;
				if (path === '/api/v3/users/me') {
					return { status: 200, text: '', json: { id: 7, name: 'Alex' } };
				}
				if (path === '/api/v3/workspaces/11/categories') {
					return {
						status: 500,
						text: '',
						json: {
							message: "An internal error has occurred. Undefined method 'categories' for nil",
						},
					};
				}

				let elements: unknown[] = [];
				if (path === '/api/v3/projects') {
					elements = [{ id: 11, identifier: 'demo', name: 'Demo' }];
				}

				return {
					status: 200,
					text: '',
					json: {
						_type: 'Collection',
						total: elements.length,
						count: elements.length,
						pageSize: 100,
						offset: 1,
						_embedded: { elements },
					},
				};
			},
		});

		const result = await client.fetchMetadata();

		assert.equal(result.isSuccess(), true);
		assert.equal(result.getOrThrow().categories.length, 0);
		assert.match(
			result.getOrThrow().warnings?.[0] ?? '',
			/GET \/api\/v3\/workspaces\/11\/categories/,
		);
	});

	void it('keeps metadata refresh successful when project assignees are unavailable', async () => {
		const client = new OpenProjectClient({
			getBaseUrl: () => 'https://op.example.com',
			getApiToken: () => 'token',
			requester: async ({ url }) => {
				const path = new URL(url).pathname;
				if (path === '/api/v3/users/me') {
					return {
						status: 200,
						text: '',
						json: { id: 7, name: 'Alex' },
					};
				}
				if (path === '/api/v3/workspaces/11/available_assignees') {
					return {
						status: 403,
						text: '',
						json: {
							message: 'You are not allowed to see the assignable users.',
						},
					};
				}
				if (path === '/api/v3/projects') {
					return {
						status: 200,
						text: '',
						json: {
							_type: 'Collection',
							total: 1,
							count: 1,
							pageSize: 100,
							offset: 1,
							_embedded: {
								elements: [
									{ id: 11, identifier: 'demo', name: 'Demo' },
								],
							},
						},
					};
				}
				return {
					status: 200,
					text: '',
					json: {
						_type: 'Collection',
						total: 0,
						count: 0,
						pageSize: 100,
						offset: 1,
						_embedded: { elements: [] },
					},
				};
			},
		});

		const result = await client.fetchMetadata();

		assert.equal(result.isSuccess(), true);
		assert.equal(
			result.getOrThrow().assigneesByProjectId[11],
			undefined,
		);
		assert.match(
			result.getOrThrow().warnings?.[0] ?? '',
			/Assignees for project "Demo" could not be loaded/,
		);
	});

	void it('falls back to deprecated project metadata routes when workspace routes return 404', async () => {
		const paths: string[] = [];
		const client = new OpenProjectClient({
			getBaseUrl: () => 'https://op.example.com',
			getApiToken: () => 'token',
			requester: async ({ url }) => {
				const path = new URL(url).pathname;
				paths.push(path);

				if (path === '/api/v3/users/me') {
					return { status: 200, text: '', json: { id: 7, name: 'Alex' } };
				}
				if (path === '/api/v3/workspaces/11/categories') {
					return {
						status: 404,
						text: '',
						json: { message: 'Not found.' },
					};
				}
				if (path === '/api/v3/workspaces/11/types') {
					return {
						status: 404,
						text: '',
						json: { message: 'Not found.' },
					};
				}
				if (path === '/api/v3/workspaces/11/available_assignees') {
					return {
						status: 404,
						text: '',
						json: { message: 'Not found.' },
					};
				}

				let elements: unknown[] = [];
				if (path === '/api/v3/projects') {
					elements = [{ id: 11, identifier: 'demo', name: 'Demo' }];
				} else if (path === '/api/v3/projects/11/categories') {
					elements = [{ id: 5, name: 'Feature' }];
				} else if (path === '/api/v3/projects/11/types') {
					elements = [{ id: 2, name: 'Task' }];
				} else if (path === '/api/v3/projects/11/available_assignees') {
					elements = [{ id: 8, name: 'Jordan' }];
				}

				return {
					status: 200,
					text: '',
					json: {
						_type: 'Collection',
						total: elements.length,
						count: elements.length,
						pageSize: 100,
						offset: 1,
						_embedded: { elements },
					},
				};
			},
		});

		const result = await client.fetchMetadata();

		assert.equal(result.isSuccess(), true);
		assert.ok(paths.includes('/api/v3/projects/11/categories'));
		assert.ok(paths.includes('/api/v3/projects/11/types'));
		assert.ok(paths.includes('/api/v3/projects/11/available_assignees'));
		assert.deepEqual(result.getOrThrow().assigneesByProjectId[11], [
			{ id: 8, name: 'Jordan' },
		]);
	});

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

		const filter = createDefaultFilterRule(1);
		filter.assigneeValues = ['me'];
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

	void it('unions and deduplicates scheduled-today date branches', async () => {
		const filterSets: unknown[] = [];
		let requestCount = 0;
		const client = new OpenProjectClient({
			getBaseUrl: () => 'https://op.example.com',
			getApiToken: () => 'token',
			requester: async ({ url }) => {
				const parsedUrl = new URL(url);
				filterSets.push(
					JSON.parse(parsedUrl.searchParams.get('filters') ?? '[]'),
				);
				requestCount++;
				const id = requestCount === 2 ? 2 : 1;
				return {
					status: 200,
					text: '',
					json: {
						_type: 'Collection',
						total: 1,
						count: 1,
						pageSize: 100,
						offset: 1,
						_embedded: {
							elements: [
								{
									id,
									lockVersion: 1,
									subject: `Package ${id}`,
									_links: {
										self: { href: `/api/v3/work_packages/${id}` },
									},
								},
							],
						},
					},
				};
			},
		});
		const filter = createDefaultFilterRule(1);
		filter.assigneeValues = [];
		filter.statusScope = 'all';
		filter.dateScopes = ['scheduled_today'];

		const result = await client.fetchWorkPackages(filter);

		assert.equal(result.isSuccess(), true);
		assert.equal(requestCount, 3);
		assert.equal(filterSets.length, 3);
		assert.deepEqual(
			result.getOrThrow().map((workPackage) => workPackage.id),
			[1, 2],
		);
	});

	void it('fetches all pages of an unfiltered 190-work-package result', async () => {
		const offsets: number[] = [];
		const filters: Array<string | null> = [];
		const client = new OpenProjectClient({
			getBaseUrl: () => 'https://op.example.com',
			getApiToken: () => 'token',
			requester: async ({ url }) => {
				const parsedUrl = new URL(url);
				const offset = Number(parsedUrl.searchParams.get('offset'));
				offsets.push(offset);
				filters.push(parsedUrl.searchParams.get('filters'));
				const startId = (offset - 1) * 100 + 1;
				const elements = Array.from(
					{ length: Math.min(100, 190 - startId + 1) },
					(_, index) => {
						const id = startId + index;
						return {
							id,
							lockVersion: 1,
							subject: `Package ${id}`,
							_links: { self: { href: `/api/v3/work_packages/${id}` } },
						};
					},
				);
				return {
					status: 200,
					text: '',
					json: {
						_type: 'Collection',
						total: 190,
						count: elements.length,
						_embedded: { elements },
					},
				};
			},
		});
		const filter = createDefaultFilterRule(2);
		filter.assigneeValues = [];
		filter.statusScope = 'all';

		const result = await client.fetchWorkPackages(filter);

		assert.equal(result.isSuccess(), true);
		assert.equal(result.getOrThrow().length, 190);
		assert.deepEqual(offsets, [1, 2]);
		assert.deepEqual(filters, ['[]', '[]']);
	});

	void it('fails instead of returning a partial collection when pagination ends early', async () => {
		const client = new OpenProjectClient({
			getBaseUrl: () => 'https://op.example.com',
			getApiToken: () => 'token',
			requester: async ({ url }) => {
				const offset = Number(new URL(url).searchParams.get('offset'));
				const elements = Array.from(
					{ length: offset === 1 ? 100 : offset === 2 ? 20 : 0 },
					(_, index) => {
						const id = (offset - 1) * 100 + index + 1;
						return {
							id,
							lockVersion: 1,
							subject: `Package ${id}`,
							_links: { self: { href: `/api/v3/work_packages/${id}` } },
						};
					},
				);
				return {
					status: 200,
					text: '',
					json: {
						_type: 'Collection',
						total: 190,
						count: elements.length,
						_embedded: { elements },
					},
				};
			},
		});
		const filter = createDefaultFilterRule(2);
		filter.assigneeValues = [];
		filter.statusScope = 'all';

		const result = await client.fetchWorkPackages(filter);

		assert.ok(result.isFailure());
		assert.ok(result.value instanceof OpenProjectApiError);
		assert.match(
			result.value.message,
			/received 120 of 190 collection elements/,
		);
	});

	void it('fails when the collection total changes while pages are being fetched', async () => {
		const client = new OpenProjectClient({
			getBaseUrl: () => 'https://op.example.com',
			getApiToken: () => 'token',
			requester: async ({ url }) => {
				const offset = Number(new URL(url).searchParams.get('offset'));
				const elements = Array.from(
					{ length: offset === 1 ? 100 : 20 },
					(_, index) => {
						const id = (offset - 1) * 100 + index + 1;
						return {
							id,
							lockVersion: 1,
							subject: `Package ${id}`,
							_links: { self: { href: `/api/v3/work_packages/${id}` } },
						};
					},
				);
				return {
					status: 200,
					text: '',
					json: {
						_type: 'Collection',
						total: offset === 1 ? 190 : 120,
						count: elements.length,
						_embedded: { elements },
					},
				};
			},
		});
		const filter = createDefaultFilterRule(2);
		filter.assigneeValues = [];
		filter.statusScope = 'all';

		const result = await client.fetchWorkPackages(filter);

		assert.ok(result.isFailure());
		assert.ok(result.value instanceof OpenProjectApiError);
		assert.match(result.value.message, /total changed from 190 to 120/);
	});

	void it('uses a workspace-scoped endpoint when syncing category filters', async () => {
		const paths: string[] = [];
		const client = new OpenProjectClient({
			getBaseUrl: () => 'https://op.example.com',
			getApiToken: () => 'token',
			requester: async ({ url }) => {
				paths.push(new URL(url).pathname);
				return {
					status: 200,
					text: '',
					json: {
						_type: 'Collection',
						total: 0,
						count: 0,
						pageSize: 100,
						offset: 1,
						_embedded: { elements: [] },
					},
				};
			},
		});
		const filter = createDefaultFilterRule(1);
		filter.projectIds = [11];
		filter.categoryIds = [5];
		filter.statusScope = 'all';
		filter.assigneeValues = [];

		const result = await client.fetchWorkPackages(filter);

		assert.equal(result.isSuccess(), true);
		assert.ok(paths.includes('/api/v3/workspaces/11/work_packages'));
		assert.ok(!paths.includes('/api/v3/work_packages'));
	});

	void it('sends an empty filter array instead of allowing the server default filter', async () => {
		let filtersParam: string | null = null;
		const client = new OpenProjectClient({
			getBaseUrl: () => 'https://op.example.com',
			getApiToken: () => 'token',
			requester: async ({ url }) => {
				filtersParam = new URL(url).searchParams.get('filters');
				return {
					status: 200,
					text: '',
					json: {
						_type: 'Collection',
						total: 0,
						count: 0,
						pageSize: 100,
						offset: 1,
						_embedded: { elements: [] },
					},
				};
			},
		});
		const filter = createDefaultFilterRule(1);
		filter.assigneeValues = [];
		filter.statusScope = 'all';

		const result = await client.fetchWorkPackages(filter);

		assert.equal(result.isSuccess(), true);
		assert.equal(filtersParam, '[]');
	});

	void it('uses a workspace-scoped endpoint for category filters in custom JSON', async () => {
		const paths: string[] = [];
		const client = new OpenProjectClient({
			getBaseUrl: () => 'https://op.example.com',
			getApiToken: () => 'token',
			requester: async ({ url }) => {
				paths.push(new URL(url).pathname);
				return {
					status: 200,
					text: '',
					json: {
						_type: 'Collection',
						total: 0,
						count: 0,
						pageSize: 100,
						offset: 1,
						_embedded: { elements: [] },
					},
				};
			},
		});
		const filter = createDefaultFilterRule(1);
		filter.projectIds = [11];
		filter.customFiltersJson =
			'[{"category":{"operator":"=","values":["5"]}}]';
		filter.statusScope = 'all';
		filter.assigneeValues = [];

		const result = await client.fetchWorkPackages(filter);

		assert.equal(result.isSuccess(), true);
		assert.ok(paths.includes('/api/v3/workspaces/11/work_packages'));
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
			/OpenProject API error \(401\) at GET \/api\/v3\/users\/me: You are not authenticated\./,
		);
	});
});

import type { RequestUrlParam } from 'obsidian';
import {
	OpenProjectCategory,
	OpenProjectCollection,
	OpenProjectFilterEntry,
	OpenProjectMetadataCache,
	OpenProjectPriority,
	OpenProjectProject,
	OpenProjectStatus,
	OpenProjectType,
	OpenProjectUser,
	OpenProjectWorkPackage,
	SyncFilterRule,
} from '../types';
import { failure, Result, success } from '../util/result';

export interface HttpResponse {
	status: number;
	json: unknown;
	text: string;
}

export type HttpRequester = (params: RequestUrlParam) => Promise<HttpResponse>;

export class OpenProjectApiError extends Error {
	readonly status: number;

	constructor(message: string, status = 0) {
		super(message);
		this.name = 'OpenProjectApiError';
		this.status = status;
	}
}

/**
 * Normalizes an OpenProject base URL by trimming whitespace and trailing slashes.
 */
export function normalizeBaseUrl(baseUrl: string): string {
	return baseUrl.trim().replace(/\/+$/, '');
}

/**
 * UTF-8 safe base64 encoder compatible with both browser and mobile runtimes.
 */
function encodeBase64Utf8(value: string): string {
	const bytes = new TextEncoder().encode(value);
	let binary = '';
	for (const byte of bytes) {
		binary += String.fromCharCode(byte);
	}
	return btoa(binary);
}

/**
 * Builds the OpenProject API v3 `filters` array from a SyncFilterRule.
 */
export function buildWorkPackageFilters(
	filter: SyncFilterRule,
): Result<OpenProjectFilterEntry[], OpenProjectApiError> {
	const entries: OpenProjectFilterEntry[] = [];
	const categoryScopeError = () =>
		new OpenProjectApiError(
			`Filter "${filter.name}" uses categories but does not select exactly one project. Select one project or clear the category filter.`,
		);

	if (filter.categoryIds.length > 0 && filter.projectIds.length !== 1) {
		return failure(categoryScopeError());
	}

	if (filter.assignedToMe) {
		entries.push({
			assignee: { operator: '=', values: ['me'] },
		});
	}

	if (filter.statusScope === 'open') {
		entries.push({
			status: { operator: 'o', values: [] },
		});
	} else if (filter.statusScope === 'closed') {
		entries.push({
			status: { operator: 'c', values: [] },
		});
	} else if (
		filter.statusScope === 'custom' &&
		filter.statusIds.length > 0
	) {
		entries.push({
			status: {
				operator: '=',
				values: filter.statusIds.map((id) => String(id)),
			},
		});
	}

	if (filter.projectIds.length > 0) {
		entries.push({
			project: {
				operator: '=',
				values: filter.projectIds.map((id) => String(id)),
			},
		});
	}

	if (filter.typeIds.length > 0) {
		entries.push({
			type: {
				operator: '=',
				values: filter.typeIds.map((id) => String(id)),
			},
		});
	}

	if (filter.categoryIds.length > 0) {
		entries.push({
			category: {
				operator: '=',
				values: filter.categoryIds.map((id) => String(id)),
			},
		});
	}

	const rawCustom = filter.customFiltersJson.trim();
	if (rawCustom) {
		let parsed: unknown;
		try {
			parsed = JSON.parse(rawCustom);
		} catch {
			return failure(
				new OpenProjectApiError(
					`Filter "${filter.name}" has invalid custom filters JSON.`,
				),
			);
		}
		if (!Array.isArray(parsed)) {
			return failure(
				new OpenProjectApiError(
					`Filter "${filter.name}" custom filters JSON must be a JSON array.`,
				),
			);
		}
		for (const item of parsed) {
			if (item && typeof item === 'object' && !Array.isArray(item)) {
				if (
					('category' in item || 'category_id' in item) &&
					filter.projectIds.length !== 1
				) {
					return failure(categoryScopeError());
				}
				entries.push(item as OpenProjectFilterEntry);
			}
		}
	}

	return success(entries);
}

export interface OpenProjectClientConfig {
	getBaseUrl: () => string;
	getApiToken: () => string | null;
	requester: HttpRequester;
}

/**
 * OpenProject REST API v3 client returning Result values for explicit error handling.
 */
export class OpenProjectClient {
	private readonly getBaseUrl: () => string;
	private readonly getApiToken: () => string | null;
	private readonly requester: HttpRequester;

	constructor(config: OpenProjectClientConfig) {
		this.getBaseUrl = config.getBaseUrl;
		this.getApiToken = config.getApiToken;
		this.requester = config.requester;
	}

	/**
	 * Verifies connectivity and credentials via GET /api/v3/users/me.
	 */
	async testConnection(): Promise<Result<OpenProjectUser, OpenProjectApiError>> {
		return this.requestJson<OpenProjectUser>('/api/v3/users/me');
	}

	/**
	 * Fetches projects, types, statuses, priorities, and project categories.
	 */
	async fetchMetadata(): Promise<
		Result<OpenProjectMetadataCache, OpenProjectApiError>
	> {
		const [userRes, projectsRes, typesRes, statusesRes, prioritiesRes] =
			await Promise.all([
				this.testConnection(),
				this.fetchAllPages<OpenProjectProject>('/api/v3/projects'),
				this.fetchCollection<OpenProjectType>('/api/v3/types'),
				this.fetchCollection<OpenProjectStatus>('/api/v3/statuses'),
				this.fetchCollection<OpenProjectPriority>('/api/v3/priorities'),
			]);

		if (userRes.isFailure()) return failure(userRes.value as OpenProjectApiError);
		if (projectsRes.isFailure()) return failure(projectsRes.value as OpenProjectApiError);
		if (typesRes.isFailure()) return failure(typesRes.value as OpenProjectApiError);
		if (statusesRes.isFailure()) return failure(statusesRes.value as OpenProjectApiError);
		if (prioritiesRes.isFailure()) return failure(prioritiesRes.value as OpenProjectApiError);

		const user = userRes.value as OpenProjectUser;
		const projects = (projectsRes.value as OpenProjectProject[]).filter(
			(project) => project._type === undefined || project._type === 'Project',
		);
		const types = typesRes.value as OpenProjectType[];
		const statuses = statusesRes.value as OpenProjectStatus[];
		const priorities = prioritiesRes.value as OpenProjectPriority[];

		const categoriesById = new Map<number, OpenProjectCategory>();
		const projectTypeIds: Record<number, number[]> = {};
		const warnings: string[] = [];
		let categoryLookupFailed = false;
		const activeProjects = projects.filter((p) => p.active !== false);

		for (const project of activeProjects) {
			const categoryRequest = categoryLookupFailed
				? Promise.resolve(null)
				: this.fetchWorkspaceCollection<OpenProjectCategory>(
						project.id,
						'categories',
					);
			const [categoryRes, projectTypesRes] = await Promise.all([
				categoryRequest,
				this.fetchWorkspaceCollection<OpenProjectType>(project.id, 'types'),
			]);

			if (categoryRes?.isFailure()) {
				const err = categoryRes.value as OpenProjectApiError;
				if (err.status !== 403 && err.status !== 404) {
					categoryLookupFailed = true;
					warnings.push(
						`Categories for project "${project.name}" could not be loaded: ${err.message}`,
					);
				}
			} else if (categoryRes) {
				for (const category of categoryRes.value as OpenProjectCategory[]) {
					if (!categoriesById.has(category.id)) {
						categoriesById.set(category.id, {
							...category,
							projectId: project.id,
							projectName: project.name,
						});
					}
				}
			}

			if (projectTypesRes.isFailure()) {
				const err = projectTypesRes.value as OpenProjectApiError;
				if (err.status !== 403 && err.status !== 404) {
					return failure(err);
				}
			} else {
				projectTypeIds[project.id] = (
					projectTypesRes.value as OpenProjectType[]
				).map((t) => t.id);
			}
		}

		return success({
			lastFetchedAt: new Date().toISOString(),
			currentUserName: user.name,
			projects,
			types,
			statuses,
			priorities,
			categories: Array.from(categoriesById.values()),
			projectTypeIds,
			warnings,
		});
	}

	/**
	 * Uses current workspace routes and falls back to deprecated project routes
	 * on 404 for older OpenProject servers.
	 */
	private async fetchWorkspaceCollection<T>(
		workspaceId: number,
		resource: 'categories' | 'types',
	): Promise<Result<T[], OpenProjectApiError>> {
		const workspaceResult = await this.fetchCollection<T>(
			`/api/v3/workspaces/${workspaceId}/${resource}`,
		);
		if (
			workspaceResult.isSuccess() ||
			(workspaceResult.value as OpenProjectApiError).status !== 404
		) {
			return workspaceResult;
		}

		return this.fetchCollection<T>(
			`/api/v3/projects/${workspaceId}/${resource}`,
		);
	}

	/**
	 * Fetches all work packages matching the given filter across all pages.
	 */
	async fetchWorkPackages(
		filter: SyncFilterRule,
	): Promise<Result<OpenProjectWorkPackage[], OpenProjectApiError>> {
		const filtersResult = buildWorkPackageFilters(filter);
		if (filtersResult.isFailure()) {
			return failure(filtersResult.value as OpenProjectApiError);
		}

		const filters = filtersResult.value as OpenProjectFilterEntry[];
		const hasCategoryFilter = filters.some(
			(entry) => 'category' in entry || 'category_id' in entry,
		);
		const extraParams: Record<string, string> = {
			filters: JSON.stringify(filters),
		};
		if (hasCategoryFilter) {
			const workspaceId = filter.projectIds[0];
			if (workspaceId === undefined) {
				return failure(
					new OpenProjectApiError(
						`Filter "${filter.name}" uses categories but does not select exactly one project.`,
					),
				);
			}

			// CategoryFilter needs the workspace context supplied by this endpoint.
			const workspaceResult = await this.fetchAllPages<OpenProjectWorkPackage>(
				`/api/v3/workspaces/${workspaceId}/work_packages`,
				extraParams,
			);
			if (
				workspaceResult.isSuccess() ||
				(workspaceResult.value as OpenProjectApiError).status !== 404
			) {
				return workspaceResult;
			}

			return this.fetchAllPages<OpenProjectWorkPackage>(
				`/api/v3/projects/${workspaceId}/work_packages`,
				extraParams,
			);
		}

		return this.fetchAllPages<OpenProjectWorkPackage>(
			'/api/v3/work_packages',
			extraParams,
		);
	}

	private async fetchAllPages<T>(
		path: string,
		extraParams: Record<string, string> = {},
	): Promise<Result<T[], OpenProjectApiError>> {
		const pageSize = 100;
		let offset = 1;
		let expectedTotal: number | null = null;
		const allElements: T[] = [];

		while (true) {
			const params = new URLSearchParams({
				pageSize: String(pageSize),
				offset: String(offset),
				...extraParams,
			});
			const separator = path.includes('?') ? '&' : '?';
			const pageRes = await this.requestJson<OpenProjectCollection<T>>(
				`${path}${separator}${params.toString()}`,
			);
			if (pageRes.isFailure()) {
				return failure(pageRes.value as OpenProjectApiError);
			}

			const collection = pageRes.value as OpenProjectCollection<T>;
			const elements = collection._embedded?.elements ?? [];
			if (
				!Number.isSafeInteger(collection.total) ||
				collection.total < 0 ||
				!Number.isSafeInteger(collection.count) ||
				collection.count !== elements.length
			) {
				return failure(
					new OpenProjectApiError(
						`OpenProject returned invalid pagination metadata for GET ${path} (page ${offset}).`,
					),
				);
			}
			if (expectedTotal === null) {
				expectedTotal = collection.total;
			} else if (collection.total !== expectedTotal) {
				return failure(
					new OpenProjectApiError(
						`OpenProject collection total changed from ${expectedTotal} to ${collection.total} while fetching GET ${path}; retry the sync.`,
					),
				);
			}
			allElements.push(...elements);

			if (allElements.length >= expectedTotal) {
				break;
			}
			if (elements.length === 0) {
				return failure(
					new OpenProjectApiError(
						`OpenProject pagination ended early for GET ${path}: received ${allElements.length} of ${expectedTotal} collection elements.`,
					),
				);
			}
			offset += 1;
		}

		return success(allElements);
	}

	/**
	 * Fetches an unpaginated HAL collection without adding unsupported paging parameters.
	 */
	private async fetchCollection<T>(
		path: string,
	): Promise<Result<T[], OpenProjectApiError>> {
		const result = await this.requestJson<OpenProjectCollection<T>>(path);
		if (result.isFailure()) {
			return failure(result.value as OpenProjectApiError);
		}

		const collection = result.value as OpenProjectCollection<T>;
		return success(collection._embedded?.elements ?? []);
	}

	private async requestJson<T>(
		path: string,
		method: 'GET' | 'PATCH' | 'POST' = 'GET',
		body?: unknown,
	): Promise<Result<T, OpenProjectApiError>> {
		const baseUrl = normalizeBaseUrl(this.getBaseUrl());
		if (!baseUrl) {
			return failure(
				new OpenProjectApiError(
					'OpenProject instance URL is not configured.',
				),
			);
		}

		const token = this.getApiToken();
		if (!token) {
			return failure(
				new OpenProjectApiError(
					'OpenProject API token is missing in secret storage.',
				),
			);
		}

		const headers: Record<string, string> = {
			Authorization: `Basic ${encodeBase64Utf8(`apikey:${token}`)}`,
			Accept: 'application/hal+json, application/json',
		};

		let serializedBody: string | undefined;
		if (body !== undefined) {
			headers['Content-Type'] = 'application/json';
			serializedBody = JSON.stringify(body);
		}

		try {
			const response = await this.requester({
				url: `${baseUrl}${path}`,
				method,
				headers,
				body: serializedBody,
			});

			if (response.status < 200 || response.status >= 300) {
				return failure(
					new OpenProjectApiError(
						this.extractErrorMessage(response, method, path),
						response.status,
					),
				);
			}

			return success(response.json as T);
		} catch (err) {
			const message = err instanceof Error ? err.message : String(err);
			return failure(
				new OpenProjectApiError(`Network request failed: ${message}`),
			);
		}
	}

	private extractErrorMessage(
		response: HttpResponse,
		method: string,
		path: string,
	): string {
		const endpoint = `${method} ${path.split('?')[0]}`;
		if (
			response.json &&
			typeof response.json === 'object' &&
			'message' in response.json &&
			typeof (response.json as { message?: unknown }).message === 'string'
		) {
			return `OpenProject API error (${response.status}) at ${endpoint}: ${(response.json as { message: string }).message}`;
		}
		return `OpenProject API request failed with HTTP ${response.status} at ${endpoint}.`;
	}
}

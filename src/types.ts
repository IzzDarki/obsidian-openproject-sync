/**
 * OpenProject API v3 HAL+JSON link object.
 */
export interface OpenProjectHalLink {
	href: string | null;
	title?: string;
}

/**
 * OpenProject Formattable text object (e.g., work package description).
 */
export interface OpenProjectFormattable {
	format: string;
	raw: string | null;
	html: string;
}

/**
 * OpenProject User resource (/api/v3/users/me).
 */
export interface OpenProjectUser {
	id: number;
	name: string;
	login?: string;
	firstName?: string;
	lastName?: string;
	email?: string;
}

export interface OpenProjectAssignee {
	id: number;
	name: string;
}

/**
 * OpenProject Project resource (/api/v3/projects).
 */
export interface OpenProjectProject {
	/** OpenProject 17+ may mix Program and Portfolio resources into /projects. */
	_type?: string;
	id: number;
	identifier: string;
	name: string;
	active?: boolean;
}

/**
 * OpenProject Type resource (/api/v3/types).
 */
export interface OpenProjectType {
	id: number;
	name: string;
	color?: string;
	position?: number;
	isDefault?: boolean;
}

/**
 * OpenProject Status resource (/api/v3/statuses).
 */
export interface OpenProjectStatus {
	id: number;
	name: string;
	isClosed: boolean;
	color?: string;
	isDefault?: boolean;
	isReadonly?: boolean;
}

/**
 * OpenProject Priority resource (/api/v3/priorities).
 */
export interface OpenProjectPriority {
	id: number;
	name: string;
	position?: number;
	isDefault?: boolean;
	isActive?: boolean;
}

/**
 * OpenProject Category resource (/api/v3/categories/{id}).
 */
export interface OpenProjectCategory {
	id: number;
	name: string;
	projectId?: number;
	projectName?: string;
}

/**
 * OpenProject Work Package resource (/api/v3/work_packages).
 */
export interface OpenProjectWorkPackage {
	id: number;
	lockVersion: number;
	subject: string;
	description?: OpenProjectFormattable | null;
	startDate?: string | null;
	dueDate?: string | null;
	date?: string | null;
	estimatedTime?: string | null;
	spentTime?: string | null;
	percentageDone?: number | null;
	createdAt?: string;
	updatedAt?: string;
	_links: {
		self: OpenProjectHalLink;
		project?: OpenProjectHalLink;
		type?: OpenProjectHalLink;
		status?: OpenProjectHalLink;
		priority?: OpenProjectHalLink;
		category?: OpenProjectHalLink | null;
		assignee?: OpenProjectHalLink | null;
		responsible?: OpenProjectHalLink | null;
		author?: OpenProjectHalLink;
		version?: OpenProjectHalLink | null;
		parent?: OpenProjectHalLink | null;
	};
}

/**
 * OpenProject HAL+JSON Collection response.
 */
export interface OpenProjectCollection<T> {
	_type: 'Collection';
	total: number;
	count: number;
	_embedded: {
		elements: T[];
	};
}

/**
 * Cached OpenProject instance metadata used to populate filter and mapping UIs.
 */
export interface OpenProjectMetadataCache {
	lastFetchedAt: string | null;
	currentUserId: number | null;
	currentUserName: string | null;
	assigneesByProjectId: Record<number, OpenProjectAssignee[]>;
	projects: OpenProjectProject[];
	types: OpenProjectType[];
	statuses: OpenProjectStatus[];
	priorities: OpenProjectPriority[];
	categories: OpenProjectCategory[];
	projectTypeIds?: Record<number, number[]>;
	warnings?: string[];
}

export type FilterStatusScope = 'open' | 'closed' | 'all' | 'custom';

export type FilterDateScope =
	| 'scheduled_today'
	| 'scheduled_in_future'
	| 'overdue'
	| 'undated';

/**
 * Raw OpenProject API v3 filter item, e.g. { status: { operator: "o", values: [] } }.
 */
export type OpenProjectFilterEntry = Record<
	string,
	{
		operator: string;
		values: string[];
	}
>;

/** One OpenProject query alternative; criteria within it are combined with AND. */
export interface SyncFilterRule {
	id: string;
	name: string;
	assigneeValues: Array<number | 'me'>;
	responsibleValues: Array<number | 'me'>;
	statusScope: FilterStatusScope;
	dateScopes: FilterDateScope[];
	statusIds: number[];
	projectIds: number[];
	typeIds: number[];
	categoryIds: number[];
	customFiltersJson: string;
}

/**
 * A destination folder and its alternative queries, combined with OR semantics.
 * The folder is reconciled once against the union of all alternative results.
 */
export interface SyncFilterGroup {
	id: string;
	name: string;
	enabled: boolean;
	targetFolder: string;
	alternatives: SyncFilterRule[];
}

export interface TaggingItem {
	type: 'tag' | 'link';
	value: string;
}

/** Global tagging rule. Its alternatives are combined with OR semantics. */
export interface TaggingRule {
	id: string;
	name: string;
	items: TaggingItem[];
	alternatives: SyncFilterRule[];
}

/**
 * Validation issue for filter folder configuration.
 */
export interface FilterFolderIssue {
	filterGroupId: string;
	message: string;
}

export type OpenProjectAttributeKey =
	| 'id'
	| 'subject'
	| 'status'
	| 'type'
	| 'priority'
	| 'category'
	| 'project'
	| 'assignee'
	| 'responsible'
	| 'author'
	| 'version'
	| 'startDate'
	| 'dueDate'
	| 'estimatedTime'
	| 'spentTime'
	| 'percentageDone'
	| 'createdAt'
	| 'updatedAt'
	| 'url';

export type MappingDirection = 'both' | 'pull_only' | 'push_only';

export type ValueTransformType =
	| 'passthrough'
	| 'map'
	| 'boolean_status'
	| 'duration_hours'
	| 'date'
	| 'datetime'
	| 'transition_datetime';

export interface AttributeMappingRule {
	id: string;
	opAttribute: OpenProjectAttributeKey;
	frontmatterKey: string;
	direction: MappingDirection;
	transform: ValueTransformType;
	/** For transition_datetime: one or more values (OR logic) the opAttribute must equal to trigger writing the timestamp. */
	triggerValues?: string[];
	valueMap?: Record<string, string>;
	fallback?: string;
}

export interface SyncCounts {
	created: number;
	updated: number;
	renamed: number;
	pruned: number;
}

export interface FilterSyncResult {
	filterGroupId: string;
	filterGroupName: string;
	counts?: SyncCounts;
	error?: string;
}

export type SyncRunStatus =
	| 'running'
	| 'success'
	| 'partial'
	| 'error'
	| 'no-filters'
	| 'already-running';

export interface SyncRunResult {
	status: Exclude<SyncRunStatus, 'running'>;
	startedAt: string;
	completedAt: string;
	filters: FilterSyncResult[];
	counts: SyncCounts;
}

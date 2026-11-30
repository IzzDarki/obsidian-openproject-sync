import {
	AttributeMappingRule,
	OpenProjectAttributeKey,
	OpenProjectMetadataCache,
	OpenProjectWorkPackage,
} from '../types';
import { Result, success } from '../util/result';
import {
	formatHoursToIsoDuration,
	normalizeDate,
	normalizeDateTime,
	parseIsoDurationToHours,
} from './transformers';

function stringifyValue(val: unknown): string {
	if (typeof val === 'string') return val;
	if (typeof val === 'number' || typeof val === 'boolean') return String(val);
	return JSON.stringify(val);
}

export interface MappedFrontmatterProperty {
	key: string;
	value: unknown;
}

/**
 * Extracts a raw attribute value from an OpenProject work package.
 */
export function extractOpAttribute(
	wp: OpenProjectWorkPackage,
	key: OpenProjectAttributeKey,
	baseUrl = '',
): unknown {
	switch (key) {
		case 'id':
			return wp.id;
		case 'subject':
			return wp.subject;
		case 'status':
			return wp._links.status?.title ?? null;
		case 'type':
			return wp._links.type?.title ?? null;
		case 'priority':
			return wp._links.priority?.title ?? null;
		case 'project':
			return wp._links.project?.title ?? null;
		case 'category':
			return wp._links.category?.title ?? null;
		case 'assignee':
			return wp._links.assignee?.title ?? null;
		case 'responsible':
			return wp._links.responsible?.title ?? null;
		case 'author':
			return wp._links.author?.title ?? null;
		case 'version':
			return wp._links.version?.title ?? null;
		case 'startDate':
			return wp.startDate ?? null;
		case 'dueDate':
			return wp.dueDate ?? null;
		case 'estimatedTime':
			return wp.estimatedTime ?? null;
		case 'spentTime':
			return wp.spentTime ?? null;
		case 'percentageDone':
			return wp.percentageDone ?? null;
		case 'createdAt':
			return wp.createdAt ?? null;
		case 'updatedAt':
			return wp.updatedAt ?? null;
		case 'url': {
			if (!baseUrl) return null;
			const cleanBase = baseUrl.trim().replace(/\/+$/, '');
			return `${cleanBase}/work_packages/${wp.id}`;
		}
		default:
			return null;
	}
}

/**
 * Transforms an OpenProject attribute value into its Obsidian frontmatter representation.
 */
export function transformToObsidian(
	rawValue: unknown,
	rule: AttributeMappingRule,
	wp: OpenProjectWorkPackage,
	metadata: OpenProjectMetadataCache,
	existingFrontmatter?: Record<string, unknown>,
): Result<unknown, string> {
	if (rule.transform === 'transition_datetime') {
		// Extract the current value of the watched attribute as a plain string.
		const currentRaw = extractOpAttribute(wp, rule.opAttribute);
		const currentVal = stringifyValue(currentRaw ?? '').trim().toLowerCase();

		// Match if the current value equals any of the configured trigger values (OR logic).
		const triggerValues = (rule.triggerValues ?? [])
			.map((v) => v.trim().toLowerCase())
			.filter((v) => v.length > 0);

		const matches = triggerValues.length > 0
			? triggerValues.includes(currentVal)
			: false; // No trigger values configured → never match

		if (!matches) {
			// Attribute is not in a trigger state: do not write timestamp
			return success(null);
		}

		// 1. If note already has a timestamp for this key, preserve it
		const existingVal = existingFrontmatter?.[rule.frontmatterKey];
		if (existingVal !== undefined && existingVal !== null && existingVal !== '') {
			return success(existingVal);
		}

		// 2. Otherwise fall back to updatedAt (best available approximation of when the transition happened)
		const wpUpdatedAt = wp.updatedAt ?? new Date().toISOString();
		return normalizeDateTime(wpUpdatedAt);
	}

	if (rawValue === null || rawValue === undefined) {
		return success(null);
	}

	switch (rule.transform) {
		case 'passthrough':
			return success(rawValue);

		case 'boolean_status': {
			const isClosed = wp._links.status?.title
				? metadata.statuses.find(
						(s) =>
							s.name.toLowerCase() ===
							wp._links.status?.title?.toLowerCase(),
					)?.isClosed ?? false
				: false;
			return success(isClosed);
		}

		case 'duration_hours': {
			if (typeof rawValue === 'number') {
				return success(rawValue);
			}
			return parseIsoDurationToHours(stringifyValue(rawValue));
		}

		case 'date':
			return normalizeDate(stringifyValue(rawValue));

		case 'datetime':
			return normalizeDateTime(stringifyValue(rawValue));

		case 'map': {
			const stringVal = stringifyValue(rawValue);
			if (rule.valueMap && stringVal in rule.valueMap) {
				return success(rule.valueMap[stringVal]);
			}
			if (rule.fallback !== undefined && rule.fallback !== '') {
				return success(rule.fallback);
			}
			return success(stringVal);
		}

		default:
			return success(rawValue);
	}
}

/**
 * Reverses an Obsidian frontmatter value back toward OpenProject format.
 */
export function transformToOpenProject(
	frontmatterValue: unknown,
	rule: AttributeMappingRule,
): Result<unknown, string> {
	if (frontmatterValue === null || frontmatterValue === undefined) {
		return success(null);
	}

	switch (rule.transform) {
		case 'passthrough':
			return success(frontmatterValue);

		case 'duration_hours': {
			const num =
				typeof frontmatterValue === 'number'
					? frontmatterValue
					: Number.parseFloat(stringifyValue(frontmatterValue));
			return formatHoursToIsoDuration(num);
		}

		case 'date':
			return normalizeDate(stringifyValue(frontmatterValue));

		case 'datetime':
			return normalizeDateTime(stringifyValue(frontmatterValue));

		case 'map': {
			const stringVal = stringifyValue(frontmatterValue);
			if (rule.valueMap) {
				for (const [opVal, obsVal] of Object.entries(rule.valueMap)) {
					if (obsVal === stringVal) {
						return success(opVal);
					}
				}
			}
			return success(stringVal);
		}

		default:
			return success(frontmatterValue);
	}
}

/**
 * Maps a full work package to an Obsidian frontmatter Record based on active rules.
 */
export function workPackageToFrontmatter(
	wp: OpenProjectWorkPackage,
	rules: AttributeMappingRule[],
	anchorProperty: string,
	baseUrl = '',
	metadata: OpenProjectMetadataCache,
	existingFrontmatter?: Record<string, unknown>,
): Record<string, unknown> {
	const out: Record<string, unknown> = {};

	if (anchorProperty) {
		out[anchorProperty] = wp.id;
	}

	for (const rule of rules) {
		if (rule.direction === 'push_only') continue;
		if (!rule.frontmatterKey.trim()) continue;

		const raw = extractOpAttribute(wp, rule.opAttribute, baseUrl);
		const transformed = transformToObsidian(
			raw,
			rule,
			wp,
			metadata,
			existingFrontmatter,
		);
		if (transformed.isSuccess()) {
			if (transformed.value !== null && transformed.value !== undefined) {
				out[rule.frontmatterKey] = transformed.value;
			}
		}
	}

	return out;
}

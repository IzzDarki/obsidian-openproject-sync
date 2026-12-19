import type { TaggingItem } from '../types';

export function getTaggingItemText(item: TaggingItem): string {
	return item.type === 'tag'
		? normalizeTag(item.value)
		: normalizeLink(item.value);
}

/**
 * Builds the description body with a plain groups line when tagging output exists.
 * The body is rebuilt from OpenProject on each sync, so generated output needs no markers.
 */
export function buildTaggingBody(
	description: string,
	items: TaggingItem[],
	lineEnding = '\n',
): string {
	const renderedItems = items
		.map(getTaggingItemText)
		.filter((item) => item.length > 0)
		.join(' ');
	return renderedItems
		? `${lineEnding}${renderedItems}${lineEnding}${lineEnding}${description}`
		: description;
}

function normalizeTag(value: string): string {
	const tag = value.trim().replace(/^#+/, '');
	return tag ? `#${tag}` : '';
}

function normalizeLink(value: string): string {
	const link = value.trim();
	if (!link) return '';
	const target = link.replace(/^\[\[|\]\]$/g, '').trim();
	return target ? `[[${target}]]` : '';
}

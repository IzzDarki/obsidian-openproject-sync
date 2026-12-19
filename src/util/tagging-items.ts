import { failure, Result, success } from './result';
import type { TaggingItem } from '../types';

const TAG_CONTENT_PATTERN = /^[\p{L}\p{N}\p{M}_/-]+$/u;

export function getTaggingItemText(item: TaggingItem): string {
	return item.type === 'tag'
		? normalizeTag(item.value)
		: normalizeLink(item.value);
}

export function formatTaggingItems(items: TaggingItem[]): string {
	return items
		.map(getTaggingItemText)
		.filter((item) => item.length > 0)
		.join(' ');
}

export function parseTaggingItems(
	input: string,
): Result<TaggingItem[], string> {
	const items: TaggingItem[] = [];
	let position = 0;

	while (position < input.length) {
		while (/\s/.test(input[position] ?? '')) position++;
		if (position === input.length) break;

		if (input.startsWith('[[', position)) {
			const closingIndex = input.indexOf(']]', position + 2);
			if (closingIndex === -1) {
				return failure('Close each wikilink with ]] brackets.');
			}
			const target = input.slice(position + 2, closingIndex).trim();
			if (!target || target.includes('[[')) {
				return failure('Wikilinks need a non-empty note name.');
			}
			items.push({ type: 'link', value: target });
			position = closingIndex + 2;
		} else if (input[position] === '#') {
			let end = position + 1;
			while (end < input.length && !/\s/.test(input[end] ?? '')) end++;
			const tag = input.slice(position + 1, end);
			if (!TAG_CONTENT_PATTERN.test(tag)) {
				return failure(
					'Tags may contain letters, numbers, hyphens, underscores, and slashes.',
				);
			}
			items.push({ type: 'tag', value: tag });
			position = end;
		} else {
			return failure('Use #tag for tags and [[Note name]] for wikilinks.');
		}

		if (position < input.length && !/\s/.test(input[position] ?? '')) {
			return failure('Separate each tag or wikilink with a space.');
		}
	}

	return success(items);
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

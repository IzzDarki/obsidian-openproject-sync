import { formatTaggingItems } from '../util/tagging-items';
import type { TaggingItem } from '../types';

/**
 * Builds the description body with a plain groups line when tagging output exists.
 * The body is rebuilt from OpenProject on each sync, so generated output needs no markers.
 */
export function buildTaggingBody(
	description: string,
	items: TaggingItem[],
	lineEnding = '\n',
): string {
	const renderedItems = formatTaggingItems(items);
	return renderedItems
		? `${lineEnding}${renderedItems}${lineEnding}${lineEnding}${description}`
		: description;
}

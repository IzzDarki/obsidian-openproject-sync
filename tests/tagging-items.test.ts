import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
	formatTaggingItems,
	parseTaggingItems,
} from '../src/util/tagging-items';

void describe('parseTaggingItems', () => {
	void it('parses tags and wikilinks in order, including hierarchical tags and spaces in links', () => {
		const result = parseTaggingItems(
			'#tag1 [[OpenProject Tasks]] #tag2/ahh',
		);

		assert.equal(result.isSuccess(), true);
		assert.deepEqual(result.getOrThrow(), [
			{ type: 'tag', value: 'tag1' },
			{ type: 'link', value: 'OpenProject Tasks' },
			{ type: 'tag', value: 'tag2/ahh' },
		]);
		assert.equal(
			formatTaggingItems(result.getOrThrow()),
			'#tag1 [[OpenProject Tasks]] #tag2/ahh',
		);
	});

	void it('accepts empty input to clear all output items', () => {
		const result = parseTaggingItems(' \t\n');

		assert.equal(result.isSuccess(), true);
		assert.deepEqual(result.getOrThrow(), []);
	});

	void it('rejects plain text and malformed tokens with a useful reason', () => {
		const invalidInputs = [
			'just text',
			'#tag [[unfinished',
			'[[   ]]',
			'#tag[[link]]',
			'#invalid!',
		];

		invalidInputs.forEach((input) => {
			const result = parseTaggingItems(input);
			assert.equal(result.isFailure(), true, input);
			assert.ok(result.toNullableFailure(), input);
		});
	});
});

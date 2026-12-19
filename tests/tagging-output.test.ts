import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildTaggingBody } from '../src/sync/tagging-output';
import { TaggingItem } from '../src/types';

const items: TaggingItem[] = [
	{ type: 'tag', value: 'team' },
	{ type: 'link', value: 'Roadmap' },
];

void describe('buildTaggingBody', () => {
	void it('places a plain groups line between the initial and body blank lines', () => {
		assert.equal(
			buildTaggingBody('Description\n', items),
			'\n#team [[Roadmap]]\n\nDescription\n',
		);
	});

	void it('preserves links and other content in the OpenProject description', () => {
		assert.equal(
			buildTaggingBody('[[Existing link]]\nMore description\n', items),
			'\n#team [[Roadmap]]\n\n[[Existing link]]\nMore description\n',
		);
	});

	void it('returns the description unchanged when no tagging items remain', () => {
		assert.equal(buildTaggingBody('Description\n', []), 'Description\n');
		assert.equal(
			buildTaggingBody('Description\n', [{ type: 'tag', value: '  ' }]),
			'Description\n',
		);
	});

	void it('preserves the current line ending when rebuilding an existing note', () => {
		assert.equal(
			buildTaggingBody('Description\r\n', items, '\r\n'),
			'\r\n#team [[Roadmap]]\r\n\r\nDescription\r\n',
		);
	});
});

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
	sanitizeDescription,
	sanitizeFilenameSegment,
} from '../src/util/sanitization';

void describe('security sanitization', () => {
	void it('sanitizes unsafe filename subjects', () => {
		assert.equal(sanitizeFilenameSegment('../'), '');
		assert.equal(sanitizeFilenameSegment('Fix\0 login\r\nnow'), 'Fix login now');
		assert.equal(sanitizeFilenameSegment('CON'), '');
		assert.equal(sanitizeFilenameSegment('lPt9'), '');
		assert.equal(sanitizeFilenameSegment('***'), '');
		assert.equal(sanitizeFilenameSegment('.hidden'), 'hidden');

		const emojiOnly = '🚀'.repeat(100);
		assert.ok(new TextEncoder().encode(sanitizeFilenameSegment(emojiOnly)).length <= 120);
	});

	void it('defuses executable fenced code and inline scripts', () => {
		const input = [
			'```dataviewjs',
			'console.log("blocked")',
			'```',
			'$=require("child_process")',
			'<% tp.user.cmd() %>',
		].join('\n');
		const sanitized = sanitizeDescription(input);

		assert.match(sanitized, /```text/);
		assert.match(sanitized, /\\\$=require/);
		assert.match(sanitized, /&lt;% tp\.user\.cmd\(\) %&gt;/);
	});

	void it('escapes raw HTML and dangerous Markdown URIs', () => {
		const input = [
			'<script>alert(1)</script>',
			'<iframe data-background-iframe="javascript:alert(1)">',
			'[click](javascript:alert(1))',
			'[safe](https://example.com)',
		].join('\n');
		const sanitized = sanitizeDescription(input);

		assert.doesNotMatch(sanitized, /<script/i);
		assert.doesNotMatch(sanitized, /<iframe/i);
		assert.doesNotMatch(sanitized, /javascript:/i);
		assert.match(sanitized, /&lt;script&gt;/);
		assert.match(sanitized, /\[safe\]\(https:\/\/example\.com\)/);
	});

	void it('preserves standard Markdown and safe code blocks', () => {
		const input = [
			'# Heading',
			'',
			'- item',
			'- **bold**',
			'',
			'```text',
			'<not-html-in-code>',
			'```',
			'',
			'> quote',
		].join('\n');
		assert.equal(sanitizeDescription(input), input);
	});
});

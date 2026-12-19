const RESERVED_BASENAMES =
	/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.[^.]+)?$/i;
const DANGEROUS_FENCE_LANGUAGES = new Set([
	'dataviewjs',
	'dataview',
	'templater',
	'js',
	'javascript',
	'ts',
	'typescript',
	'sh',
	'bash',
	'python',
	'powershell',
	'cmd',
	'customjs',
	'custom-js',
]);

function truncateUtf8(value: string, maximumBytes: number): string {
	const encoder = new TextEncoder();
	let result = '';
	let bytes = 0;
	for (const character of value) {
		const characterBytes = encoder.encode(character).length;
		if (bytes + characterBytes > maximumBytes) break;
		result += character;
		bytes += characterBytes;
	}
	return result;
}

/** Sanitizes one untrusted filename segment for vault and local filesystems. */
export function sanitizeFilenameSegment(input: string): string {
	let sanitized = input
		.split('')
		.filter((character) => {
			const code = character.charCodeAt(0);
			return (code >= 9 && code <= 13) || (code >= 32 && code !== 127);
		})
		.join('')
		.replace(/[\\/]/g, '-')
		.replace(/\.\./g, '-')
		.replace(/[<>:"|?*]/g, '-')
		.replace(/\s+/g, ' ')
		.trim();

	sanitized = sanitized.replace(/^[.\s]+|[.\s]+$/g, '');
	sanitized = truncateUtf8(sanitized, 120).trim();
	sanitized = sanitized.replace(/^[.\s]+|[.\s]+$/g, '');

	if (
		!sanitized ||
		/^[\s-]+$/.test(sanitized) ||
		RESERVED_BASENAMES.test(sanitized)
	) {
		return '';
	}
	return sanitized;
}

function isDangerousFenceLanguage(info: string): boolean {
	const language = info
		.trim()
		.split(/\s+/)[0]
		?.toLowerCase()
		.replace(/^[{.]+|[},]+$/g, '')
		.replace(/[^a-z0-9*-]/g, '');
	return language !== undefined &&
		(DANGEROUS_FENCE_LANGUAGES.has(language) || language.startsWith('run-'));
}

function isDangerousUri(rawUrl: string): boolean {
	let decoded = rawUrl.trim();
	try {
		decoded = decodeURIComponent(decoded);
	} catch {
		// Keep the original text if it is not valid percent encoding.
	}
	decoded = decoded
		.split('')
		.filter((character) => {
			const code = character.charCodeAt(0);
			return code > 32 && code !== 127;
		})
		.join('');
	return /^(?:javascript|vbscript|data):/i.test(decoded);
}

function sanitizeMarkdownLinks(markdown: string): string {
	return markdown.replace(
		/(!?\[[^\]\n]*\])\(((?:[^()\n]|\([^()\n]*\))*)\)/g,
		(fullMatch, label: string, destination: string) => {
			const match = /^\s*(?:<([^>]+)>|([^\s]+))(?:\s+(["'][^"'\n]*["']))?\s*$/.exec(destination ?? '');
			if (!match) return fullMatch;
			const url = match[1] ?? match[2] ?? '';
			const title = match[3];
			const normalizedUrl = url.replace(/^<|>$/g, '');
			if (!isDangerousUri(normalizedUrl)) return fullMatch;
			return title
				? `${label ?? ''}(# ${title})`
				: `${label ?? ''}(#)`;
		},
	);
}

function escapeHtmlAndTemplater(markdown: string): string {
	let result = markdown
		.replace(/<%(.*?)%>/gs, (_match, body: string) =>
			`&lt;%${body ?? ''}%&gt;`,
		);
	result = result.replace(
		/<\/?[A-Za-z][A-Za-z0-9:-]*(?:\s[^<>]*?)?\s*>/g,
		(match) => match
			.replace(/\s+(?:on[a-z0-9_-]*|data-background-iframe)\s*=\s*(["']).*?\1/gi, '')
			.replace(/(?:javascript|vbscript|data):[^"' \t>]*/gi, '#')
			.replace(/&/g, '&amp;')
			.replace(/</g, '&lt;')
			.replace(/>/g, '&gt;'),
	);
	return result;
}

/** Removes executable plugins and active HTML/URI syntax from synced Markdown. */
export function sanitizeDescription(markdown: string): string {
	const fencedBlocks: string[] = [];
	let sanitized = '';
	const lines = markdown.split('\n');
	let fence: { character: '`' | '~'; length: number } | null = null;
	for (const line of lines) {
		const opening = /^(\s*)(`{3,}|~{3,})(.*)$/.exec(line);
		if (!fence && opening) {
			const indentation = opening[1] ?? '';
			const marker = opening[2] ?? '';
			const info = opening[3] ?? '';
			fence = {
				character: marker[0] as '`' | '~',
				length: marker.length,
			};
			const blockLine = isDangerousFenceLanguage(info)
				? `${indentation}${marker}text`
				: line;
			const placeholder = `\uE000FENCE${fencedBlocks.length}\uE001`;
			fencedBlocks.push(`${blockLine}`);
			sanitized += `${placeholder}\n`;
			continue;
		}
		if (fence) {
			const closing = /^\s*(`{3,}|~{3,})\s*$/.exec(line);
			const blockIndex = fencedBlocks.length - 1;
			fencedBlocks[blockIndex] = `${fencedBlocks[blockIndex] ?? ''}\n${line}`;
			if (
				closing &&
				(closing[1] ?? '')[0] === fence.character &&
				(closing[1] ?? '').length >= fence.length
			) {
				fence = null;
			}
			continue;
		}
		sanitized += `${line}\n`;
	}
	sanitized = sanitized.replace(/\n$/, '');

	const inlineCode: string[] = [];
	sanitized = sanitized.replace(/(`+[^`\n]*`+)/g, (match) => {
		const placeholder = `\uE000INLINE${inlineCode.length}\uE001`;
		inlineCode.push(match ?? '');
		return placeholder;
	});

	sanitized = escapeHtmlAndTemplater(sanitized);
	sanitized = sanitizeMarkdownLinks(sanitized);
	sanitized = sanitized.replace(/\$=/g, '\\$=');

	for (let index = 0; index < fencedBlocks.length; index++) {
		sanitized = sanitized.replace(
			`\uE000FENCE${index}\uE001`,
			() => fencedBlocks[index] ?? '',
		);
	}
	for (let index = 0; index < inlineCode.length; index++) {
		sanitized = sanitized.replace(
			`\uE000INLINE${index}\uE001`,
			() => inlineCode[index] ?? '',
		);
	}
	return sanitized;
}

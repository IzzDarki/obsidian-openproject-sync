export class Notice {
	constructor(_message: string) {}
}

export class TFile {
	constructor(public path: string) {}
}

export class TFolder {
	readonly children: unknown[] = [];

	constructor(public path: string) {}
}

export function htmlToMarkdown(html: string): string {
	return html
		.replace(/<\/p>\s*<p>/gi, '\n\n')
		.replace(/<\/?p>/gi, '')
		.replace(/<br\s*\/?>/gi, '\n')
		.replace(/<[^>]+>/g, '');
}

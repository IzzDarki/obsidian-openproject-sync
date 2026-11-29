import { htmlToMarkdown, TFolder, type App, type TFile } from 'obsidian';
import { normalizeFolderPath, type OpenProjectSyncSettings } from '../settings';
import { workPackageToFrontmatter } from '../mapping/mapper';
import {
	OpenProjectWorkPackage,
	SyncCounts,
	SyncFilterRule,
} from '../types';

export class NoteStore {
	constructor(private readonly app: App) {}

	async reconcile(
		filter: SyncFilterRule,
		workPackages: OpenProjectWorkPackage[],
		settings: OpenProjectSyncSettings,
	): Promise<SyncCounts> {
		const folder = normalizeFolderPath(filter.targetFolder);
		if (
			!folder ||
			folder.includes('\\') ||
			folder.includes('\0') ||
			folder.split('/').some((part) => !part || part === '.' || part === '..')
		) {
			throw new Error(`Filter "${filter.name}" has an invalid target folder.`);
		}
		await this.ensureFolder(folder);

		const currentFiles = this.app.vault
			.getMarkdownFiles()
			.filter((file) => file.path.startsWith(`${folder}/`));
		const filesById = new Map<number, TFile>();
		for (const file of currentFiles) {
			const frontmatter = this.app.metadataCache.getFileCache(file)?.frontmatter;
			const id = readWorkPackageId(frontmatter?.[settings.anchorProperty]);
			if (id === null) continue;
			if (filesById.has(id)) {
				throw new Error(
					`Multiple notes in "${folder}" have ${settings.anchorProperty} ${id}.`,
				);
			}
			filesById.set(id, file);
		}

		const seenIds = new Set<number>();
		for (const workPackage of workPackages) {
			if (seenIds.has(workPackage.id)) {
				throw new Error(
					`OpenProject returned work package ${workPackage.id} more than once for filter "${filter.name}".`,
				);
			}
			seenIds.add(workPackage.id);
		}

		const counts: SyncCounts = { created: 0, updated: 0, renamed: 0, pruned: 0 };
		const orderedPackages = [...workPackages].sort((a, b) => a.id - b.id);
		for (const workPackage of orderedPackages) {
			const file = filesById.get(workPackage.id);
			const frontmatter =
				file
					? this.app.metadataCache.getFileCache(file)?.frontmatter ?? {}
					: {};
			const mapped = workPackageToFrontmatter(
				workPackage,
				settings.mappings,
				settings.anchorProperty,
				settings.baseUrl,
				settings.cachedMetadata,
				frontmatter,
			);
			mapped[settings.anchorProperty] = workPackage.id;
			const body = descriptionToMarkdown(workPackage);
			const targetPath = await this.getTargetPath(
				folder,
				renderFilename(settings.filenameTemplate, workPackage),
				workPackage.id,
				file,
			);

			let note = file;
			if (!note) {
				note = await this.app.vault.create(targetPath, body);
				counts.created++;
			} else if (note.path !== targetPath) {
				await this.app.vault.rename(note, targetPath);
				counts.renamed++;
			}

			const bodyChanged = file
				? await this.replaceBodyIfChanged(note, body)
				: false;
			const frontmatterChanged = await this.updateFrontmatter(
				note,
				frontmatter,
				mapped,
				settings,
			);
			if (file && (bodyChanged || frontmatterChanged)) {
				counts.updated++;
			}
		}

		for (const [id, file] of filesById) {
			if (!seenIds.has(id)) {
				await this.app.fileManager.trashFile(file);
				counts.pruned++;
			}
		}
		return counts;
	}

	private async ensureFolder(path: string): Promise<void> {
		let current = '';
		for (const part of path.split('/')) {
			current = current ? `${current}/${part}` : part;
			const existing = this.app.vault.getAbstractFileByPath(current);
			if (existing) {
				if (!(existing instanceof TFolder)) {
					throw new Error(`Cannot create sync folder "${current}": a file already exists there.`);
				}
				continue;
			}
			await this.app.vault.createFolder(current);
		}
	}

	private async getTargetPath(
		folder: string,
		filename: string,
		id: number,
		currentFile?: TFile,
	): Promise<string> {
		const base = sanitizeFilename(filename) || `Work package ${id}`;
		const preferred = `${folder}/${base}.md`;
		const existing = this.app.vault.getAbstractFileByPath(preferred);
		if (!existing || (currentFile && existing === currentFile)) return preferred;

		const withId = `${folder}/${base} (${id}).md`;
		const idCollision = this.app.vault.getAbstractFileByPath(withId);
		if (!idCollision || (currentFile && idCollision === currentFile)) return withId;

		for (let suffix = 2; ; suffix++) {
			const candidate = `${folder}/${base} (${id}) ${suffix}.md`;
			if (!this.app.vault.getAbstractFileByPath(candidate)) return candidate;
		}
	}

	private async replaceBodyIfChanged(file: TFile, expectedBody: string): Promise<boolean> {
		const content = await this.app.vault.cachedRead(file);
		const offset = getBodyOffset(content);
		if (content.slice(offset) === expectedBody) return false;
		await this.app.vault.process(file, (content) => {
			const offset = getBodyOffset(content);
			return `${content.slice(0, offset)}${expectedBody}`;
		});
		return true;
	}

	private async updateFrontmatter(
		file: TFile,
		existing: Record<string, unknown>,
		mapped: Record<string, unknown>,
		settings: OpenProjectSyncSettings,
	): Promise<boolean> {
		const transitionKeysToPreserve = new Set(
			settings.mappings
				.filter(
					(rule) =>
						rule.transform === 'transition_datetime' &&
						existing[rule.frontmatterKey] !== undefined &&
						existing[rule.frontmatterKey] !== null &&
						existing[rule.frontmatterKey] !== '',
				)
				.map((rule) => rule.frontmatterKey),
		);
		const managedKeys = new Set(
			settings.mappings
				.map((rule) => rule.frontmatterKey.trim())
				.filter((key) => key.length > 0),
		);
		managedKeys.add(settings.anchorProperty);
		const hasChanges =
			[...managedKeys].some(
				(key) =>
					key !== settings.anchorProperty &&
					!(key in mapped) &&
					!transitionKeysToPreserve.has(key) &&
					key in existing,
			) ||
			Object.entries(mapped).some(
				([key, value]) => !valuesEqual(existing[key], value),
			);
		if (!hasChanges) return false;

		let changed = false;

		await this.app.fileManager.processFrontMatter(file, (frontmatter) => {
			const current = frontmatter as Record<string, unknown>;
			for (const key of managedKeys) {
				if (
					key !== settings.anchorProperty &&
					!(key in mapped) &&
					!transitionKeysToPreserve.has(key) &&
					key in current
				) {
					delete current[key];
					changed = true;
				}
			}
			for (const [key, value] of Object.entries(mapped)) {
				if (!valuesEqual(current[key], value)) {
					current[key] = value;
					changed = true;
				}
			}
		});
		return changed;
	}
}

function descriptionToMarkdown(workPackage: OpenProjectWorkPackage): string {
	const description = workPackage.description;
	let markdown = '';
	if (description?.raw !== null && description?.raw !== undefined) {
		markdown = description.raw;
	} else if (description?.html) {
		markdown = htmlToMarkdown(description.html);
	}
	const normalized = markdown.replace(/\r\n/g, '\n').replace(/\n+$/, '');
	return normalized ? `${normalized}\n` : '';
}

function renderFilename(template: string, workPackage: OpenProjectWorkPackage): string {
	return template
		.replaceAll('{{id}}', String(workPackage.id))
		.replaceAll('{{subject}}', workPackage.subject);
}

function sanitizeFilename(filename: string): string {
	const withoutControlCharacters = [...filename]
		.map((character) =>
			character.charCodeAt(0) < 32 ? '-' : character,
		)
		.join('');
	return withoutControlCharacters
		.replace(/[\\/:*?"<>|]/g, '-')
		.replace(/\s+/g, ' ')
		.replace(/[. ]+$/g, '')
		.trim();
}

function readWorkPackageId(value: unknown): number | null {
	const id =
		typeof value === 'number'
			? value
			: typeof value === 'string' && /^\d+$/.test(value)
				? Number(value)
				: NaN;
	return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function valuesEqual(left: unknown, right: unknown): boolean {
	if (Object.is(left, right)) return true;
	try {
		return JSON.stringify(left) === JSON.stringify(right);
	} catch {
		return false;
	}
}

function getBodyOffset(content: string): number {
	const firstLineEnd = content.indexOf('\n');
	const firstLine = (firstLineEnd === -1 ? content : content.slice(0, firstLineEnd))
		.replace(/^\uFEFF/, '')
		.replace(/\r$/, '');
	if (firstLine !== '---' || firstLineEnd === -1) return 0;

	let offset = firstLineEnd + 1;
	while (offset <= content.length) {
		const lineEnd = content.indexOf('\n', offset);
		const line = (lineEnd === -1 ? content.slice(offset) : content.slice(offset, lineEnd))
			.replace(/\r$/, '');
		if (line === '---' || line === '...') {
			return lineEnd === -1 ? content.length : lineEnd + 1;
		}
		if (lineEnd === -1) return 0;
		offset = lineEnd + 1;
	}
	return 0;
}

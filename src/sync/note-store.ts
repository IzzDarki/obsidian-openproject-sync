import { htmlToMarkdown, TFolder, type App, type TFile } from 'obsidian';
import { normalizeFolderPath, type OpenProjectSyncSettings } from '../settings';
import { workPackageToFrontmatter } from '../mapping/mapper';
import {
	OpenProjectWorkPackage,
	SyncCounts,
	SyncFilterGroup,
	TaggingItem,
	OpenProjectMetadataCache,
} from '../types';
import { buildTaggingBody } from './tagging-output';
import {
	sanitizeDescription,
	sanitizeFilenameSegment,
} from '../util/sanitization';

/**
 * Stores the Obsidian side of pull syncs.
 *
 * Work packages are matched to notes by the configured anchor property, never
 * by filename. This lets a note be renamed without losing its OpenProject link.
 */
export class NoteStore {
	constructor(private readonly app: App) {}

	/**
	 * Reconciles one filter-group folder against its complete OpenProject result set.
	 *
	 * Existing anchored notes are updated, missing notes are created, and names
	 * follow the configured template. Only configured mapping keys are managed;
	 * other frontmatter properties are left alone. Notes absent from the result
	 * set are moved to Obsidian Trash after all returned work packages are
	 * successfully applied, so a failed update cannot trigger a partial prune.
	 * Existing files that block a target filename are preserved even if their
	 * anchor is not in this result set.
	 *
	 * @param filterGroup Group whose folder owns these notes.
	 * @param workPackages Complete, paginated result for this filter.
	 * @param settings Current mappings, anchor, and filename template.
	 * @param metadata Status data used by status-aware mapping rules.
	 * @returns Counts of created, updated, renamed, and trashed notes.
	 * @throws If the folder is unsafe, IDs are ambiguous, or a vault operation fails.
	 */
	async reconcile(
		filterGroup: SyncFilterGroup,
		workPackages: OpenProjectWorkPackage[],
		settings: OpenProjectSyncSettings,
		taggingItemsByWorkPackageId: ReadonlyMap<number, TaggingItem[]> = new Map(),
		metadata: Pick<OpenProjectMetadataCache, 'statuses'> = { statuses: [] },
	): Promise<SyncCounts> {
		const folder = normalizeFolderPath(filterGroup.targetFolder);
		if (
			!folder ||
			folder.includes('\\') ||
			folder.includes('\0') ||
			folder.split('/').some((part) => !part || part === '.' || part === '..')
		) {
			throw new Error(`Filter group "${filterGroup.name}" has an invalid target folder.`);
		}
		await this.ensureFolder(folder);

		// Restrict both indexing and pruning to this filter's folder subtree.
		const currentFiles = this.app.vault
			.getMarkdownFiles()
			.filter((file) => file.path.startsWith(`${folder}/`));
		const filesByPath = new Map(currentFiles.map((file) => [file.path, file]));
		const filesById = new Map<number, TFile>();
		const protectedFiles = new Set<TFile>();
		for (const file of currentFiles) {
			const frontmatter = this.app.metadataCache.getFileCache(file)?.frontmatter;
			const id = readWorkPackageId(frontmatter?.[settings.anchorProperty]);
			if (id === null) continue;
			if (filesById.has(id)) {
				// Choosing one duplicate would risk updating or deleting the wrong note.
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
					`The OR result for filter group "${filterGroup.name}" contains work package ${workPackage.id} more than once.`,
				);
			}
			seenIds.add(workPackage.id);
		}

		// Stable ordering makes filename collision choices repeatable across syncs.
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
				metadata,
				frontmatter,
			);
			// A user mapping must not be able to replace the identity anchor.
			mapped[settings.anchorProperty] = workPackage.id;
			const body = descriptionToMarkdown(workPackage);
			const taggingItems = taggingItemsByWorkPackageId.get(workPackage.id) ?? [];
			const target = await this.getTargetPath(
				folder,
				renderFilename(settings.filenameTemplate, workPackage),
				workPackage.id,
				file,
			);
			for (const collisionPath of target.collisionPaths) {
				const collisionFile = filesByPath.get(collisionPath);
				// A stale anchor must not make a filename collision destructive.
				if (collisionFile) protectedFiles.add(collisionFile);
			}

			let note = file;
			if (!note) {
				const taggedBody = buildTaggingBody(body, taggingItems);
				note = await this.app.vault.create(target.path, taggedBody);
				counts.created++;
			} else if (note.path !== target.path) {
				await this.app.vault.rename(note, target.path);
				counts.renamed++;
			}

			const bodyChanged = file
				? await this.replaceBodyIfChanged(note, body, taggingItems)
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

		// Prune last: any failed create, rename, or update exits before deletion.
		for (const [id, file] of filesById) {
			if (!seenIds.has(id) && !protectedFiles.has(file)) {
				await this.app.fileManager.trashFile(file);
				counts.pruned++;
			}
		}
		return counts;
	}

	/** Creates each missing folder segment and refuses to replace a file with a folder. */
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

	/**
	 * Builds the preferred path and adds the work-package ID when another vault
	 * entry already uses that name. The current note may keep its own path.
	 */
	private async getTargetPath(
		folder: string,
		filename: string,
		id: number,
		currentFile?: TFile,
	): Promise<{ path: string; collisionPaths: string[] }> {
		const base = sanitizeFilename(filename) || `Work package ${id}`;
		const preferred = `${folder}/${base}.md`;
		assertInsideSyncFolder(folder, preferred);
		const existing = this.app.vault.getAbstractFileByPath(preferred);
		// Keep an existing note in place when possible; never overwrite another file.
		if (!existing || (currentFile && existing === currentFile)) {
			return { path: preferred, collisionPaths: [] };
		}

		const collisionPaths = [existing.path];
		const withId = `${folder}/${base} (${id}).md`;
		assertInsideSyncFolder(folder, withId);
		const idCollision = this.app.vault.getAbstractFileByPath(withId);
		if (!idCollision || (currentFile && idCollision === currentFile)) {
			return { path: withId, collisionPaths };
		}
		collisionPaths.push(idCollision.path);

		for (let suffix = 2; ; suffix++) {
			const candidate = `${folder}/${base} (${id}) ${suffix}.md`;
			assertInsideSyncFolder(folder, candidate);
			const candidateFile = this.app.vault.getAbstractFileByPath(candidate);
			if (!candidateFile || (currentFile && candidateFile === currentFile)) {
				return { path: candidate, collisionPaths };
			}
		}
	}

	/**
	 * Replaces only the Markdown body, leaving the current YAML block untouched.
	 * Returns false without writing when the description is already up to date.
	 */
	private async replaceBodyIfChanged(
		file: TFile,
		expectedDescription: string,
		items: TaggingItem[],
	): Promise<boolean> {
		const content = await this.app.vault.cachedRead(file);
		const offset = getBodyOffset(content);
		const lineEnding = content.includes('\r\n') ? '\r\n' : '\n';
		const taggedBody = buildTaggingBody(
			expectedDescription,
			items,
			lineEnding,
		);
		if (content.slice(offset) === taggedBody) return false;
		await this.app.vault.process(file, (content) => {
			const offset = getBodyOffset(content);
			return `${content.slice(0, offset)}${taggedBody}`;
		});
		return true;
	}

	/**
	 * Applies mapped keys through Obsidian's frontmatter processor.
	 * Unmapped configured keys are removed, while unrelated and historical
	 * transition properties remain intact.
	 */
	private async updateFrontmatter(
		file: TFile,
		existing: Record<string, unknown>,
		mapped: Record<string, unknown>,
		settings: OpenProjectSyncSettings,
	): Promise<boolean> {
		// Transition timestamps are historical markers; reopening a task must not erase them.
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

		// Let Obsidian serialize frontmatter atomically while preserving unrelated keys.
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

/**
 * Prefers OpenProject's Markdown source. Converts HTML only when no raw source
 * exists, normalizes line endings, and gives non-empty descriptions one final newline.
 */
function descriptionToMarkdown(workPackage: OpenProjectWorkPackage): string {
	const description = workPackage.description;
	let markdown = '';
	if (description?.raw !== null && description?.raw !== undefined) {
		markdown = description.raw;
	} else if (description?.html) {
		markdown = htmlToMarkdown(description.html);
	}
	const normalized = markdown.replace(/\r\n/g, '\n').replace(/\n+$/, '');
	const sanitized = sanitizeDescription(normalized);
	return sanitized ? `${sanitized}\n` : '';
}

/** Expands the supported filename placeholders for one work package. */
function renderFilename(template: string, workPackage: OpenProjectWorkPackage): string {
	const subject = sanitizeFilenameSegment(workPackage.subject);
	if (!subject) return String(workPackage.id);
	return template
		.replaceAll('{{id}}', String(workPackage.id))
		.replaceAll('{{subject}}', subject);
}

/** Replaces path-invalid characters without interpreting subject text as a path. */
function sanitizeFilename(filename: string): string {
	return sanitizeFilenameSegment(filename
		.replace(/\s+/g, ' ')
	);
}

/** Normalizes a vault-relative path and rejects any path outside the sync folder. */
function assertInsideSyncFolder(folder: string, path: string): void {
	if (
		path.includes('\\') ||
		path.includes('\0') ||
		[...path].some((character) => {
			const code = character.charCodeAt(0);
			return (code > 0 && code < 32) || code === 127;
		})
	) {
		throw new Error(`Refusing unsafe sync path "${path}".`);
	}

	const normalizedParts = path
		.split('/')
		.filter((part) => part !== '' && part !== '.');
	if (normalizedParts.some((part) => part === '..')) {
		throw new Error(`Refusing unsafe sync path "${path}".`);
	}
	const normalized = normalizedParts.join('/');
	if (
		normalized !== path ||
		normalized !== `${folder}/${normalizedParts.slice(folder.split('/').length).join('/')}`
	) {
		throw new Error(`Refusing sync path outside "${folder}".`);
	}
	if (!normalized.startsWith(`${folder}/`)) {
		throw new Error(`Refusing sync path outside "${folder}".`);
	}
}

/** Accepts only positive safe integer IDs from cached frontmatter. */
function readWorkPackageId(value: unknown): number | null {
	const id =
		typeof value === 'number'
			? value
			: typeof value === 'string' && /^\d+$/.test(value)
				? Number(value)
				: NaN;
	return Number.isSafeInteger(id) && id > 0 ? id : null;
}

/** Compares mapped values structurally so equivalent arrays/objects do not rewrite notes. */
function valuesEqual(left: unknown, right: unknown): boolean {
	if (Object.is(left, right)) return true;
	try {
		return JSON.stringify(left) === JSON.stringify(right);
	} catch {
		return false;
	}
}

/**
 * Finds the string offset where Markdown body content begins.
 * If the file has no valid YAML frontmatter block, its entire content is the body.
 */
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

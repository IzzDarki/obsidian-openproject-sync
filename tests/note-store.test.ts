import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { App } from 'obsidian';
import { DEFAULT_SETTINGS } from '../src/settings';
import { NoteStore } from '../src/sync/note-store';
import { OpenProjectWorkPackage, SyncFilterGroup } from '../src/types';
import { TFile, TFolder } from './obsidian-stub';

interface FakeFile extends TFile {
	content: string;
}

function createFakeApp(): {
	app: App;
	files: Map<string, FakeFile>;
	folders: Map<string, TFolder>;
	frontmatter: Map<TFile, Record<string, unknown>>;
	trashed: string[];
	getFrontmatterWriteCount: () => number;
} {
	const files = new Map<string, FakeFile>();
	const folders = new Map<string, TFolder>();
	const frontmatter = new Map<TFile, Record<string, unknown>>();
	const trashed: string[] = [];
	let frontmatterWriteCount = 0;
	const app = {
		vault: {
			getMarkdownFiles: () => [...files.values()],
			getAbstractFileByPath: (path: string) =>
				files.get(path) ?? folders.get(path) ?? null,
			createFolder: async (path: string) => {
				const folder = new TFolder(path);
				folders.set(path, folder);
				return folder;
			},
			create: async (path: string, content: string) => {
				const file = Object.assign(new TFile(path), { content });
				files.set(path, file);
				frontmatter.set(file, {});
				return file;
			},
			rename: async (file: FakeFile, newPath: string) => {
				files.delete(file.path);
				file.path = newPath;
				files.set(newPath, file);
			},
			cachedRead: async (file: FakeFile) => file.content,
			process: async (file: FakeFile, transform: (content: string) => string) => {
				file.content = transform(file.content);
				return file.content;
			},
		},
		metadataCache: {
			getFileCache: (file: TFile) => {
				const properties = frontmatter.get(file);
				return properties ? { frontmatter: properties } : null;
			},
		},
		fileManager: {
			processFrontMatter: async (
				file: TFile,
				transform: (properties: Record<string, unknown>) => void,
			) => {
				frontmatterWriteCount++;
				const properties = frontmatter.get(file) ?? {};
				transform(properties);
				frontmatter.set(file, properties);
			},
			trashFile: async (file: FakeFile) => {
				files.delete(file.path);
				frontmatter.delete(file);
				trashed.push(file.path);
			},
		},
	};
	return {
		app: app as unknown as App,
		files,
		folders,
		frontmatter,
		trashed,
		getFrontmatterWriteCount: () => frontmatterWriteCount,
	};
}

function makeFilterGroup(folder = 'OpenProject/Assigned'): SyncFilterGroup {
	return {
		id: 'assigned',
		name: 'Assigned',
		enabled: true,
		targetFolder: folder,
		alternatives: [
			{
				id: 'assigned-alternative',
				name: 'Assigned',
				assigneeValues: ['me'],
				responsibleValues: [],
				statusScope: 'open',
				dateScopes: [],
				statusIds: [],
				projectIds: [],
				typeIds: [],
				categoryIds: [],
				customFiltersJson: '',
			},
		],
	};
}

function makeWorkPackage(
	id = 42,
	subject = 'Fix login',
	description: OpenProjectWorkPackage['description'] = {
		format: 'markdown',
		raw: 'Description **markdown**',
		html: '<p>HTML fallback</p>',
	},
): OpenProjectWorkPackage {
	return {
		id,
		lockVersion: 1,
		subject,
		description,
		_links: {
			self: { href: `/api/v3/work_packages/${id}` },
			status: { href: '/api/v3/statuses/1', title: 'In progress' },
		},
	};
}

function makeSettings(): typeof DEFAULT_SETTINGS {
	return {
		...DEFAULT_SETTINGS,
		baseUrl: 'https://openproject.example',
		mappings: [
			{
				id: 'title',
				opAttribute: 'subject',
				frontmatterKey: 'Title',
				direction: 'pull_only',
				transform: 'passthrough',
			},
			{
				id: 'status',
				opAttribute: 'status',
				frontmatterKey: 'Status',
				direction: 'pull_only',
				transform: 'passthrough',
			},
		],
	};
}

void describe('NoteStore', () => {
	void it('creates notes with the anchor, mapped properties, and raw Markdown body', async () => {
		const fake = createFakeApp();
		const store = new NoteStore(fake.app);
		const counts = await store.reconcile(
			makeFilterGroup(),
			[makeWorkPackage()],
			makeSettings(),
		);
		const file = fake.files.get('OpenProject/Assigned/42 - Fix login.md');

		assert.deepEqual(counts, { created: 1, updated: 0, renamed: 0, pruned: 0 });
		assert.ok(file);
		assert.equal(file.content, 'Description **markdown**\n');
		assert.deepEqual(fake.frontmatter.get(file), {
			openproject_id: 42,
			Title: 'Fix login',
			Status: 'In progress',
		});
	});

	void it('is idempotent and updates changed content while preserving unrelated properties', async () => {
		const fake = createFakeApp();
		const store = new NoteStore(fake.app);
		const settings = makeSettings();
		await store.reconcile(makeFilterGroup(), [makeWorkPackage()], settings);
		const file = fake.files.get('OpenProject/Assigned/42 - Fix login.md');
		assert.ok(file);
		fake.frontmatter.get(file)!.Custom = 'keep me';
		const writesBeforeRepeat = fake.getFrontmatterWriteCount();

		const unchanged = await store.reconcile(
			makeFilterGroup(),
			[makeWorkPackage()],
			settings,
		);
		assert.deepEqual(unchanged, { created: 0, updated: 0, renamed: 0, pruned: 0 });
		assert.equal(fake.getFrontmatterWriteCount(), writesBeforeRepeat);

		const changedPackage = makeWorkPackage(42, 'Fix login flow', {
				format: 'markdown',
				raw: 'Updated description',
				html: '<p>ignored</p>',
			});
		changedPackage._links.status = { href: null };
		const changed = await store.reconcile(
			makeFilterGroup(),
			[changedPackage],
			settings,
		);
		assert.deepEqual(changed, { created: 0, updated: 1, renamed: 1, pruned: 0 });
		const renamed = fake.files.get('OpenProject/Assigned/42 - Fix login flow.md');
		assert.ok(renamed);
		assert.equal(renamed.content, 'Updated description\n');
		assert.equal(fake.frontmatter.get(renamed)?.Custom, 'keep me');
		assert.equal(fake.frontmatter.get(renamed)?.Title, 'Fix login flow');
		assert.equal('Status' in fake.frontmatter.get(renamed)!, false);
	});

	void it('uses HTML conversion when raw Markdown is unavailable', async () => {
		const fake = createFakeApp();
		await new NoteStore(fake.app).reconcile(
			makeFilterGroup(),
			[
				makeWorkPackage(7, 'HTML', {
					format: 'html',
					raw: null,
					html: '<p>Converted body</p>',
				}),
			],
			makeSettings(),
		);
		assert.equal(fake.files.get('OpenProject/Assigned/7 - HTML.md')?.content, 'Converted body\n');
	});

	void it('rebuilds the plain groups line and removes it when no items match', async () => {
		const fake = createFakeApp();
		const store = new NoteStore(fake.app);
		const settings = makeSettings();
		const group = makeFilterGroup();
		const firstItems = new Map([
			[
				42,
				[
					{ type: 'tag' as const, value: 'team' },
					{ type: 'link' as const, value: 'Roadmap' },
				],
			],
		]);

		await store.reconcile(group, [makeWorkPackage()], settings, firstItems);
		const file = fake.files.get('OpenProject/Assigned/42 - Fix login.md')!;
		assert.ok(file);
		assert.equal(
			file.content,
			'\n#team [[Roadmap]]\n\nDescription **markdown**\n',
		);

		const replacement = new Map([
			[42, [{ type: 'tag' as const, value: 'project' }]],
		]);
		await store.reconcile(
			group,
			[makeWorkPackage(42, 'Fix login', { format: 'markdown', raw: 'Updated body', html: '' })],
			settings,
			replacement,
		);
		assert.equal(
			file.content,
			'\n#project\n\nUpdated body\n',
		);

		await store.reconcile(
			group,
			[makeWorkPackage(42, 'Fix login', { format: 'markdown', raw: 'Final body', html: '' })],
			settings,
		);
		assert.equal(file.content, 'Final body\n');
	});

	void it('sanitizes filenames and avoids overwriting unrelated notes', async () => {
		const fake = createFakeApp();
		await fake.app.vault.createFolder('OpenProject');
		await fake.app.vault.createFolder('OpenProject/Assigned');
		const unrelated = Object.assign(
			new TFile('OpenProject/Assigned/42 - Fix- login-.md'),
			{ content: 'user content' },
		);
		fake.files.set(unrelated.path, unrelated);
		fake.frontmatter.set(unrelated, {});

		await new NoteStore(fake.app).reconcile(
			makeFilterGroup(),
			[makeWorkPackage(42, 'Fix: login?')],
			makeSettings(),
		);

		assert.equal(unrelated.content, 'user content');
		assert.ok(fake.files.has('OpenProject/Assigned/42 - Fix- login- (42).md'));
	});

	void it('falls back to the work-package ID and sanitizes descriptions', async () => {
		const fake = createFakeApp();
		const dangerousDescription = [
			'```dataviewjs',
			'process.exit()',
			'```',
			'$=require("child_process")',
			'<script>alert(1)</script>',
			'[click](javascript:alert(1))',
		].join('\n');

		await new NoteStore(fake.app).reconcile(
			makeFilterGroup(),
			[makeWorkPackage(55, 'CON', {
				format: 'markdown',
				raw: dangerousDescription,
				html: '',
			})],
			makeSettings(),
		);

		const file = fake.files.get('OpenProject/Assigned/55.md');
		assert.ok(file);
		assert.doesNotMatch(file.content, /dataviewjs|<script|javascript:/);
		assert.match(file.content, /```text/);
		assert.match(file.content, /&lt;script&gt;/);
	});

	void it('prunes only anchored notes missing from the result set', async () => {
		const fake = createFakeApp();
		const store = new NoteStore(fake.app);
		await store.reconcile(makeFilterGroup(), [makeWorkPackage()], makeSettings());
		const userFile = Object.assign(
			new TFile('OpenProject/Assigned/meeting notes.md'),
			{ content: 'unrelated' },
		);
		fake.files.set(userFile.path, userFile);
		fake.frontmatter.set(userFile, { Title: 'Meeting notes' });

		const counts = await store.reconcile(makeFilterGroup(), [], makeSettings());

		assert.deepEqual(counts, { created: 0, updated: 0, renamed: 0, pruned: 1 });
		assert.equal(fake.trashed.length, 1);
		assert.ok(fake.files.has(userFile.path));
	});

	void it('does not prune a non-matching file without the OpenProject anchor', async () => {
		const fake = createFakeApp();
		const userFile = Object.assign(
			new TFile('OpenProject/Assigned/reference.md'),
			{ content: 'Keep this file' },
		);
		fake.files.set(userFile.path, userFile);
		fake.frontmatter.set(userFile, { Title: 'Reference' });

		const counts = await new NoteStore(fake.app).reconcile(
			makeFilterGroup(),
			[],
			makeSettings(),
		);

		assert.deepEqual(counts, { created: 0, updated: 0, renamed: 0, pruned: 0 });
		assert.equal(fake.trashed.length, 0);
		assert.equal(fake.files.get(userFile.path)?.content, 'Keep this file');
	});

	void it('uses a different name and leaves colliding files unchanged', async () => {
		const fake = createFakeApp();
		const unanchoredFile = Object.assign(
			new TFile('OpenProject/Assigned/42 - Fix login.md'),
			{ content: 'Unanchored user content' },
		);
		const differentlyAnchoredFile = Object.assign(
			new TFile('OpenProject/Assigned/43 - Existing title.md'),
			{ content: 'Content for another work package' },
		);
		fake.files.set(unanchoredFile.path, unanchoredFile);
		fake.files.set(differentlyAnchoredFile.path, differentlyAnchoredFile);
		fake.frontmatter.set(unanchoredFile, { Title: 'User note' });
		fake.frontmatter.set(differentlyAnchoredFile, {
			openproject_id: 900,
			Title: 'Another work package',
		});

		await new NoteStore(fake.app).reconcile(
			makeFilterGroup(),
			[makeWorkPackage(42, 'Fix login'), makeWorkPackage(43, 'Existing title')],
			makeSettings(),
		);

		assert.equal(unanchoredFile.content, 'Unanchored user content');
		assert.deepEqual(fake.frontmatter.get(unanchoredFile), { Title: 'User note' });
		assert.equal(
			differentlyAnchoredFile.content,
			'Content for another work package',
		);
		assert.deepEqual(fake.frontmatter.get(differentlyAnchoredFile), {
			openproject_id: 900,
			Title: 'Another work package',
		});
		assert.ok(fake.files.has('OpenProject/Assigned/42 - Fix login (42).md'));
		assert.ok(
			fake.files.has('OpenProject/Assigned/43 - Existing title (43).md'),
		);
		assert.deepEqual(fake.trashed, []);
	});

	void it('keeps its existing numbered collision suffix on subsequent syncs', async () => {
		const fake = createFakeApp();
		const settings = makeSettings();
		settings.filenameTemplate = '{{subject}}';
		for (const path of [
			'OpenProject/Assigned/Collision.md',
			'OpenProject/Assigned/Collision (42).md',
		]) {
			const file = Object.assign(new TFile(path), { content: 'User content' });
			fake.files.set(path, file);
			fake.frontmatter.set(file, {});
		}

		const store = new NoteStore(fake.app);
		const group = makeFilterGroup();
		await store.reconcile(group, [makeWorkPackage(42, 'Collision')], settings);
		const expectedPath = 'OpenProject/Assigned/Collision (42) 2.md';
		assert.ok(fake.files.has(expectedPath));

		const counts = await store.reconcile(
			group,
			[makeWorkPackage(42, 'Collision')],
			settings,
		);

		assert.deepEqual(counts, { created: 0, updated: 0, renamed: 0, pruned: 0 });
		assert.ok(fake.files.has(expectedPath));
		assert.ok(!fake.files.has('OpenProject/Assigned/Collision (42) 3.md'));
	});
});

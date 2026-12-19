import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
	createDefaultFilterGroup,
	createDefaultFilterRule,
	DEFAULT_MAPPINGS,
	EMPTY_METADATA_CACHE,
	getCategoriesForProjects,
	getTypesForProjects,
	normalizeSettings,
	normalizeFolderPath,
	validateFilterFolders,
	NOTETASKS_MAPPINGS,
} from '../src/settings';
import { TaggingRule } from '../src/types';

void describe('normalizeFolderPath', () => {
	void it('trims whitespace and leading/trailing slashes', () => {
		assert.equal(normalizeFolderPath(' /OpenProject/Assigned/ '), 'OpenProject/Assigned');
		assert.equal(normalizeFolderPath('///Tasks///'), 'Tasks');
		assert.equal(normalizeFolderPath('OpenProject//Assigned'), 'OpenProject/Assigned');
	});
});

void describe('normalizeSettings', () => {
	void it('fills missing milestone settings and clamps invalid sync intervals', () => {
		const settings = normalizeSettings({
			baseUrl: 'https://openproject.example',
			autoSyncIntervalMinutes: -3,
		});

		assert.equal(settings.baseUrl, 'https://openproject.example');
		assert.equal(settings.anchorProperty, 'openproject_id');
		assert.equal(settings.filenameTemplate, '{{id}} - {{subject}}');
		assert.equal(settings.autoSyncIntervalMinutes, 1);
		assert.equal(settings.periodicSyncEnabled, false);
		assert.equal(settings.syncOnStartup, false);
		assert.equal(settings.logApiRequests, false);
		assert.equal(settings.allowInsecureHttp, false);
		assert.deepEqual(
			settings.filterGroups[0]?.alternatives[0]?.assigneeValues,
			['me'],
		);
		assert.deepEqual(
			settings.filterGroups[0]?.alternatives[0]?.responsibleValues,
			[],
		);
		assert.ok(Array.isArray(settings.filterGroups));
		assert.ok(Array.isArray(settings.mappings));
	});

	void it('drops metadata left behind by older persisted settings', () => {
		const settings = normalizeSettings({
			cachedMetadata: {
				...EMPTY_METADATA_CACHE,
				currentUserName: 'Previously cached user',
			},
		} as Partial<ReturnType<typeof normalizeSettings>>);

		assert.equal(
			Object.prototype.hasOwnProperty.call(settings, 'cachedMetadata'),
			false,
		);
	});

	void it('defaults missing selections without migrating the old assigned-to-me flag', () => {
		const group = createDefaultFilterGroup(1);
		const alternative = group.alternatives[0];
		assert.ok(alternative);
		Reflect.deleteProperty(alternative, 'dateScopes');
		Reflect.deleteProperty(alternative, 'assigneeValues');
		Reflect.deleteProperty(alternative, 'responsibleValues');
		Reflect.set(alternative, 'assignedToMe', true);

		const settings = normalizeSettings({ filterGroups: [group] });

		assert.deepEqual(settings.filterGroups[0]?.alternatives[0]?.dateScopes, []);
		assert.deepEqual(
			settings.filterGroups[0]?.alternatives[0]?.assigneeValues,
			[],
		);
		assert.deepEqual(
			settings.filterGroups[0]?.alternatives[0]?.responsibleValues,
			[],
		);
	});

	void it('defaults tagging rules and normalizes their ordered output and OR filters', () => {
		const defaults = normalizeSettings(null);
		assert.deepEqual(defaults.taggingRules, []);

		const settings = normalizeSettings({
			taggingRules: [
				{
					id: 'global',
					items: [
						{ type: 'tag', value: 'team' },
						{ type: 'link', value: 'Roadmap' },
						{ type: 'invalid', value: 'ignored' },
					] as unknown as TaggingRule['items'],
					alternatives: [
						{
							...createDefaultFilterRule(1),
							dateScopes: undefined as never,
							projectIds: undefined as never,
						},
					],
				},
			],
		});

		assert.deepEqual(
			settings.taggingRules[0]?.items,
			[
				{ type: 'tag', value: 'team' },
				{ type: 'link', value: 'Roadmap' },
			],
		);
		assert.deepEqual(settings.taggingRules[0]?.alternatives[0]?.dateScopes, []);
		assert.deepEqual(settings.taggingRules[0]?.alternatives[0]?.projectIds, []);
	});
});

void describe('validateFilterFolders', () => {
	void it('accepts distinct non-overlapping folders', () => {
		const f1 = createDefaultFilterGroup(1);
		f1.id = 'f1';
		f1.targetFolder = 'OpenProject/Assigned';

		const f2 = createDefaultFilterGroup(2);
		f2.id = 'f2';
		f2.targetFolder = 'OpenProject/Bugs';

		assert.deepEqual(validateFilterFolders([f1, f2]), []);
	});

	void it('flags empty target folders on enabled filters', () => {
		const f1 = createDefaultFilterGroup(1);
		f1.id = 'f1';
		f1.targetFolder = '   ';

		const issues = validateFilterFolders([f1]);
		assert.equal(issues.length, 1);
		assert.equal(issues[0]?.filterGroupId, 'f1');
	});

	void it('flags duplicate and nested folders among enabled groups', () => {
		const f1 = createDefaultFilterGroup(1);
		f1.id = 'f1';
		f1.targetFolder = 'OpenProject';

		const f2 = createDefaultFilterGroup(2);
		f2.id = 'f2';
		f2.targetFolder = 'OpenProject/Bugs';

		const issues = validateFilterFolders([f1, f2]);
		assert.equal(issues.length, 1);
		assert.equal(issues[0]?.filterGroupId, 'f2');
	});

	void it('allows multiple OR alternatives within one group folder', () => {
		const group = createDefaultFilterGroup(1);
		group.alternatives.push(createDefaultFilterRule(2));

		assert.deepEqual(validateFilterFolders([group]), []);
	});

	void it('ignores disabled filters during folder validation', () => {
		const f1 = createDefaultFilterGroup(1);
		f1.id = 'f1';
		f1.targetFolder = 'OpenProject/Assigned';

		const f2 = createDefaultFilterGroup(2);
		f2.id = 'f2';
		f2.enabled = false;
		f2.targetFolder = 'OpenProject/Assigned';

		assert.deepEqual(validateFilterFolders([f1, f2]), []);
	});
});

void describe('project-scoped options', () => {
	const cache = {
		...EMPTY_METADATA_CACHE,
		types: [
			{ id: 1, name: 'Task' },
			{ id: 2, name: 'Bug' },
			{ id: 3, name: 'Epic' },
		],
		categories: [
			{ id: 10, name: 'Backend', projectId: 100, projectName: 'Alpha' },
			{ id: 11, name: 'Frontend', projectId: 200, projectName: 'Beta' },
		],
		projectTypeIds: {
			100: [1, 2],
			200: [3],
		},
	};

	void it('returns all types and categories when no projects are selected', () => {
		assert.equal(getTypesForProjects(cache, []).length, 3);
		assert.equal(getCategoriesForProjects(cache, []).length, 2);
	});

	void it('filters types and categories to the selected project(s)', () => {
		assert.deepEqual(
			getTypesForProjects(cache, [100]).map((t) => t.id),
			[1, 2],
		);
		assert.deepEqual(
			getCategoriesForProjects(cache, [200]).map((c) => c.id),
			[11],
		);
	});

	void it('has solid out-of-the-box default mappings', () => {
		assert.ok(DEFAULT_MAPPINGS.length > 0);
		const keys = DEFAULT_MAPPINGS.map((m) => m.opAttribute);
		assert.ok(keys.includes('subject'));
		assert.ok(keys.includes('status'));
		assert.ok(keys.includes('startDate'));
		assert.ok(keys.includes('dueDate'));
		assert.ok(keys.includes('project'));
		assert.ok(keys.includes('assignee'));
		assert.ok(keys.includes('responsible'));
		assert.ok(keys.includes('url'));
	});

	void it('provides general and NoteTasks-compatible mapping presets', () => {
		const defaults = new Map(
			DEFAULT_MAPPINGS.map((mapping) => [mapping.id, mapping.frontmatterKey]),
		);
		const noteTasks = new Map(
			NOTETASKS_MAPPINGS.map((mapping) => [mapping.id, mapping.frontmatterKey]),
		);

		assert.equal(defaults.get('rule-startDate'), 'Start');
		assert.equal(defaults.get('rule-dueDate'), 'Due');
		assert.equal(defaults.get('rule-done'), 'Closed');
		assert.equal(defaults.get('rule-cancelled'), 'Rejected');
		assert.equal(noteTasks.get('rule-startDate'), 'Planned');
		assert.equal(noteTasks.get('rule-dueDate'), 'Due');
		assert.equal(noteTasks.get('rule-done'), 'Done');
		assert.equal(noteTasks.get('rule-cancelled'), 'Cancelled');

		const defaultMappingsById = new Map(
			DEFAULT_MAPPINGS.map((mapping) => [mapping.id, mapping]),
		);
		const noteTasksMappingsById = new Map(
			NOTETASKS_MAPPINGS.map((mapping) => [mapping.id, mapping]),
		);
		assert.equal(defaultMappingsById.get('rule-startDate')?.transform, 'date');
		assert.equal(defaultMappingsById.get('rule-dueDate')?.transform, 'date');
		assert.equal(noteTasksMappingsById.get('rule-startDate')?.transform, 'date');
		assert.equal(noteTasksMappingsById.get('rule-dueDate')?.transform, 'datetime');
	});
});

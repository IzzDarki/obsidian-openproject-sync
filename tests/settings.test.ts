import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
	createDefaultFilter,
	normalizeFolderPath,
	validateFilterFolders,
} from '../src/settings';

void describe('normalizeFolderPath', () => {
	void it('trims whitespace and leading/trailing slashes', () => {
		assert.equal(normalizeFolderPath(' /OpenProject/Assigned/ '), 'OpenProject/Assigned');
		assert.equal(normalizeFolderPath('///Tasks///'), 'Tasks');
	});
});

void describe('validateFilterFolders', () => {
	void it('accepts distinct non-overlapping folders', () => {
		const f1 = createDefaultFilter(1);
		f1.id = 'f1';
		f1.targetFolder = 'OpenProject/Assigned';

		const f2 = createDefaultFilter(2);
		f2.id = 'f2';
		f2.targetFolder = 'OpenProject/Bugs';

		assert.deepEqual(validateFilterFolders([f1, f2]), []);
	});

	void it('flags empty target folders on enabled filters', () => {
		const f1 = createDefaultFilter(1);
		f1.id = 'f1';
		f1.targetFolder = '   ';

		const issues = validateFilterFolders([f1]);
		assert.equal(issues.length, 1);
		assert.equal(issues[0]?.filterId, 'f1');
	});

	void it('flags duplicate and nested folders among enabled filters', () => {
		const f1 = createDefaultFilter(1);
		f1.id = 'f1';
		f1.targetFolder = 'OpenProject';

		const f2 = createDefaultFilter(2);
		f2.id = 'f2';
		f2.targetFolder = 'OpenProject/Bugs';

		const issues = validateFilterFolders([f1, f2]);
		assert.equal(issues.length, 1);
		assert.equal(issues[0]?.filterId, 'f2');
	});

	void it('ignores disabled filters during folder validation', () => {
		const f1 = createDefaultFilter(1);
		f1.id = 'f1';
		f1.targetFolder = 'OpenProject/Assigned';

		const f2 = createDefaultFilter(2);
		f2.id = 'f2';
		f2.enabled = false;
		f2.targetFolder = 'OpenProject/Assigned';

		assert.deepEqual(validateFilterFolders([f1, f2]), []);
	});
});

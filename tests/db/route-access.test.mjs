import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';

const source = await readFile(new URL('../../js/db/01-core.js',import.meta.url),'utf8');
const declaration = source.match(/^const DB_ADMIN_ONLY_PAGES = new Set\((\[[^\n]*\])\);$/m);

test('role-specific user guide is not blocked by the admin-only route guard', () => {
  assert.ok(declaration,'Admin-only page list should remain explicit in the core router');
  const adminOnlyPages = new Set([...declaration[1].matchAll(/'([^']+)'/g)].map(([,page]) => page));
  assert.equal(adminOnlyPages.has('adminAiGovernance'),true);
  assert.equal(adminOnlyPages.has('userGuide'),false);
});

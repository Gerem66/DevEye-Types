import assert from 'node:assert/strict';
import { test } from 'node:test';

import { clientCellsProblem, type FeatureClientCell } from './clientTier';

const accountExport = {
    tables: {
        ft_demo_entries: { file: 'entries.json', where: 'workspace_id = ?', key: ['id'] as const }
    }
};
const cell: FeatureClientCell = {
    table: 'ft_demo_entries',
    column: 'content',
    label: 'entry',
    key: ['id']
};
const problem = (cells: FeatureClientCell[]): string | null =>
    clientCellsProblem({ accountExport, clientTier: { cells } });

test('clientCellsProblem accepts a column of a table the module owns', () => {
    assert.equal(problem([cell]), null);
    assert.equal(
        problem([{ ...cell, from: 'session', workspace: 'home_id', where: 'is_private = 1' }]),
        null
    );
    assert.equal(clientCellsProblem({}), null);
});

test('clientCellsProblem refuses what would end up as broken or foreign SQL', () => {
    assert.match(problem([{ ...cell, table: 'users' }]) ?? '', /not in accountExport/);
    assert.match(problem([{ ...cell, column: 'content; DROP' }]) ?? '', /not an identifier/);
    assert.match(problem([{ ...cell, key: ['id', 'a b'] }]) ?? '', /not an identifier/);
    assert.match(problem([{ ...cell, workspace: 'w-id' }]) ?? '', /not an identifier/);
    assert.match(problem([{ ...cell, where: 'kind = ?' }]) ?? '', /where/);
    assert.match(problem([{ ...cell, where: 'kind = 1; DELETE' }]) ?? '', /where/);
    assert.match(problem([cell, { ...cell, label: 'other' }]) ?? '', /declared twice/);
});

test('clientCellsProblem refuses a label that could not be part of a cell context', () => {
    for (const label of ['', 'Entry', 'entry/x', 'two words']) {
        assert.match(problem([{ ...cell, label }]) ?? '', /label/, label);
    }
});

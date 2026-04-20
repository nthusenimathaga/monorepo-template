import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateTriggerFilter } from './trigger-filter.js';
import type { TriggerFilter } from '@neon-monorepo/workflow-contracts';

describe('evaluateTriggerFilter', () => {
    const values = {
        status: 'active',
        priority: 3,
        tags: ['urgent', 'vip'],
        owner: 'alice',
        deletedAt: null,
        title: 'Customer complaint: refund',
    };

    it('returns true when filter is null or rules empty', () => {
        assert.equal(evaluateTriggerFilter(null, values), true);
        assert.equal(evaluateTriggerFilter(undefined, values), true);
        assert.equal(
            evaluateTriggerFilter({ match: 'all', rules: [] } as unknown as TriggerFilter, values),
            true,
        );
    });

    it('eq / ne', () => {
        assert.equal(
            evaluateTriggerFilter(
                { match: 'all', rules: [{ field: 'status', op: 'eq', value: 'active' }] },
                values,
            ),
            true,
        );
        assert.equal(
            evaluateTriggerFilter(
                { match: 'all', rules: [{ field: 'status', op: 'ne', value: 'active' }] },
                values,
            ),
            false,
        );
    });

    it('gt / gte / lt / lte on numbers', () => {
        assert.equal(
            evaluateTriggerFilter(
                { match: 'all', rules: [{ field: 'priority', op: 'gt', value: 2 }] },
                values,
            ),
            true,
        );
        assert.equal(
            evaluateTriggerFilter(
                { match: 'all', rules: [{ field: 'priority', op: 'lte', value: 3 }] },
                values,
            ),
            true,
        );
        assert.equal(
            evaluateTriggerFilter(
                { match: 'all', rules: [{ field: 'priority', op: 'gt', value: 10 }] },
                values,
            ),
            false,
        );
    });

    it('in', () => {
        assert.equal(
            evaluateTriggerFilter(
                { match: 'all', rules: [{ field: 'status', op: 'in', value: ['active', 'pending'] }] },
                values,
            ),
            true,
        );
        assert.equal(
            evaluateTriggerFilter(
                { match: 'all', rules: [{ field: 'status', op: 'in', value: ['archived'] }] },
                values,
            ),
            false,
        );
    });

    it('contains — string substring and array membership', () => {
        assert.equal(
            evaluateTriggerFilter(
                { match: 'all', rules: [{ field: 'title', op: 'contains', value: 'refund' }] },
                values,
            ),
            true,
        );
        assert.equal(
            evaluateTriggerFilter(
                { match: 'all', rules: [{ field: 'tags', op: 'contains', value: 'vip' }] },
                values,
            ),
            true,
        );
        assert.equal(
            evaluateTriggerFilter(
                { match: 'all', rules: [{ field: 'tags', op: 'contains', value: 'cold' }] },
                values,
            ),
            false,
        );
    });

    it('exists', () => {
        assert.equal(
            evaluateTriggerFilter(
                { match: 'all', rules: [{ field: 'owner', op: 'exists' }] },
                values,
            ),
            true,
        );
        assert.equal(
            evaluateTriggerFilter(
                { match: 'all', rules: [{ field: 'deletedAt', op: 'exists' }] },
                values,
            ),
            false,
        );
        assert.equal(
            evaluateTriggerFilter(
                { match: 'all', rules: [{ field: 'missing', op: 'exists' }] },
                values,
            ),
            false,
        );
    });

    it('match=all requires every rule to pass', () => {
        assert.equal(
            evaluateTriggerFilter(
                {
                    match: 'all',
                    rules: [
                        { field: 'status', op: 'eq', value: 'active' },
                        { field: 'priority', op: 'gte', value: 3 },
                    ],
                },
                values,
            ),
            true,
        );
        assert.equal(
            evaluateTriggerFilter(
                {
                    match: 'all',
                    rules: [
                        { field: 'status', op: 'eq', value: 'active' },
                        { field: 'priority', op: 'gt', value: 10 },
                    ],
                },
                values,
            ),
            false,
        );
    });

    it('match=any requires at least one rule to pass', () => {
        assert.equal(
            evaluateTriggerFilter(
                {
                    match: 'any',
                    rules: [
                        { field: 'status', op: 'eq', value: 'archived' },
                        { field: 'priority', op: 'gte', value: 3 },
                    ],
                },
                values,
            ),
            true,
        );
        assert.equal(
            evaluateTriggerFilter(
                {
                    match: 'any',
                    rules: [
                        { field: 'status', op: 'eq', value: 'archived' },
                        { field: 'priority', op: 'gt', value: 10 },
                    ],
                },
                values,
            ),
            false,
        );
    });
});

import { describe, expect, it } from 'vitest';
import { permissionGranted } from './use-permissions';

describe('permissionGranted', () => {
    it('grants everything with global wildcard', () => {
        expect(permissionGranted(['*'], 'workflows:create')).toBe(true);
        expect(permissionGranted(['*'], 'anything:whatever')).toBe(true);
    });

    it('grants via resource wildcard', () => {
        expect(permissionGranted(['workflows:*'], 'workflows:create')).toBe(true);
        expect(permissionGranted(['workflows:*'], 'workflows:publish')).toBe(true);
    });

    it('grants via exact match', () => {
        expect(permissionGranted(['workflows:read'], 'workflows:read')).toBe(true);
    });

    it('denies when no match', () => {
        expect(permissionGranted(['workflows:read'], 'workflows:create')).toBe(false);
        expect(permissionGranted([], 'workflows:read')).toBe(false);
    });

    it('does not cross resource boundaries', () => {
        expect(permissionGranted(['secrets:*'], 'workflows:read')).toBe(false);
    });
});

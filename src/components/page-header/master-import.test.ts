import { describe, expect, it } from 'vitest';
import {
    buildMasterImportClipUrl,
    filterMasterTypeItem,
    isSupportedMasterVersion,
    normalizeImportedMasterParam,
} from './master-import';

describe('isSupportedMasterVersion', () => {
    it('accepts v2, v3 and v4 masters only', () => {
        expect(isSupportedMasterVersion(2)).toBe(true);
        expect(isSupportedMasterVersion(3)).toBe(true);
        expect(isSupportedMasterVersion(4)).toBe(true);
        expect(isSupportedMasterVersion(undefined)).toBe(false);
        expect(isSupportedMasterVersion(1)).toBe(false);
        expect(isSupportedMasterVersion(5)).toBe(false);
    });
});

describe('filterMasterTypeItem', () => {
    it('matches both randomId and label text case-insensitively (#1403)', () => {
        const item = { id: 'AbC123', value: '上海地铁换乘站' };
        expect(filterMasterTypeItem('abc', item)).toBe(true);
        expect(filterMasterTypeItem('换乘', item)).toBe(true);
        expect(filterMasterTypeItem('  上海 ', item)).toBe(true);
        expect(filterMasterTypeItem('北京', item)).toBe(false);
    });
});

describe('normalizeImportedMasterParam', () => {
    it('deep-clones nested transform, svgs, components, and color', () => {
        const raw = {
            id: 'tpl_1',
            label: 'Badge',
            labelColorBg: '#123456',
            version: 4,
            type: 'MiscNode',
            transform: { translateX: 1, translateY: 2, scale: 1, rotate: 0 },
            svgs: [{ id: 's1', type: 'rect', attrBindings: {} }],
            components: [{ id: 'c1', label: 'text', type: 'text', defaultValue: 'A' }],
        };

        const normalized = normalizeImportedMasterParam(raw);
        expect(normalized.randomId).toBe('tpl_1');
        expect(normalized.nodeType).toBe('MiscNode');
        expect(normalized.transform).not.toBe(raw.transform);
        expect(normalized.svgs).not.toBe(raw.svgs);
        expect(normalized.components).not.toBe(raw.components);
        expect(normalized.components[0]).not.toBe(raw.components[0]);
    });
});

describe('buildMasterImportClipUrl', () => {
    it('builds designer export url and gallery master import url with requestId', () => {
        expect(buildMasterImportClipUrl('DESIGNER', 'req_1')).toBe('/rmp-designer/?requestId=req_1#/export');
        expect(buildMasterImportClipUrl('GALLERY', 'req_2')).toBe(
            '/rmp-gallery/?tabId=designer&master=import&requestId=req_2'
        );
    });
});

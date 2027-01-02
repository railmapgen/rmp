import { describe, expect, it } from 'vitest';
import {
    decodeMapRouting,
    MAP_ROUTING,
    ownerForTile,
    ownersForTile,
    sourceForTile,
    sourcesForTile,
} from './map-routing';

const fixture = () => ({
    formatVersion: 2,
    ownerZoom: 8,
    regions: [
        { id: 'china', ownerId: 1, origin: 'https://cn.tiles.example' },
        { id: 'japan', ownerId: 2, origin: 'https://jp.tiles.example' },
        { id: 'ocean', ownerId: 5, origin: 'https://ocean.tiles.example' },
    ],
    runs: [
        { start: 20 * 256 + 10, length: 2, ownerId: 1 },
        { start: 21 * 256 + 12, length: 1, ownerId: 2 },
        { start: 21 * 256 + 13, length: 1, ownerId: 5 },
    ],
    overlays: [] as Array<{ index: number; ownerIds: number[] }>,
});

describe('map regional routing', () => {
    it('routes z8 tiles and their zoomed descendants to one regional source', () => {
        const routing = decodeMapRouting(fixture());

        expect(sourceForTile(routing, 8, 10, 20)?.id).toBe('china');
        expect(sourceForTile(routing, 13, 10 * 32 + 31, 20 * 32)?.id).toBe('china');
        expect(sourceForTile(routing, 13, 12 * 32, 21 * 32 + 31)?.id).toBe('japan');
        expect(sourceForTile(routing, 8, 9, 20)).toBeUndefined();
    });

    it('returns owner zero for unsupported or out-of-range coordinates', () => {
        const routing = decodeMapRouting(fixture());

        expect(ownerForTile(routing, 7, 10, 20)).toBe(0);
        expect(ownerForTile(routing, 8, -1, 20)).toBe(0);
        expect(ownerForTile(routing, 8, 256, 20)).toBe(0);
        expect(ownerForTile(routing, 13, 10.5, 20 * 32)).toBe(0);
    });

    it('rejects owner runs that cannot be resolved through the registry', () => {
        const value = fixture();
        value.runs[0].ownerId = 3;

        expect(() => decodeMapRouting(value)).toThrow(/ownerId 3.*registry/i);
    });

    it('resolves primary and overlay sources in canonical order and validates overlays', () => {
        const value = fixture();
        value.overlays = [{ index: 20 * 256 + 10, ownerIds: [2] }];
        const routing = decodeMapRouting(value);

        expect(ownersForTile(routing, 8, 10, 20)).toEqual([1, 2]);
        expect(ownersForTile(routing, 13, 10 * 32 + 15, 20 * 32 + 7)).toEqual([1, 2]);
        expect(sourcesForTile(routing, 8, 10, 20).map(source => source.id)).toEqual(['china', 'japan']);
        expect(sourcesForTile(routing, 8, 11, 20).map(source => source.id)).toEqual(['china']);
        expect(sourcesForTile(routing, 8, 9, 20)).toEqual([]);

        const missingPrimary = fixture();
        missingPrimary.overlays = [{ index: 20 * 256 + 9, ownerIds: [2] }];
        expect(() => decodeMapRouting(missingPrimary)).toThrow(/primary owner/i);

        const duplicatePrimary = fixture();
        duplicatePrimary.overlays = [{ index: 20 * 256 + 10, ownerIds: [1] }];
        expect(() => decodeMapRouting(duplicatePrimary)).toThrow(/duplicate primary/i);

        const oceanOverlay = fixture();
        oceanOverlay.overlays = [{ index: 20 * 256 + 10, ownerIds: [5] }];
        expect(() => decodeMapRouting(oceanOverlay)).toThrow(/Ocean/i);

        const oceanPrimary = fixture();
        oceanPrimary.overlays = [{ index: 21 * 256 + 13, ownerIds: [1] }];
        expect(() => decodeMapRouting(oceanPrimary)).toThrow(/Ocean/i);
    });

    it('ships a valid China and Japan routing snapshot', () => {
        expect(sourceForTile(MAP_ROUTING, 8, 214, 104)?.id).toBe('china');
        expect(sourceForTile(MAP_ROUTING, 8, 227, 100)?.id).toBe('japan');
        expect(sourcesForTile(MAP_ROUTING, 8, 214, 104).map(source => source.id)).toEqual(['china']);
    });

    it.each([
        [203, 112], // Hanoi / Haiphong border cell.
        [204, 112], // Ha Long Bay border cell.
        [214, 112], // Taiwan / Batanes border cell.
    ])('routes border conflict cell %i/%i to China primary plus Asia Southeast overlay', (x, y) => {
        expect(sourcesForTile(MAP_ROUTING, 8, x, y).map(source => source.id)).toEqual(['china', 'asia-southeast']);
        for (const dx of [0, 31]) {
            for (const dy of [0, 31]) {
                expect(sourcesForTile(MAP_ROUTING, 13, x * 32 + dx, y * 32 + dy).map(source => source.id)).toEqual([
                    'china',
                    'asia-southeast',
                ]);
            }
        }
    });

    it.each([
        [215, 103], // Sea next to China.
        [228, 102], // Sea next to Japan.
        [0, 128], // Open Pacific at the antimeridian.
    ])('routes Ocean cell %i/%i and its z13 corners to the canonical origin', (x, y) => {
        const ocean = { id: 'ocean', ownerId: 5, origin: 'https://ocean.tiles.railmapgen.org' };
        expect(sourceForTile(MAP_ROUTING, 8, x, y)).toEqual(ocean);
        for (const dx of [0, 31]) {
            for (const dy of [0, 31]) {
                expect(sourceForTile(MAP_ROUTING, 13, x * 32 + dx, y * 32 + dy)).toEqual(ocean);
            }
        }
    });

    it.each([
        [205, 116], // Central Vietnam coast (previously unowned coastal cell).
        [201, 127], // Singapore.
        [199, 118], // Bangkok.
        [214, 117], // Manila.
        [203, 132], // Jakarta.
    ])('routes Asia Southeast cell %i/%i and its z13 corners to the canonical origin', (x, y) => {
        const asiaSoutheast = {
            id: 'asia-southeast',
            ownerId: 6,
            origin: 'https://asia-southeast.tiles.railmapgen.org',
        };
        expect(sourceForTile(MAP_ROUTING, 8, x, y)).toEqual(asiaSoutheast);
        for (const dx of [0, 31]) {
            for (const dy of [0, 31]) {
                expect(sourceForTile(MAP_ROUTING, 13, x * 32 + dx, y * 32 + dy)).toEqual(asiaSoutheast);
            }
        }
    });

    it.each([
        [216, 98],
        [216, 99],
        [216, 102],
        [230, 91],
        [220, 100],
        [218, 102],
    ])('leaves undefined coastal cell %i/%i unowned instead of claiming it for Ocean', (x, y) => {
        expect(sourceForTile(MAP_ROUTING, 8, x, y)).toBeUndefined();
        expect(sourceForTile(MAP_ROUTING, 13, x * 32, y * 32)).toBeUndefined();
    });
});

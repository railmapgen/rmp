import { Bezier } from 'bezier-js';
import { describe, expect, it } from 'vitest';
import { makeCubicPath, makeLinearPath, makePoint, PathPoint } from '../../../../constants/path';
import { BAND_WIDTH, CHANNEL_WIDTH, SMOOTHNESS, transferJunction, transferRibbon } from './gzmtr-transfer-geometry';

// Probe the exported quadratic contours independently of the distance field.
function fillsPoint(d: string, point: PathPoint) {
    let start = makePoint(0, 0);
    let crossings = 0;
    for (const [, command, coords] of d.matchAll(/([MQ])([^MQZ]+)/g)) {
        const [x, y, endX, endY] = coords.trim().split(/\s+/).map(Number);
        if (command === 'M') {
            start = makePoint(x, y);
        } else {
            const end = makePoint(endX, endY);
            const curve = new Bezier(start, makePoint(x, y), end);
            crossings += curve.lineIntersects({ p1: point, p2: makePoint(100, point.y) }).length;
            start = end;
        }
    }
    return crossings % 2 === 1;
}

const origin = makePoint(0, 0);
const badge = { ...origin, foshan: false };
// A far-away second badge keeps the mouth contours on the shared pill path while the
// assertions stay anchored to the capsule at the origin.
const remote = { ...badge, x: 1000 };

describe('Guangzhou different-name transfer', () => {
    it('rounds both outer shoulders, opens the original grey rim, and leaves the badge face intact', () => {
        const path = makeLinearPath(origin, makePoint(0, -40));
        const { outer, inner } = transferJunction(path, [badge, remote], origin);
        const halfBand = BAND_WIDTH / 2;
        const blend = (5 * SMOOTHNESS) / 32;
        for (const side of [-1, 1]) {
            // Outside both the normal ribbon and the capsule (half height 7.73).
            expect(fillsPoint(outer, makePoint(side * (halfBand + 0.05), -7.728 - 0.05))).toBe(true);
            expect(fillsPoint(outer, makePoint(side * (halfBand + blend + 1), -7.728 - blend - 1))).toBe(false);
        }
        expect(fillsPoint(inner, makePoint(0.13, -7.14))).toBe(true);
        expect(fillsPoint(inner, makePoint(2.15, -7.14))).toBe(false);
        expect(fillsPoint(inner, makePoint(0.13, -4.14))).toBe(false);
        // Where the local patch ends over the middle of the band, white overlaps grey.
        const overlap = makePoint(0.13, -7.728 - SMOOTHNESS - 1.125);
        expect(fillsPoint(outer, overlap)).toBe(false);
        expect(fillsPoint(inner, overlap)).toBe(true);
    });

    it.each([45, 65, 90, 135])('keeps the grey rim equally wide at a %d° smoothed mouth', angle => {
        const radians = (angle * Math.PI) / 180;
        const tangent = makePoint(Math.cos(radians), -Math.sin(radians));
        const normal = makePoint(-tangent.y, tangent.x);
        // On the flat capsule side both distance fields equal 5k/32 at the middle of the blend.
        const cos = -normal.y;
        const t = cos > 0.5 ? (1 - cos) / 0.5 : 1;
        const blend = (5 * SMOOTHNESS * t * t * (3 - 2 * t)) / 32;
        const shoulder = makePoint(0, -7.728 - blend);
        const centre = makePoint(
            shoulder.x - normal.x * (BAND_WIDTH / 2 + blend),
            shoulder.y - normal.y * (BAND_WIDTH / 2 + blend)
        );
        const along = (d: number) => makePoint(centre.x + d * tangent.x, centre.y + d * tangent.y);
        const { outer, inner } = transferJunction(makeLinearPath(along(-10), along(40)), [badge, remote], origin);
        const length = Math.hypot(normal.x, normal.y - 1);
        const inset = (d: number) =>
            makePoint(shoulder.x - (d * normal.x) / length, shoulder.y - (d * (normal.y - 1)) / length);
        expect(fillsPoint(outer, inset(-0.05))).toBe(false);
        expect(fillsPoint(outer, inset(0.05))).toBe(true);
        const rim = (BAND_WIDTH - CHANNEL_WIDTH) / 2;
        expect(fillsPoint(inner, inset(rim - 0.05))).toBe(false);
        expect(fillsPoint(inner, inset(rim + 0.05))).toBe(true);
    });

    it('uses actual badge offsets and the edited curve at each end', () => {
        const target = makePoint(0, -45);
        const path = makeCubicPath(origin, makePoint(4, -18), makePoint(4, -30), target);
        const end = transferJunction(path, [badge, { ...badge, y: -11.088 }], target);
        expect(end.outer).toContain('Q');
        expect(end.inner).not.toMatch(/NaN|Infinity/);
        expect(fillsPoint(end.inner, makePoint(1.41, 6.84))).toBe(true);
        const shifted = transferJunction(path, [{ ...badge, x: 12 }], target);
        expect(shifted.inner).not.toEqual(end.inner);
        const straight = transferJunction(makeLinearPath(origin, target), [badge], target);
        expect(straight.inner).not.toEqual(end.inner);
    });

    it('leaves a single-line pill alone so the band can stop outside its closed rim', () => {
        const path = makeLinearPath(origin, makePoint(0, -40));
        expect(transferJunction(path, [badge], origin)).toMatchObject({ outer: '', inner: '' });
        expect(transferJunction(makeLinearPath(origin, makePoint(0, 40)), [badge], origin).outer).toBe('');
    });

    it('does not add a mouth to an empty icon or a collapsed path', () => {
        const path = makeLinearPath(origin, makePoint(20, 0));
        expect(transferJunction(path, [], origin)).toMatchObject({ outer: '', inner: '' });
        expect(transferRibbon(makeLinearPath(origin, origin))).toBeUndefined();
    });
});

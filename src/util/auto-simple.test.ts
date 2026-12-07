import { describe, expect, it } from 'vitest';
import { LinePathType } from '../constants/lines';
import { checkSimplePathAvailability, reconcileSimplePathWithParallel } from './auto-simple';

describe.each([LinePathType.Diagonal, LinePathType.RotatePerpendicular])('checkSimplePathAvailability for %s', type => {
    const attrs = { startFrom: 'from' as const, offsetFrom: 0, offsetTo: 0, roundCornerFactor: 10 };

    it('recognizes a decimal 45-degree line despite rounding', () => {
        expect(checkSimplePathAvailability(type, 217.27, 387.73, 247.88, 357.12, attrs)).toEqual({
            x1: 217.27,
            y1: 387.73,
            x2: 247.88,
            y2: 357.12,
            offset: 0,
        });
    });

    it('preserves a real bend close to 45 degrees', () => {
        expect(checkSimplePathAvailability(type, 217.27, 387.73, 247.88, 357.12000001, attrs)).toBeUndefined();
    });
});

describe.each([LinePathType.Diagonal, LinePathType.Perpendicular])(
    'checkSimplePathAvailability two-phase matching for %s',
    type => {
        it('aligns converging non-zero offsets vertically without trig residue', () => {
            expect(
                checkSimplePathAvailability(type, 0, 0, 10, -10, {
                    startFrom: 'from',
                    offsetFrom: 5,
                    offsetTo: -5,
                    roundCornerFactor: 10,
                })
            ).toEqual({
                x1: 5,
                y1: 0,
                x2: 5,
                y2: -10,
                offset: 0,
            });
        });

        it('aligns converging non-zero offsets on decimal coordinates within float tolerance', () => {
            const result = checkSimplePathAvailability(type, 10.1, 20, 20.1, 10, {
                startFrom: 'from',
                offsetFrom: 5,
                offsetTo: -5,
                roundCornerFactor: 10,
            });
            expect(result).toBeDefined();
            expect(result?.x1).toBeCloseTo(15.1, 12);
            expect(result?.y1).toBe(20);
            expect(result?.x2).toBeCloseTo(15.1, 12);
            expect(result?.y2).toBe(10);
            expect(result?.offset).toBe(0);
        });

        it('uses startFrom to choose horizontal vs vertical when both converging solutions exist', () => {
            expect(
                checkSimplePathAvailability(type, 0, 0, 10, 10, {
                    startFrom: 'from',
                    offsetFrom: 5,
                    offsetTo: -5,
                    roundCornerFactor: 10,
                })
            ).toEqual({
                x1: 0,
                y1: 5,
                x2: 10,
                y2: 5,
                offset: 0,
            });

            expect(
                checkSimplePathAvailability(type, 0, 0, 10, 10, {
                    startFrom: 'to',
                    offsetFrom: 5,
                    offsetTo: -5,
                    roundCornerFactor: 10,
                })
            ).toEqual({
                x1: 5,
                y1: 0,
                x2: 5,
                y2: 10,
                offset: 0,
            });
        });

        it('applies float tolerance for near-vertical lines with equal offsets', () => {
            const attrs = { startFrom: 'from' as const, offsetFrom: 0, offsetTo: 0, roundCornerFactor: 10 };
            expect(checkSimplePathAvailability(type, 772.4000000000001, 556, 772.4, 528, attrs)).toEqual({
                x1: 772.4000000000001,
                y1: 556,
                x2: 772.4,
                y2: 528,
                offset: 0,
            });
            expect(checkSimplePathAvailability(type, 772.4000001, 556, 772.4, 528, attrs)).toBeUndefined();
        });
    }
);

describe('checkSimplePathAvailability legacy compatibility', () => {
    it('preserves single-end horizontal offset forming a 45-degree Diagonal line', () => {
        expect(
            checkSimplePathAvailability(LinePathType.Diagonal, 75, 60, 35, 25, {
                startFrom: 'from',
                offsetFrom: -5,
                offsetTo: 0,
                roundCornerFactor: 10,
            })
        ).toEqual({
            x1: 70,
            y1: 60,
            x2: 35,
            y2: 25,
            offset: 0,
        });
    });

    it('preserves single-end collinear shorten on Perpendicular', () => {
        expect(
            checkSimplePathAvailability(LinePathType.Perpendicular, 35, 620, 35, 660, {
                startFrom: 'from',
                offsetFrom: 0,
                offsetTo: -5,
                roundCornerFactor: 10,
            })
        ).toEqual({
            x1: 35,
            y1: 620,
            x2: 35,
            y2: 655,
            offset: 0,
        });
    });

    it('preserves opposite-sign translation fallback on a 45-degree Diagonal line when Phase 1 does not align', () => {
        expect(
            checkSimplePathAvailability(LinePathType.Diagonal, 35, 100, 105, 170, {
                startFrom: 'from',
                offsetFrom: 5,
                offsetTo: -5,
                roundCornerFactor: 10,
            })
        ).toEqual({
            x1: 35,
            y1: 105,
            x2: 105,
            y2: 175,
            offset: 0,
        });
    });

    it('does not degenerate RotatePerpendicular into a vertical line', () => {
        expect(
            checkSimplePathAvailability(LinePathType.RotatePerpendicular, 0, 0, 10, -10, {
                startFrom: 'from',
                offsetFrom: 5,
                offsetTo: -5,
                roundCornerFactor: 10,
            })
        ).toEqual({
            x1: 0,
            y1: 5,
            x2: 10,
            y2: -5,
            offset: 0,
        });
    });
});

describe('reconcileSimplePathWithParallel', () => {
    it('offsets near-vertical decimal simple paths horizontally rather than diagonally', () => {
        expect(reconcileSimplePathWithParallel(772.4000000000001, 556, 772.4, 528, 0, 1)).toEqual({
            x1: 777.4000000000001,
            y1: 556,
            x2: 777.4,
            y2: 528,
            offset: 0,
        });
    });

    it('offsets near-horizontal decimal simple paths vertically rather than diagonally', () => {
        expect(reconcileSimplePathWithParallel(100, 200.10000000000002, 200, 200.1, 0, 1)).toEqual({
            x1: 100,
            y1: 205.10000000000002,
            x2: 200,
            y2: 205.1,
            offset: 0,
        });
    });
});

describe('checkSimplePathAvailability for Bezier', () => {
    it('uses a simple path for an exactly straight control between the endpoints', () => {
        expect(
            checkSimplePathAvailability(LinePathType.Bezier, 0, 0, 100, 0, {
                along: 0.5,
                normal: 0,
            })
        ).toEqual({ x1: 0, y1: 0, x2: 100, y2: 0, offset: 0 });
    });

    it('uses the effective offset endpoints for an exactly straight Bezier', () => {
        expect(
            checkSimplePathAvailability(LinePathType.Bezier, 0, 0, 100, 0, {
                along: 0.5,
                normal: 0,
                sourceOffset: { x: 5, y: 10 },
                targetOffset: { x: -15, y: 20 },
            })
        ).toEqual({ x1: 5, y1: 10, x2: 85, y2: 20, offset: 0 });
    });

    it('keeps even a very shallow unsnapped curve as Bezier geometry', () => {
        expect(
            checkSimplePathAvailability(LinePathType.Bezier, 0, 0, 100, 0, {
                along: 0.5,
                normal: Number.EPSILON,
            })
        ).toBeUndefined();
    });

    it.each([-0.1, 1.1])('keeps a collinear control at along=%s because it overshoots the segment', along => {
        expect(
            checkSimplePathAvailability(LinePathType.Bezier, 0, 0, 100, 0, {
                along,
                normal: 0,
            })
        ).toBeUndefined();
    });
});

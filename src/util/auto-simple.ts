import { ExternalLinePathAttributes, LinePathType } from '../constants/lines';
import { type BezierPathAttributes, isStraightBezierPathAttributes } from '../components/svgs/lines/paths/bezier-model';
import { getBezierEffectiveEndpoints } from '../components/svgs/lines/paths/bezier-geometry';
import { makePoint } from '../constants/path';

const LEGACY_OFFSET_AXES: ReadonlyArray<readonly [number, number]> = [
    [0, 1],
    [Math.SQRT1_2, Math.SQRT1_2],
    [1, 0],
    [Math.SQRT1_2, -Math.SQRT1_2],
];

const getCoordinateTolerance = (x1: number, y1: number, x2: number, y2: number) =>
    Number.EPSILON * 8 * Math.max(1, Math.abs(x1), Math.abs(y1), Math.abs(x2), Math.abs(y2));

/**
 * Use simple render geometry when an authored path is exactly equivalent to a
 * straight segment.
 *
 * Bezier uses this only for a zero-normal control between its endpoints.
 * Offset-based path types use a two-phase matching strategy:
 *   1. offsetFrom and offsetTo are defined and are numbers AND
 *   2. Either offsetFrom and offsetTo are equal and the combination of
 *        slope (k) and type is one of the following cases:
 *     2.1 k = 0 or ∞ and type is Diagonal or Perpendicular OR
 *     2.2 k = 1 or -1 and type is Diagonal or RotatePerpendicular
 *   3. Or offsetFrom !== offsetTo:
 *     3.1 Phase 1: when both offsets are non-zero on Diagonal or Perpendicular,
 *         prioritize perpendicular horizontal/vertical alignment (ordered by startFrom)
 *         while skipping pure translations and zero-length collapses.
 *     3.2 Phase 2: fall back to legacy 4-axis unit-vector matching for compatibility.
 */
export const checkSimplePathAvailability = (
    type: LinePathType,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    attrs: NonNullable<ExternalLinePathAttributes[keyof ExternalLinePathAttributes]>
): { x1: number; y1: number; x2: number; y2: number; offset: number } | undefined => {
    if (type === LinePathType.Bezier) {
        const bezierAttrs = attrs as BezierPathAttributes;
        if (isStraightBezierPathAttributes(bezierAttrs)) {
            const effective = getBezierEffectiveEndpoints(makePoint(x1, y1), makePoint(x2, y2), bezierAttrs);
            return {
                x1: effective.source.x,
                y1: effective.source.y,
                x2: effective.target.x,
                y2: effective.target.y,
                offset: 0,
            };
        }
        return;
    }

    // Check if offsetFrom and offsetTo are defined and are numbers.
    if (!('offsetFrom' in attrs) || !('offsetTo' in attrs)) return;
    if (Number.isNaN(attrs['offsetFrom']) || Number.isNaN(attrs['offsetTo'])) return;

    // offsetFrom === offsetTo can always be checked as offset = 0.
    // It is just parallel to the line from (x1,y1) to (x2,y2).
    if (attrs['offsetFrom'] === attrs['offsetTo']) {
        if (checkKAndType(type, x1, y1, x2, y2)) {
            return { x1, y1, x2, y2, offset: attrs['offsetFrom'] };
        }
        return;
    }

    const [offset1, offset2] = [attrs['offsetFrom'], attrs['offsetTo']];

    // Phase 1: When both endpoints have non-zero unequal offsets on Diagonal or Perpendicular,
    // prioritize aligning them perpendicularly into a horizontal or vertical straight line
    // (skipping pure translations and zero-length collapses) before falling back to legacy matching.
    if ((type === LinePathType.Diagonal || type === LinePathType.Perpendicular) && offset1 !== 0 && offset2 !== 0) {
        const startFrom = 'startFrom' in attrs && attrs.startFrom === 'to' ? 'to' : 'from';
        const hvAxes: ReadonlyArray<readonly [number, number]> =
            startFrom === 'to'
                ? [
                      [1, 0],
                      [0, 1],
                  ]
                : [
                      [0, 1],
                      [1, 0],
                  ];
        for (const [ux, uy] of hvAxes) {
            for (const sign of [1, -1] as const) {
                const dx1 = ux * offset1;
                const dy1 = uy * offset1;
                const dx2 = ux * offset2 * sign;
                const dy2 = uy * offset2 * sign;
                if (dx1 === dx2 && dy1 === dy2) continue;

                const nx1 = x1 + dx1;
                const ny1 = y1 + dy1;
                const nx2 = x2 + dx2;
                const ny2 = y2 + dy2;
                const tolerance = getCoordinateTolerance(nx1, ny1, nx2, ny2);
                if (!Number.isFinite(tolerance)) continue;

                const dx = Math.abs(nx2 - nx1);
                const dy = Math.abs(ny2 - ny1);
                const isAlignedPerpendicular =
                    ux === 1 ? dx <= tolerance && dy > tolerance : dy <= tolerance && dx > tolerance;
                if (isAlignedPerpendicular) {
                    return { x1: nx1, y1: ny1, x2: nx2, y2: ny2, offset: 0 };
                }
            }
        }
    }

    // Phase 2: Fall back to legacy 4-axis unit-vector matching to preserve compatibility
    // with existing maps while avoiding PI/8 trigonometric residue.
    for (const [ux, uy] of LEGACY_OFFSET_AXES) {
        for (const sign of [1, -1] as const) {
            const nx1 = x1 + ux * offset1;
            const ny1 = y1 + uy * offset1;
            const nx2 = x2 + ux * offset2 * sign;
            const ny2 = y2 + uy * offset2 * sign;
            if (checkKAndType(type, nx1, ny1, nx2, ny2)) {
                return { x1: nx1, y1: ny1, x2: nx2, y2: ny2, offset: 0 };
            }
        }
    }
};

/**
 * Auto parallel instead of manual offset tweaks when parallelIndex > 0 (non base parallel line).
 */
export const reconcileSimplePathWithParallel = (
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    offset: number,
    parallelIndex: number
) => {
    const tolerance = getCoordinateTolerance(x1, y1, x2, y2);
    if (Number.isFinite(tolerance) && Math.abs(x2 - x1) <= tolerance) {
        return { x1: x1 + 5 * parallelIndex, y1, x2: x2 + 5 * parallelIndex, y2, offset };
    }
    if (Number.isFinite(tolerance) && Math.abs(y2 - y1) <= tolerance) {
        return { x1, y1: y1 + 5 * parallelIndex, x2, y2: y2 + 5 * parallelIndex, offset };
    }
    return {
        x1: x1 + 5 * Math.SQRT1_2 * parallelIndex,
        y1: y1 + 5 * Math.SQRT1_2 * parallelIndex,
        x2: x2 + 5 * Math.SQRT1_2 * parallelIndex,
        y2: y2 + 5 * Math.SQRT1_2 * parallelIndex,
        offset,
    };
};

/**
 * Check k and type to see if this combination matches the simple path rule for this line path type.
 *   1. k = 0 or ∞(parallel and vertical) for Diagonal and Perpendicular.
 *   2. k = 1 or -1(45°/135°/225°/345°) for Diagonal and RotatePerpendicular.
 *
 * E.g. For the following case, perpendicular instead of simple should be used even if it is a 45°.
 *      *--┐
 *         |
 *         |
 *         *
 */
const checkKAndType = (type: LinePathType, x1: number, y1: number, x2: number, y2: number) => {
    const dx = Math.abs(x2 - x1);
    const dy = Math.abs(y2 - y1);
    // Decimal coordinates can round differently when subtracted. Compare the
    // deltas at coordinate precision instead of requiring exact equality.
    const tolerance = getCoordinateTolerance(x1, y1, x2, y2);
    if (!Number.isFinite(tolerance)) return false;
    if ((dx <= tolerance || dy <= tolerance) && [LinePathType.Diagonal, LinePathType.Perpendicular].includes(type))
        return true;
    if (
        dx > tolerance &&
        dy > tolerance &&
        Math.abs(dx - dy) <= tolerance &&
        [LinePathType.Diagonal, LinePathType.RotatePerpendicular].includes(type)
    )
        return true;
    return false;
};

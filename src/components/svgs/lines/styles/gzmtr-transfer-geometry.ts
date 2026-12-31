import { ICON_FULL_HEIGHT, ICON_FULL_WIDTH } from '@railmapgen/svg-assets/gzmtr';
import { contours } from 'd3-contour';
import { Path, PathPoint, makePoint } from '../../../../constants/path';
import { distanceToSegment } from '../../../../util/geometry';
import { formatNumber } from '../../../../util/number';
import { getOpenPathLength } from '../../../../util/open-path-length';
import { getOpenPathPrimitives, primitiveToBezier } from '../../../../util/open-path-primitives';
import { isOpenPath } from '../../../../util/path';

// Map units. Match the grey and white layers of the Guangzhou 2024 icon.
export const GZMTR_2024_SCALE = 0.56;
const ICON_STROKE = 2 * ICON_FULL_HEIGHT - ICON_FULL_WIDTH;
const STATION_OUTER_PAD = (ICON_STROKE * 7 * GZMTR_2024_SCALE) / 2;
const STATION_INNER_PAD = (ICON_STROKE * 2.6 * GZMTR_2024_SCALE) / 2;
const TRANSFER_RIM_WIDTH = STATION_OUTER_PAD - STATION_INNER_PAD;
const CHANNEL_WIDTH_SCALE = 0.55;
export const CHANNEL_WIDTH = STATION_INNER_PAD * 2 * CHANNEL_WIDTH_SCALE;
export const BAND_WIDTH = CHANNEL_WIDTH + 2 * TRANSFER_RIM_WIDTH;
export const SMOOTHNESS = 4.5;
const GRID = 0.25;
const HALF_HEIGHT = ((ICON_FULL_HEIGHT - ICON_STROKE) * GZMTR_2024_SCALE) / 2;

type Ring = readonly PathPoint[];

// Marching squares samples an entire row at a time. Crossings give the sign;
// only edges within the finite blend range can change the zero contour.
function distancesOnRow(points: Ring, y: number, range: number, closed = true) {
    const segments: { start: PathPoint; end: PathPoint; left: number; right: number }[] = [];
    const crossings: number[] = [];
    for (let i = closed ? 0 : 1; i < points.length; i++) {
        const start = points[i === 0 ? points.length - 1 : i - 1];
        const end = points[i];
        if (closed && start.y > y !== end.y > y) {
            crossings.push(start.x + ((end.x - start.x) * (y - start.y)) / (end.y - start.y));
        }
        if (Math.min(start.y, end.y) - range < y && y < Math.max(start.y, end.y) + range) {
            segments.push({ start, end, left: Math.min(start.x, end.x), right: Math.max(start.x, end.x) });
        }
    }
    return (x: number) => {
        const point = makePoint(x, y);
        let distance = range;
        for (const { start, end, left, right } of segments) {
            if (x < left - distance || x > right + distance) continue;
            distance = Math.min(distance, distanceToSegment(point, start, end).distance);
        }
        let inside = false;
        for (const crossing of crossings) if (x < crossing) inside = !inside;
        return inside ? -distance : distance;
    };
}

function makeRibbon(path: Path) {
    if (!isOpenPath(path) || getOpenPathLength(path) < 1e-6) return;
    // The visible band follows the original SVG curve. Sample its centreline here
    // to measure distances near the station shell when building a junction.
    const points = [path.commands[0].to];
    for (const segment of getOpenPathPrimitives(path)) {
        if (segment.kind === 'line') {
            const distance = Math.hypot(segment.end.x - segment.start.x, segment.end.y - segment.start.y);
            const steps = Math.max(1, Math.ceil(distance / 2));
            for (let i = 1; i <= steps; i++) {
                points.push(
                    makePoint(
                        segment.start.x + ((segment.end.x - segment.start.x) * i) / steps,
                        segment.start.y + ((segment.end.y - segment.start.y) * i) / steps
                    )
                );
            }
            continue;
        }
        const curve = primitiveToBezier(segment);
        // The linear interpolation error is bounded by max |B''| / (8 n²).
        const acceleration = Math.max(...curve.dpoints[1].map(({ x, y }) => Math.hypot(x, y)));
        points.push(...curve.getLUT(Math.max(2, Math.ceil(Math.sqrt(acceleration / (GRID / 2))))).slice(1));
    }
    const bounds = {
        left: Math.min(...points.map(p => p.x)) - BAND_WIDTH / 2,
        top: Math.min(...points.map(p => p.y)) - BAND_WIDTH / 2,
        right: Math.max(...points.map(p => p.x)) + BAND_WIDTH / 2,
        bottom: Math.max(...points.map(p => p.y)) + BAND_WIDTH / 2,
    };
    const frame = `M${bounds.left - 1} ${bounds.top - 1} H${bounds.right + 1} V${bounds.bottom + 1} H${bounds.left - 1} Z`;
    return { points, bounds, frame };
}

// Both mouths and the band use the same resolved centreline.
const ribbons = new WeakMap<Path, ReturnType<typeof makeRibbon>>();
export function transferRibbon(path: Path) {
    if (!ribbons.has(path)) ribbons.set(path, makeRibbon(path));
    return ribbons.get(path);
}

export interface TransferBadge extends PathPoint {
    foshan: boolean;
}

/** Build an explicit path from the centreline points that survive every junction clip. */
export function transferVisiblePath(points: readonly PathPoint[], keep: readonly boolean[]) {
    const runs: PathPoint[][] = [];
    let run: PathPoint[] = [];
    for (const [i, point] of points.entries()) {
        if (keep[i]) run.push(point);
        else if (run.length) {
            runs.push(run);
            run = [];
        }
    }
    if (run.length) runs.push(run);
    return runs
        .filter(segment => segment.length > 1)
        .map(segment => `M ${segment.map(p => `${formatNumber(p.x)} ${formatNumber(p.y)}`).join(' L ')}`)
        .join(' ');
}

// Offset the eight straight sides of svg-assets' Foshan station number, including its miter joins.
function foshanRing(badge: PathPoint, padding: number): Ring {
    const w = 2 * HALF_HEIGHT,
        h = HALF_HEIGHT;
    const dx = 5 * GZMTR_2024_SCALE,
        dy = 5.625 * GZMTR_2024_SCALE;
    const bevel = Math.hypot(dx, dy);
    const topX = w - dx + (padding * (bevel - dx)) / dy;
    const sideY = h - dy + (padding * (bevel - dy)) / dx;
    return [
        [-topX, -h - padding],
        [topX, -h - padding],
        [w + padding, -sideY],
        [w + padding, sideY],
        [topX, h + padding],
        [-topX, h + padding],
        [-w - padding, sideY],
        [-w - padding, -sideY],
    ].map(([x, y]) => makePoint(badge.x + x, badge.y + y));
}

function smoothMin(a: number, b: number, smoothness: number) {
    if (smoothness <= 1e-6) return Math.min(a, b);
    const u = Math.abs(a - b) / smoothness;
    if (u >= 1) return Math.min(a, b);
    const u2 = u * u;
    return (a + b - (smoothness * (5 + 15 * u2 - 5 * u2 * u2 + u2 * u2 * u2)) / 16) / 2;
}

function contourRings(values: number[], width: number, height: number, left: number, top: number) {
    return contours()
        .size([width, height])
        .contour(values, 0)
        .coordinates.flat()
        .map(ring => ring.slice(0, -1).map(([x, y]) => makePoint(left + (x - 0.5) * GRID, top + (y - 0.5) * GRID)));
}

// Midpoint quadratics give the sampled contour a continuous tangent, including at the closing point.
function contourPath(values: number[], width: number, height: number, left: number, top: number) {
    const midpoint = (a: PathPoint, b: PathPoint) =>
        `${formatNumber((a.x + b.x) / 2)} ${formatNumber((a.y + b.y) / 2)}`;
    const result: string[] = [];
    for (const points of contourRings(values, width, height, left, top)) {
        result.push(`M${midpoint(points[points.length - 1], points[0])}`);
        for (const [i, point] of points.entries()) {
            const end = midpoint(point, points[(i + 1) % points.length]);
            result.push(`Q${formatNumber(point.x)} ${formatNumber(point.y)} ${end}`);
        }
        result.push('Z');
    }
    return result.join(' ');
}

/** Paint only the mouth of the passage over the original station shell. */
export function transferJunction(path: Path, badges: readonly TransferBadge[], station: PathPoint, osi?: PathPoint) {
    const band = transferRibbon(path);
    const empty = {
        outer: '',
        inner: '',
        clip: band?.frame ?? '',
        visible: [] as boolean[],
        channel: '',
        whiteChannel: '',
        outerCap: '',
        innerCap: '',
    };
    if (!band || !badges.length) return empty;
    const bandOuterPad = BAND_WIDTH / 2;
    // Leave a rim-width halo around both paint limits. The artificial edges where
    // marching squares closes the sampled region must stay outside the inset.
    const margin = SMOOTHNESS + 2 * TRANSFER_RIM_WIDTH + 6 * GRID;
    const reach = 2 * HALF_HEIGHT + STATION_OUTER_PAD + margin;
    // Only badges close enough to the ribbon can contribute a junction.
    const nearby = badges.filter(
        badge =>
            distancesOnRow(band.points, station.y + badge.y, reach * 1.5 + bandOuterPad, false)(station.x + badge.x) <
            reach * 1.5 + bandOuterPad
    );
    if (!nearby.length) return empty;
    const shapes = nearby.map(badge => ({
        badge,
        outer: badge.foshan ? foshanRing(badge, STATION_OUTER_PAD) : undefined,
        inner: badge.foshan ? foshanRing(badge, STATION_INNER_PAD) : undefined,
    }));
    const { bounds } = band;
    const layoutMinY = Math.min(...badges.map(b => b.y));
    const layoutMaxY = Math.max(...badges.map(b => b.y));
    const layoutMidX = (Math.min(...badges.map(b => b.x)) + Math.max(...badges.map(b => b.x))) / 2;
    const centres = osi ? [...nearby, osi] : nearby;
    const left = Math.max(bounds.left - station.x - margin, Math.min(...centres.map(b => b.x)) - reach);
    const top = Math.max(bounds.top - station.y - margin, Math.min(...centres.map(b => b.y)) - reach);
    const right = Math.min(bounds.right - station.x + margin, Math.max(...centres.map(b => b.x)) + reach);
    const bottom = Math.min(bounds.bottom - station.y + margin, Math.max(...centres.map(b => b.y)) + reach);
    if (left >= right || top >= bottom) return empty;
    const width = Math.ceil((right - left) / GRID) + 1,
        height = Math.ceil((bottom - top) / GRID) + 1;
    const stationOuters: number[] = [];
    const bandOuters: number[] = [];
    const innerLimits: number[] = [];
    const clipValues: number[] = [];
    for (let j = 0; j < height; j++) {
        const y = top + j * GRID;
        const centreline = distancesOnRow(band.points, station.y + y, reach + bandOuterPad, false);
        const rowShapes = shapes
            .filter(({ badge }) => Math.abs(badge.y - y) <= reach)
            .map(({ badge, outer, inner }) => ({
                badge,
                grey: outer && distancesOnRow(outer, y, reach),
                white: inner && distancesOnRow(inner, y, reach),
            }));
        for (let i = 0; i < width; i++) {
            const point = makePoint(left + i * GRID, y);
            let outer = reach,
                inner = reach;
            for (const { badge, grey, white } of rowShapes) {
                if (grey && white) {
                    outer = Math.min(outer, grey(point.x));
                    inner = Math.min(inner, white(point.x));
                } else {
                    const pill =
                        Math.hypot(Math.max(0, Math.abs(point.x - badge.x) - HALF_HEIGHT), point.y - badge.y) -
                        HALF_HEIGHT;
                    outer = Math.min(outer, pill - STATION_OUTER_PAD);
                    inner = Math.min(inner, pill - STATION_INNER_PAD);
                }
            }
            // InterchangeStation2024 also fills the centre between the first and last row.
            if (layoutMaxY > layoutMinY) {
                const dx = Math.abs(point.x - layoutMidX) - 12 * GZMTR_2024_SCALE;
                const dy = Math.max(layoutMinY - y, y - layoutMaxY);
                const bridge = Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(0, Math.max(dx, dy));
                inner = Math.min(inner, bridge);
                outer = Math.min(outer, bridge);
            }
            if (osi) {
                const d = Math.hypot(point.x - osi.x, point.y - osi.y) - (ICON_FULL_WIDTH * GZMTR_2024_SCALE) / 2.9;
                outer = Math.min(outer, d - ICON_STROKE * 1.1 * GZMTR_2024_SCALE);
                inner = Math.min(inner, d + ICON_STROKE * 1.1 * GZMTR_2024_SCALE);
            }
            // Clip the band and its hit target where the line’s post component paints the mouth.
            clipValues.push(SMOOTHNESS - outer);
            const bandOuter = centreline(station.x + point.x) - bandOuterPad;
            stationOuters.push(outer);
            bandOuters.push(bandOuter);
            innerLimits.push(
                Math.max(
                    -inner - GRID,
                    // Extend the white past the grey patch so their antialiased ends cannot form a hairline.
                    outer - SMOOTHNESS - 6 * GRID,
                    bandOuter - SMOOTHNESS - TRANSFER_RIM_WIDTH
                )
            );
        }
    }
    const unionValues: number[] = [];
    const outerValues: number[] = [];
    for (let j = 0; j < height; j++) {
        const j0 = Math.max(0, j - 1),
            j1 = Math.min(height - 1, j + 1);
        const spanY = j1 - j0 || 1;
        for (let i = 0; i < width; i++) {
            const index = j * width + i;
            const outer = stationOuters[index];
            const bandOuter = bandOuters[index];
            let union: number;
            if (Math.abs(outer - bandOuter) < SMOOTHNESS) {
                const i0 = Math.max(0, i - 1),
                    i1 = Math.min(width - 1, i + 1);
                const spanX = i1 - i0 || 1;
                const dxA = (stationOuters[j * width + i1] - stationOuters[j * width + i0]) / spanX;
                const dyA = (stationOuters[j1 * width + i] - stationOuters[j0 * width + i]) / spanY;
                const dxB = (bandOuters[j * width + i1] - bandOuters[j * width + i0]) / spanX;
                const dyB = (bandOuters[j1 * width + i] - bandOuters[j0 * width + i]) / spanY;
                const lenA = Math.hypot(dxA, dyA);
                const lenB = Math.hypot(dxB, dyB);
                let k = SMOOTHNESS;
                if (lenA > 1e-6 && lenB > 1e-6) {
                    const cos = (dxA * dxB + dyA * dyB) / (lenA * lenB);
                    // Attenuate blending smoothly to 0 as the two boundaries become tangent (cos -> 1),
                    // while keeping full SMOOTHNESS for turns >= 60° (cos <= 0.5).
                    if (cos > 0.5) {
                        const t = Math.max(0, Math.min(1, (1 - cos) / 0.5));
                        k = SMOOTHNESS * t * t * (3 - 2 * t);
                    }
                }
                union = smoothMin(outer, bandOuter, k);
            } else {
                union = Math.min(outer, bandOuter);
            }
            unionValues.push(-union);
            // Overlap the underlying shell/body slightly to avoid antialiasing cracks.
            outerValues.push(-Math.max(union, -outer - GRID, outer - SMOOTHNESS - 3 * GRID, bandOuter - SMOOTHNESS));
        }
    }
    // smoothMin's zero contour rounds the shoulder, but its magnitude is no
    // longer a Euclidean distance there. Measure from the fused outer boundary
    // before clipping the patch, so the white edge is its parallel curve.
    const rings = contourRings(unionValues, width, height, left, top);
    const innerValues: number[] = [];
    const range = TRANSFER_RIM_WIDTH + 2 * GRID;
    for (let j = 0; j < height; j++) {
        const row = rings.map(ring => distancesOnRow(ring, top + j * GRID, range));
        for (let i = 0; i < width; i++) {
            const index = j * width + i;
            const x = left + i * GRID;
            let distance = range;
            for (const sample of row) distance = Math.min(distance, Math.abs(sample(x)));
            const inset = (unionValues[index] > 0 ? distance : -distance) - TRANSFER_RIM_WIDTH;
            innerValues.push(Math.min(inset, -innerLimits[index]));
        }
    }
    // Sample the resolved centreline against the same station shell used for the clip.
    // The band is drawn from this explicit span so an exported SVG does not depend on
    // how each engine evaluates a long composite clip-path (WebKit leaves a grey stub).
    const visible = band.points.map(point => {
        const x = point.x - station.x;
        const y = point.y - station.y;
        let outer = reach;
        for (const shape of shapes) {
            if (shape.outer) {
                outer = Math.min(outer, distancesOnRow(shape.outer, y, reach)(x));
            } else {
                const pill =
                    Math.hypot(Math.max(0, Math.abs(x - shape.badge.x) - HALF_HEIGHT), y - shape.badge.y) - HALF_HEIGHT;
                outer = Math.min(outer, pill - STATION_OUTER_PAD);
            }
        }
        if (layoutMaxY > layoutMinY) {
            const dx = Math.abs(x - layoutMidX) - 12 * GZMTR_2024_SCALE;
            const dy = Math.max(layoutMinY - y, y - layoutMaxY);
            const bridge = Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(0, Math.max(dx, dy));
            outer = Math.min(outer, bridge);
        }
        if (osi) {
            const d = Math.hypot(x - osi.x, y - osi.y) - (ICON_FULL_WIDTH * GZMTR_2024_SCALE) / 2.9;
            outer = Math.min(outer, d - ICON_STROKE * 1.1 * GZMTR_2024_SCALE);
        }
        return outer > (badges.length > 1 ? SMOOTHNESS - 1.5 : SMOOTHNESS + 1.5);
    });

    let channel = '';
    let outerCap = '';
    let innerCap = '';
    if (badges.length > 1) {
        const points = band.points;
        const atEnd =
            Math.hypot(points[0].x - station.x, points[0].y - station.y) >=
            Math.hypot(points[points.length - 1].x - station.x, points[points.length - 1].y - station.y);
        let index = atEnd ? visible.lastIndexOf(true) : visible.indexOf(true);
        if (index >= 0) {
            index = atEnd ? Math.max(0, index - 1) : Math.min(points.length - 1, index + 1);
            const segment = [points[index]];
            let cursor = index;
            let remaining = SMOOTHNESS + 3.75 * GRID;
            while (remaining > 0) {
                const next = atEnd ? cursor - 1 : cursor + 1;
                if (next < 0 || next >= points.length) break;
                const dx = points[next].x - points[cursor].x;
                const dy = points[next].y - points[cursor].y;
                const distance = Math.hypot(dx, dy);
                if (distance > remaining) {
                    const t = remaining / distance;
                    segment.push(makePoint(points[cursor].x + dx * t, points[cursor].y + dy * t));
                    break;
                }
                segment.push(points[next]);
                remaining -= distance;
                cursor = next;
            }
            channel = `M ${segment
                .map(point => `${formatNumber(point.x - station.x)} ${formatNumber(point.y - station.y)}`)
                .join(' L ')}`;

            if (segment.length > 1) {
                const end = segment[segment.length - 1];
                const previous = segment[segment.length - 2];
                const dx = end.x - previous.x;
                const dy = end.y - previous.y;
                const length = Math.hypot(dx, dy) || 1;
                const tx = dx / length;
                const ty = dy / length;
                const nx = -ty;
                const ny = tx;
                // Close the cut end of the channel in whatever direction the band leaves the station.
                const cap = (width: number, extra: number) => {
                    const left = makePoint(end.x - nx * width, end.y - ny * width);
                    const right = makePoint(end.x + nx * width + tx * extra, end.y + ny * width + ty * extra);
                    const base = makePoint(end.x + nx * width, end.y + ny * width);
                    return `M ${formatNumber(left.x - station.x)} ${formatNumber(left.y - station.y)} L ${formatNumber(
                        right.x - station.x
                    )} ${formatNumber(right.y - station.y)} L ${formatNumber(base.x - station.x)} ${formatNumber(
                        base.y - station.y
                    )} Z`;
                };
                outerCap = cap(BAND_WIDTH / 2, BAND_WIDTH / 2);
                innerCap = cap(CHANNEL_WIDTH / 2, CHANNEL_WIDTH / 2);
            }
        }
    }

    return {
        clip: band.frame + ' ' + contourPath(clipValues, width, height, left + station.x, top + station.y),
        // A single-line pill keeps its own closed outline: the band stops outside it and
        // the mouth must not paint a grey bridge across the gap it has to show.
        outer: badges.length === 1 ? '' : contourPath(outerValues, width, height, left, top),
        inner: badges.length === 1 ? '' : contourPath(innerValues, width, height, left, top),
        visible,
        channel,
        outerCap,
        innerCap,
    };
}

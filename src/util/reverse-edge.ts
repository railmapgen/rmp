import { MultiDirectedGraph } from 'graphology';
import { EdgeAttributes, GraphAttributes, LineId, NodeAttributes } from '../constants/constants';
import { LinePathType } from '../constants/lines';
import { persistFreeformPoint, resolveFreeformPathAttributes } from '../components/svgs/lines/paths/freeform-model';

type TimelineGraph = MultiDirectedGraph<NodeAttributes, EdgeAttributes, GraphAttributes>;

/** Path types whose shape depends on the drawing direction. */
const startFromBasedTypes = [LinePathType.Diagonal, LinePathType.Perpendicular, LinePathType.RotatePerpendicular];

/**
 * Reverse a graph edge in place (A-B becomes B-A) while keeping the drawn shape identical.
 *
 * The visual path is generated from the source node towards the target node, so reversal
 * swaps the extremities and transforms the direction-sensitive path attributes:
 * - diagonal / perpendicular / rotate-perpendicular: `startFrom` flips and the offsets swap;
 * - ray-guided: start/end angles and offsets swap;
 * - bezier: endpoint offsets swap;
 * - freeform: chord-relative points are re-expressed against the reversed chord;
 * - simple (and unknown types) are direction-symmetric and need no change.
 *
 * Returns false when the edge is missing or is a self-loop.
 */
export const reverseGraphEdge = (graph: TimelineGraph, edgeId: LineId): boolean => {
    if (!graph.hasEdge(edgeId)) return false;
    const [source, target] = graph.extremities(edgeId) as [string, string];
    if (source === target) return false;

    const attrs = structuredClone(graph.getEdgeAttributes(edgeId));
    const pathAttrs = attrs[attrs.type] as Record<string, unknown> | undefined;
    if (pathAttrs && startFromBasedTypes.includes(attrs.type)) {
        // Diagonal measures its offsets from the drawn start/end (which always map to the
        // source/target), so they swap; perpendicular and rotate-perpendicular measure them
        // per node with a mode-dependent orientation, so only startFrom flips.
        pathAttrs.startFrom = pathAttrs.startFrom === 'to' ? 'from' : 'to';
        if (attrs.type === LinePathType.Diagonal) {
            const from = pathAttrs.offsetFrom;
            pathAttrs.offsetFrom = pathAttrs.offsetTo;
            pathAttrs.offsetTo = from;
        }
    } else if (pathAttrs && attrs.type === LinePathType.RayGuided) {
        const angle = pathAttrs.startAngle;
        pathAttrs.startAngle = pathAttrs.endAngle;
        pathAttrs.endAngle = angle;
        const from = pathAttrs.offsetFrom;
        pathAttrs.offsetFrom = pathAttrs.offsetTo;
        pathAttrs.offsetTo = from;
    } else if (pathAttrs && attrs.type === LinePathType.Bezier) {
        const offset = pathAttrs.sourceOffset;
        pathAttrs.sourceOffset = pathAttrs.targetOffset;
        pathAttrs.targetOffset = offset;
    } else if (pathAttrs && attrs.type === LinePathType.Freeform) {
        reverseFreeformAttrs(graph, source, target, pathAttrs as Record<string, any>);
    }

    graph.dropEdge(edgeId);
    graph.addEdgeWithKey(edgeId, target, source, attrs);
    return true;
};

const reverseFreeformAttrs = (graph: TimelineGraph, source: string, target: string, attrs: Record<string, any>) => {
    const sourceAttrs = graph.getNodeAttributes(source);
    const targetAttrs = graph.getNodeAttributes(target);
    const targetRelative = { x: targetAttrs.x - sourceAttrs.x, y: targetAttrs.y - sourceAttrs.y };
    const resolved = resolveFreeformPathAttributes(attrs, targetRelative);
    if (!resolved) return;

    // Resolved points are source-local to the old source; re-express them relative to the
    // new source (the old target) and persist them against the reversed chord.
    const newTargetRelative = { x: -targetRelative.x, y: -targetRelative.y };
    const points = [...resolved.points]
        .reverse()
        .map(point =>
            persistFreeformPoint({ x: point.x - targetRelative.x, y: point.y - targetRelative.y }, newTargetRelative)
        )
        .filter((point): point is NonNullable<typeof point> => !!point);
    if (points.length < 2) return;

    attrs.points = points;
    attrs.widthStops = [...(resolved.widthStops ?? [])].reverse().map(stop => ({ ...stop, t: 1 - stop.t }));
    const startCap = attrs.startCap;
    attrs.startCap = attrs.endCap;
    attrs.endCap = startCap;
};

import { MultiDirectedGraph } from 'graphology';
import { EdgeAttributes, GraphAttributes, Id, NodeAttributes } from '../constants/constants';
import {
    getInvalidParallelEntryIds,
    getTimelineParallelGroups,
    TimelineCameraEntry,
    TimelineCameraTargetBounds,
    TimelineEntry,
} from '../constants/timeline';
import { ConversionReport, deterministicEntryId } from './timeline-conversion-report';

type TimelineGraph = MultiDirectedGraph<NodeAttributes, EdgeAttributes, GraphAttributes>;

/**
 * The 16:9 camera viewport in graph units, mirroring video-export.ts
 * (CameraViewportBaseHeight 360 x CameraViewportZoom 40 / 100, 16:9).
 */
export const TIMELINE_CAMERA_VIEWPORT = { width: 256, height: 144 } as const;

/**
 * Generous per-node margin covering the visual footprint the map itself does not
 * model as coordinates: node radius, station names, badges and icon extensions.
 * Matches the ±50 units the video exporter's own overview framing uses.
 */
const ELEMENT_VISUAL_MARGIN = 50;

export const unionBounds = (
    a: TimelineCameraTargetBounds,
    b: TimelineCameraTargetBounds
): TimelineCameraTargetBounds => ({
    xMin: Math.min(a.xMin, b.xMin),
    yMin: Math.min(a.yMin, b.yMin),
    xMax: Math.max(a.xMax, b.xMax),
    yMax: Math.max(a.yMax, b.yMax),
});

export const boundsContain = (
    outer: TimelineCameraTargetBounds,
    inner: TimelineCameraTargetBounds,
    tolerance = 0
): boolean =>
    outer.xMin - tolerance <= inner.xMin &&
    outer.yMin - tolerance <= inner.yMin &&
    outer.xMax + tolerance >= inner.xMax &&
    outer.yMax + tolerance >= inner.yMax;

export const boundsIntersectionArea = (a: TimelineCameraTargetBounds, b: TimelineCameraTargetBounds): number => {
    const width = Math.min(a.xMax, b.xMax) - Math.max(a.xMin, b.xMin);
    const height = Math.min(a.yMax, b.yMax) - Math.max(a.yMin, b.yMin);
    return width > 0 && height > 0 ? width * height : 0;
};

export const boundsArea = (bounds: TimelineCameraTargetBounds): number =>
    Math.max(0, bounds.xMax - bounds.xMin) * Math.max(0, bounds.yMax - bounds.yMin);

export const boundsIoU = (a: TimelineCameraTargetBounds, b: TimelineCameraTargetBounds): number => {
    const intersection = boundsIntersectionArea(a, b);
    const union = boundsArea(a) + boundsArea(b) - intersection;
    return union > 0 ? intersection / union : 0;
};

/** Zoom that fits the bounds into the 16:9 camera viewport with the requested padding. */
export const getFitZoomForBounds = (bounds: TimelineCameraTargetBounds, paddingRatio = 0.1): number => {
    const width = Math.max(bounds.xMax - bounds.xMin, 1);
    const height = Math.max(bounds.yMax - bounds.yMin, 1);
    const padding = Math.max(0, paddingRatio);
    return Math.min(
        (TIMELINE_CAMERA_VIEWPORT.width / (width * (1 + padding))) * 100,
        (TIMELINE_CAMERA_VIEWPORT.height / (height * (1 + padding))) * 100
    );
};

/** Zoom that fits every node of the graph (the overview framing) into the viewport. */
export const getGraphContentBounds = (graph: TimelineGraph): TimelineCameraTargetBounds | undefined => {
    if (!graph.order) return undefined;
    const bounds = { xMin: Infinity, yMin: Infinity, xMax: -Infinity, yMax: -Infinity };
    graph.forEachNode((_id, attrs) => {
        bounds.xMin = Math.min(bounds.xMin, attrs.x - ELEMENT_VISUAL_MARGIN);
        bounds.xMax = Math.max(bounds.xMax, attrs.x + ELEMENT_VISUAL_MARGIN);
        bounds.yMin = Math.min(bounds.yMin, attrs.y - ELEMENT_VISUAL_MARGIN);
        bounds.yMax = Math.max(bounds.yMax, attrs.y + ELEMENT_VISUAL_MARGIN);
    });
    return bounds;
};

export const getGraphOverviewZoom = (graph: TimelineGraph): number =>
    getFitZoomForBounds(getGraphContentBounds(graph) ?? { xMin: 0, yMin: 0, xMax: 1, yMax: 1 }, 0.12);

/**
 * Visual bounding box of the referenced elements: node radius/name/badge/icon
 * extents via the shared margin, edge endpoints (which contain their control
 * points and line widths) via their endpoints. `resolvePosition` lets callers
 * supply keyframed or pre-exit positions.
 */
export const estimateTimelineElementsBounds = (
    graph: TimelineGraph,
    refIds: readonly Id[],
    resolvePosition?: (refId: Id) => { x: number; y: number } | undefined
): TimelineCameraTargetBounds | undefined => {
    const bounds = { xMin: Infinity, yMin: Infinity, xMax: -Infinity, yMax: -Infinity };
    let count = 0;
    const consider = (x: number, y: number) => {
        count++;
        bounds.xMin = Math.min(bounds.xMin, x - ELEMENT_VISUAL_MARGIN);
        bounds.xMax = Math.max(bounds.xMax, x + ELEMENT_VISUAL_MARGIN);
        bounds.yMin = Math.min(bounds.yMin, y - ELEMENT_VISUAL_MARGIN);
        bounds.yMax = Math.max(bounds.yMax, y + ELEMENT_VISUAL_MARGIN);
    };
    for (const refId of refIds) {
        const resolved = resolvePosition?.(refId);
        if (graph.hasNode(refId)) {
            const attrs = graph.getNodeAttributes(refId);
            consider(resolved?.x ?? attrs.x, resolved?.y ?? attrs.y);
        } else if (graph.hasEdge(refId)) {
            const [source, target] = graph.extremities(refId);
            const sourceAttrs = graph.getNodeAttributes(source);
            const targetAttrs = graph.getNodeAttributes(target);
            consider(resolved?.x ?? sourceAttrs.x, resolved?.y ?? sourceAttrs.y);
            consider(targetAttrs.x, targetAttrs.y);
        }
    }
    return count > 0 ? bounds : undefined;
};

/**
 * Validation gate for converters: illegal withPrevious flags are never silently
 * trusted. Each violation is reported and the scheduler falls back to serial
 * playback for that entry.
 */
export const reportParallelGroupIssues = (track: readonly TimelineEntry[], report: ConversionReport): number => {
    const issues = getInvalidParallelEntryIds(track);
    for (const [entryId, issue] of issues) {
        report.warnings.push({
            code: `parallel.${issue}`,
            message: `Invalid withPrevious flag (${issue}) was ignored; the entry plays serially.`,
            ref: entryId,
        });
    }
    return issues.size;
};

const isElementEntryLike = (entry: TimelineEntry): entry is Extract<TimelineEntry, { kind: 'node' | 'edge' }> =>
    entry.kind === 'node' || entry.kind === 'edge';

/** Last authored keyframe position of a node before `beforeIndex`, else undefined. */
const keyframedPositionBefore = (
    track: readonly TimelineEntry[],
    refId: Id,
    beforeIndex: number
): { x: number; y: number } | undefined => {
    for (let index = Math.min(beforeIndex, track.length) - 1; index >= 0; index--) {
        const entry = track[index];
        if (entry.kind === 'keyframe' && entry.refId === refId) return { x: entry.x, y: entry.y };
    }
    return undefined;
};

export interface ParallelCameraPlanningOptions {
    /** Deterministic entry id prefix, typically the converter's ('rmh', 'barc'). */
    idPrefix: string;
    cameraSeconds?: number;
    paddingRatio?: number;
}

export interface ParallelCameraPlanningResult {
    track: TimelineEntry[];
    plannedGroups: number;
    mergedFocuses: number;
    keptFocuses: number;
    degradedOverviews: number;
    /** Where entries were inserted: index in the pre-planning track, entry count. */
    insertions: { index: number; count: number }[];
}

const INSERTED_CAMERA_SECONDS = 3;
const KEEP_FOCUS_IOU = 0.5;
const MERGE_FOCUS_IOU = 0.25;

/**
 * 改动二: guarantee the viewport for every explicit parallel group. Before each
 * group's first entry a focus camera is inserted whose target covers the union
 * of the members' visual bounds; the group plays without viewport motion.
 * A focus that already covers the group is kept; adjacent similar focuses merge
 * their bounds; large jumps insert overview first to stay alternation-legal.
 * Groups wider than the whole graph content degrade to overview and are
 * reported as camera.tooWide instead of being silently cropped.
 */
export const planParallelGroupCameras = (
    track: TimelineEntry[],
    graph: TimelineGraph,
    report: ConversionReport,
    options: ParallelCameraPlanningOptions
): ParallelCameraPlanningResult => {
    const result: ParallelCameraPlanningResult = {
        track,
        plannedGroups: 0,
        mergedFocuses: 0,
        keptFocuses: 0,
        degradedOverviews: 0,
        insertions: [],
    };
    const groups = getTimelineParallelGroups(track).filter(group => group.memberIndexes.length > 1);
    if (!groups.length) return result;

    const cameraSeconds = options.cameraSeconds ?? INSERTED_CAMERA_SECONDS;
    const paddingRatio = options.paddingRatio ?? 0.1;
    const overviewBounds = getGraphContentBounds(graph);
    const overviewZoom = getGraphOverviewZoom(graph);
    const resultTrack: TimelineEntry[] = [];
    let groupCursor = 0;
    let lastMode: 'overview' | 'focus' | undefined;
    let lastFocusEntry: TimelineCameraEntry | undefined;

    const memberIds = (group: (typeof groups)[number]): Id[] =>
        group.memberIndexes
            .map(index => track[index])
            .filter(isElementEntryLike)
            .map(entry => entry.refId);

    track.forEach((entry, index) => {
        const group = groups[groupCursor];
        if (group && index === group.leaderIndex) {
            groupCursor++;
            const refIds = memberIds(group);
            const bounds = estimateTimelineElementsBounds(graph, refIds, refId =>
                // Exit groups frame where elements were before leaving; keyframed
                // members use their most recent keyframe position.
                keyframedPositionBefore(track, refId, group.leaderIndex)
            );
            if (!bounds) {
                report.warnings.push({
                    code: 'camera.target-unresolvable',
                    message: 'A parallel group bounds could not be resolved; no group camera was planned.',
                    ref: refIds.join(','),
                });
                resultTrack.push(entry);
                return;
            }
            if (
                !overviewBounds ||
                boundsContain(bounds, overviewBounds, 1) ||
                getFitZoomForBounds(bounds, paddingRatio) < overviewZoom
            ) {
                // The group spans the entire map content (or beyond): a focus would
                // frame everything anyway, so fall back to overview instead of a
                // zoom that cannot honour the padding.
                if (lastMode !== 'overview') {
                    resultTrack.push({
                        id: deterministicEntryId(options.idPrefix, 'plan-overview', String(index)),
                        kind: 'camera',
                        mode: 'overview',
                        duration: cameraSeconds,
                    });
                    result.insertions.push({ index, count: 1 });
                }
                lastMode = 'overview';
                lastFocusEntry = undefined;
                result.degradedOverviews++;
                report.warnings.push({
                    code: 'camera.tooWide',
                    message: 'A parallel group is wider than the map; the camera degrades to overview.',
                    ref: refIds.join(','),
                });
                resultTrack.push(entry);
                return;
            }
            const focusEntry = lastFocusEntry;
            const previousBounds = focusEntry?.target?.bounds;
            if (lastMode === 'focus' && focusEntry?.target && previousBounds) {
                if (boundsIoU(previousBounds, bounds) >= KEEP_FOCUS_IOU || boundsContain(previousBounds, bounds, 1)) {
                    // The current focus already frames this group; reuse it untouched.
                    result.keptFocuses++;
                    resultTrack.push(entry);
                    return;
                }
                if (boundsIoU(previousBounds, bounds) >= MERGE_FOCUS_IOU) {
                    // Adjacent groups share most of their view: widen the existing
                    // focus instead of stacking another transition.
                    focusEntry.target = {
                        ...focusEntry.target,
                        bounds: unionBounds(previousBounds, bounds),
                        refIds: [...new Set([...focusEntry.target.refIds, ...refIds])],
                    };
                    result.mergedFocuses++;
                    resultTrack.push(entry);
                    return;
                }
            }
            if (lastMode !== 'overview') {
                // A focus may not follow a focus (or open the track): an overview
                // first keeps the camera sequence legal.
                resultTrack.push({
                    id: deterministicEntryId(options.idPrefix, 'plan-overview', String(index)),
                    kind: 'camera',
                    mode: 'overview',
                    duration: cameraSeconds,
                });
            }
            const focus: TimelineCameraEntry = {
                id: deterministicEntryId(options.idPrefix, 'plan-focus', String(index)),
                kind: 'camera',
                mode: 'focus',
                duration: cameraSeconds,
                target: { refIds, bounds, paddingRatio },
            };
            resultTrack.push(focus);
            result.insertions.push({ index, count: lastMode !== 'overview' ? 2 : 1 });
            lastMode = 'focus';
            lastFocusEntry = focus;
            result.plannedGroups++;
        }
        resultTrack.push(entry);
        if (entry.kind === 'camera') {
            lastMode = entry.mode;
            lastFocusEntry = entry.mode === 'focus' ? entry : undefined;
        }
    });

    result.track = resultTrack;
    return result;
};

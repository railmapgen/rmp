import { MultiDirectedGraph } from 'graphology';
import { SerializedGraph } from 'graphology-types';
import { EdgeAttributes, GraphAttributes, LineId, NodeAttributes } from '../constants/constants';
import {
    createEmptyTimelineDocument,
    isElementEntry,
    TIMELINE_CAMERA_SECONDS,
    TIMELINE_DOCUMENT_VERSION,
    TimelineDocument,
    TimelineEntry,
    TimelineLabelEntry,
} from '../constants/timeline';
import { getTimelineOverlayModules } from '../constants/timeline-overlays';
import type { TimelineProjectRevision } from '../timeline/timeline-project';
import { normalizeMapStyle, DEFAULT_MAP_STYLE } from '../map/map-style';
import {
    ArchiveElementEvent,
    ConversionReport,
    createConversionReport,
    deterministicEntryId,
} from './archive-conversion';
import { fetchImageAsBase64 } from './image';
import { compileElementEvents, applyInsertions } from './barc-timeline';
import { reportParallelGroupIssues } from './timeline-camera-planning';
import { filterTimelineTrack } from './timeline';
import { populateTimelineFromLineInformation } from './timeline-line-import';
import { reconcileLineDefinitions } from './line-definitions';
import { upgradeWithoutBackup } from './save';
import { createVideoTimelinePlayback } from './video-export/video-export-timeline';

type TimelineGraph = MultiDirectedGraph<NodeAttributes, EdgeAttributes, GraphAttributes>;

// ---------------------------------------------------------------------------
// RMH legacy timeline models (doc §2.1). Structural types only.
// ---------------------------------------------------------------------------

interface RmhNodeDiff {
    id: string;
    action: 'add' | 'remove' | 'update';
    attrs?: Record<string, unknown>;
}

interface RmhEdgeDiff {
    id: string;
    action: 'add' | 'remove' | 'update';
    attrs?: Record<string, unknown>;
    source?: string;
    target?: string;
}

interface RmhTimelineDiff {
    time: number;
    nodes?: RmhNodeDiff[];
    edges?: RmhEdgeDiff[];
    graph?: unknown[];
}

interface RmhActionRow {
    actionType: 'open' | 'close' | 'overview' | 'wait' | 'focus';
    actionLineId?: string;
    actionDuration?: number;
    nodeAnimationDuration?: number;
    quickComplete?: boolean;
    withPrevious?: boolean;
    closeNodeStyles?: Record<string, unknown>;
}

interface RmhDateRow {
    startTime: number;
    endTime: number;
    date?: string;
    badgeText?: string;
    badgeBgColor?: string;
    remark?: string;
}

interface RmhLineElement {
    id: string;
    reverse?: boolean;
    simultaneous?: boolean;
    version?: number;
}

interface RmhTimelineLine {
    groupId?: number;
    text?: string;
    elements?: RmhLineElement[];
}

interface RmhTimeline {
    enabled: boolean;
    totalDuration?: number;
    currentTime?: number;
    dateRows?: RmhDateRow[];
    groups?: { bgColor?: string; text?: string }[];
    lines?: RmhTimelineLine[];
    actionRows?: RmhActionRow[];
    diffs?: RmhTimelineDiff[];
    baseGraph?: SerializedGraph<NodeAttributes, EdgeAttributes, GraphAttributes>;
}

interface RmhSave {
    version: number;
    graph: SerializedGraph<NodeAttributes, EdgeAttributes, GraphAttributes>;
    mapEnabled?: boolean;
    mapStyle?: unknown;
    svgViewBoxZoom?: number;
    svgViewBoxMin?: { x: number; y: number };
    images?: { id: string; base64: string }[];
    timeline?: RmhTimeline;
}

export interface RmhToRmcOptions {
    fps?: number;
    cameraZoom?: 1 | 2 | 4 | 8 | 16;
    applyLineInformation?: boolean;
}

export interface RmhConversionResult {
    name: string;
    revision: TimelineProjectRevision;
    assets: { id: string; kind: 'image' | 'audio'; blob: Blob; name?: string }[];
    report: ConversionReport;
}

/** Animation-only RMH edge/node attributes never enter appearance snapshots (doc §4.3 rule 4). */
const ANIMATION_ATTRS = ['isDrawing', 'appearDirection', 'disappearDirection', 'mileage', 'autoFillMileage'];

const cleanAppearance = (
    attrs: Record<string, unknown> | undefined
): { attrs: Record<string, unknown> } | undefined => {
    if (!attrs) return undefined;
    const cleaned = { ...attrs };
    delete cleaned.visible;
    for (const key of ANIMATION_ATTRS) delete cleaned[key];
    return { attrs: cleaned };
};

/** §4.2: baseGraph, else reverse-diff reconstruction, else the final graph. */
export const resolveBaseGraph = (
    old: RmhTimeline,
    finalGraph: TimelineGraph,
    report: ConversionReport
): TimelineGraph => {
    if (old.baseGraph && Array.isArray(old.baseGraph.nodes) && Array.isArray(old.baseGraph.edges)) {
        const graph = new MultiDirectedGraph<NodeAttributes, EdgeAttributes, GraphAttributes>();
        graph.import(old.baseGraph);
        return graph;
    }
    if (old.diffs?.length) {
        const reconstructed = reconstructBase(finalGraph, old.diffs);
        if (reconstructed !== 'FAILED') return reconstructed;
        report.warnings.push({
            code: 'base-graph-irreversible',
            message:
                'The base graph could not be reconstructed from diffs; the final graph is used instead and unexplained diffs are dropped.',
        });
    }
    return finalGraph;
};

/** §4.2 reconstructBase: reverse-apply diffs (time descending). 'FAILED' when not reversible. */
export const reconstructBase = (finalGraph: TimelineGraph, diffs: RmhTimelineDiff[]): TimelineGraph | 'FAILED' => {
    const graph = finalGraph.copy();
    const ordered = [...diffs].sort((a, b) => b.time - a.time);
    for (const diff of ordered) {
        for (const edgeDiff of diff.edges ?? []) {
            if (edgeDiff.action === 'add') {
                if (graph.hasEdge(edgeDiff.id)) graph.dropEdge(edgeDiff.id);
            } else if (edgeDiff.action === 'remove') {
                const source = edgeDiff.source ?? (edgeDiff.attrs as { source?: string } | undefined)?.source;
                const target = edgeDiff.target ?? (edgeDiff.attrs as { target?: string } | undefined)?.target;
                if (!source || !target || !edgeDiff.attrs) return 'FAILED';
                graph.addDirectedEdge(edgeDiff.id, source, target, structuredClone(edgeDiff.attrs) as EdgeAttributes);
            } else {
                return 'FAILED'; // the previous value was never saved, so updates are irreversible
            }
        }
        for (const nodeDiff of diff.nodes ?? []) {
            if (nodeDiff.action === 'add') {
                if (graph.hasNode(nodeDiff.id)) graph.dropNode(nodeDiff.id);
            } else if (nodeDiff.action === 'remove') {
                if (!nodeDiff.attrs) return 'FAILED';
                graph.addNode(nodeDiff.id, structuredClone(nodeDiff.attrs) as NodeAttributes);
            } else {
                return 'FAILED';
            }
        }
    }
    return graph;
};

/** §4.2: the project graph must be the union of base ∪ final ∪ diffs with visible forced on. */
const buildUnionGraph = (base: TimelineGraph, finalGraph: TimelineGraph, diffs: RmhTimelineDiff[]): TimelineGraph => {
    const union = finalGraph.copy();
    for (const nodeId of base.nodes()) {
        if (!union.hasNode(nodeId)) {
            union.addNode(nodeId, structuredClone(base.getNodeAttributes(nodeId)) as NodeAttributes);
        }
    }
    for (const edgeId of base.edges()) {
        if (!union.hasEdge(edgeId)) {
            union.addDirectedEdgeWithKey(
                edgeId,
                base.source(edgeId),
                base.target(edgeId),
                structuredClone(base.getEdgeAttributes(edgeId)) as EdgeAttributes
            );
        }
    }
    for (const diff of diffs) {
        for (const nodeDiff of diff.nodes ?? []) {
            if (nodeDiff.action !== 'remove' && nodeDiff.attrs && !union.hasNode(nodeDiff.id)) {
                union.addNode(nodeDiff.id, structuredClone(nodeDiff.attrs) as NodeAttributes);
            }
        }
        for (const edgeDiff of diff.edges ?? []) {
            if (edgeDiff.action !== 'remove' && !union.hasEdge(edgeDiff.id)) {
                const source = edgeDiff.source ?? (edgeDiff.attrs as { source?: string } | undefined)?.source;
                const target = edgeDiff.target ?? (edgeDiff.attrs as { target?: string } | undefined)?.target;
                if (source && target && union.hasNode(source) && union.hasNode(target) && edgeDiff.attrs) {
                    union.addDirectedEdgeWithKey(
                        edgeDiff.id,
                        source,
                        target,
                        structuredClone(edgeDiff.attrs) as EdgeAttributes
                    );
                }
            }
        }
    }
    for (const nodeId of union.nodes()) union.setNodeAttribute(nodeId, 'visible', true);
    for (const edgeId of union.edges()) union.setEdgeAttribute(edgeId, 'visible', true);
    return union;
};

/** §4.3: drawing order from timeline.lines; elements outside any line sort last by id. */
const buildOrderMap = (old: RmhTimeline): Map<string, number> => {
    const orderMap = new Map<string, number>();
    let order = 0;
    for (const line of old.lines ?? []) {
        for (const element of line.elements ?? []) {
            if (!orderMap.has(element.id)) orderMap.set(element.id, order);
            order++;
        }
    }
    return orderMap;
};

/** §4.3: replay diffs as a state machine over the base graph. */
export const extractEvents = (
    base: TimelineGraph,
    diffs: RmhTimelineDiff[],
    orderMap: Map<string, number>,
    report: ConversionReport
): ArchiveElementEvent[] => {
    const state = base.copy();
    const events: ArchiveElementEvent[] = [];
    const orderOf = (id: string) => orderMap.get(id) ?? Number.MAX_SAFE_INTEGER;

    // Elements visible at t=0 must enter at 0, otherwise RMC will never show them.
    for (const nodeId of base.nodes()) {
        if (base.getNodeAttribute(nodeId, 'visible') !== false) {
            events.push({
                at: 0,
                type: 'enter',
                refKind: 'node',
                refId: nodeId,
                showAnimation: true,
                order: orderOf(nodeId),
            });
        }
    }
    for (const edgeId of base.edges()) {
        if (base.getEdgeAttribute(edgeId, 'visible') !== false) {
            events.push({
                at: 0,
                type: 'enter',
                refKind: 'edge',
                refId: edgeId,
                showAnimation: true,
                order: orderOf(edgeId),
            });
        }
    }

    const nodeDiff = (diff: RmhTimelineDiff, nd: RmhNodeDiff) => {
        const t = diff.time;
        switch (nd.action) {
            case 'add': {
                const attrs = (nd.attrs ?? {}) as NodeAttributes;
                if (!state.hasNode(nd.id)) state.addNode(nd.id, structuredClone(attrs));
                const event: ArchiveElementEvent = {
                    at: t,
                    type: 'enter',
                    refKind: 'node',
                    refId: nd.id,
                    appearance: cleanAppearance(attrs),
                    showAnimation: (attrs as { isDrawing?: boolean }).isDrawing !== false,
                    order: orderOf(nd.id),
                };
                events.push(event);
                break;
            }
            case 'remove': {
                if (state.hasNode(nd.id)) state.dropNode(nd.id);
                events.push({ at: t, type: 'exit', refKind: 'node', refId: nd.id, order: orderOf(nd.id) });
                break;
            }
            case 'update': {
                if (!state.hasNode(nd.id)) {
                    report.dropped.push({ reason: 'update-missing-element', ref: nd.id, at: t });
                    break;
                }
                const before = state.getNodeAttributes(nd.id) as Record<string, unknown>;
                const after = { ...before, ...(nd.attrs ?? {}) };
                const beforeVisible = before.visible !== false;
                const afterVisible = after.visible !== false;
                if (beforeVisible && !afterVisible) {
                    events.push({ at: t, type: 'exit', refKind: 'node', refId: nd.id, order: orderOf(nd.id) });
                } else if (!beforeVisible && afterVisible) {
                    events.push({
                        at: t,
                        type: 'enter',
                        refKind: 'node',
                        refId: nd.id,
                        appearance: cleanAppearance(after),
                        showAnimation: (after as { isDrawing?: boolean }).isDrawing !== false,
                        order: orderOf(nd.id),
                    });
                } else if (nd.attrs && Object.keys(nd.attrs).length > 0) {
                    // version switches and attribute changes become position/appearance keyframes (§4.3 rule 8)
                    events.push({
                        at: t,
                        type: 'keyframe',
                        refKind: 'node',
                        refId: nd.id,
                        appearance: cleanAppearance(after),
                        x: after.x as number,
                        y: after.y as number,
                        order: orderOf(nd.id),
                    });
                }
                state.mergeNodeAttributes(nd.id, after as NodeAttributes);
                break;
            }
        }
    };

    const edgeDiff = (diff: RmhTimelineDiff, ed: RmhEdgeDiff) => {
        const t = diff.time;
        switch (ed.action) {
            case 'add': {
                const attrs = (ed.attrs ?? {}) as EdgeAttributes;
                const source = ed.source ?? (attrs as unknown as { source?: string }).source;
                const target = ed.target ?? (attrs as unknown as { target?: string }).target;
                if (!state.hasEdge(ed.id) && source && target && state.hasNode(source) && state.hasNode(target)) {
                    state.addDirectedEdgeWithKey(ed.id, source, target, structuredClone(attrs));
                } else if (!state.hasEdge(ed.id)) {
                    report.dropped.push({ reason: 'edge-add-without-endpoints', ref: ed.id, at: t });
                    break;
                }
                events.push({
                    at: t,
                    type: 'enter',
                    refKind: 'edge',
                    refId: ed.id,
                    appearance: cleanAppearance(attrs),
                    showAnimation: (attrs as unknown as { isDrawing?: boolean }).isDrawing !== false,
                    order: orderOf(ed.id),
                });
                break;
            }
            case 'remove': {
                if (state.hasEdge(ed.id)) state.dropEdge(ed.id);
                events.push({ at: t, type: 'exit', refKind: 'edge', refId: ed.id, order: orderOf(ed.id) });
                break;
            }
            case 'update': {
                if (!state.hasEdge(ed.id)) {
                    report.dropped.push({ reason: 'update-missing-element', ref: ed.id, at: t });
                    break;
                }
                const before = state.getEdgeAttributes(ed.id) as Record<string, unknown>;
                const after = { ...before, ...(ed.attrs ?? {}) };
                const beforeVisible = before.visible !== false;
                const afterVisible = after.visible !== false;
                const endpointsChanged =
                    (ed.source !== undefined && ed.source !== state.source(ed.id)) ||
                    (ed.target !== undefined && ed.target !== state.target(ed.id));
                if (endpointsChanged) {
                    // RMC cannot keyframe endpoints; exit + re-enter on the same id (§4.3 rule 5)
                    events.push({ at: t, type: 'exit', refKind: 'edge', refId: ed.id, order: orderOf(ed.id) });
                    events.push({
                        at: t,
                        type: 'enter',
                        refKind: 'edge',
                        refId: ed.id,
                        appearance: cleanAppearance(after),
                        showAnimation: true,
                        order: orderOf(ed.id),
                    });
                    if (ed.source) state.setEdgeSource(ed.id, ed.source);
                    if (ed.target) state.setEdgeTarget(ed.id, ed.target);
                } else if (beforeVisible && !afterVisible) {
                    events.push({ at: t, type: 'exit', refKind: 'edge', refId: ed.id, order: orderOf(ed.id) });
                } else if (!beforeVisible && afterVisible) {
                    events.push({
                        at: t,
                        type: 'enter',
                        refKind: 'edge',
                        refId: ed.id,
                        appearance: cleanAppearance(after),
                        showAnimation: (after as unknown as { isDrawing?: boolean }).isDrawing !== false,
                        order: orderOf(ed.id),
                    });
                } else if (nd_attrsMeaningful(ed.attrs)) {
                    events.push({
                        at: t,
                        type: 'keyframe',
                        refKind: 'edge',
                        refId: ed.id,
                        appearance: cleanAppearance(after),
                        order: orderOf(ed.id),
                    });
                }
                state.mergeEdgeAttributes(ed.id, after as EdgeAttributes);
                break;
            }
        }
    };

    const nd_attrsMeaningful = (attrs: Record<string, unknown> | undefined) => !!attrs && Object.keys(attrs).length > 0;

    for (const diff of [...(diffs ?? [])].sort((a, b) => a.time - b.time)) {
        for (const nd of [...(diff.nodes ?? [])].sort((a, b) => a.id.localeCompare(b.id))) nodeDiff(diff, nd);
        for (const ed of [...(diff.edges ?? [])].sort((a, b) => a.id.localeCompare(b.id))) edgeDiff(diff, ed);
        for (const change of diff.graph ?? []) {
            report.warnings.push({
                code: 'graph-level-diff',
                message: 'Graph-level diffs (line definitions) do not produce timeline entries.',
                ref: String((change as { id?: string })?.id ?? ''),
            });
        }
    }
    return events;
};

interface ScheduledAction {
    row: RmhActionRow;
    start: number;
    end: number;
}

/** Local approximation of RMH's scheduleActionRows (doc §4.5); recorded as approximated. */
const scheduleActionRows = (rows: RmhActionRow[], report: ConversionReport): ScheduledAction[] => {
    report.approximated.push({
        feature: 'actionRows schedule',
        strategy: 'durations use actionDuration with a 2s default and withPrevious inherits the previous start',
    });
    let prevEnd = 0;
    let prevStart = 0;
    return rows.map(row => {
        const duration =
            row.actionDuration ??
            (row.actionType === 'overview' || row.actionType === 'focus' ? TIMELINE_CAMERA_SECONDS : 2);
        const start = row.withPrevious ? prevStart : prevEnd;
        const end = start + duration;
        prevStart = start;
        prevEnd = end;
        return { row, start, end };
    });
};

interface AnchorPoint {
    time: number;
    target: number;
}

interface ActionInsertion {
    index: number;
    entries: TimelineEntry[];
    placeholderId?: string;
    target: number;
}

/** §4.5: ActionRows -> camera/pause entries; every row becomes an alignment anchor at its scheduled start (§4.6). */
const buildActionInsertions = (
    schedule: ScheduledAction[],
    entryIndexByEvent: Map<ArchiveElementEvent, number>,
    sortedEvents: ArchiveElementEvent[],
    targetTotal: number | undefined
): { insertions: ActionInsertion[]; anchors: AnchorPoint[] } => {
    const indexOfTime = (time: number) => {
        let best = 0;
        for (const event of sortedEvents) {
            const index = entryIndexByEvent.get(event);
            if (index !== undefined && event.at <= time) best = index;
        }
        return best;
    };
    const insertions: ActionInsertion[] = [];
    const anchors: AnchorPoint[] = [];
    schedule.forEach((action, i) => {
        const { row, start } = action;
        const index = indexOfTime(start);
        const entries: TimelineEntry[] = [];
        if (row.actionType === 'overview') {
            entries.push({
                id: deterministicEntryId('rmh', 'camera', 'overview', String(i)),
                kind: 'camera',
                mode: 'overview',
                duration: TIMELINE_CAMERA_SECONDS,
            });
        } else if (row.actionType === 'focus') {
            entries.push({
                id: deterministicEntryId('rmh', 'camera', 'focus', String(i)),
                kind: 'camera',
                mode: 'focus',
                duration: TIMELINE_CAMERA_SECONDS,
            });
        }
        // Every row gets an addressable zero-duration pause whose padding carries the
        // cumulative duration past the row's scheduled start (doc §4.6).
        const pauseId = deterministicEntryId('rmh', 'anchorPause', String(i));
        entries.push({ id: pauseId, kind: 'pause', position: 'after', duration: 0 });
        const placeholderId = pauseId;
        insertions.push({ index, entries, placeholderId, target: start });
        anchors.push({ time: start, target: start });
    });
    if (targetTotal !== undefined) {
        // Trailing anchor: the last pause pads the video out to timeline.totalDuration.
        const pauseId = deterministicEntryId('rmh', 'anchorPause', 'total');
        insertions.push({
            index: sortedEvents.length > 0 ? Number.MAX_SAFE_INTEGER : 0,
            entries: [{ id: pauseId, kind: 'pause', position: 'after', duration: 0 }],
            placeholderId: pauseId,
            target: targetTotal,
        });
        anchors.push({ time: targetTotal, target: targetTotal });
    }
    return { insertions, anchors };
};

/**
 * RMH lines[].elements[].simultaneous marks elements that draw together with the
 * previous element of the same line. They compile as withPrevious followers,
 * keeping each element's own showAnimation instead of the previous
 * "first animates, the rest appear instantly" approximation.
 */
export const buildSimultaneousFollowers = (old: RmhTimeline): Set<string> => {
    const followers = new Set<string>();
    for (const line of old.lines ?? []) {
        let hasPreviousElement = false;
        for (const element of line.elements ?? []) {
            if (element.simultaneous === true && hasPreviousElement) followers.add(element.id);
            hasPreviousElement = true;
        }
    }
    return followers;
};

export const applySimultaneousGroups = (
    track: TimelineEntry[],
    followers: Set<string>,
    report: ConversionReport
): TimelineEntry[] => {
    if (!followers.size) return track;
    let applied = 0;
    const next = track.map((entry, index) => {
        if (
            !isElementEntry(entry) ||
            entry.phase !== 'enter' ||
            !followers.has(entry.refId) ||
            entry.kind !== 'node' ||
            !entry.refId.startsWith('stn_')
        )
            return entry;
        const previous = track[index - 1];
        // A follower must directly follow another element entry; otherwise the
        // flag would be invalid, so the element plays serially instead.
        if (!previous || !isElementEntry(previous)) return entry;
        applied++;
        return { ...entry, withPrevious: true };
    });
    if (applied > 0) {
        report.approximated.push({
            feature: 'simultaneous groups',
            strategy: `${applied} element(s) compiled as withPrevious parallel groups, each keeping its own showAnimation`,
        });
        return next;
    }
    return track;
};

/**
 * §4.7 heuristic fallback: actionRows never generate diffs by themselves, so an
 * archive without reliable diffs still needs element events. A run of
 * "withPrevious" actions is interleaved by element POSITION, not emitted as
 * whole lines: A1,B1,C1 (stations may join the parallel group), A2,B2,C2
 * (lines stay serial), A3,B3,C3, ... This preserves the order RMH draws its
 * simultaneous lines while keeping station-only parallel semantics.
 * quickComplete synthesized entries carry showAnimation=false directly.
 */
export const synthesizeMissingEvents = (
    old: RmhTimeline,
    schedule: ScheduledAction[],
    events: ArchiveElementEvent[],
    graph: TimelineGraph,
    report: ConversionReport
): number => {
    const lines = old.lines ?? [];
    if (!lines.length || !schedule.length) return 0;
    const covered = new Set(
        events.filter(event => event.type === 'enter' || event.type === 'exit').map(event => event.refId)
    );
    const emitted = new Set<string>();
    const refCount = new Map<string, number>();
    let synthesized = 0;

    const emit = (
        row: RmhActionRow,
        start: number,
        id: string,
        position: number,
        actionIndex: number,
        withPrevious: boolean
    ) => {
        if (covered.has(id)) return;
        const key = `${start}:${id}`;
        if (emitted.has(key)) return;
        const refKind = graph.hasNode(id) ? 'node' : 'edge';
        const type: 'enter' | 'exit' = row.actionType === 'open' ? 'enter' : 'exit';
        const count = refCount.get(id) ?? 0;
        if ((type === 'enter' && count > 0) || (type === 'exit' && count === 0)) return;
        emitted.add(key);
        events.push({
            at: start,
            type,
            refKind,
            refId: id,
            showAnimation: row.quickComplete !== true,
            // A follower joins the previous action when it is a station, or a
            // line block directly after another line block (A1,B1,C1 / A2,B2,C2 / …).
            ...(withPrevious ? { withPrevious: true } : {}),
            // Position-first ordering yields A1,B1,C1,A2,B2,C2,... in the track.
            order: position * 100000 + actionIndex,
        });
        refCount.set(id, type === 'enter' ? count + 1 : Math.max(0, count - 1));
        synthesized++;
    };

    for (let index = 0; index < schedule.length; ) {
        const action = schedule[index];
        if (action.row.actionType !== 'open' && action.row.actionType !== 'close') {
            index++;
            continue;
        }
        // A simultaneous run: the first action plus consecutive withPrevious rows.
        const run = [action];
        let next = index + 1;
        while (
            next < schedule.length &&
            schedule[next].row.withPrevious === true &&
            schedule[next].row.actionType === action.row.actionType
        ) {
            run.push(schedule[next]);
            next++;
        }
        const idsPerAction = run.map(({ row }) => {
            const line = lines.find(candidate => candidate.id === row.actionLineId);
            if (!line) {
                report.warnings.push({
                    code: 'synthesis-line-missing',
                    message: 'An action row referenced an unknown timeline line; its elements were not synthesized.',
                    ref: row.actionLineId,
                });
                return [] as string[];
            }
            return (line.elements ?? [])
                .map(element => element.id)
                .filter(id => !covered.has(id) && (graph.hasNode(id) || graph.hasEdge(id)));
        });
        const maxLength = Math.max(0, ...idsPerAction.map(ids => ids.length));
        const isClose = action.row.actionType === 'close';
        for (let position = 0; position < maxLength; position++) {
            let previousId: string | undefined;
            run.forEach((item, actionIndex) => {
                const id = idsPerAction[actionIndex][position];
                if (!id) return;
                const refKind = graph.hasNode(id) ? 'node' : 'edge';
                const isStation = refKind === 'node' && id.startsWith('stn_');
                const previousIsLine = previousId !== undefined && !graph.hasNode(previousId);
                const withPrevious = actionIndex > 0 && (isStation || (refKind === 'edge' && previousIsLine));
                emit(
                    item.row,
                    item.start,
                    id,
                    isClose ? maxLength - 1 - position : position,
                    actionIndex,
                    withPrevious
                );
                previousId = id;
            });
        }
        index = next;
    }
    if (synthesized > 0) {
        report.approximated.push({
            feature: 'line-info synthesis',
            strategy: `${synthesized} enter/exit event(s) synthesized from lines/actionRows (no reliable diffs); simultaneous actions interleaved by element position, stations after any element and lines after lines join parallel groups; quickComplete mapped to showAnimation=false`,
        });
    }
    return synthesized;
};

/**
 * RMH quickComplete closes the enter/exit animation of the affected elements so
 * they reach their final state instantly. It maps to showAnimation=false —
 * never to faster playback or shorter durations — and never joins parallel
 * groups. The implied skipping of animation time cannot be represented exactly,
 * so it is recorded as approximated.
 */
export const applyQuickComplete = (
    old: RmhTimeline,
    schedule: ScheduledAction[],
    sortedEvents: ArchiveElementEvent[],
    entryIdByEvent: Map<ArchiveElementEvent, string>,
    track: TimelineEntry[],
    report: ConversionReport
): TimelineEntry[] => {
    const quickRows = schedule.filter(
        ({ row }) => row.quickComplete === true && (row.actionType === 'open' || row.actionType === 'close')
    );
    if (!quickRows.length) return track;

    const elementIdsForAction = (actionLineId: string | undefined): Set<string> => {
        const ids = new Set<string>();
        if (!actionLineId) return ids;
        let exactMatch = false;
        for (const line of old.lines ?? []) {
            if (line.id === actionLineId) {
                // actionLineId may address the timeline line itself.
                for (const element of line.elements ?? []) ids.add(element.id);
                exactMatch = true;
                continue;
            }
            for (const element of line.elements ?? []) {
                if (element.id === actionLineId) {
                    ids.add(element.id);
                    exactMatch = true;
                }
            }
        }
        if (exactMatch) return ids;
        // Otherwise the id addresses a line group: all of its elements are affected.
        for (const line of old.lines ?? []) {
            if (line.groupId !== undefined && String(line.groupId) === actionLineId) {
                for (const element of line.elements ?? []) ids.add(element.id);
            }
        }
        return ids;
    };

    const eventsByRef = new Map<string, { phase: 'enter' | 'exit'; at: number; entryId?: string }[]>();
    for (const event of sortedEvents) {
        if (event.type !== 'enter' && event.type !== 'exit') continue;
        const list = eventsByRef.get(event.refId) ?? [];
        list.push({ phase: event.type, at: event.at, entryId: entryIdByEvent.get(event) });
        eventsByRef.set(event.refId, list);
    }

    const disabledEntryIds = new Set<string>();
    for (const { row, start, end } of quickRows) {
        const targets = elementIdsForAction(row.actionLineId);
        if (!targets.size) {
            report.warnings.push({
                code: 'quick-complete-unmatched',
                message: 'A quickComplete row matched no element; its mapping was skipped.',
                ref: row.actionLineId,
            });
            continue;
        }
        const phase: 'enter' | 'exit' = row.actionType === 'open' ? 'enter' : 'exit';
        let applied = 0;
        for (const refId of targets) {
            const candidates = (eventsByRef.get(refId) ?? []).filter(
                item => item.phase === phase && item.entryId && item.at >= start - 1e-6 && item.at <= end + 1e-6
            );
            // Precise replay: events inside the action's scheduled window. When the
            // window holds nothing (heuristic synthesis), fall back to the element's
            // first enter / last exit so quickComplete is never silently ignored.
            const fallback = (eventsByRef.get(refId) ?? []).filter(item => item.phase === phase && item.entryId);
            const pool = candidates.length > 0 ? candidates : fallback;
            const pick = phase === 'enter' ? pool[0] : pool.at(-1);
            if (pick?.entryId) {
                disabledEntryIds.add(pick.entryId);
                applied++;
            }
        }
        report.approximated.push({
            feature: 'quickComplete',
            strategy: `${row.actionType} quickComplete mapped to showAnimation=false for ${applied} element(s); the implied skipping of animation time is approximated (entries still occupy the minimum 1/fps slot)`,
        });
    }
    if (!disabledEntryIds.size) return track;
    return track.map(entry =>
        disabledEntryIds.has(entry.id) && isElementEntry(entry) ? { ...entry, showAnimation: false } : entry
    );
};

/** §4.5: enforce overview/focus alternation; illegal cameras are dropped with a warning. */
const enforceCameraAlternation = (track: TimelineEntry[], report: ConversionReport) => {
    let lastMode: 'overview' | 'focus' | undefined;
    for (const entry of track) {
        if (entry.kind !== 'camera') continue;
        if (entry.mode === 'focus' && lastMode !== 'overview') {
            report.warnings.push({
                code: 'illegal-camera',
                message: 'A focus camera without a preceding overview was dropped.',
            });
            (entry as { id: string }).id = `disabled_${entry.id}`;
        } else if (entry.mode === 'overview' && lastMode === 'overview') {
            report.warnings.push({ code: 'illegal-camera', message: 'A consecutive overview camera was dropped.' });
            (entry as { id: string }).id = `disabled_${entry.id}`;
        } else {
            lastMode = entry.mode;
        }
    }
};

/** §4.6: reuse the production scheduler for cursor times (no second timing implementation). */
const simulateTrack = (
    graph: TimelineGraph,
    track: TimelineEntry[],
    edgeLengths: Map<LineId, number>,
    speed: number,
    fps: number
) =>
    createVideoTimelinePlayback(graph, { version: TIMELINE_DOCUMENT_VERSION, track }, edgeLengths, new Map(), {
        fps,
        // Mirrors video-export.ts constants: BaseDrawingSpeed = 100, NodeRevealSeconds = 0.4.
        drawingSpeed: 100 * speed,
        nodeSeconds: 0.4 / speed,
    });

const computeEdgeLengths = (graph: TimelineGraph): Map<LineId, number> => {
    const lengths = new Map<LineId, number>();
    for (const edgeId of graph.edges()) {
        const source = graph.source(edgeId);
        const target = graph.target(edgeId);
        const dx = graph.getNodeAttribute(target, 'x') - graph.getNodeAttribute(source, 'x');
        const dy = graph.getNodeAttribute(target, 'y') - graph.getNodeAttribute(source, 'y');
        lengths.set(edgeId as LineId, Math.hypot(dx, dy));
    }
    return lengths;
};

export const reconcileTiming = (
    track: TimelineEntry[],
    graph: TimelineGraph,
    insertions: ActionInsertion[],
    fps: number,
    targetTotal: number | undefined,
    report: ConversionReport,
    alignToTotal = true
): { track: TimelineEntry[]; speed: number } => {
    // 1. placeholder pauses (duration 0) already live inside the insertion entries
    const placeholders = insertions.filter(insertion => insertion.placeholderId !== undefined);
    const speedSelection = (): number => {
        if (targetTotal === undefined) return 1;
        const measured = simulateTrack(graph, track, computeEdgeLengths(graph), 1, fps).duration;
        return measured > targetTotal * 1.02 ? Math.min(2, Math.max(0.5, measured / targetTotal)) : 1;
    };
    if (targetTotal === undefined || !alignToTotal) {
        if (targetTotal === undefined) {
            report.warnings.push({
                code: 'no-total-duration',
                message: 'timeline.totalDuration is missing; no time alignment was applied.',
            });
        } else {
            // Keep the authored action durations as-is: different timings stay
            // different instead of inserting waits to reach totalDuration.
            const actual = simulateTrack(graph, track, computeEdgeLengths(graph), 1, fps).duration;
            report.timing = { targetSeconds: targetTotal, actualSeconds: actual, driftSeconds: actual - targetTotal };
        }
        return { track, speed: 1 };
    }
    const speed = speedSelection();
    // 2. one schedule with all placeholder pauses at 0; pad accumulates assigned durations (doc §4.6)
    const baseline = simulateTrack(graph, track, computeEdgeLengths(graph), speed, fps);
    let pad = 0;
    for (const insertion of placeholders) {
        const idx = track.findIndex(entry => entry.id === insertion.placeholderId);
        if (idx < 0) continue;
        const elapsed = baseline.cursorTimes[idx] + pad;
        const pauseEntry = track[idx] as { id: string; kind: 'pause'; duration: number };
        pauseEntry.duration = Math.max(0, insertion.target - elapsed);
        pad += pauseEntry.duration;
    }
    const final = simulateTrack(graph, track, computeEdgeLengths(graph), speed, fps);
    report.timing = {
        targetSeconds: targetTotal,
        actualSeconds: final.duration,
        driftSeconds: final.duration - targetTotal,
    };
    return { track, speed };
};

/**
 * Consecutive quickComplete elements appear instantly. Give the first element
 * of each run a one-second pause so the viewport can widen to frame the whole
 * run before anything is drawn; later elements need no extra time.
 */
const insertInstantGroupWaits = (track: TimelineEntry[], report: ConversionReport): TimelineEntry[] => {
    const starts: number[] = [];
    let current: number | undefined;
    track.forEach((entry, index) => {
        const instant = isElementEntry(entry) && entry.phase === 'enter' && entry.showAnimation === false;
        if (instant) {
            if (current === undefined) current = index;
        } else if (entry.kind === 'pause' && entry.duration === 0) {
            // Zero-duration alignment anchors are transparent here.
        } else if (current !== undefined) {
            starts.push(current);
            current = undefined;
        }
    });
    if (current !== undefined) starts.push(current);
    if (!starts.length) return track;
    const result = [...track];
    for (const [offset, start] of starts.entries()) {
        result.splice(start + offset, 0, {
            id: deterministicEntryId('rmh', 'instant-wait', String(start)),
            kind: 'pause',
            position: 'after',
            duration: 1,
        });
    }
    report.approximated.push({
        feature: 'instant animation viewport wait',
        strategy: `${starts.length} 1s pause(s) before instant-appearance groups to frame them before drawing`,
    });
    return result;
};

const slotOfTime = (
    time: number,
    sortedEvents: ArchiveElementEvent[],
    entryIdByEvent: Map<ArchiveElementEvent, string>,
    track: TimelineEntry[]
) => {
    let slot = 0;
    for (const event of sortedEvents) {
        if (event.at > time) break;
        const entryId = entryIdByEvent.get(event);
        if (!entryId) continue;
        const index = track.findIndex(entry => entry.id === entryId);
        if (index >= 0) slot = index + 1;
    }
    return slot;
};

export const convertRmhToRmc = async (source: string, options: RmhToRmcOptions = {}): Promise<RmhConversionResult> => {
    const report = createConversionReport('rmh', 'rmc');
    const fps = options.fps ?? 30;
    const upgraded = await upgradeWithoutBackup(source);
    const save = JSON.parse(upgraded) as RmhSave;
    const finalGraph = new MultiDirectedGraph<NodeAttributes, EdgeAttributes, GraphAttributes>();
    finalGraph.import(save.graph);

    const assets: RmhConversionResult['assets'] = [];
    for (const image of save.images ?? []) {
        try {
            const blob = await (await fetch(image.base64)).blob();
            assets.push({ id: image.id, kind: 'image' as const, blob });
        } catch {
            report.warnings.push({
                code: 'image-decode-failed',
                message: `Embedded image ${image.id} could not be decoded.`,
            });
        }
    }

    const buildRevision = (timeline: TimelineDocument): RmhConversionResult => {
        const revision: TimelineProjectRevision = {
            rmpVersion: save.version,
            graph: finalGraph.export(),
            mapEnabled: !!save.mapEnabled,
            mapStyle: normalizeMapStyle(save.mapStyle ?? DEFAULT_MAP_STYLE),
            svgViewBoxZoom: typeof save.svgViewBoxZoom === 'number' ? save.svgViewBoxZoom : 100,
            svgViewBoxMin:
                typeof save.svgViewBoxMin?.x === 'number' && typeof save.svgViewBoxMin?.y === 'number'
                    ? save.svgViewBoxMin
                    : { x: 0, y: 0 },
            timeline,
        };
        return { name: 'RMH Import', revision, assets, report };
    };

    const old = save.timeline;
    // §4.7: an RMH archive may keep lines/actionRows even when the timeline is
    // disabled or diffs were never generated. Those rows are enough to
    // synthesize a real timeline instead of falling back to a static map.
    const canSynthesize = !!old && (old.lines?.length ?? 0) > 0 && (old.actionRows?.length ?? 0) > 0;
    if (!old || (old.enabled === false && !canSynthesize)) {
        report.warnings.push({
            code: 'no-legacy-timeline',
            message: 'The save has no timeline data to convert; elements become fixed resources.',
        });
        report.counts = {
            nodes: finalGraph.order,
            edges: finalGraph.size,
            definitions: ((finalGraph.getAttributes().lineDefinitions ?? []) as unknown[]).length,
            events: 0,
        };
        const document = options.applyLineInformation
            ? populateTimelineFromLineInformation(finalGraph.export(), createEmptyTimelineDocument())
            : createEmptyTimelineDocument();
        if (!options.applyLineInformation) {
            document.fixedResources = [...finalGraph.nodes(), ...finalGraph.edges()];
        }
        return buildRevision(document);
    }

    // §4.2 base + union graph; reconcile line definitions after the union
    const base =
        old.enabled === false
            ? new MultiDirectedGraph<NodeAttributes, EdgeAttributes, GraphAttributes>()
            : resolveBaseGraph(old, finalGraph, report);
    const union = buildUnionGraph(base, finalGraph, old.diffs ?? []);
    union.replaceAttributes(reconcileLineDefinitions(union.export()).attributes!);
    finalGraph.clear();
    finalGraph.import(union);
    finalGraph.replaceAttributes(union.getAttributes());

    const orderMap = buildOrderMap(old);
    const targetTotal = typeof old.totalDuration === 'number' && old.totalDuration > 0 ? old.totalDuration : undefined;
    const schedule = scheduleActionRows(old.actionRows ?? [], report);
    const events = extractEvents(base, old.diffs ?? [], orderMap, report);
    synthesizeMissingEvents(old, schedule, events, finalGraph, report);
    const sortedEvents = [...events].sort((a, b) => a.at - b.at || a.order - b.order || a.refId.localeCompare(b.refId));
    const compiled = compileElementEvents(events, finalGraph, report, 'rmh');
    report.counts = {
        nodes: finalGraph.order,
        edges: finalGraph.size,
        definitions: ((finalGraph.getAttributes().lineDefinitions ?? []) as unknown[]).length,
        events: compiled.track.length,
    };

    // §4.5 ActionRow -> camera/pause insertions and anchors
    // simultaneous element runs and quickComplete rows reshape the compiled
    // entries in place (same order and count) before insertion indexes are taken.
    const elementTrack = applySimultaneousGroups(compiled.track, buildSimultaneousFollowers(old), report);
    const quickTrack = applyQuickComplete(old, schedule, sortedEvents, compiled.entryIdByEvent, elementTrack, report);
    const { insertions } = buildActionInsertions(schedule, compiled.entryIndexByEvent, sortedEvents, targetTotal);
    let track = applyInsertions(quickTrack, insertions);
    track = insertInstantGroupWaits(track, report);
    enforceCameraAlternation(track, report);
    // RMH imports keep exactly the camera rows authored in RMH; no group-level
    // overview/focus cameras are synthesized here.
    reportParallelGroupIssues(track, report);

    // §4.6 Keep RMH action durations as authored; no waits to pad to totalDuration.
    const timing = reconcileTiming(track, finalGraph, insertions, fps, targetTotal, report, false);
    track = timing.track;
    track = track.filter(entry => !entry.id.startsWith('disabled_'));
    // Alignment anchors that resolved to zero are not actions: drop them so the
    // timeline has no 0s pauses. filterTimelineTrack rebases clip anchors too.
    track = filterTimelineTrack(
        { version: TIMELINE_DOCUMENT_VERSION, track },
        entry => !(entry.kind === 'pause' && entry.duration <= 1e-6)
    ).track;

    // §4.5 DateRow -> labelTrack. Archives with no dateRows still carry dates
    // and remarks on actionRows, which are worth showing as annotations.
    const labelTrack: TimelineLabelEntry[] = [];
    const dateRows: (RmhDateRow & { index?: number })[] = old.dateRows?.length
        ? old.dateRows
        : (old.actionRows ?? []).map((row, index) => ({
              startTime: schedule[index]?.start ?? 0,
              endTime: schedule[index]?.end ?? 0,
              date: row.date,
              remark: row.remark,
              index,
          }));
    for (const [i, row] of dateRows.entries()) {
        const text = [row.badgeText || row.date || '', row.remark || ''].filter(Boolean).join('\n');
        if (!text) continue;
        const startSlot = slotOfTime(row.startTime, sortedEvents, compiled.entryIdByEvent, track);
        const endSlot = slotOfTime(row.endTime, sortedEvents, compiled.entryIdByEvent, track);
        const action = row.index !== undefined ? schedule[row.index] : undefined;
        // Pin labels to the action's real seconds so their duration matches the
        // RMH actionDuration instead of relying on the default label span.
        const startTime = action?.start ?? row.startTime;
        const endTime = action?.end ?? row.endTime;
        labelTrack.push({
            id: deterministicEntryId('rmh', 'label', String(i), text),
            kind: 'label',
            text,
            startSlot,
            endSlot: Math.max(endSlot, startSlot + 1),
            ...(Number.isFinite(startTime) ? { startTime } : {}),
            ...(Number.isFinite(endTime) && endTime > startTime ? { endTime } : {}),
            ...(action && endTime > startTime ? { duration: endTime - startTime } : {}),
        });
    }

    const timeline: TimelineDocument = {
        version: TIMELINE_DOCUMENT_VERSION,
        track,
        labelTrack,
        settings: {
            speedMultiplier: timing.speed,
            cameraZoom: options.cameraZoom ?? 4,
            autoChangeStationType: true,
        },
        overlayModules: getTimelineOverlayModules({}),
        fixedResources: [],
    };
    return buildRevision(timeline);
};

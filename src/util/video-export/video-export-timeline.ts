import { MultiDirectedGraph } from 'graphology';
import { EdgeAttributes, GraphAttributes, Id, LineId, NodeAttributes, NodeId } from '../../constants/constants';
import {
    getDisabledCameraEntryIds,
    getTimelineParallelGroups,
    isElementEntry,
    isNodeTimelineEntry,
    TimelineAppearanceSnapshot,
    TimelineDocument,
    TimelineElementEntry,
    TimelineEntry,
} from '../../constants/timeline';
import { interpolateSnapshot, snapshotFromGraph } from '../timeline-appearance';

type TimelineGraph = MultiDirectedGraph<NodeAttributes, EdgeAttributes, GraphAttributes>;
type Position = { x: number; y: number };

export type VideoCameraFocus =
    | { kind: 'none' }
    | { kind: 'node'; id: NodeId }
    | { kind: 'edge'; id: LineId; progress: number; reverse: boolean };

interface PlaybackClip {
    entry: TimelineElementEntry;
    start: number;
    end: number;
    /** Fade window for quick-complete entries; may be shared by a group of followers. */
    fadeEnd?: number;
}

interface PositionKeyframe extends Position {
    time: number;
}

interface AppearanceKeyframe {
    time: number;
    snapshot: TimelineAppearanceSnapshot;
}

/** Long lines receive extra time beyond the first two seconds' worth of length. */
const EdgeWeightThresholdSeconds = 2;
const EdgeWeightExtraFactor = 0.5;

export const getTimelineEdgeSeconds = (length: number, drawingSpeed: number): number => {
    if (!Number.isFinite(length) || length <= 0 || !Number.isFinite(drawingSpeed) || drawingSpeed <= 0) return 0;
    const threshold = EdgeWeightThresholdSeconds * drawingSpeed;
    return (length + EdgeWeightExtraFactor * Math.max(0, length - threshold)) / drawingSpeed;
};

/** Quick-complete entries still fade in/out briefly instead of popping. */
export const HiddenAnimationFadeSeconds = 0.4;

export interface VideoTimelineFrame {
    visibleNodes: Set<NodeId>;
    visibleEdges: Set<LineId>;
    nodeProgress: Map<NodeId, number>;
    edgeProgress: Map<LineId, number>;
    edgeDirections: Map<LineId, boolean>;
    positions: Map<NodeId, Position>;
    nodeAppearance: Map<NodeId, Record<string, unknown>>;
    edgeAppearance: Map<LineId, Record<string, unknown>>;
    disabledNodeAnimations: Set<NodeId>;
    /** Fade-only (quick-complete) line reveal; drawn edges stay fully stroked. */
    edgeOpacity: Map<LineId, number>;
    focus: VideoCameraFocus;
}

/** Schedule authored clips in seconds; keyframes interpolate across the elapsed time between their anchors. */
export const createVideoTimelinePlayback = (
    graph: TimelineGraph,
    timeline: TimelineDocument,
    edgeLengths: Map<LineId, number>,
    directions: Map<LineId, boolean>,
    { fps, drawingSpeed, nodeSeconds }: { fps: number; drawingSpeed: number; nodeSeconds: number }
) => {
    const clips: PlaybackClip[] = [];
    const positions = new Map<NodeId, PositionKeyframe[]>();
    const appearances = new Map<Id, AppearanceKeyframe[]>();
    const baseSnapshots = new Map<Id, TimelineAppearanceSnapshot>();
    // When an element first becomes visible. Appearance interpolation must start from
    // this moment instead of time 0, otherwise a line would already be part-way to its
    // first keyframe by the time it is actually drawn.
    const enterTimes = new Map<Id, number>();
    const entries: { entry: TimelineEntry; trackIndex: number }[] = [];
    // Disabled camera entries break the overview/focus alternation; skip them so
    // they own no time and never drive the viewport.
    const disabledCameras = getDisabledCameraEntryIds(timeline.track);
    timeline.track.forEach((entry, trackIndex) => {
        if (entry.kind === 'camera' && disabledCameras.has(entry.id)) return;
        // Pauses and camera segments own their span without touching the graph.
        if (entry.kind === 'pause' || entry.kind === 'camera') {
            entries.push({ entry, trackIndex });
            return;
        }
        if (!isElementEntry(entry) && entry.kind !== 'keyframe') return;
        const isValid =
            entry.kind === 'edge'
                ? graph.hasEdge(entry.refId)
                : entry.kind === 'node'
                  ? graph.hasNode(entry.refId)
                  : graph.hasNode(entry.refId) || graph.hasEdge(entry.refId);
        if (isValid) entries.push({ entry, trackIndex });
    });
    const overlappingEntrances = new Set<string>();
    let nextElement: TimelineElementEntry | undefined;
    for (let index = entries.length - 1; index >= 0; index--) {
        const entry = entries[index].entry;
        if (entry.kind === 'pause' || entry.kind === 'camera' || entry.kind === 'keyframe') continue;
        if (entry.kind === 'node' && entry.phase === 'enter') {
            // Explicit withPrevious membership already makes the node start with its
            // group, so the legacy implicit overlap must not stack on top of it.
            if (nextElement?.kind === 'edge' && nextElement.phase === 'enter' && entry.withPrevious !== true) {
                overlappingEntrances.add(entry.id);
            }
        } else {
            nextElement = entry;
        }
    }
    // Explicit parallel groups: consecutive element entries whose followers carry
    // withPrevious. Track indexes drive both the grouping and the filtered schedule.
    const groupSizeById = new Map<number, number>();
    const groupOfTrackIndex = new Map<number, number>();
    getTimelineParallelGroups(timeline.track).forEach((group, groupId) => {
        groupSizeById.set(groupId, group.memberIndexes.length);
        group.memberIndexes.forEach(memberIndex => groupOfTrackIndex.set(memberIndex, groupId));
    });

    const getBaseAppearance = (id: Id): TimelineAppearanceSnapshot => {
        let snapshot = baseSnapshots.get(id);
        if (!snapshot) {
            snapshot = snapshotFromGraph(graph, id);
            baseSnapshots.set(id, snapshot);
        }
        return snapshot;
    };
    const addAppearanceAnchor = (id: Id, time: number, snapshot: TimelineAppearanceSnapshot) => {
        const anchors = appearances.get(id) ?? [];
        const anchor = { time, snapshot };
        if (anchors[anchors.length - 1]?.time === time) anchors[anchors.length - 1] = anchor;
        else anchors.push(anchor);
        appearances.set(id, anchors);
    };

    let duration = 0;
    // Seconds at each insertion cursor (index i = time just before track entry i).
    const cursorTimes = new Array<number>(timeline.track.length + 1).fill(0);
    let cursor = 0;
    // One scheduling pass covers serial entries, the legacy node/edge overlap and
    // explicit withPrevious groups: group members share one start time and the main
    // cursor advances to the group's latest end once the group closes.
    let activeGroupId: number | undefined;
    let activeGroup: { start: number; maxEnd: number } | undefined;
    // Consecutive instant-entrance elements share one 0.5s fade window; only
    // the first one advances the playhead.
    let lastHiddenEnter = false;
    let hiddenRunStart: number | undefined;
    const closeActiveGroup = () => {
        if (!activeGroup) return;
        duration = Math.max(duration, activeGroup.maxEnd);
        activeGroup = undefined;
        activeGroupId = undefined;
    };

    for (const { entry, trackIndex } of entries) {
        const groupId = isElementEntry(entry) ? groupOfTrackIndex.get(trackIndex) : undefined;
        const isGroupMember = groupId !== undefined && (groupSizeById.get(groupId) ?? 1) > 1;
        const joinsActiveGroup = isGroupMember && groupId === activeGroupId;
        // Pauses, cameras, keyframes and unrelated elements always close a running group.
        if (!joinsActiveGroup) closeActiveGroup();
        while (cursor <= trackIndex) {
            cursorTimes[cursor] = duration;
            cursor++;
        }
        if (entry.kind === 'pause') {
            if (entry.duration > 0) lastHiddenEnter = false;
            duration += entry.duration;
            positions.forEach(anchors => {
                const last = anchors[anchors.length - 1];
                if (last && last.time < duration) anchors.push({ ...last, time: duration });
            });
            appearances.forEach(anchors => {
                const last = anchors[anchors.length - 1];
                if (last && last.time < duration) anchors.push({ ...last, time: duration });
            });
            continue;
        }
        if (entry.kind === 'camera') {
            // A camera segment only moves the viewport; visibility and appearance hold.
            duration += entry.duration;
            continue;
        }
        if (entry.kind === 'keyframe') {
            // A keyframe is a position marker at the current time, not a playback or camera clip.
            // Edge keyframes are appearance-only: their x/y is a lane anchor, not a movable position.
            if (isNodeTimelineEntry(entry.refId)) {
                const origin = graph.getNodeAttributes(entry.refId);
                const anchors = positions.get(entry.refId) ?? [{ x: origin.x, y: origin.y, time: 0 }];
                const anchor = { x: entry.x, y: entry.y, time: duration };
                if (anchors[anchors.length - 1]?.time === duration) anchors[anchors.length - 1] = anchor;
                else anchors.push(anchor);
                positions.set(entry.refId, anchors);
            }
            if (entry.appearance) addAppearanceAnchor(entry.refId, duration, entry.appearance);
            continue;
        }
        const isHiddenEnter = entry.phase === 'enter' && !entry.showAnimation;
        const hiddenFollower = isHiddenEnter && lastHiddenEnter;
        let seconds = entry.showAnimation
            ? entry.kind === 'edge'
                ? getTimelineEdgeSeconds(edgeLengths.get(entry.refId) ?? 0, drawingSpeed)
                : nodeSeconds
            : HiddenAnimationFadeSeconds;
        // Followers of an instant run do not advance the playhead; the whole
        // run fades together over 0.5s. The first element keeps its own window.
        if (hiddenFollower) seconds = 0;
        // Preserve enter/exit ordering, but let station entrances animate while the next line is drawing.
        seconds = Math.max(seconds, hiddenFollower ? 0 : 1 / fps);
        if (isGroupMember) {
            activeGroupId = groupId;
            activeGroup ??= { start: duration, maxEnd: duration };
        }
        // Followers share the run's start so all of them fade in the same 0.5s
        // window; they never advance the playhead on their own.
        const start = hiddenFollower ? (hiddenRunStart ?? duration) : activeGroup ? activeGroup.start : duration;
        const overlapsLine = !isGroupMember && overlappingEntrances.has(entry.id);
        if (entry.kind === 'node' && entry.phase === 'enter') {
            const origin = graph.getNodeAttributes(entry.refId);
            const anchors = positions.get(entry.refId) ?? [];
            if (entry.x !== undefined && entry.y !== undefined) {
                // The element first appears at the authored enter position.
                anchors.push({ x: entry.x, y: entry.y, time: start });
            } else {
                // Group members land at their position the moment the group starts; a
                // solo node settles only once its own reveal animation has finished.
                anchors.push({
                    x: origin.x,
                    y: origin.y,
                    time: isGroupMember || overlapsLine ? start : start + seconds,
                });
            }
            positions.set(entry.refId, anchors);
        }
        if (entry.phase === 'enter') {
            // An authored enter appearance anchors the element's look from the moment it appears.
            if (entry.appearance) addAppearanceAnchor(entry.refId, start, entry.appearance);
            if (!enterTimes.has(entry.refId)) enterTimes.set(entry.refId, start);
        }
        if (isHiddenEnter && !hiddenFollower) hiddenRunStart = start;
        const fadeEnd = isHiddenEnter
            ? hiddenFollower
                ? (hiddenRunStart ?? start) + 0.5
                : start + HiddenAnimationFadeSeconds
            : undefined;
        const visualEnd = fadeEnd ?? start + seconds;
        clips.push({ entry, start, end: start + seconds, ...(fadeEnd !== undefined ? { fadeEnd } : {}) });
        lastHiddenEnter = isHiddenEnter;
        if (isGroupMember && activeGroup) {
            activeGroup.maxEnd = Math.max(activeGroup.maxEnd, visualEnd);
        } else if (!overlapsLine) {
            duration = visualEnd;
        }
    }
    closeActiveGroup();
    // A short final line must not truncate an overlapping station fade.
    for (const clip of clips) duration = Math.max(duration, clip.fadeEnd ?? clip.end);
    while (cursor <= timeline.track.length) {
        cursorTimes[cursor] = duration;
        cursor++;
    }

    const origins = new Map<NodeId, Position>();
    graph.forEachNode((id, attrs) => origins.set(id as NodeId, { x: attrs.x, y: attrs.y }));
    const focusClips: PlaybackClip[] = [];
    const entered = new Set<string>();
    for (const clip of clips) {
        const key = `${clip.entry.kind}:${clip.entry.refId}`;
        if (clip.entry.phase === 'enter') {
            entered.add(key);
            focusClips.push(clip);
        } else if (entered.has(key)) {
            // Exit clips consume time, and retain camera focus after completion.
            // A following exit without another entrance is skipped by frameAt.
            entered.delete(key);
            focusClips.push(clip);
        }
    }
    const focusForClip = ({ entry, start, end }: PlaybackClip, time: number): VideoCameraFocus => {
        if (entry.kind === 'node') return { kind: 'node', id: entry.refId };
        // Quick-complete entries are fully drawn for camera purposes; only
        // their visual opacity fades, so both focus queries agree.
        const progress = entry.showAnimation
            ? Math.min(1, Math.max(0, (time - start) / (end - start)))
            : entry.phase === 'enter'
              ? 1
              : 0;
        return {
            kind: 'edge',
            id: entry.refId,
            progress: entry.phase === 'enter' ? progress : 1 - progress,
            reverse: directions.get(entry.refId) ?? false,
        };
    };

    /** Query camera focus without constructing visibility sets or a frame graph. */
    const cameraFocusAt = (time: number): VideoCameraFocus => {
        if (Number.isNaN(time)) {
            // Match frameAt's comparison semantics for non-finite caller input.
            const visible = new Set<string>();
            let focus: VideoCameraFocus = { kind: 'none' };
            for (const clip of clips) {
                const key = `${clip.entry.kind}:${clip.entry.refId}`;
                if (clip.entry.phase === 'enter') visible.add(key);
                if (!visible.has(key)) continue;
                focus = focusForClip(clip, time);
                if (clip.entry.phase === 'exit' && !clip.entry.showAnimation) visible.delete(key);
            }
            return focus;
        }
        let low = 0,
            high = focusClips.length;
        while (low < high) {
            const middle = (low + high) >>> 1;
            if (focusClips[middle].start <= time) low = middle + 1;
            else high = middle;
        }
        return low > 0 ? focusForClip(focusClips[low - 1], time) : { kind: 'none' };
    };

    /** Query one node's position by binary-searching its authored anchors. */
    const positionAt = (nodeId: NodeId, time: number): Position => {
        const origin = origins.get(nodeId) ?? graph.getNodeAttributes(nodeId);
        const anchors = positions.get(nodeId);
        if (!anchors?.length) return { x: origin.x, y: origin.y };
        let low = 0,
            high = anchors.length;
        const queryTime = Number.isNaN(time) ? Infinity : time;
        while (low < high) {
            const middle = (low + high) >>> 1;
            if (anchors[middle].time <= queryTime) low = middle + 1;
            else high = middle;
        }
        const previous = low > 0 ? anchors[low - 1] : { ...origin, time: 0 };
        const next = anchors[low];
        if (!next) return { x: previous.x, y: previous.y };
        const progress = Math.max(0, (time - previous.time) / Math.max(next.time - previous.time, 1e-6));
        return {
            x: previous.x + (next.x - previous.x) * progress,
            y: previous.y + (next.y - previous.y) * progress,
        };
    };

    /** Interpolate authored attribute snapshots at an arbitrary playback time. */
    const appearanceAt = (id: Id, time: number): Record<string, unknown> => {
        const anchors = appearances.get(id);
        const base = getBaseAppearance(id);
        if (!anchors?.length) return base.attrs;
        let low = 0,
            high = anchors.length;
        const queryTime = Number.isNaN(time) ? Infinity : time;
        while (low < high) {
            const middle = (low + high) >>> 1;
            if (anchors[middle].time <= queryTime) low = middle + 1;
            else high = middle;
        }
        const previous = low > 0 ? anchors[low - 1] : undefined;
        const next = anchors[low];
        if (!next) return previous ? { ...base.attrs, ...previous.snapshot.attrs } : base.attrs;
        // Hold the base look until the element actually enters, then interpolate to the
        // first keyframe. Fixed resources have no entrance and therefore start at 0.
        const baseTime = previous?.time ?? enterTimes.get(id) ?? 0;
        const progress = Math.max(0, (queryTime - baseTime) / Math.max(next.time - baseTime, 1e-6));
        return interpolateSnapshot(previous?.snapshot ?? base, next.snapshot, progress, base).attrs;
    };

    const frameAt = (time: number): VideoTimelineFrame => {
        const state: VideoTimelineFrame = {
            visibleNodes: new Set(),
            visibleEdges: new Set(),
            nodeProgress: new Map(),
            edgeProgress: new Map(),
            edgeDirections: new Map(directions),
            positions: new Map(),
            nodeAppearance: new Map(),
            edgeAppearance: new Map(),
            disabledNodeAnimations: new Set(),
            edgeOpacity: new Map(),
            focus: { kind: 'none' },
        };

        for (const clip of clips) {
            if (time < clip.start) break;
            // Animated entries use their own progress; quick-complete entries
            // share a 0→1 ramp so they fade together instead of popping.
            const clipEnd = clip.fadeEnd ?? clip.end;
            const progress = Math.min(1, Math.max(0, (time - clip.start) / Math.max(clipEnd - clip.start, 1e-6)));
            const { entry } = clip;
            const entering = entry.phase === 'enter';
            const reveal = entering ? progress : 1 - progress;

            if (entry.kind === 'node') {
                if (entering) state.visibleNodes.add(entry.refId);
                if (!state.visibleNodes.has(entry.refId)) continue;
                state.nodeProgress.set(entry.refId, reveal);
                if (entry.showAnimation) state.disabledNodeAnimations.delete(entry.refId);
                else state.disabledNodeAnimations.add(entry.refId);
                if (!entering && progress === 1) state.visibleNodes.delete(entry.refId);
                state.focus = { kind: 'node', id: entry.refId };
            } else {
                if (entering) state.visibleEdges.add(entry.refId);
                if (!state.visibleEdges.has(entry.refId)) continue;
                state.edgeProgress.set(entry.refId, entry.showAnimation ? reveal : 1);
                if (entry.showAnimation) state.edgeOpacity.delete(entry.refId);
                else state.edgeOpacity.set(entry.refId, reveal);
                if (!entering && progress === 1) state.visibleEdges.delete(entry.refId);
                state.focus = {
                    kind: 'edge',
                    id: entry.refId,
                    // Camera focus stays on the finished line; only the visual
                    // opacity fades for quick-complete entries.
                    progress: entry.showAnimation ? reveal : 1,
                    reverse: directions.get(entry.refId) ?? false,
                };
            }
        }

        positions.forEach((_anchors, nodeId) => state.positions.set(nodeId, positionAt(nodeId, time)));
        appearances.forEach((_anchors, id) => {
            if (isNodeTimelineEntry(id)) state.nodeAppearance.set(id, appearanceAt(id, time));
            else state.edgeAppearance.set(id as LineId, appearanceAt(id, time));
        });

        return state;
    };

    return { duration, frameAt, cameraFocusAt, positionAt, cursorTimes };
};

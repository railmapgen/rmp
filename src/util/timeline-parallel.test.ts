import { describe, expect, it } from 'vitest';
import { MultiDirectedGraph } from 'graphology';
import {
    getInvalidParallelEntryIds,
    getTimelineParallelGroups,
    TimelineElementEntry,
    TimelineEntry,
} from '../constants/timeline';
import { EdgeAttributes, GraphAttributes, LineId, NodeAttributes, NodeId } from '../constants/constants';
import { StationType } from '../constants/stations';
import {
    getTimelinePreviewState,
    normalizeTimelineDocument,
    TIMELINE_DOCUMENT_UPGRADE_COLLECTION,
    upgradeTimelineDocument,
} from './timeline';
import { createVideoTimelinePlayback } from './video-export/video-export-timeline';

const makeGraph = () => {
    const graph = new MultiDirectedGraph<NodeAttributes, EdgeAttributes, GraphAttributes>();
    graph.addNode('stn_a', { x: 0, y: 0, visible: true, zIndex: 0, type: StationType.LondonTubeBasic });
    graph.addNode('stn_b', { x: 200, y: 0, visible: true, zIndex: 0, type: StationType.LondonTubeBasic });
    graph.addNode('stn_c', { x: 400, y: 0, visible: true, zIndex: 0, type: StationType.LondonTubeBasic });
    graph.addDirectedEdgeWithKey('line_ab', 'stn_a', 'stn_b', {} as EdgeAttributes);
    graph.addDirectedEdgeWithKey('line_bc', 'stn_b', 'stn_c', {} as EdgeAttributes);
    return graph;
};

const nodeEnter = (
    id: string,
    refId: NodeId,
    extra: Partial<Omit<TimelineElementEntry, 'kind' | 'refId'>> = {}
): TimelineEntry => ({
    id,
    kind: 'node',
    refId,
    phase: 'enter',
    showAnimation: true,
    ...extra,
});
const nodeExit = (
    id: string,
    refId: NodeId,
    extra: Partial<Omit<TimelineElementEntry, 'kind' | 'refId'>> = {}
): TimelineEntry => ({
    id,
    kind: 'node',
    refId,
    phase: 'exit',
    showAnimation: true,
    ...extra,
});
const edgeEnter = (
    id: string,
    refId: LineId,
    extra: Partial<Omit<TimelineElementEntry, 'kind' | 'refId'>> = {}
): TimelineEntry => ({
    id,
    kind: 'edge',
    refId,
    phase: 'enter',
    showAnimation: true,
    ...extra,
});
const pause = (id: string, duration: number): TimelineEntry => ({ id, kind: 'pause', position: 'after', duration });

const playback = (track: TimelineEntry[]) =>
    createVideoTimelinePlayback(
        makeGraph(),
        { version: 3, track },
        new Map<LineId, number>([
            ['line_ab', 200],
            ['line_bc', 200],
        ]),
        new Map<LineId, boolean>(),
        { fps: 30, drawingSpeed: 100, nodeSeconds: 0.4 }
    );

describe('parallel group grouping and validation', () => {
    it('groups consecutive element entries whose followers carry withPrevious', () => {
        const track = [
            nodeEnter('a', 'stn_a'),
            nodeEnter('b', 'stn_b', { withPrevious: true }),
            edgeEnter('c', 'line_ab', { withPrevious: true }),
            pause('p', 1),
            nodeEnter('d', 'stn_c'),
        ];
        const groups = getTimelineParallelGroups(track);
        expect(groups.map(group => group.memberIndexes)).toEqual([[0, 1], [2], [4]]);
    });

    it('lets a line block join a preceding line block but not a station', () => {
        const afterLine = [edgeEnter('e1', 'line_ab'), edgeEnter('e2', 'line_bc', { withPrevious: true })];
        expect(getTimelineParallelGroups(afterLine).map(group => group.memberIndexes)).toEqual([[0, 1]]);
        const afterStation = [nodeEnter('a', 'stn_a'), edgeEnter('e', 'line_ab', { withPrevious: true })];
        expect(getTimelineParallelGroups(afterStation).map(group => group.memberIndexes)).toEqual([[0], [1]]);
        expect(getInvalidParallelEntryIds(afterStation).get('e')).toBe('non-station');
    });

    it('breaks groups on pauses, cameras and keyframes', () => {
        const track = [nodeEnter('a', 'stn_a'), pause('p', 1), nodeEnter('b', 'stn_b', { withPrevious: true })];
        expect(getTimelineParallelGroups(track).map(group => group.memberIndexes)).toEqual([[0], [2]]);
    });

    it('flags a group leader that carries withPrevious', () => {
        const issues = getInvalidParallelEntryIds([
            nodeEnter('a', 'stn_a', { withPrevious: true }),
            nodeEnter('b', 'stn_b'),
        ]);
        expect(issues.get('a')).toBe('leader-with-previous');
        expect(issues.has('b')).toBe(false);
    });

    it('flags withPrevious after a pause as a broken chain', () => {
        const issues = getInvalidParallelEntryIds([
            nodeEnter('a', 'stn_a'),
            pause('p', 1),
            nodeEnter('b', 'stn_b', { withPrevious: true }),
        ]);
        expect(issues.get('b')).toBe('leader-with-previous');
    });

    it('flags one element entering and exiting inside the same group', () => {
        const issues = getInvalidParallelEntryIds([
            nodeEnter('a', 'stn_a'),
            nodeExit('x', 'stn_a', { withPrevious: true }),
            nodeEnter('b', 'stn_b'),
        ]);
        expect(issues.get('a')).toBeUndefined();
        expect(issues.get('x')).toBe('same-element-in-group');
    });
});

describe('parallel group scheduling', () => {
    it('starts group members together and advances the cursor to the group max end', () => {
        // edge 200 units at speed 100 = 2s; nodes 0.4s each. Group [edge, node, node]:
        // every member starts at 0 and the next serial entry starts at 2, not 0.4.
        const animation = playback([
            edgeEnter('e', 'line_ab'),
            nodeEnter('na', 'stn_a', { withPrevious: true }),
            nodeEnter('nb', 'stn_b', { withPrevious: true }),
            nodeEnter('nc', 'stn_c'),
        ]);
        expect(animation.cursorTimes).toEqual([0, 0, 0, 2, 2.4]);
        // A short member finishing early does not move the main cursor.
        expect(animation.duration).toBeCloseTo(2.4, 6);
    });

    it('gives group members their own showAnimation durations without zeroing them', () => {
        const animation = playback([
            edgeEnter('e', 'line_ab'),
            nodeEnter('na', 'stn_a', { withPrevious: true, showAnimation: false }),
        ]);
        // showAnimation=false still occupies the minimum 1/fps slot inside the group.
        expect(animation.cursorTimes).toEqual([0, 0, Math.max(2, 1 / 30)]);
        expect(animation.frameAt(0.02).visibleNodes.has('stn_a')).toBe(true);
        expect(animation.frameAt(0.02).disabledNodeAnimations.has('stn_a')).toBe(true);
    });

    it('preserves the legacy node-enter-then-edge-enter overlap for unflagged data', () => {
        const legacy = playback([nodeEnter('na', 'stn_a'), edgeEnter('e', 'line_ab')]);
        expect(legacy.cursorTimes).toEqual([0, 0, 2]);
        // The explicit withPrevious spelling produces the same schedule.
        const explicit = playback([nodeEnter('na', 'stn_a'), edgeEnter('e', 'line_ab', { withPrevious: true })]);
        expect(explicit.cursorTimes).toEqual(legacy.cursorTimes);
        expect(explicit.duration).toBeCloseTo(legacy.duration, 9);
    });

    it('closes a running group before pauses and later groups', () => {
        const animation = playback([
            edgeEnter('e', 'line_ab'),
            nodeEnter('na', 'stn_a', { withPrevious: true }),
            pause('p', 1),
            nodeEnter('nb', 'stn_b', { withPrevious: true }),
            nodeEnter('nc', 'stn_c', { withPrevious: true }),
        ]);
        // The pause starts after the group (2s); the second group starts after the pause.
        expect(animation.cursorTimes).toEqual([0, 0, 2, 3, 3, 3.4]);
        expect(animation.duration).toBeCloseTo(3.4, 6);
    });

    it('produces identical output for identical input', () => {
        const track = [
            edgeEnter('e', 'line_ab'),
            nodeEnter('na', 'stn_a', { withPrevious: true }),
            nodeEnter('nb', 'stn_b', { withPrevious: true }),
        ];
        const first = playback(track);
        const second = playback(track);
        expect(second.cursorTimes).toEqual(first.cursorTimes);
        expect(second.duration).toBe(first.duration);
        expect(second.frameAt(1).visibleNodes).toEqual(first.frameAt(1).visibleNodes);
    });
});

describe('document normalization and migration', () => {
    it('applies every parallel member at the group start in the editor preview', () => {
        const doc = {
            version: 3 as const,
            track: [nodeEnter('a', 'stn_a'), nodeEnter('b', 'stn_b', { withPrevious: true })],
            fixedResources: [],
        };
        // Cursor 1 is just after the group's first card: both members share its start time.
        const state = getTimelinePreviewState(makeGraph(), doc, 1);
        expect(state.visibleIds.has('stn_a')).toBe(true);
        expect(state.visibleIds.has('stn_b')).toBe(true);
        expect(getTimelinePreviewState(makeGraph(), doc, 0).visibleIds.size).toBe(0);
    });

    it('keeps unknown entry and document fields across a load/save round trip', () => {
        const doc = normalizeTimelineDocument({
            version: 3,
            track: [
                { id: 'a', kind: 'node', refId: 'stn_a', phase: 'enter', showAnimation: true, betaField: { keep: 1 } },
                { id: 'cam', kind: 'camera', mode: 'focus', duration: 3, target: { refIds: ['stn_a'] }, extra: 'x' },
                { id: 'p', kind: 'pause', position: 'after', duration: 1, stray: true },
            ],
            someFutureDocumentField: 42,
        } as unknown as Parameters<typeof normalizeTimelineDocument>[0]);
        expect(doc.version).toBe(3);
        expect((doc.track[0] as unknown as Record<string, unknown>).betaField).toEqual({ keep: 1 });
        const camera = doc.track[1];
        if (camera.kind !== 'camera') throw new Error('expected camera');
        expect(camera.target?.refIds).toEqual(['stn_a']);
        expect((camera as unknown as Record<string, unknown>).extra).toBe('x');
        expect((doc as unknown as Record<string, unknown>).someFutureDocumentField).toBe(42);
        expect((doc.track[2] as unknown as Record<string, unknown>).stray).toBe(true);
    });

    it('normalizes withPrevious and drops invalid camera targets field-driven', () => {
        const doc = normalizeTimelineDocument({
            version: 3,
            track: [
                { id: 'a', kind: 'node', refId: 'stn_a', phase: 'enter', showAnimation: true, withPrevious: true },
                { id: 'b', kind: 'node', refId: 'stn_b', phase: 'enter', showAnimation: true, withPrevious: false },
                {
                    id: 'cam',
                    kind: 'camera',
                    mode: 'focus',
                    duration: 3,
                    target: { refIds: [], bounds: { xMin: 1, yMin: 0, xMax: 0, yMax: 1 } },
                },
            ],
        });
        expect((doc.track[0] as TimelineElementEntry).withPrevious).toBe(true);
        expect((doc.track[1] as TimelineElementEntry).withPrevious).toBeUndefined();
        const camera = doc.track[2];
        if (camera.kind !== 'camera') throw new Error('expected camera');
        // refIds empty and bounds inverted: target unusable, falls back to legacy focus.
        expect(camera.target).toBeUndefined();
    });

    it('upgrades a v2 document to v3 serially with no target and identical playback', () => {
        const v2 = {
            version: 2,
            track: [nodeEnter('a', 'stn_a'), edgeEnter('e', 'line_ab'), nodeEnter('b', 'stn_b')],
        };
        const upgraded = upgradeTimelineDocument(v2);
        expect(upgraded.version).toBe(3);
        expect(
            (upgraded.track as TimelineEntry[]).every(
                entry => (entry as TimelineElementEntry).withPrevious === undefined
            )
        ).toBe(true);
        const before = playback(v2.track as TimelineEntry[]);
        const after = playback(upgraded.track as TimelineEntry[]);
        expect(after.cursorTimes).toEqual(before.cursorTimes);
        expect(after.duration).toBeCloseTo(before.duration, 9);
    });

    it('runs every upgrade step strictly forward', () => {
        const versions = Object.keys(TIMELINE_DOCUMENT_UPGRADE_COLLECTION)
            .map(Number)
            .sort((a, b) => a - b);
        expect(versions).toEqual([1, 2]);
        expect(TIMELINE_DOCUMENT_UPGRADE_COLLECTION[2]({ version: 2 }).version).toBe(3);
    });
});

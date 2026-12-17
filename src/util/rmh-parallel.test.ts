import { MultiDirectedGraph } from 'graphology';
import { describe, expect, it } from 'vitest';
import { NodeAttributes, EdgeAttributes, GraphAttributes } from '../constants/constants';
import { TimelineElementEntry, TimelineEntry } from '../constants/timeline';
import { createConversionReport } from './archive-conversion';
import { markParallelGroupOpenings } from './barc-timeline';
import {
    applyQuickComplete,
    applySimultaneousGroups,
    buildSimultaneousFollowers,
    convertRmhToRmc,
    synthesizeMissingEvents,
} from './rmh-timeline';
import { createVideoTimelinePlayback } from './video-export/video-export-timeline';

const stationAttrs = (name: string) => ({ names: [name], transfer: [[]], rotate: 0, num: 0 });
const nodeAttrs = (name: string, x: number) => ({
    x,
    y: 0,
    visible: true,
    type: 'shmetro-basic',
    'shmetro-basic': stationAttrs(name),
});
const edgeAttrs = () => ({
    visible: true,
    type: 'diagonal',
    style: 'sh-subway',
    reconcileId: '',
    diagonal: { startFrom: 'from', offsetFrom: 0, offsetTo: 0, roundCornerFactor: 10 },
    'sh-subway': { color: ['shanghai', '#aaaaaa', '#ffffff', ''] },
});

const rmhSave = (timelineOverrides: Record<string, unknown> = {}) => ({
    version: 83,
    graph: {
        options: { type: 'directed', multi: true, allowSelfLoops: true },
        attributes: {},
        nodes: [
            { key: 'stn_a', attributes: nodeAttrs('A', 0) },
            { key: 'stn_b', attributes: nodeAttrs('B', 10) },
            { key: 'stn_far', attributes: nodeAttrs('Far', 2000) },
        ],
        edges: [{ key: 'line_ab', source: 'stn_a', target: 'stn_b', attributes: edgeAttrs() }],
    },
    timeline: {
        enabled: true,
        totalDuration: 8,
        lines: [
            {
                groupId: 1,
                text: 'L1',
                elements: [{ id: 'stn_a' }, { id: 'stn_b', simultaneous: true }, { id: 'line_ab', simultaneous: true }],
            },
        ],
        actionRows: [],
        diffs: [
            { time: 0, nodes: [{ id: 'stn_a', action: 'add', attrs: nodeAttrs('A', 0) }] },
            { time: 1, nodes: [{ id: 'stn_b', action: 'add', attrs: nodeAttrs('B', 10) }] },
            {
                time: 2,
                edges: [{ id: 'line_ab', action: 'add', source: 'stn_a', target: 'stn_b', attrs: edgeAttrs() }],
            },
            { time: 5, nodes: [{ id: 'stn_far', action: 'add', attrs: nodeAttrs('Far', 2000) }] },
        ],
        ...timelineOverrides,
    },
});

const playRevision = (revision: { graph: object; timeline: { track: TimelineEntry[]; fixedResources?: string[] } }) => {
    const graph = new MultiDirectedGraph<NodeAttributes, EdgeAttributes, GraphAttributes>();
    graph.import(revision.graph as never);
    return createVideoTimelinePlayback(graph, revision.timeline as never, new Map([['line_ab', 10]]), new Map(), {
        fps: 30,
        drawingSpeed: 100,
        nodeSeconds: 0.4,
    });
};

describe('RMH simultaneous groups', () => {
    it('marks consecutive elements with the simultaneous flag as withPrevious followers', () => {
        const followers = buildSimultaneousFollowers({
            enabled: true,
            lines: [
                { elements: [{ id: 'a' }, { id: 'b', simultaneous: true }, { id: 'c', simultaneous: true }] },
                { elements: [{ id: 'd', simultaneous: true }] },
            ],
        });
        expect([...followers]).toEqual(['b', 'c']);
    });

    it('compiles the RMH simultaneous run into a real parallel group that plays together', async () => {
        const result = await convertRmhToRmc(JSON.stringify(rmhSave()));
        const track = result.revision.timeline.track;
        const entries = track.filter(entry => entry.kind === 'node' || entry.kind === 'edge');
        expect(entries.map(entry => (entry as TimelineElementEntry).refId)).toEqual([
            'stn_a',
            'stn_b',
            'line_ab',
            'stn_far',
        ]);
        expect((entries[0] as TimelineElementEntry).withPrevious).toBeUndefined();
        expect((entries[1] as TimelineElementEntry).withPrevious).toBe(true);
        // Line animation blocks can never join a parallel group.
        expect((entries[2] as TimelineElementEntry).withPrevious).toBeUndefined();
        // Each element keeps its own showAnimation instead of the instant-appear approximation.
        expect(entries.every(entry => (entry as TimelineElementEntry).showAnimation)).toBe(true);
        expect(result.report.approximated.some(item => item.feature === 'simultaneous groups')).toBe(true);

        // Playback: the two station members start together; the line block and
        // the following section stay serial after the group's max end.
        const animation = playRevision(result.revision);
        expect(animation.cursorTimes[0]).toBe(0);
        expect(animation.cursorTimes[1]).toBe(0);
        expect(animation.cursorTimes[2]).toBeCloseTo(0.4, 6);
        expect(animation.cursorTimes[3]).toBeCloseTo(0.5, 6);
    });
});

describe('RMH quickComplete', () => {
    it('disables only the targeted element enter animation, leaving camera and pauses alone', async () => {
        const save = rmhSave({
            lines: [{ groupId: 1, text: 'L1', elements: [{ id: 'line_ab' }, { id: 'stn_a' }, { id: 'stn_b' }] }],
            actionRows: [{ actionType: 'open', actionLineId: 'line_ab', actionDuration: 2, quickComplete: true }],
        });
        const result = await convertRmhToRmc(JSON.stringify(save));
        const track = result.revision.timeline.track;
        const lineEnter = track.find(entry => 'refId' in entry && entry.refId === 'line_ab') as TimelineElementEntry;
        const stationEnter = track.find(entry => 'refId' in entry && entry.refId === 'stn_b') as TimelineElementEntry;
        expect(lineEnter.showAnimation).toBe(false);
        expect(stationEnter.showAnimation).toBe(true);
        // quickComplete maps to showAnimation=false and never joins parallel groups.
        expect(lineEnter.withPrevious).toBeUndefined();
        expect(result.report.approximated.some(item => item.feature === 'quickComplete')).toBe(true);
        expect(track.filter(entry => entry.kind === 'camera')).toHaveLength(0);
    });

    it('maps close quickComplete to the element exit and warns when nothing matches', async () => {
        const report = createConversionReport('rmh', 'rmc');
        const events = [
            { at: 0, type: 'enter' as const, refKind: 'node' as const, refId: 'stn_a', order: 0 },
            { at: 5, type: 'exit' as const, refKind: 'node' as const, refId: 'stn_a', order: 0 },
        ];
        const track: TimelineEntry[] = [
            { id: 'e1', kind: 'node', refId: 'stn_a', phase: 'enter', showAnimation: true },
            { id: 'e2', kind: 'node', refId: 'stn_a', phase: 'exit', showAnimation: true },
        ];
        const entryIdByEvent = new Map([
            [events[0], 'e1'],
            [events[1], 'e2'],
        ]);
        const old = { enabled: true, lines: [{ elements: [{ id: 'stn_a' }] }] };
        const schedule = [
            { row: { actionType: 'close' as const, quickComplete: true, actionLineId: 'stn_a' }, start: 4, end: 6 },
            { row: { actionType: 'open' as const, quickComplete: true, actionLineId: 'nope' }, start: 0, end: 2 },
        ];
        const next = applyQuickComplete(old as never, schedule as never, events, entryIdByEvent, track, report);
        expect((next[0] as TimelineElementEntry).showAnimation).toBe(true);
        expect((next[1] as TimelineElementEntry).showAnimation).toBe(false);
        expect(report.approximated.some(item => item.feature === 'quickComplete')).toBe(true);
        expect(report.warnings.some(warning => warning.code === 'quick-complete-unmatched')).toBe(true);
    });

    it('falls back to the element synthesized events when the window holds none', () => {
        const report = createConversionReport('rmh', 'rmc');
        const events = [{ at: 0, type: 'enter' as const, refKind: 'node' as const, refId: 'stn_a', order: 0 }];
        const track: TimelineEntry[] = [
            { id: 'e1', kind: 'node', refId: 'stn_a', phase: 'enter', showAnimation: true },
        ];
        const old = { enabled: true, lines: [{ elements: [{ id: 'stn_a' }] }] };
        const next = applyQuickComplete(
            old as never,
            [
                {
                    row: { actionType: 'open' as const, quickComplete: true, actionLineId: 'stn_a' },
                    start: 100,
                    end: 102,
                },
            ] as never,
            events,
            new Map([[events[0], 'e1']]),
            track,
            report
        );
        expect((next[0] as TimelineElementEntry).showAnimation).toBe(false);
    });
});

describe('RMH simultaneous action interleaving', () => {
    it('interleaves A1,B1,C1 / A2,B2,C2 / A3,B3,C3 with only stations joining groups', () => {
        const graph = new MultiDirectedGraph<NodeAttributes, EdgeAttributes, GraphAttributes>();
        for (const id of ['stn_a1', 'stn_b1', 'stn_c1', 'stn_a3', 'stn_b3', 'stn_c3']) {
            graph.addNode(id, { x: 0, y: 0, visible: true, zIndex: 0, type: 'shmetro-basic' } as NodeAttributes);
        }
        for (const id of ['line_a2', 'line_b2', 'line_c2']) {
            graph.addDirectedEdgeWithKey(id, 'stn_a1', 'stn_a3', {} as EdgeAttributes);
        }
        const events: {
            at: number;
            type: 'enter';
            refKind: 'node' | 'edge';
            refId: string;
            withPrevious?: boolean;
            order: number;
        }[] = [];
        const report = createConversionReport('rmh', 'rmc');
        const line = (id: string, ids: string[]) => ({ id, elements: ids.map(refId => ({ id: refId })) });
        synthesizeMissingEvents(
            {
                enabled: true,
                lines: [
                    line('A', ['stn_a1', 'line_a2', 'stn_a3']),
                    line('B', ['stn_b1', 'line_b2', 'stn_b3']),
                    line('C', ['stn_c1', 'line_c2', 'stn_c3']),
                ],
            },
            [
                { row: { actionType: 'open', actionLineId: 'A' }, start: 0, end: 1 },
                { row: { actionType: 'open', actionLineId: 'B', withPrevious: true }, start: 0, end: 1 },
                { row: { actionType: 'open', actionLineId: 'C', withPrevious: true }, start: 0, end: 1 },
            ] as never,
            events as never,
            graph,
            report
        );
        events.sort((a, b) => a.order - b.order);
        expect(events.map(event => event.refId)).toEqual([
            'stn_a1',
            'stn_b1',
            'stn_c1',
            'line_a2',
            'line_b2',
            'line_c2',
            'stn_a3',
            'stn_b3',
            'stn_c3',
        ]);
        expect(events.map(event => event.withPrevious === true)).toEqual([
            false,
            true,
            true,
            false,
            true,
            true,
            false,
            true,
            true,
        ]);
    });
});

describe('RMH timeline disabled but line data retained', () => {
    it('synthesizes a timeline from lines/actionRows instead of a static map', async () => {
        const base = rmhSave();
        const save = rmhSave({
            enabled: false,
            diffs: [],
            lines: [
                { id: 'timeline_line_1', groupId: 1, text: 'L1', elements: [{ id: 'stn_a' }, { id: 'line_ab' }] },
                {
                    id: 'timeline_line_2',
                    groupId: 1,
                    text: 'L2',
                    elements: [{ id: 'stn_b' }, { id: 'stn_far' }],
                },
            ],
            actionRows: [
                {
                    actionType: 'open',
                    actionLineId: 'timeline_line_1',
                    actionDuration: 14,
                    quickComplete: true,
                    date: '1145-1-4',
                    remark: 'line 1 opens',
                },
                {
                    actionType: 'open',
                    actionLineId: 'timeline_line_2',
                    actionDuration: 12,
                    withPrevious: true,
                    date: '1145-1-4',
                    remark: 'line 2 opens',
                },
            ],
        });
        void base;
        const result = await convertRmhToRmc(JSON.stringify(save));
        const timeline = result.revision.timeline;
        const elements = timeline.track.filter(
            entry => entry.kind === 'node' || entry.kind === 'edge'
        ) as TimelineElementEntry[];
        expect(result.report.counts.nodes).toBe(3);
        expect(result.report.counts.edges).toBe(1);
        expect(elements.map(entry => entry.refId)).toEqual(
            expect.arrayContaining(['stn_a', 'line_ab', 'stn_b', 'stn_far'])
        );
        expect(timeline.fixedResources).toEqual([]);
        // quickComplete synthesized entries arrive with no animation; the
        // withPrevious action starts together with the first action's group.
        expect(elements.find(entry => entry.refId === 'stn_a')?.showAnimation).toBe(false);
        expect(elements.find(entry => entry.refId === 'stn_b')?.withPrevious).toBe(true);
        expect(result.report.approximated.some(item => item.feature === 'line-info synthesis')).toBe(true);
        expect(result.report.warnings.some(warning => warning.code === 'no-legacy-timeline')).toBe(false);
        expect(timeline.labelTrack?.map(label => label.text)).toEqual(
            expect.arrayContaining([expect.stringContaining('line 1 opens')])
        );
        // No synthesized RMH cameras, no 0s alignment pauses, and labels use
        // the authored RMH actionDuration.
        expect(timeline.track.some(entry => entry.kind === 'camera')).toBe(false);
        expect(timeline.track.some(entry => entry.kind === 'pause' && entry.duration <= 1e-6)).toBe(false);
        expect(timeline.labelTrack?.[0]?.duration).toBe(14);
        expect(timeline.labelTrack?.[0]?.endTime).toBe(14);
        // No waits to pad to totalDuration; the only pauses are the explicit 1s
        // viewport-adjustment pauses before each instant-appearance run.
        const pauses = timeline.track.filter(entry => entry.kind === 'pause');
        expect(pauses.length).toBeGreaterThan(0);
        expect(pauses.every(entry => entry.kind === 'pause' && entry.duration === 1)).toBe(true);
    });
});

describe('BARC parallel opening groups', () => {
    const entry = (id: string, refId: string, phase: 'enter' | 'exit'): TimelineElementEntry => ({
        id,
        kind: 'node',
        refId,
        phase,
        showAnimation: true,
    });
    const event = (at: number, refId: string, type: 'enter' | 'exit') => ({
        at,
        type,
        refKind: 'node' as const,
        refId,
        order: 0,
    });
    const compiledOf = (events: ReturnType<typeof event>[], track: TimelineEntry[]) => ({
        track,
        entryIndexByEvent: new Map(events.map((item, index) => [item, index + 1])),
        entryIdByEvent: new Map(
            events.map((item, index) => [item, track[index]?.id ?? `missing_${index}`] as [object, string])
        ),
    });

    it('marks same-date openings after the first as withPrevious, adjacent in the track', () => {
        const report = createConversionReport('barc', 'rmc');
        const events = [event(0, 'stn_a', 'enter'), event(0, 'stn_b', 'enter'), event(10, 'stn_c', 'enter')];
        const track: TimelineEntry[] = [
            entry('e1', 'stn_a', 'enter'),
            entry('e2', 'stn_b', 'enter'),
            entry('e3', 'stn_c', 'enter'),
        ];
        const next = markParallelGroupOpenings(events, compiledOf(events, track) as never, report);
        expect((next[0] as TimelineElementEntry).withPrevious).toBeUndefined();
        expect((next[1] as TimelineElementEntry).withPrevious).toBe(true);
        expect((next[2] as TimelineElementEntry).withPrevious).toBeUndefined();
        expect(report.approximated.some(item => item.feature === 'parallel opening groups')).toBe(true);
    });

    it('marks only the adjacent continuation and keeps a follower serial after a keyframe', () => {
        const report = createConversionReport('barc', 'rmc');
        const events = [event(0, 'stn_a', 'enter'), event(0, 'stn_b', 'enter')];
        const track: TimelineEntry[] = [
            entry('e1', 'stn_a', 'enter'),
            { id: 'k', kind: 'keyframe', refId: 'stn_a', x: 0, y: 0 },
            entry('e2', 'stn_b', 'enter'),
        ];
        const next = markParallelGroupOpenings(events, compiledOf(events, track) as never, report);
        // stn_b's previous track entry is a keyframe: the flag would be invalid, so no marking.
        expect((next[2] as TimelineElementEntry).withPrevious).toBeUndefined();

        const report2 = createConversionReport('rmh', 'rmc');
        const serial = applySimultaneousGroups(track, new Set(['stn_b']), report2);
        expect((serial[2] as TimelineElementEntry).withPrevious).toBeUndefined();
        expect(report2.approximated).toHaveLength(0);
    });
});

import { MultiDirectedGraph } from 'graphology';
import { describe, expect, it } from 'vitest';
import { EdgeAttributes, GraphAttributes, NodeAttributes, NodeId } from '../constants/constants';
import { getDisabledCameraEntryIds, TimelineEntry } from '../constants/timeline';
import { createConversionReport, ConversionReport } from './timeline-conversion-report';
import { estimateTimelineElementsBounds, planParallelGroupCameras } from './timeline-camera-planning';

type TimelineGraph = MultiDirectedGraph<NodeAttributes, EdgeAttributes, GraphAttributes>;

const makeGraph = (positions: [string, number, number][]): TimelineGraph => {
    const graph = new MultiDirectedGraph<NodeAttributes, EdgeAttributes, GraphAttributes>();
    for (const [id, x, y] of positions) {
        graph.addNode(id, { x, y, visible: true, zIndex: 0, type: 'london-tube-basic' } as NodeAttributes);
    }
    return graph;
};

const nodeEnter = (id: string, refId: NodeId, withPrevious = false): TimelineEntry => ({
    id,
    kind: 'node',
    refId,
    phase: 'enter',
    showAnimation: true,
    ...(withPrevious ? { withPrevious: true } : {}),
});
const focusEntry = (id: string, bounds = { xMin: 0, yMin: 0, xMax: 10, yMax: 10 }): TimelineEntry => ({
    id,
    kind: 'camera',
    mode: 'focus',
    duration: 3,
    target: { refIds: ['stn_a'], bounds },
});
const cameras = (track: TimelineEntry[]) => track.filter(entry => entry.kind === 'camera');
const cameraModes = (track: TimelineEntry[]) =>
    cameras(track).map(entry => (entry.kind === 'camera' ? entry.mode : undefined));

describe('estimateTimelineElementsBounds', () => {
    it('covers node and edge visual extents with the shared margin', () => {
        const graph = makeGraph([
            ['stn_a', 0, 0],
            ['stn_b', 200, 0],
        ]);
        graph.addDirectedEdgeWithKey('line_ab', 'stn_a', 'stn_b', {} as EdgeAttributes);
        const bounds = estimateTimelineElementsBounds(graph, ['stn_a', 'line_ab']);
        expect(bounds).toBeDefined();
        expect(bounds!.xMin).toBeLessThanOrEqual(-50);
        expect(bounds!.xMax).toBeGreaterThanOrEqual(250);
        expect(bounds!.yMin).toBeLessThanOrEqual(-50);
        expect(bounds!.yMax).toBeGreaterThanOrEqual(50);
    });

    it('uses keyframed (pre-exit) positions through the resolver', () => {
        const graph = makeGraph([['stn_a', 0, 0]]);
        const bounds = estimateTimelineElementsBounds(graph, ['stn_a'], refId =>
            refId === 'stn_a' ? { x: 500, y: 300 } : undefined
        );
        expect(bounds).toEqual({ xMin: 450, yMin: 250, xMax: 550, yMax: 350 });
    });
});

describe('planParallelGroupCameras', () => {
    it('inserts overview + focus with the group bbox before a group and stays alternation-legal', () => {
        const graph = makeGraph([
            ['stn_a', 0, 0],
            ['stn_b', 100, 0],
            ['stn_c', 5000, 0],
        ]);
        const report = createConversionReport('barc', 'rmc');
        const track = [nodeEnter('a', 'stn_a'), nodeEnter('b', 'stn_b', true), nodeEnter('c', 'stn_c')];
        const result = planParallelGroupCameras(track, graph, report, { idPrefix: 'test' });
        expect(result.plannedGroups).toBe(1);
        expect(result.insertions).toEqual([{ index: 0, count: 2 }]);
        expect(cameraModes(result.track)).toEqual(['overview', 'focus']);
        const focus = result.track[1];
        if (focus.kind !== 'camera' || !focus.target) throw new Error('expected targeted focus');
        // The bbox covers both members with the visual margin.
        expect(focus.target.bounds!.xMin).toBeLessThanOrEqual(-50);
        expect(focus.target.bounds!.xMax).toBeGreaterThanOrEqual(150);
        expect(focus.target.refIds).toEqual(['stn_a', 'stn_b']);
        // The inserted overview makes the camera sequence legal.
        expect(getDisabledCameraEntryIds(result.track).size).toBe(0);
        expect(report.warnings).toHaveLength(0);
    });

    it('keeps the current focus when the next group sits inside its bounds', () => {
        const graph = makeGraph([
            ['stn_a', 0, 0],
            ['stn_b', 20, 0],
            ['stn_c', 5000, 0],
        ]);
        const report = createConversionReport('barc', 'rmc');
        const track = [
            focusEntry('cam', { xMin: -60, yMin: -60, xMax: 120, yMax: 60 }),
            nodeEnter('a', 'stn_a'),
            nodeEnter('b', 'stn_b', true),
            nodeEnter('c', 'stn_c'),
        ];
        const result = planParallelGroupCameras(track, graph, report, { idPrefix: 'test' });
        expect(result.plannedGroups).toBe(0);
        expect(result.keptFocuses).toBe(1);
        expect(result.track).toHaveLength(4);
        expect(result.insertions).toHaveLength(0);
    });

    it('merges adjacent similar groups into one widened focus target', () => {
        const graph = makeGraph([
            ['stn_a', 0, 0],
            ['stn_b', 100, 0],
            ['stn_c', 140, 0],
        ]);
        const report = createConversionReport('barc', 'rmc');
        const track = [
            focusEntry('cam', { xMin: -50, yMin: -50, xMax: 150, yMax: 50 }),
            nodeEnter('b', 'stn_b'),
            nodeEnter('c', 'stn_c', true),
        ];
        const result = planParallelGroupCameras(track, graph, report, { idPrefix: 'test' });
        expect(result.mergedFocuses).toBe(1);
        expect(result.track.filter(entry => entry.kind === 'camera')).toHaveLength(1);
        const focus = result.track[0];
        if (focus.kind !== 'camera' || !focus.target?.bounds) throw new Error('expected targeted focus');
        // The bounds widen to cover the second group too.
        expect(focus.target.bounds.xMax).toBeGreaterThanOrEqual(190);
        expect(focus.target.refIds).toEqual(['stn_a', 'stn_b', 'stn_c']);
    });

    it('degrades to overview and reports camera.tooWide when the group spans the whole map', () => {
        const graph = makeGraph([
            ['stn_a', 0, 0],
            ['stn_b', 1000, 0],
            ['stn_c', 500, 0],
        ]);
        const report: ConversionReport = createConversionReport('barc', 'rmc');
        const track = [nodeEnter('a', 'stn_a'), nodeEnter('b', 'stn_b', true), nodeEnter('c', 'stn_c')];
        const result = planParallelGroupCameras(track, graph, report, { idPrefix: 'test' });
        expect(result.degradedOverviews).toBe(1);
        expect(cameraModes(result.track)).toEqual(['overview']);
        expect(report.warnings.some(warning => warning.code === 'camera.tooWide')).toBe(true);
    });
});

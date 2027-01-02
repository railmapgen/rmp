import { describe, expect, it, vi } from 'vitest';
import { MultiDirectedGraph } from 'graphology';
import { MonoColour } from '@railmapgen/rmg-palette-resources';
import stations from '../../components/svgs/stations/stations';
import { CityCode, EdgeAttributes, GraphAttributes, NodeAttributes, Theme } from '../../constants/constants';
import { StationType } from '../../constants/stations';
import {
    createEmptyTimelineDocument,
    TimelineDocument,
    TimelineElementEntry,
    TimelineEntry,
} from '../../constants/timeline';
import {
    createFrameStationGraph,
    embedVideoExportStyles,
    generateAnimationSequence,
    getNodeRevealProgressForFrame,
    getOverviewZoomProgress,
    getPlaybackSegmentDurations,
    getRenderedEdgeLength,
    getStationActivationProgress,
    getVideoWatermarkLayout,
    interpolateCameraZoom,
    normalizeVideoExportOptions,
    renderVideoFrameGeometry,
    VideoExportResolution,
} from './video-export';
import { createVideoFrameScene } from './video-frame-scene';

vi.mock('../fonts', async importOriginal => ({
    ...(await importOriginal<typeof import('../fonts')>()),
    waitForFonts: vi.fn(async () => undefined),
}));

const makeGraph = () => new MultiDirectedGraph<NodeAttributes, EdgeAttributes, GraphAttributes>();

const addNode = (
    graph: MultiDirectedGraph<NodeAttributes, EdgeAttributes, GraphAttributes>,
    id: string,
    x: number,
    y: number
) => {
    graph.addNode(id, {
        visible: true,
        zIndex: 0,
        x,
        y,
        type: StationType.LondonTubeBasic,
    });
};

const addEdge = (
    graph: MultiDirectedGraph<NodeAttributes, EdgeAttributes, GraphAttributes>,
    id: string,
    source: string,
    target: string,
    startFrom: 'from' | 'to' = 'from',
    color: Theme = [CityCode.Other, '', '#000000', MonoColour.white]
) => {
    graph.addDirectedEdgeWithKey(id, source, target, {
        visible: true,
        zIndex: 0,
        type: 'diagonal' as any,
        style: 'single-color' as any,
        reconcileId: '',
        parallelIndex: -1,
        diagonal: {
            startFrom,
            offsetFrom: 0,
            offsetTo: 0,
            roundCornerFactor: 7.5,
        },
        'single-color': {
            color,
        },
    });
};

const toTimeline = (...entries: TimelineEntry[]): TimelineDocument => ({
    ...createEmptyTimelineDocument(),
    track: entries,
});

const nodeEntry = (refId: `stn_${string}`, index: number): TimelineElementEntry => ({
    id: `timeline_node_${index}`,
    kind: 'node',
    refId,
    phase: 'enter',
    showAnimation: true,
});

const edgeEntry = (refId: `line_${string}`, index: number): TimelineElementEntry => ({
    id: `timeline_edge_${index}`,
    kind: 'edge',
    refId,
    phase: 'enter',
    showAnimation: true,
});

describe('video export subscription limits', () => {
    it.each(['720p', '1080p', '2k', '4k'] as VideoExportResolution[])(
        'caps saved %s output options without changing unrelated settings',
        resolution => {
            const saved = { resolution, fps: 60, hideWatermark: true, format: 'webm', isTransparent: true };
            expect(normalizeVideoExportOptions(saved, false)).toEqual({
                ...saved,
                resolution: resolution === '2k' || resolution === '4k' ? '1080p' : resolution,
                fps: 30,
                hideWatermark: false,
            });
            expect(saved).toEqual({ resolution, fps: 60, hideWatermark: true, format: 'webm', isTransparent: true });
        }
    );

    it('preserves lower frame rates', () => {
        const options = { resolution: '720p' as const, fps: 15, hideWatermark: false };
        expect(normalizeVideoExportOptions(options, false)).toEqual(options);
    });

    it('preserves all output options with an Export subscription', () => {
        const options = { resolution: '4k' as const, fps: 60, hideWatermark: true, quality: 95 };
        expect(normalizeVideoExportOptions(options, true)).toEqual(options);
    });
});

describe('video export watermark', () => {
    it('keeps the watermark fixed to the top-right corner when the camera moves', () => {
        const outputWidth = 1280;
        const outputHeight = 720;
        const originalViewBox = { x: -160, y: -90, width: 320, height: 180 };
        const movedViewBox = { x: 840, y: 410, width: 320, height: 180 };

        const getPixelBounds = (viewBox: typeof originalViewBox) => {
            const layout = getVideoWatermarkLayout(viewBox, outputWidth, outputHeight);
            const pixelsPerWorldUnit = outputWidth / viewBox.width;
            return {
                left: (layout.x - viewBox.x) * pixelsPerWorldUnit,
                top: (layout.y - viewBox.y) * pixelsPerWorldUnit,
                width: layout.width * pixelsPerWorldUnit,
                height: layout.height * pixelsPerWorldUnit,
            };
        };

        const originalBounds = getPixelBounds(originalViewBox);
        const movedBounds = getPixelBounds(movedViewBox);

        expect(movedBounds).toEqual(originalBounds);
        expect(originalBounds.top).toBe(32);
        expect(originalBounds.left + originalBounds.width).toBe(outputWidth - 20);
        expect(originalBounds.width).toBeCloseTo(196);
        expect(originalBounds.height).toBeCloseTo(119);
    });
});

describe('generateAnimationSequence', () => {
    it('renders strictly in timeline order when timeline exists', () => {
        const graph = makeGraph();
        addNode(graph, 'stn_a', 0, 0);
        addNode(graph, 'stn_b', 100, 0);
        addNode(graph, 'stn_c', 200, 0);
        addEdge(graph, 'line_ab', 'stn_a', 'stn_b');
        addEdge(graph, 'line_bc', 'stn_b', 'stn_c');

        const timeline = toTimeline(
            nodeEntry('stn_b', 1),
            edgeEntry('line_bc', 2),
            nodeEntry('stn_c', 3),
            nodeEntry('stn_a', 4),
            edgeEntry('line_ab', 5)
        );
        const sequence = generateAnimationSequence(graph, timeline);

        expect(sequence.steps).toEqual([
            { id: 'stn_b', kind: 'node', reverse: false },
            { id: 'line_bc', kind: 'edge', reverse: false },
            { id: 'stn_c', kind: 'node', reverse: false },
            { id: 'stn_a', kind: 'node', reverse: false },
            { id: 'line_ab', kind: 'edge', reverse: false },
        ]);
        expect(sequence.nodes).toEqual(['stn_b', 'stn_c', 'stn_a']);
        expect(sequence.edges).toEqual(['line_bc', 'line_ab']);
    });

    it.each(['from', 'to'] as const)('uses timeline traversal independently of path startFrom=%s', startFrom => {
        const graph = makeGraph();
        addNode(graph, 'stn_a', 0, 0);
        addNode(graph, 'stn_b', 100, 0);
        addEdge(graph, 'line_ab', 'stn_a', 'stn_b', startFrom);

        const forwardTimeline = toTimeline(nodeEntry('stn_a', 1), edgeEntry('line_ab', 2), nodeEntry('stn_b', 3));
        const reverseTimeline = toTimeline(nodeEntry('stn_b', 1), edgeEntry('line_ab', 2), nodeEntry('stn_a', 3));

        const forwardSequence = generateAnimationSequence(graph, forwardTimeline);
        const reverseSequence = generateAnimationSequence(graph, reverseTimeline);

        expect(forwardSequence.steps).toEqual([
            { id: 'stn_a', kind: 'node', reverse: false },
            { id: 'line_ab', kind: 'edge', reverse: false },
            { id: 'stn_b', kind: 'node', reverse: false },
        ]);
        expect(reverseSequence.steps).toEqual([
            { id: 'stn_b', kind: 'node', reverse: false },
            { id: 'line_ab', kind: 'edge', reverse: true },
            { id: 'stn_a', kind: 'node', reverse: false },
        ]);
    });

    it('propagates a known start forward through consecutive line entries', () => {
        const graph = makeGraph();
        addNode(graph, 'stn_a', 0, 0);
        addNode(graph, 'stn_b', 100, 0);
        addNode(graph, 'stn_c', 200, 0);
        addEdge(graph, 'line_ab', 'stn_a', 'stn_b', 'to');
        addEdge(graph, 'line_bc', 'stn_b', 'stn_c', 'to');

        const sequence = generateAnimationSequence(
            graph,
            toTimeline(nodeEntry('stn_a', 1), edgeEntry('line_ab', 2), edgeEntry('line_bc', 3))
        );

        expect(sequence.steps).toEqual([
            { id: 'stn_a', kind: 'node', reverse: false },
            { id: 'line_ab', kind: 'edge', reverse: false },
            { id: 'line_bc', kind: 'edge', reverse: false },
        ]);
    });

    it('propagates a known destination backward through consecutive line entries', () => {
        const graph = makeGraph();
        addNode(graph, 'stn_a', 0, 0);
        addNode(graph, 'stn_b', 100, 0);
        addNode(graph, 'stn_c', 200, 0);
        addEdge(graph, 'line_ab', 'stn_a', 'stn_b', 'to');
        addEdge(graph, 'line_bc', 'stn_b', 'stn_c', 'to');

        const sequence = generateAnimationSequence(
            graph,
            toTimeline(edgeEntry('line_ab', 1), edgeEntry('line_bc', 2), nodeEntry('stn_c', 3))
        );

        expect(sequence.steps).toEqual([
            { id: 'line_ab', kind: 'edge', reverse: false },
            { id: 'line_bc', kind: 'edge', reverse: false },
            { id: 'stn_c', kind: 'node', reverse: false },
        ]);
    });

    it('propagates reverse travel through consecutive line entries', () => {
        const graph = makeGraph();
        addNode(graph, 'stn_a', 0, 0);
        addNode(graph, 'stn_b', 100, 0);
        addNode(graph, 'stn_c', 200, 0);
        addEdge(graph, 'line_ab', 'stn_a', 'stn_b');
        addEdge(graph, 'line_bc', 'stn_b', 'stn_c');

        const sequence = generateAnimationSequence(
            graph,
            toTimeline(nodeEntry('stn_c', 1), edgeEntry('line_bc', 2), edgeEntry('line_ab', 3))
        );

        expect(sequence.steps).toEqual([
            { id: 'stn_c', kind: 'node', reverse: false },
            { id: 'line_bc', kind: 'edge', reverse: true },
            { id: 'line_ab', kind: 'edge', reverse: true },
        ]);
    });

    it('does not propagate line direction across an unrelated valid station', () => {
        const graph = makeGraph();
        addNode(graph, 'stn_a', 0, 0);
        addNode(graph, 'stn_b', 100, 0);
        addNode(graph, 'stn_c', 200, 0);
        addNode(graph, 'stn_x', 300, 0);
        addEdge(graph, 'line_ab', 'stn_a', 'stn_b');
        addEdge(graph, 'line_cb', 'stn_c', 'stn_b');

        const sequence = generateAnimationSequence(
            graph,
            toTimeline(edgeEntry('line_ab', 1), nodeEntry('stn_x', 2), edgeEntry('line_cb', 3))
        );

        expect(sequence.steps).toEqual([
            { id: 'line_ab', kind: 'edge', reverse: false },
            { id: 'stn_x', kind: 'node', reverse: false },
            { id: 'line_cb', kind: 'edge', reverse: false },
        ]);
    });

    it('falls back to source-to-target for disconnected consecutive lines', () => {
        const graph = makeGraph();
        addNode(graph, 'stn_a', 0, 0);
        addNode(graph, 'stn_b', 100, 0);
        addNode(graph, 'stn_c', 200, 0);
        addNode(graph, 'stn_d', 300, 0);
        addEdge(graph, 'line_ab', 'stn_a', 'stn_b');
        addEdge(graph, 'line_dc', 'stn_d', 'stn_c', 'to');

        const sequence = generateAnimationSequence(
            graph,
            toTimeline(nodeEntry('stn_a', 1), edgeEntry('line_ab', 2), edgeEntry('line_dc', 3))
        );

        expect(sequence.steps).toEqual([
            { id: 'stn_a', kind: 'node', reverse: false },
            { id: 'line_ab', kind: 'edge', reverse: false },
            { id: 'line_dc', kind: 'edge', reverse: false },
        ]);
    });

    it('prefers the previous station when adjacent stations conflict', () => {
        const graph = makeGraph();
        addNode(graph, 'stn_a', 0, 0);
        addNode(graph, 'stn_b', 100, 0);
        addEdge(graph, 'line_ab', 'stn_a', 'stn_b');

        const sequence = generateAnimationSequence(
            graph,
            toTimeline(nodeEntry('stn_a', 1), edgeEntry('line_ab', 2), nodeEntry('stn_a', 3))
        );

        expect(sequence.steps[1]).toEqual({ id: 'line_ab', kind: 'edge', reverse: false });
    });

    it('filters invalid references before inferring adjacent station direction', () => {
        const graph = makeGraph();
        addNode(graph, 'stn_a', 0, 0);
        addNode(graph, 'stn_b', 100, 0);
        addEdge(graph, 'line_ab', 'stn_a', 'stn_b', 'to');

        const sequence = generateAnimationSequence(
            graph,
            toTimeline(
                nodeEntry('stn_a', 1),
                nodeEntry('stn_missing', 2),
                edgeEntry('line_ab', 3),
                edgeEntry('line_missing', 4),
                nodeEntry('stn_b', 5)
            )
        );

        expect(sequence.steps).toEqual([
            { id: 'stn_a', kind: 'node', reverse: false },
            { id: 'line_ab', kind: 'edge', reverse: false },
            { id: 'stn_b', kind: 'node', reverse: false },
        ]);
    });

    it('preserves entrance order and direction when a pro timeline includes keyframes and exits', () => {
        const graph = makeGraph();
        addNode(graph, 'stn_a', 0, 0);
        addNode(graph, 'stn_b', 100, 0);
        addNode(graph, 'stn_c', 200, 0);
        addEdge(graph, 'line_ab', 'stn_a', 'stn_b');
        addEdge(graph, 'line_bc', 'stn_b', 'stn_c');

        const entrances = [
            nodeEntry('stn_c', 1),
            nodeEntry('stn_a', 2),
            edgeEntry('line_ab', 3),
            edgeEntry('line_bc', 4),
            nodeEntry('stn_b', 5),
        ];
        const timeline: TimelineDocument = {
            ...toTimeline(
                ...entrances.slice(0, 3),
                { id: 'timeline_keyframe', kind: 'keyframe', refId: 'stn_c', x: 300, y: 100 },
                { ...nodeEntry('stn_c', 6), phase: 'exit' },
                { ...edgeEntry('line_ab', 7), phase: 'exit' },
                ...entrances.slice(3)
            ),
        };

        const sequence = generateAnimationSequence(graph, timeline);

        expect(sequence).toEqual(generateAnimationSequence(graph, toTimeline(...entrances)));
        expect(sequence.steps).toEqual([
            { id: 'stn_c', kind: 'node', reverse: false },
            { id: 'stn_a', kind: 'node', reverse: false },
            { id: 'line_ab', kind: 'edge', reverse: false },
            { id: 'line_bc', kind: 'edge', reverse: true },
            { id: 'stn_b', kind: 'node', reverse: false },
        ]);
    });

    it('falls back to spatial order when timeline is absent', () => {
        const graph = makeGraph();
        addNode(graph, 'stn_a', 100, 100);
        addNode(graph, 'stn_b', 200, 100);
        addNode(graph, 'stn_c', 150, 200);
        addEdge(graph, 'line_ab', 'stn_a', 'stn_b');
        addEdge(graph, 'line_bc', 'stn_b', 'stn_c', 'to');

        const sequence = generateAnimationSequence(graph, createEmptyTimelineDocument());

        expect(sequence.nodes).toEqual(['stn_a', 'stn_b', 'stn_c']);
        expect(sequence.edges).toEqual(['line_ab', 'line_bc']);
        expect(sequence.steps).toEqual([
            { id: 'stn_a', kind: 'node', reverse: false },
            { id: 'stn_b', kind: 'node', reverse: false },
            { id: 'stn_c', kind: 'node', reverse: false },
            { id: 'line_ab', kind: 'edge', reverse: false },
            { id: 'line_bc', kind: 'edge', reverse: false },
        ]);
    });
});

describe('getPlaybackSegmentDurations', () => {
    it('uses a fixed drawing speed and reserves one second for a camera reposition pause', () => {
        const durations = getPlaybackSegmentDurations(30, [100, 200], 1);

        expect(durations).toEqual({
            edgeDurations: [1, 2],
            pauseDuration: 1,
        });
    });

    it('does not change existing edge durations when the timeline grows or adds pauses', () => {
        const shortTimeline = getPlaybackSegmentDurations(30, [100, 200], 0);
        const longTimeline = getPlaybackSegmentDurations(30, [100, 200, 3000], 2);

        expect(longTimeline.edgeDurations.slice(0, 2)).toEqual(shortTimeline.edgeDurations);
        // Long lines receive extra time beyond the first two seconds' worth of length: (3000 + 0.5 * 2800) / 100.
        expect(longTimeline.edgeDurations[2]).toBe(44);
        expect(shortTimeline.pauseDuration).toBe(0);
        expect(longTimeline.pauseDuration).toBe(1);
    });

    it.each([
        [0.5, [2, 5]],
        [2, [0.5, 1]],
    ] as const)(
        'scales drawing speed by %s with long-line pacing and without changing camera pauses',
        (multiplier, expected) => {
            const durations = getPlaybackSegmentDurations(30, [100, 200], 1, multiplier);

            expect(durations.edgeDurations).toEqual(expected);
            expect(durations.pauseDuration).toBe(1);
        }
    );

    it('keeps drawing speed consistent at different frame rates', () => {
        expect(getPlaybackSegmentDurations(60, [100, 200], 1, 1.5)).toEqual(
            getPlaybackSegmentDurations(30, [100, 200], 1, 1.5)
        );
    });

    it('gives very short lines at least one frame without accelerating other lines', () => {
        const durations = getPlaybackSegmentDurations(30, [1, 1000], 0);
        expect(durations.edgeDurations[0]).toBeCloseTo(1 / 30);
        // 1000 units: (1000 + 0.5 * 800) / 100.
        expect(durations.edgeDurations[1]).toBe(14);
    });

    it('uses one frame for invalid line lengths', () => {
        const durations = getPlaybackSegmentDurations(30, [0, Number.NaN, -1, Number.POSITIVE_INFINITY], 0);

        expect(durations.edgeDurations).toEqual(Array(4).fill(1 / 30));
        expect(durations.pauseDuration).toBe(0);
    });

    it.each([
        [0, 2],
        [10, 0.5],
        [Number.NaN, 1],
    ])('handles an out-of-range speed multiplier of %s', (multiplier, expectedDuration) => {
        expect(getPlaybackSegmentDurations(30, [100], 0, multiplier).edgeDurations).toEqual([expectedDuration]);
    });

    it('handles a timeline with no edges', () => {
        expect(getPlaybackSegmentDurations(30, [], 0)).toEqual({ edgeDurations: [], pauseDuration: 0 });
    });
});

describe('getRenderedEdgeLength', () => {
    it('measures the first main SVG path without accumulating style layers', () => {
        const graph = makeGraph();
        addNode(graph, 'stn_a', 0, 0);
        addNode(graph, 'stn_b', 100, 0);
        addEdge(graph, 'line_ab', 'stn_a', 'stn_b', 'to');

        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        const group = document.createElementNS('http://www.w3.org/2000/svg', 'g');
        const primaryPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        const decorativePath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        group.id = 'line_ab';
        primaryPath.getTotalLength = () => 240;
        decorativePath.getTotalLength = () => 480;
        group.append(primaryPath, decorativePath);
        svg.appendChild(group);

        expect(getRenderedEdgeLength(graph, svg, 'line_ab')).toBe(240);
    });

    it('falls back to endpoint distance when the SVG path cannot be measured', () => {
        const graph = makeGraph();
        addNode(graph, 'stn_a', 0, 0);
        addNode(graph, 'stn_b', 30, 40);
        addEdge(graph, 'line_ab', 'stn_a', 'stn_b');

        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');

        expect(getRenderedEdgeLength(graph, svg, 'line_ab')).toBe(50);
    });
});

describe('station frame geometry', () => {
    const renderFrameGraph = async (graph: ReturnType<typeof makeGraph>) => {
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        await renderVideoFrameGeometry(graph, svg);
        return svg;
    };

    it('renders a Suzhou interchange from the visible line colors for the current frame', async () => {
        const graph = makeGraph();
        const stationType = StationType.SuzhouRTInt;
        const line1: Theme = [CityCode.Suzhou, 'sz1', '#78BA25', MonoColour.white];
        const line2: Theme = [CityCode.Suzhou, 'sz2', '#ED3240', MonoColour.white];
        const line3: Theme = [CityCode.Suzhou, 'sz3', '#F39800', MonoColour.white];
        const attrs = structuredClone(stations[stationType].defaultAttrs);
        attrs.transfer = [
            [
                [...line1, '', ''],
                [...line2, '', ''],
                [...line3, '', ''],
            ],
        ];

        graph.addNode('stn_suzhou', {
            visible: true,
            zIndex: 0,
            x: 0,
            y: 0,
            type: stationType,
            [stationType]: attrs,
        });
        addNode(graph, 'misc_node_1', 100, 0);
        addNode(graph, 'misc_node_2', 0, 100);
        addNode(graph, 'misc_node_3', -100, 0);
        addEdge(graph, 'line_1', 'stn_suzhou', 'misc_node_1', 'from', line1);
        addEdge(graph, 'line_2', 'stn_suzhou', 'misc_node_2', 'from', line2);
        addEdge(graph, 'line_3', 'stn_suzhou', 'misc_node_3', 'from', line3);

        const frameGraph = createFrameStationGraph(graph, new Set(['line_1', 'line_2']));
        const frameAttrs = frameGraph.getNodeAttribute('stn_suzhou', StationType.SuzhouRTInt);
        const markup = (await renderFrameGraph(frameGraph)).outerHTML;

        expect(frameGraph.getNodeAttribute('stn_suzhou', 'type')).toBe(StationType.SuzhouRTInt);
        expect(frameAttrs?.transfer[0].map(transfer => transfer[2])).toEqual(['#78BA25', '#ED3240']);
        expect(markup).toContain('fill="#78BA25"');
        expect(markup).toContain('fill="#ED3240"');
        expect(markup).not.toContain('fill="#F39800"');
    });

    it('keeps the Suzhou interchange hit area transparent after the reveal animation', async () => {
        const graph = makeGraph();
        const stationType = StationType.SuzhouRTInt;
        graph.addNode('stn_suzhou', {
            visible: true,
            zIndex: 0,
            x: 0,
            y: 0,
            type: stationType,
            [stationType]: structuredClone(stations[stationType].defaultAttrs),
        });

        const svg = await renderFrameGraph(graph);
        const scene = createVideoFrameScene(svg, { nodeIds: ['stn_suzhou'], edgeIds: [] });
        scene.applyNode('stn_suzhou', { visible: true, progress: 1 });
        const container = scene.getGroup('stn_suzhou')!;

        expect(container.getAttribute('opacity')).toBe('1');
        expect(container.querySelector('#stn_core_stn_suzhou')?.getAttribute('opacity')).toBe('0');
        expect(
            Array.from(container.querySelectorAll('circle')).map(circle => circle.getAttribute('opacity'))
        ).not.toContain('0');
    });

    it('renders the visible line color when a Suzhou interchange is temporarily a basic station', () => {
        const graph = makeGraph();
        const stationType = StationType.SuzhouRTInt;
        const lineColor: Theme = [CityCode.Suzhou, 'sz2', '#ED3240', MonoColour.white];

        graph.addNode('stn_suzhou', {
            visible: true,
            zIndex: 0,
            x: 0,
            y: 0,
            type: stationType,
            [stationType]: structuredClone(stations[stationType].defaultAttrs),
        });
        addNode(graph, 'misc_node_1', 100, 0);
        addEdge(graph, 'line_1', 'stn_suzhou', 'misc_node_1', 'from', lineColor);

        const frameGraph = createFrameStationGraph(graph, new Set(['line_1']));
        const frameAttrs = frameGraph.getNodeAttribute('stn_suzhou', StationType.SuzhouRTBasic);

        expect(frameGraph.getNodeAttribute('stn_suzhou', 'type')).toBe(StationType.SuzhouRTBasic);
        expect(frameAttrs?.color).toEqual(lineColor);
    });

    it('preserves the current map station state when automatic station type changes are disabled', () => {
        const graph = makeGraph();
        const stationType = StationType.SuzhouRTInt;
        graph.addNode('stn_suzhou', {
            visible: true,
            zIndex: 0,
            x: 0,
            y: 0,
            type: stationType,
            [stationType]: structuredClone(stations[stationType].defaultAttrs),
        });

        const frameGraph = createFrameStationGraph(graph, new Set(), false);

        expect(frameGraph).not.toBe(graph);
        expect(frameGraph.export()).toEqual(graph.export());
        expect(frameGraph.getNodeAttribute('stn_suzhou', 'type')).toBe(StationType.SuzhouRTInt);
    });
});

describe('embedVideoExportStyles', () => {
    it('embeds the station name outline CSS used by dynamically replaced stations', () => {
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.innerHTML = '<g class="rmp-name-outline" stroke-width="2.5"><text>Station</text></g>';

        embedVideoExportStyles(svg);
        embedVideoExportStyles(svg);
        expect(svg.querySelectorAll('style#rmp_video_export_styles')).toHaveLength(1);

        const style = svg.querySelector('style#rmp_video_export_styles');
        expect(style?.textContent).toContain('.rmp-name-outline');
        expect(style?.textContent).toContain('paint-order: stroke');
        expect(style?.textContent).toContain('stroke: #ffffff');
        expect(svg.outerHTML).toContain('class="rmp-name-outline"');
    });
});

describe('interpolateCameraZoom', () => {
    it('uses the current zoom and whole-map fit at the transition endpoints', () => {
        expect(interpolateCameraZoom(200, 25, 0)).toBe(200);
        expect(interpolateCameraZoom(200, 25, 1)).toBe(25);
    });
});

describe('getStationActivationProgress', () => {
    it('reveals an approaching station earlier when the viewport is zoomed out', () => {
        const zoomedOutProgress = getStationActivationProgress(1000, 50);
        const zoomedInProgress = getStationActivationProgress(1000, 200);

        expect(zoomedOutProgress).toBeLessThan(zoomedInProgress);
        expect(zoomedOutProgress).toBeGreaterThanOrEqual(0);
        expect(zoomedInProgress).toBeLessThanOrEqual(1);
    });

    it('reveals the station immediately when the whole line fits inside the viewport radius', () => {
        expect(getStationActivationProgress(50, 100)).toBe(0);
    });

    it('waits for the line endpoint when its rendered length is unavailable', () => {
        expect(getStationActivationProgress(0, 100)).toBe(1);
        expect(getStationActivationProgress(Number.NaN, 100)).toBe(1);
    });
});

describe('getNodeRevealProgressForFrame', () => {
    it.each([15, 24])('finishes the short station fade by 0.4 seconds at %s FPS', fps => {
        const endFrame = Math.ceil(fps * 0.4);
        expect(getNodeRevealProgressForFrame('stn_station', endFrame, 0, fps)).toEqual({
            nodeProgress: 1,
            textProgress: 1,
        });
        expect(getNodeRevealProgressForFrame('stn_station', endFrame - 1, 0, fps).nodeProgress).toBeLessThan(1);
    });

    it('fades stations and their names in together over 0.4 seconds', () => {
        expect(getNodeRevealProgressForFrame('stn_station', 10, 10, 30)).toEqual({
            nodeProgress: 0,
            textProgress: 0,
        });
        expect(getNodeRevealProgressForFrame('stn_station', 16, 10, 30)).toEqual({
            nodeProgress: 0.5,
            textProgress: 0.5,
        });
        expect(getNodeRevealProgressForFrame('stn_station', 22, 10, 30)).toEqual({
            nodeProgress: 1,
            textProgress: 1,
        });
    });
});

describe('getOverviewZoomProgress', () => {
    it('reaches the fullscreen scale halfway through the overview and holds it', () => {
        expect(getOverviewZoomProgress(0, 30)).toBe(0);
        expect(getOverviewZoomProgress(14, 30)).toBe(1);
        expect(getOverviewZoomProgress(29, 30)).toBe(1);
    });
});

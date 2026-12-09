import { MonoColour } from '@railmapgen/rmg-palette-resources';
import { MultiDirectedGraph } from 'graphology';
import { beforeEach, describe, expect, it } from 'vitest';
import { CityCode, EdgeAttributes, GraphAttributes, Id, LineId, NodeAttributes, NodeId } from '../constants/constants';
import { LinePathType, LineStyleType } from '../constants/lines';
import { MiscNodeType } from '../constants/nodes';
import { StationType } from '../constants/stations';
import {
    CLIPBOARD_VERSION,
    EdgeSpecificAttrsClipboardData,
    exportEdgeSpecificAttrs,
    exportNodeSpecificAttrs,
    exportSelectedNodesAndEdges,
    getSelectedElementsType,
    importEdgeSpecificAttrs,
    importNodeSpecificAttrs,
    importSelectedNodesAndEdges,
    MasterSpecificAttrsClipboard,
    NodeSpecificAttrsClipboardData,
    parseClipboardData,
} from './clipboard';
import { CURRENT_VERSION } from './save';

const makeGenericLayers = (count: number) =>
    Array.from({ length: count }, (_, index) => ({
        id: `layer_${index}`,
        color: ['shanghai', `sh${index + 1}`, `#00000${index}`, '#fff'],
        width: 5 + index,
        opacity: 1,
        linecap: 'butt' as const,
        dash: 0,
        gap: 0,
    }));

const makeLinePathsClipboard = (types: LinePathType[]) => {
    const sourceGraph = new MultiDirectedGraph<NodeAttributes, EdgeAttributes, GraphAttributes>();
    const nodeId1 = 'stn_node1' as NodeId;
    const nodeId2 = 'stn_node2' as NodeId;
    sourceGraph.addNode(nodeId1, { x: 0, y: 0, type: StationType.ShmetroBasic, visible: true, zIndex: 0 });
    sourceGraph.addNode(nodeId2, { x: 100, y: 100, type: StationType.ShmetroBasic, visible: true, zIndex: 0 });

    const selected = new Set<Id>([nodeId1, nodeId2]);
    types.forEach(type => {
        const edgeId = `line_${type}` as LineId;
        sourceGraph.addDirectedEdgeWithKey(edgeId, nodeId1, nodeId2, {
            type,
            style: LineStyleType.SingleColor,
            visible: true,
            zIndex: 0,
            reconcileId: '',
            parallelIndex: -1,
            [type]: {},
            [LineStyleType.SingleColor]: {
                color: [CityCode.Shanghai, 'sh1', '#E4002B', MonoColour.white],
            },
        } as EdgeAttributes);
        selected.add(edgeId);
    });

    return exportSelectedNodesAndEdges(sourceGraph, selected);
};

describe('Unit tests for specific attributes clipboard functions', () => {
    let graph: MultiDirectedGraph<NodeAttributes, EdgeAttributes, GraphAttributes>;

    beforeEach(() => {
        graph = new MultiDirectedGraph<NodeAttributes, EdgeAttributes, GraphAttributes>();
    });

    describe('exportNodeSpecificAttrs', () => {
        it('should export specific attributes from a node', () => {
            const nodeId = 'stn_test1' as NodeId;
            graph.addNode(nodeId, {
                x: 100,
                y: 200,
                type: StationType.ShmetroBasic,
                visible: true,
                zIndex: 0,
                [StationType.ShmetroBasic]: {
                    names: ['测试站', 'Test Station'],
                    nameOffsetX: 'middle',
                    nameOffsetY: 'bottom',
                },
            } as NodeAttributes);

            const result = exportNodeSpecificAttrs(graph, nodeId);
            const parsed = JSON.parse(result) as NodeSpecificAttrsClipboardData;

            expect(parsed.app).toBe('rmp');
            expect(parsed.version).toBe(CLIPBOARD_VERSION);
            expect(parsed.saveVersion).toBe(CURRENT_VERSION);
            expect(parsed.type).toBe(StationType.ShmetroBasic);
            expect(parsed.specificAttrs).toEqual({
                nameOffsetX: 'middle',
                nameOffsetY: 'bottom',
            });
        });

        it('should omit names while preserving other station attributes', () => {
            const nodeId = 'stn_test2' as NodeId;
            graph.addNode(nodeId, {
                x: 100,
                y: 200,
                type: StationType.ShmetroBasic,
                visible: true,
                zIndex: 0,
                [StationType.ShmetroBasic]: {
                    names: ['测试站', 'Test Station'],
                    nameOffsetX: 'right',
                    nameOffsetY: 'top',
                },
            } as NodeAttributes);

            const result = exportNodeSpecificAttrs(graph, nodeId);
            const parsed = JSON.parse(result) as NodeSpecificAttrsClipboardData;

            expect(parsed.specificAttrs).toEqual({
                nameOffsetX: 'right',
                nameOffsetY: 'top',
            });
        });
    });

    describe('exportEdgeSpecificAttrs', () => {
        it('should export style attributes and roundCornerFactor from an edge', () => {
            const nodeId1 = 'stn_node1' as NodeId;
            const nodeId2 = 'stn_node2' as NodeId;
            const edgeId = 'line_test1' as LineId;

            graph.addNode(nodeId1, { x: 0, y: 0, type: StationType.ShmetroBasic, visible: true, zIndex: 0 });
            graph.addNode(nodeId2, { x: 100, y: 100, type: StationType.ShmetroBasic, visible: true, zIndex: 0 });
            graph.addDirectedEdgeWithKey(edgeId, nodeId1, nodeId2, {
                type: LinePathType.Diagonal,
                style: LineStyleType.SingleColor,
                visible: true,
                zIndex: 0,
                reconcileId: 'test',
                parallelIndex: -1,
                [LinePathType.Diagonal]: {
                    startFrom: 'from',
                    offsetFrom: 0,
                    offsetTo: 0,
                    roundCornerFactor: 15,
                },
                [LineStyleType.SingleColor]: {
                    color: ['shanghai', 'sh1', '#e4002b', '#fff'],
                },
            } as EdgeAttributes);

            const result = exportEdgeSpecificAttrs(graph, edgeId);
            const parsed = JSON.parse(result) as EdgeSpecificAttrsClipboardData;

            expect(parsed.app).toBe('rmp');
            expect(parsed.version).toBe(CLIPBOARD_VERSION);
            expect(parsed.type).toBe(LineStyleType.SingleColor);
            expect(parsed.pathType).toBe(LinePathType.Diagonal);
            expect(parsed.roundCornerFactor).toBe(15);
            expect(parsed.styleAttrs).toEqual({
                color: ['shanghai', 'sh1', '#e4002b', '#fff'],
            });
        });

        it('should not include roundCornerFactor if not present (simple path)', () => {
            const nodeId1 = 'stn_node1' as NodeId;
            const nodeId2 = 'stn_node2' as NodeId;
            const edgeId = 'line_test2' as LineId;

            graph.addNode(nodeId1, { x: 0, y: 0, type: StationType.ShmetroBasic, visible: true, zIndex: 0 });
            graph.addNode(nodeId2, { x: 100, y: 100, type: StationType.ShmetroBasic, visible: true, zIndex: 0 });
            graph.addDirectedEdgeWithKey(edgeId, nodeId1, nodeId2, {
                type: LinePathType.Simple,
                style: LineStyleType.SingleColor,
                visible: true,
                zIndex: 0,
                reconcileId: 'test',
                parallelIndex: -1,
                [LinePathType.Simple]: {
                    offset: 0,
                },
                [LineStyleType.SingleColor]: {
                    color: ['shanghai', 'sh1', '#e4002b', '#fff'],
                },
            } as EdgeAttributes);

            const result = exportEdgeSpecificAttrs(graph, edgeId);
            const parsed = JSON.parse(result) as EdgeSpecificAttrsClipboardData;

            expect(parsed.roundCornerFactor).toBeUndefined();
        });
    });

    describe('parseClipboardData', () => {
        it('should parse node-attrs clipboard data', () => {
            const data: NodeSpecificAttrsClipboardData = {
                app: 'rmp',
                version: CLIPBOARD_VERSION,
                saveVersion: CURRENT_VERSION,
                type: StationType.ShmetroBasic,
                specificAttrs: { nameOffsetX: 'middle', nameOffsetY: 'bottom' },
            };

            const result = parseClipboardData(JSON.stringify(data));

            expect(result).not.toBeNull();
            expect(result?.type).toBe(StationType.ShmetroBasic);
        });

        it('should parse edge-attrs clipboard data', () => {
            const data: EdgeSpecificAttrsClipboardData = {
                app: 'rmp',
                version: CLIPBOARD_VERSION,
                saveVersion: CURRENT_VERSION,
                type: LineStyleType.SingleColor,
                pathType: LinePathType.Diagonal,
                roundCornerFactor: 10,
                styleAttrs: {},
            };

            const result = parseClipboardData(JSON.stringify(data));

            expect(result).not.toBeNull();
            expect(result?.type).toBe(LineStyleType.SingleColor);
        });

        it('should parse elements clipboard data', () => {
            const data = {
                app: 'rmp',
                version: CLIPBOARD_VERSION,
                saveVersion: CURRENT_VERSION,
                type: 'elements',
                nodesWithAttrs: {},
                edgesWithAttrs: {},
                avgX: 0,
                avgY: 0,
            };

            const result = parseClipboardData(JSON.stringify(data));

            expect(result).not.toBeNull();
            expect(result?.type).toBe('elements');
        });

        it('should return null for invalid data', () => {
            expect(parseClipboardData('not json')).toBeNull();
            expect(parseClipboardData(JSON.stringify({ app: 'other' }))).toBeNull();
            expect(parseClipboardData(JSON.stringify({ app: 'rmp', version: 999 }))).toBeNull();
            // Missing saveVersion should also return null
            expect(parseClipboardData(JSON.stringify({ app: 'rmp', version: CLIPBOARD_VERSION }))).toBeNull();
            // Wrong saveVersion should return null
            expect(
                parseClipboardData(
                    JSON.stringify({
                        app: 'rmp',
                        version: CLIPBOARD_VERSION,
                        saveVersion: CURRENT_VERSION + 1,
                        type: 'elements',
                    })
                )
            ).toBeNull();
        });
        it('should return null for unrecognized clipboard type', () => {
            expect(
                parseClipboardData(
                    JSON.stringify({
                        app: 'rmp',
                        version: CLIPBOARD_VERSION,
                        saveVersion: CURRENT_VERSION,
                        type: 'not-a-type',
                    })
                )
            ).toBeNull();
        });
    });

    describe('importSelectedNodesAndEdges', () => {
        it('should reject specific-attrs clipboard data instead of treating it as elements', () => {
            const nodeId = 'stn_test1' as NodeId;
            graph.addNode(nodeId, {
                x: 100,
                y: 200,
                type: StationType.ShmetroBasic,
                visible: true,
                zIndex: 0,
                [StationType.ShmetroBasic]: {
                    names: ['测试站', 'Test Station'],
                    nameOffsetX: 'middle',
                    nameOffsetY: 'bottom',
                },
            } as NodeAttributes);

            const clipboardText = exportNodeSpecificAttrs(graph, nodeId);

            expect(() => importSelectedNodesAndEdges(clipboardText, graph, false, false, false, 0, 0)).toThrow(
                'Clipboard does not contain element data'
            );
        });

        it('should clamp pasted generic line styles to two layers for free users', () => {
            const sourceGraph = new MultiDirectedGraph<NodeAttributes, EdgeAttributes, GraphAttributes>();
            const nodeId1 = 'stn_node1' as NodeId;
            const nodeId2 = 'stn_node2' as NodeId;
            const edgeId = 'line_test1' as LineId;

            sourceGraph.addNode(nodeId1, { x: 0, y: 0, type: StationType.ShmetroBasic, visible: true, zIndex: 0 });
            sourceGraph.addNode(nodeId2, { x: 100, y: 100, type: StationType.ShmetroBasic, visible: true, zIndex: 0 });
            sourceGraph.addDirectedEdgeWithKey(edgeId, nodeId1, nodeId2, {
                type: LinePathType.Diagonal,
                style: LineStyleType.Generic,
                visible: true,
                zIndex: 0,
                reconcileId: 'test',
                parallelIndex: -1,
                [LinePathType.Diagonal]: {
                    startFrom: 'from',
                    offsetFrom: 0,
                    offsetTo: 0,
                    roundCornerFactor: 15,
                },
                [LineStyleType.Generic]: {
                    layers: makeGenericLayers(3),
                },
            } as EdgeAttributes);

            const clipboardText = exportSelectedNodesAndEdges(sourceGraph, new Set([nodeId1, nodeId2, edgeId]));
            const destGraph = new MultiDirectedGraph<NodeAttributes, EdgeAttributes, GraphAttributes>();

            importSelectedNodesAndEdges(clipboardText, destGraph, false, false, true, 0, 0);

            expect(destGraph.getEdgeAttribute(edgeId, LineStyleType.Generic)).toEqual({
                layers: makeGenericLayers(2),
            });
        });

        it('retains every known path when pasting restricted existing content', () => {
            const types = Object.values(LinePathType);
            const clipboardText = makeLinePathsClipboard(types);
            const destGraph = new MultiDirectedGraph<NodeAttributes, EdgeAttributes, GraphAttributes>();

            const { nodes, edges } = importSelectedNodesAndEdges(clipboardText, destGraph, false, true, false, 0, 0);

            expect(nodes).toEqual(new Set(['stn_node1', 'stn_node2']));
            expect([...edges].map(edge => destGraph.getEdgeAttribute(edge, 'type'))).toEqual(types);
        });
    });

    describe('importNodeSpecificAttrs', () => {
        it('should apply attributes to nodes of the same type', () => {
            const nodeId1 = 'stn_test1' as NodeId;
            const nodeId2 = 'stn_test2' as NodeId;

            graph.addNode(nodeId1, {
                x: 100,
                y: 200,
                type: StationType.ShmetroBasic,
                visible: true,
                zIndex: 0,
                [StationType.ShmetroBasic]: {
                    names: ['旧站一', 'Old Station 1'],
                    nameOffsetX: 'right',
                    nameOffsetY: 'top',
                },
            } as NodeAttributes);
            graph.addNode(nodeId2, {
                x: 300,
                y: 400,
                type: StationType.ShmetroBasic,
                visible: true,
                zIndex: 0,
                [StationType.ShmetroBasic]: {
                    names: ['旧站二', 'Old Station 2'],
                    nameOffsetX: 'middle',
                    nameOffsetY: 'top',
                },
            } as NodeAttributes);

            const data: NodeSpecificAttrsClipboardData = {
                app: 'rmp',
                version: CLIPBOARD_VERSION,
                saveVersion: CURRENT_VERSION,
                type: StationType.ShmetroBasic,
                specificAttrs: { nameOffsetX: 'left', nameOffsetY: 'bottom' },
            };

            const result = importNodeSpecificAttrs(graph, new Set([nodeId1, nodeId2]), data);

            expect(result).toBe(true);
            expect(graph.getNodeAttribute(nodeId1, StationType.ShmetroBasic)).toEqual({
                names: ['旧站一', 'Old Station 1'],
                nameOffsetX: 'left',
                nameOffsetY: 'bottom',
            });
            expect(graph.getNodeAttribute(nodeId2, StationType.ShmetroBasic)).toEqual({
                names: ['旧站二', 'Old Station 2'],
                nameOffsetX: 'left',
                nameOffsetY: 'bottom',
            });
        });

        it('should not apply attributes to nodes of different type', () => {
            const nodeId = 'stn_test1' as NodeId;

            graph.addNode(nodeId, {
                x: 100,
                y: 200,
                type: StationType.GzmtrBasic,
                visible: true,
                zIndex: 0,
            });

            const data: NodeSpecificAttrsClipboardData = {
                app: 'rmp',
                version: CLIPBOARD_VERSION,
                saveVersion: CURRENT_VERSION,
                type: StationType.ShmetroBasic,
                specificAttrs: { nameOffsetX: 'left', nameOffsetY: 'bottom' },
            };

            const result = importNodeSpecificAttrs(graph, new Set([nodeId]), data);

            expect(result).toBe(false);
            expect(graph.getNodeAttribute(nodeId, StationType.ShmetroBasic)).toBeUndefined();
        });

        it('should ignore non-node ids in the selected elements', () => {
            const nodeId1 = 'stn_test1' as NodeId;
            const nodeId2 = 'stn_test2' as NodeId;
            const edgeId = 'line_test1' as LineId;

            graph.addNode(nodeId1, {
                x: 100,
                y: 200,
                type: StationType.ShmetroBasic,
                visible: true,
                zIndex: 0,
                [StationType.ShmetroBasic]: {
                    names: ['旧站一', 'Old Station 1'],
                    nameOffsetX: 'right',
                    nameOffsetY: 'top',
                },
            } as NodeAttributes);
            graph.addNode(nodeId2, {
                x: 300,
                y: 400,
                type: StationType.ShmetroBasic,
                visible: true,
                zIndex: 0,
                [StationType.ShmetroBasic]: {
                    names: ['旧站二', 'Old Station 2'],
                    nameOffsetX: 'middle',
                    nameOffsetY: 'top',
                },
            } as NodeAttributes);
            graph.addDirectedEdgeWithKey(edgeId, nodeId1, nodeId2, {
                type: LinePathType.Simple,
                style: LineStyleType.SingleColor,
                visible: true,
                zIndex: 0,
                reconcileId: 'test',
                parallelIndex: -1,
            } as EdgeAttributes);

            const data: NodeSpecificAttrsClipboardData = {
                app: 'rmp',
                version: CLIPBOARD_VERSION,
                saveVersion: CURRENT_VERSION,
                type: StationType.ShmetroBasic,
                specificAttrs: { nameOffsetX: 'left', nameOffsetY: 'bottom' },
            };

            const result = importNodeSpecificAttrs(graph, new Set([nodeId1, edgeId]), data);

            expect(result).toBe(true);
            expect(graph.getNodeAttribute(nodeId1, StationType.ShmetroBasic)).toEqual({
                names: ['旧站一', 'Old Station 1'],
                nameOffsetX: 'left',
                nameOffsetY: 'bottom',
            });
            expect(graph.getNodeAttribute(nodeId2, StationType.ShmetroBasic)).toEqual({
                names: ['旧站二', 'Old Station 2'],
                nameOffsetX: 'middle',
                nameOffsetY: 'top',
            });
        });
    });

    describe('importEdgeSpecificAttrs', () => {
        it('should apply style attributes to edges of the same style type', () => {
            const nodeId1 = 'stn_node1' as NodeId;
            const nodeId2 = 'stn_node2' as NodeId;
            const edgeId = 'line_test1' as LineId;

            graph.addNode(nodeId1, { x: 0, y: 0, type: StationType.ShmetroBasic, visible: true, zIndex: 0 });
            graph.addNode(nodeId2, { x: 100, y: 100, type: StationType.ShmetroBasic, visible: true, zIndex: 0 });
            graph.addDirectedEdgeWithKey(edgeId, nodeId1, nodeId2, {
                type: LinePathType.Diagonal,
                style: LineStyleType.SingleColor,
                visible: true,
                zIndex: 0,
                reconcileId: 'test',
                parallelIndex: -1,
                [LinePathType.Diagonal]: {
                    startFrom: 'from',
                    offsetFrom: 1,
                    offsetTo: 2,
                    roundCornerFactor: 15,
                },
                [LineStyleType.SingleColor]: {
                    color: ['shanghai', 'sh1', '#e4002b', '#fff'],
                },
            } as EdgeAttributes);

            const data: EdgeSpecificAttrsClipboardData = {
                app: 'rmp',
                version: CLIPBOARD_VERSION,
                saveVersion: CURRENT_VERSION,
                type: LineStyleType.SingleColor,
                pathType: LinePathType.Diagonal,
                roundCornerFactor: 20,
                styleAttrs: { color: ['beijing', 'bj1', '#c23a30', '#fff'] },
            };

            const result = importEdgeSpecificAttrs(graph, new Set([edgeId]), data, false);

            expect(result).toBe(true);
            expect(graph.getEdgeAttribute(edgeId, LineStyleType.SingleColor)).toEqual({
                color: ['beijing', 'bj1', '#c23a30', '#fff'],
            });
            expect(graph.getEdgeAttribute(edgeId, LinePathType.Diagonal)).toEqual({
                startFrom: 'from',
                offsetFrom: 1,
                offsetTo: 2,
                roundCornerFactor: 20,
            });
        });

        it('should not apply roundCornerFactor if target path does not support it', () => {
            const nodeId1 = 'stn_node1' as NodeId;
            const nodeId2 = 'stn_node2' as NodeId;
            const edgeId = 'line_test1' as LineId;

            graph.addNode(nodeId1, { x: 0, y: 0, type: StationType.ShmetroBasic, visible: true, zIndex: 0 });
            graph.addNode(nodeId2, { x: 100, y: 100, type: StationType.ShmetroBasic, visible: true, zIndex: 0 });
            graph.addDirectedEdgeWithKey(edgeId, nodeId1, nodeId2, {
                type: LinePathType.Simple,
                style: LineStyleType.SingleColor,
                visible: true,
                zIndex: 0,
                reconcileId: 'test',
                parallelIndex: -1,
                [LinePathType.Simple]: {
                    offset: 3,
                },
                [LineStyleType.SingleColor]: {
                    color: ['shanghai', 'sh1', '#e4002b', '#fff'],
                },
            } as EdgeAttributes);

            const data: EdgeSpecificAttrsClipboardData = {
                app: 'rmp',
                version: CLIPBOARD_VERSION,
                saveVersion: CURRENT_VERSION,
                type: LineStyleType.SingleColor,
                pathType: LinePathType.Diagonal,
                roundCornerFactor: 20,
                styleAttrs: { color: ['beijing', 'bj1', '#c23a30', '#fff'] },
            };

            const result = importEdgeSpecificAttrs(graph, new Set([edgeId]), data, false);

            expect(result).toBe(true); // Style still applied
            expect(graph.getEdgeAttribute(edgeId, LineStyleType.SingleColor)).toEqual({
                color: ['beijing', 'bj1', '#c23a30', '#fff'],
            });
            expect(graph.getEdgeAttribute(edgeId, LinePathType.Simple)).toEqual({
                offset: 3,
            });
        });

        it('should ignore non-edge ids in the selected elements', () => {
            const nodeId1 = 'stn_node1' as NodeId;
            const nodeId2 = 'stn_node2' as NodeId;
            const edgeId = 'line_test1' as LineId;

            graph.addNode(nodeId1, { x: 0, y: 0, type: StationType.ShmetroBasic, visible: true, zIndex: 0 });
            graph.addNode(nodeId2, { x: 100, y: 100, type: StationType.ShmetroBasic, visible: true, zIndex: 0 });
            graph.addDirectedEdgeWithKey(edgeId, nodeId1, nodeId2, {
                type: LinePathType.Diagonal,
                style: LineStyleType.SingleColor,
                visible: true,
                zIndex: 0,
                reconcileId: 'test',
                parallelIndex: -1,
                [LinePathType.Diagonal]: {
                    startFrom: 'from',
                    offsetFrom: 1,
                    offsetTo: 2,
                    roundCornerFactor: 15,
                },
                [LineStyleType.SingleColor]: {
                    color: ['shanghai', 'sh1', '#e4002b', '#fff'],
                },
            } as EdgeAttributes);

            const data: EdgeSpecificAttrsClipboardData = {
                app: 'rmp',
                version: CLIPBOARD_VERSION,
                saveVersion: CURRENT_VERSION,
                type: LineStyleType.SingleColor,
                pathType: LinePathType.Diagonal,
                roundCornerFactor: 20,
                styleAttrs: { color: ['beijing', 'bj1', '#c23a30', '#fff'] },
            };

            const result = importEdgeSpecificAttrs(graph, new Set([nodeId1, edgeId]), data, false);

            expect(result).toBe(true);
            expect(graph.getEdgeAttribute(edgeId, LineStyleType.SingleColor)).toEqual({
                color: ['beijing', 'bj1', '#c23a30', '#fff'],
            });
            expect(graph.getEdgeAttribute(edgeId, LinePathType.Diagonal)).toEqual({
                startFrom: 'from',
                offsetFrom: 1,
                offsetTo: 2,
                roundCornerFactor: 20,
            });
        });

        it('should clamp pasted generic style attributes to two layers for free users', () => {
            const nodeId1 = 'stn_node1' as NodeId;
            const nodeId2 = 'stn_node2' as NodeId;
            const edgeId = 'line_test1' as LineId;

            graph.addNode(nodeId1, { x: 0, y: 0, type: StationType.ShmetroBasic, visible: true, zIndex: 0 });
            graph.addNode(nodeId2, { x: 100, y: 100, type: StationType.ShmetroBasic, visible: true, zIndex: 0 });
            graph.addDirectedEdgeWithKey(edgeId, nodeId1, nodeId2, {
                type: LinePathType.Diagonal,
                style: LineStyleType.Generic,
                visible: true,
                zIndex: 0,
                reconcileId: 'test',
                parallelIndex: -1,
                [LinePathType.Diagonal]: {
                    startFrom: 'from',
                    offsetFrom: 1,
                    offsetTo: 2,
                    roundCornerFactor: 15,
                },
                [LineStyleType.Generic]: {
                    layers: makeGenericLayers(1),
                },
            } as EdgeAttributes);

            const data: EdgeSpecificAttrsClipboardData = {
                app: 'rmp',
                version: CLIPBOARD_VERSION,
                saveVersion: CURRENT_VERSION,
                type: LineStyleType.Generic,
                pathType: LinePathType.Diagonal,
                styleAttrs: {
                    layers: makeGenericLayers(3),
                },
            };

            const result = importEdgeSpecificAttrs(graph, new Set([edgeId]), data, true);

            expect(result).toBe(true);
            expect(graph.getEdgeAttribute(edgeId, LineStyleType.Generic)).toEqual({
                layers: makeGenericLayers(2),
            });
        });
    });

    describe('getSelectedElementsType', () => {
        it('should detect all same node type', () => {
            const nodeId1 = 'stn_test1' as NodeId;
            const nodeId2 = 'stn_test2' as NodeId;

            graph.addNode(nodeId1, { x: 0, y: 0, type: StationType.ShmetroBasic, visible: true, zIndex: 0 });
            graph.addNode(nodeId2, { x: 100, y: 100, type: StationType.ShmetroBasic, visible: true, zIndex: 0 });

            const result = getSelectedElementsType(graph, new Set([nodeId1, nodeId2]));

            expect(result.allSameType).toBe(true);
            expect(result.category).toBe('node');
            expect(result.nodeType).toBe(StationType.ShmetroBasic);
        });

        it('should detect different node types', () => {
            const nodeId1 = 'stn_test1' as NodeId;
            const nodeId2 = 'stn_test2' as NodeId;

            graph.addNode(nodeId1, { x: 0, y: 0, type: StationType.ShmetroBasic, visible: true, zIndex: 0 });
            graph.addNode(nodeId2, { x: 100, y: 100, type: StationType.GzmtrBasic, visible: true, zIndex: 0 });

            const result = getSelectedElementsType(graph, new Set([nodeId1, nodeId2]));

            expect(result.allSameType).toBe(false);
            expect(result.category).toBe('node');
        });

        it('should detect all same edge style even with different path types', () => {
            const nodeId1 = 'stn_node1' as NodeId;
            const nodeId2 = 'stn_node2' as NodeId;
            const edgeId1 = 'line_test1' as LineId;
            const edgeId2 = 'line_test2' as LineId;

            graph.addNode(nodeId1, { x: 0, y: 0, type: StationType.ShmetroBasic, visible: true, zIndex: 0 });
            graph.addNode(nodeId2, { x: 100, y: 100, type: StationType.ShmetroBasic, visible: true, zIndex: 0 });
            graph.addDirectedEdgeWithKey(edgeId1, nodeId1, nodeId2, {
                type: LinePathType.Diagonal,
                style: LineStyleType.SingleColor,
                visible: true,
                zIndex: 0,
                reconcileId: 'test1',
                parallelIndex: -1,
            } as EdgeAttributes);
            graph.addDirectedEdgeWithKey(edgeId2, nodeId2, nodeId1, {
                type: LinePathType.Simple,
                style: LineStyleType.SingleColor,
                visible: true,
                zIndex: 0,
                reconcileId: 'test2',
                parallelIndex: -1,
            } as EdgeAttributes);

            const result = getSelectedElementsType(graph, new Set([edgeId1, edgeId2]));

            expect(result.allSameType).toBe(true);
            expect(result.category).toBe('edge');
            expect(result.edgeStyleType).toBe(LineStyleType.SingleColor);
        });

        it('should detect mixed nodes and edges', () => {
            const nodeId = 'stn_test1' as NodeId;
            const nodeId2 = 'stn_test2' as NodeId;
            const edgeId = 'line_test1' as LineId;

            graph.addNode(nodeId, { x: 0, y: 0, type: StationType.ShmetroBasic, visible: true, zIndex: 0 });
            graph.addNode(nodeId2, { x: 100, y: 100, type: StationType.ShmetroBasic, visible: true, zIndex: 0 });
            graph.addDirectedEdgeWithKey(edgeId, nodeId, nodeId2, {
                type: LinePathType.Diagonal,
                style: LineStyleType.SingleColor,
                visible: true,
                zIndex: 0,
                reconcileId: 'test',
                parallelIndex: -1,
            } as EdgeAttributes);

            const result = getSelectedElementsType(graph, new Set([nodeId, edgeId]));

            expect(result.allSameType).toBe(false);
            expect(result.category).toBe('mixed');
        });

        it('should handle empty selection', () => {
            const result = getSelectedElementsType(graph, new Set());

            expect(result.allSameType).toBe(false);
            expect(result.category).toBe(null);
        });
    });

    describe('Master node specific attributes copy/paste (#1402)', () => {
        const themeA = [CityCode.Shanghai, 'sh1', '#E4002B', MonoColour.white];
        const themeB = [CityCode.Shanghai, 'sh2', '#97D700', MonoColour.black];

        it('strips svgs, transform, randomId, and label on export', () => {
            const nodeId = 'misc_node_master_src' as NodeId;
            graph.addNode(nodeId, {
                x: 0,
                y: 0,
                type: MiscNodeType.Master,
                visible: true,
                zIndex: 0,
                [MiscNodeType.Master]: {
                    randomId: 'tpl_src',
                    label: 'Source Label',
                    labelColorBg: '#123456',
                    labelColorFg: MonoColour.white,
                    version: 4,
                    nodeType: 'MiscNode',
                    transform: { translateX: 12, translateY: 34, scale: 1.5, rotate: 90 },
                    svgs: [{ id: 's1', type: 'rect', attrBindings: {} }],
                    components: [
                        { id: 'c1', label: 'text_var', type: 'text', defaultValue: 'A', value: 'B' },
                        { id: 'c2', label: 'color_var', type: 'color', defaultValue: themeA, value: themeB },
                    ],
                },
            } as NodeAttributes);

            const parsed = JSON.parse(exportNodeSpecificAttrs(graph, nodeId)) as NodeSpecificAttrsClipboardData;
            const specific = parsed.specificAttrs as MasterSpecificAttrsClipboard;
            expect((specific as any).svgs).toBeUndefined();
            expect((specific as any).transform).toBeUndefined();
            expect((specific as any).randomId).toBeUndefined();
            expect((specific as any).label).toBeUndefined();
            expect(specific.components).toEqual([
                { id: 'c1', label: 'text_var', type: 'text', value: 'B' },
                { id: 'c2', label: 'color_var', type: 'color', value: themeB },
            ]);
        });

        it('matches compatible attributes by id or (label, type) while preserving target transform, svgs, and unmatched attrs', () => {
            const srcId = 'misc_node_src' as NodeId;
            const dstId1 = 'misc_node_dst1' as NodeId;
            const dstId2 = 'misc_node_dst2' as NodeId;

            graph.addNode(srcId, {
                x: 0,
                y: 0,
                type: MiscNodeType.Master,
                visible: true,
                zIndex: 0,
                [MiscNodeType.Master]: {
                    randomId: 'tpl_a',
                    label: 'Variant A',
                    version: 4,
                    nodeType: 'MiscNode',
                    transform: { translateX: 10, translateY: 20, scale: 2, rotate: 45 },
                    svgs: [{ id: 'src_svg', type: 'circle', attrBindings: {} }],
                    components: [
                        { id: 'id_shared', label: 'title', type: 'text', defaultValue: '0', value: 'NEW' },
                        { id: 'id_color_a', label: 'line_color', type: 'color', defaultValue: themeA, value: themeB },
                        {
                            id: 'id_opt',
                            label: 'shape',
                            type: 'option',
                            constraints: { options: ['a', 'b'] },
                            defaultValue: 'a',
                            value: 'b',
                        },
                    ],
                },
            } as NodeAttributes);

            const makeTarget = (rotate: number) => ({
                x: 100,
                y: 100,
                type: MiscNodeType.Master,
                visible: true,
                zIndex: 0,
                [MiscNodeType.Master]: {
                    randomId: 'tpl_b',
                    label: 'Variant B',
                    labelColorBg: '#654321' as const,
                    labelColorFg: MonoColour.white,
                    version: 4,
                    nodeType: 'Station' as const,
                    transform: { translateX: 0, translateY: 0, scale: 1, rotate },
                    svgs: [{ id: 'dst_svg', type: 'rect', attrBindings: {} }],
                    components: [
                        { id: 'id_shared', label: 'other_label', type: 'text', defaultValue: 'old', value: 'old' },
                        { id: 'id_color_b', label: 'line_color', type: 'color', defaultValue: themeA, value: themeA },
                        {
                            id: 'id_opt',
                            label: 'shape',
                            type: 'option',
                            constraints: { options: ['a', 'c'] },
                            defaultValue: 'a',
                            value: 'a',
                        },
                        { id: 'only_target', label: 'keep_me', type: 'text', defaultValue: 'stay', value: 'stay' },
                    ],
                },
            });

            graph.addNode(dstId1, makeTarget(90) as NodeAttributes);
            graph.addNode(dstId2, makeTarget(180) as NodeAttributes);

            const clipboard = JSON.parse(exportNodeSpecificAttrs(graph, srcId)) as NodeSpecificAttrsClipboardData;
            const ok = importNodeSpecificAttrs(graph, [dstId1, dstId2], clipboard);
            expect(ok).toBe(true);

            const dst1 = graph.getNodeAttribute(dstId1, MiscNodeType.Master)!;
            const dst2 = graph.getNodeAttribute(dstId2, MiscNodeType.Master)!;
            expect(dst1.randomId).toBe('tpl_b');
            expect(dst1.label).toBe('Variant B');
            expect(dst1.nodeType).toBe('Station');
            expect(dst1.transform).toEqual({ translateX: 0, translateY: 0, scale: 1, rotate: 90 });
            expect(dst1.svgs[0].id).toBe('dst_svg');
            expect(dst1.components[0].value).toBe('NEW');
            expect(dst1.components[1].value).toEqual(themeB);
            // 'b' is invalid for target options ['a', 'c'], so target value 'a' is preserved
            expect(dst1.components[2].value).toBe('a');
            // Unmatched component is preserved
            expect(dst1.components[3].value).toBe('stay');

            // Multi-node paste does not share mutable references
            expect(dst1.components[1].value).not.toBe(dst2.components[1].value);
        });

        it('returns false when no attributes match on target master node', () => {
            const srcId = 'misc_node_src' as NodeId;
            const dstId = 'misc_node_dst' as NodeId;

            graph.addNode(srcId, {
                x: 0,
                y: 0,
                type: MiscNodeType.Master,
                visible: true,
                zIndex: 0,
                [MiscNodeType.Master]: {
                    randomId: 'tpl_a',
                    version: 4,
                    nodeType: 'MiscNode',
                    transform: { translateX: 0, translateY: 0, scale: 1, rotate: 0 },
                    svgs: [],
                    components: [{ id: 'a', label: 'a', type: 'text', defaultValue: '1', value: '2' }],
                },
            } as NodeAttributes);
            graph.addNode(dstId, {
                x: 10,
                y: 10,
                type: MiscNodeType.Master,
                visible: true,
                zIndex: 0,
                [MiscNodeType.Master]: {
                    randomId: 'tpl_b',
                    version: 4,
                    nodeType: 'MiscNode',
                    transform: { translateX: 5, translateY: 5, scale: 1, rotate: 0 },
                    svgs: [],
                    components: [{ id: 'b', label: 'b', type: 'number', defaultValue: 0, value: 9 }],
                },
            } as NodeAttributes);

            const clipboard = JSON.parse(exportNodeSpecificAttrs(graph, srcId)) as NodeSpecificAttrsClipboardData;
            expect(importNodeSpecificAttrs(graph, [dstId], clipboard)).toBe(false);
            expect(graph.getNodeAttribute(dstId, MiscNodeType.Master)!.components[0].value).toBe(9);
        });

        it('skips non-v4 master nodes and unconfigured master nodes', () => {
            const v4Id = 'misc_node_v4' as NodeId;
            const v3Id = 'misc_node_v3' as NodeId;
            const unconfiguredId = 'misc_node_unconfigured' as NodeId;

            graph.addNode(v4Id, {
                x: 0,
                y: 0,
                type: MiscNodeType.Master,
                visible: true,
                zIndex: 0,
                [MiscNodeType.Master]: {
                    randomId: 'tpl_v4',
                    version: 4,
                    nodeType: 'MiscNode',
                    transform: { translateX: 0, translateY: 0, scale: 1, rotate: 0 },
                    svgs: [],
                    components: [{ id: 'c1', label: 'text_var', type: 'text', defaultValue: 'init', value: 'v4_val' }],
                },
            } as NodeAttributes);
            graph.addNode(v3Id, {
                x: 10,
                y: 0,
                type: MiscNodeType.Master,
                visible: true,
                zIndex: 0,
                [MiscNodeType.Master]: {
                    randomId: 'tpl_v3',
                    version: 3,
                    nodeType: 'MiscNode',
                    transform: { translateX: 0, translateY: 0, scale: 1, rotate: 0 },
                    svgs: [],
                    components: [{ id: 'c1', label: 'text_var', type: 'text', defaultValue: 'init', value: 'v3_val' }],
                    color: { id: 'color', label: 'color', type: 'color', defaultValue: themeA, value: themeB },
                },
            } as NodeAttributes);
            graph.addNode(unconfiguredId, {
                x: 20,
                y: 0,
                type: MiscNodeType.Master,
                visible: true,
                zIndex: 0,
                [MiscNodeType.Master]: {
                    randomId: undefined,
                    version: 4,
                    nodeType: 'MiscNode',
                    transform: { translateX: 0, translateY: 0, scale: 1, rotate: 0 },
                    svgs: [],
                    components: [{ id: 'c1', label: 'text_var', type: 'text', defaultValue: 'init', value: 'init' }],
                },
            } as NodeAttributes);

            const v4Clipboard = JSON.parse(exportNodeSpecificAttrs(graph, v4Id)) as NodeSpecificAttrsClipboardData;
            expect(importNodeSpecificAttrs(graph, [v3Id], v4Clipboard)).toBe(false);
            expect(graph.getNodeAttribute(v3Id, MiscNodeType.Master)!.components[0].value).toBe('v3_val');
            expect(importNodeSpecificAttrs(graph, [unconfiguredId], v4Clipboard)).toBe(false);

            const v3Clipboard = JSON.parse(exportNodeSpecificAttrs(graph, v3Id)) as NodeSpecificAttrsClipboardData;
            expect((v3Clipboard.specificAttrs as MasterSpecificAttrsClipboard).components).toEqual([]);
            expect((v3Clipboard.specificAttrs as any).color).toBeUndefined();
            expect(importNodeSpecificAttrs(graph, [v4Id], v3Clipboard)).toBe(false);
            expect(graph.getNodeAttribute(v4Id, MiscNodeType.Master)!.components[0].value).toBe('v4_val');
        });

        it('handles malformed clipboard payloads safely without throwing', () => {
            const dstId = 'misc_node_dst' as NodeId;
            graph.addNode(dstId, {
                x: 0,
                y: 0,
                type: MiscNodeType.Master,
                visible: true,
                zIndex: 0,
                [MiscNodeType.Master]: {
                    randomId: 'tpl_v4',
                    version: 4,
                    nodeType: 'MiscNode',
                    transform: { translateX: 0, translateY: 0, scale: 1, rotate: 0 },
                    svgs: [],
                    components: [{ id: 'c1', label: 'text_var', type: 'text', defaultValue: 'old', value: 'old' }],
                },
            } as NodeAttributes);

            const base = {
                app: 'rmp' as const,
                version: CLIPBOARD_VERSION,
                saveVersion: CURRENT_VERSION,
                type: MiscNodeType.Master,
            };

            expect(importNodeSpecificAttrs(graph, [dstId], { ...base, specificAttrs: null as any })).toBe(false);
            expect(
                importNodeSpecificAttrs(graph, [dstId], {
                    ...base,
                    specificAttrs: { version: 4, components: [null, 'bad', 123] } as any,
                })
            ).toBe(false);
            expect(graph.getNodeAttribute(dstId, MiscNodeType.Master)!.components[0].value).toBe('old');
        });

        it('supports legacy defaultValue fallback and trimmed option matching', () => {
            const dstId = 'misc_node_dst' as NodeId;
            graph.addNode(dstId, {
                x: 0,
                y: 0,
                type: MiscNodeType.Master,
                visible: true,
                zIndex: 0,
                [MiscNodeType.Master]: {
                    randomId: 'tpl_v4',
                    version: 4,
                    nodeType: 'MiscNode',
                    transform: { translateX: 0, translateY: 0, scale: 1, rotate: 0 },
                    svgs: [],
                    components: [
                        { id: 'c1', label: 'title', type: 'text', defaultValue: 'old', value: 'old' },
                        {
                            id: 'c2',
                            label: 'shape',
                            type: 'option',
                            constraints: { options: [' circle ', ' square '] },
                            defaultValue: 'circle',
                            value: 'circle',
                        },
                    ],
                },
            } as NodeAttributes);

            const legacyClipboard: NodeSpecificAttrsClipboardData = {
                app: 'rmp',
                version: CLIPBOARD_VERSION,
                saveVersion: CURRENT_VERSION,
                type: MiscNodeType.Master,
                specificAttrs: {
                    version: 4,
                    components: [
                        { id: 'c1', label: 'title', type: 'text', defaultValue: 'from_default' },
                        { id: 'c2', label: 'shape', type: 'option', defaultValue: ' square ' },
                    ],
                } as any,
            };

            expect(importNodeSpecificAttrs(graph, [dstId], legacyClipboard)).toBe(true);
            const updated = graph.getNodeAttribute(dstId, MiscNodeType.Master)!;
            expect(updated.components[0].value).toBe('from_default');
            expect(updated.components[1].value).toBe('square');
        });
    });
});

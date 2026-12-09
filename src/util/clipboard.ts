import { MultiDirectedGraph } from 'graphology';
import { nanoid } from 'nanoid';
import {
    EdgeAttributes,
    EdgeType,
    GraphAttributes,
    Id,
    LineId,
    NodeAttributes,
    NodeId,
    NodeType,
} from '../constants/constants';
import { ExternalLineStyleAttributes, LineStyleType } from '../constants/lines';
import { MiscNodeAttributes, MiscNodeType } from '../constants/nodes';
import { ExternalStationAttributes, STATION_TYPE_VALUES, StationType } from '../constants/stations';
import { GenericLineStyleAttrs, MAX_GENERIC_LAYERS_FREE } from '../components/svgs/lines/styles/generic';
import { MasterComponent, MasterParam } from '../constants/master';
import { normalizeTheme } from './master-attr-binding';
import { makeParallelIndex, ParallelLinePathAttributes, supportsParallelLinePath } from './parallel';
import { CURRENT_VERSION } from './save';

type NodesWithAttrs = { [key in NodeId]: NodeAttributes };
type EdgesWithAttrs = {
    [key in LineId]: { attr: EdgeAttributes; source: NodeId; target: NodeId };
};

export interface MasterSpecificAttrsComponentClipboard {
    id: string;
    label: string;
    name?: string;
    type: MasterComponent['type'];
    value: unknown;
}

export interface MasterSpecificAttrsClipboard {
    version?: number;
    components: MasterSpecificAttrsComponentClipboard[];
    color?: { value: unknown };
}

/**
 * Union type for all specific node attributes (stations and misc nodes).
 * For stations, the 'names' field is omitted.
 */
export type NodeSpecificAttributes =
    | Omit<NonNullable<ExternalStationAttributes[StationType]>, 'names'>
    | NonNullable<MiscNodeAttributes[MiscNodeType]>
    | MasterSpecificAttrsClipboard;

/**
 * Union type for all specific line style attributes.
 */
export type LineStyleSpecificAttributes = NonNullable<ExternalLineStyleAttributes[LineStyleType]>;

/**
 * Clipboard data type.
 * - 'elements': Copy of entire nodes/edges
 * - NodeType: Copy of specific attributes for a node
 * - LineStyleType: Copy of specific attributes for an edge (line)
 */
export type ClipboardType = 'elements' | NodeType | LineStyleType;

/**
 * Current clipboard format version. Increment this when clipboard data structure changes.
 */
export const CLIPBOARD_VERSION = 2;

const clampGenericStyleAttrs = (styleAttrs: GenericLineStyleAttrs): GenericLineStyleAttrs => {
    const attrs = styleAttrs;
    if (attrs.layers.length <= MAX_GENERIC_LAYERS_FREE) {
        return styleAttrs;
    }

    return {
        ...attrs,
        layers: attrs.layers.slice(0, MAX_GENERIC_LAYERS_FREE),
    };
};

interface ClipboardData {
    app: 'rmp';
    version: number;
    saveVersion: number;
    type: 'elements';
    nodesWithAttrs: NodesWithAttrs;
    edgesWithAttrs: EdgesWithAttrs;
    avgX: number;
    avgY: number;
}

/**
 * Clipboard data for specific node attributes copy/paste.
 */
export interface NodeSpecificAttrsClipboardData {
    app: 'rmp';
    version: number;
    saveVersion: number;
    type: NodeType;
    specificAttrs: NodeSpecificAttributes;
}

/**
 * Clipboard data for specific edge attributes copy/paste.
 */
export interface EdgeSpecificAttrsClipboardData {
    app: 'rmp';
    version: number;
    saveVersion: number;
    type: LineStyleType;
    pathType: EdgeType;
    roundCornerFactor?: number;
    styleAttrs: LineStyleSpecificAttributes;
}

export type SpecificAttrsClipboardData = NodeSpecificAttrsClipboardData | EdgeSpecificAttrsClipboardData;

/**
 * Export selected nodes and edges to a JSON string.
 * @param graph The graph.
 * @param selected Set of selected element IDs.
 * @returns JSON string of the selected elements.
 */
export const exportSelectedNodesAndEdges = (
    graph: MultiDirectedGraph<NodeAttributes, EdgeAttributes, GraphAttributes>,
    selected: Set<Id>
) => {
    const nodesWithAttrs: NodesWithAttrs = {};
    const edgesWithAttrs: EdgesWithAttrs = {};
    let [sumX, sumY] = [0, 0];
    let countNode = 0;
    selected.forEach(id => {
        if (graph.hasNode(id)) {
            const node = id as NodeId;
            const attr = graph.getNodeAttributes(node);
            nodesWithAttrs[node] = attr;
            sumX += attr.x;
            sumY += attr.y;
            countNode++;
        } else if (graph.hasEdge(id)) {
            const edge = id as LineId;
            const [source, target] = graph.extremities(edge) as [NodeId, NodeId];
            edgesWithAttrs[edge] = {
                attr: graph.getEdgeAttributes(edge),
                source,
                target,
            };
        }
    });
    const data: ClipboardData = {
        app: 'rmp',
        version: CLIPBOARD_VERSION,
        saveVersion: CURRENT_VERSION,
        type: 'elements',
        nodesWithAttrs,
        edgesWithAttrs,
        avgX: sumX / countNode,
        avgY: sumY / countNode,
    };
    return JSON.stringify(data);
};

/**
 * Import nodes and edges from the clipboard data.
 * Validates that clipboard version matches CLIPBOARD_VERSION and saveVersion matches CURRENT_VERSION.
 * @param s The text from the clipboard.
 * @param graph The graph.
 * @param isMasterDisabled Whether filter master nodes on paste (no subscription only).
 * @param isParallelDisabled Whether filter parallel lines on paste (no subscription only).
 * @param x The central x of the svg canvas. Nodes and edges added will repositioned around this point.
 * @param y The central y of the svg canvas. Nodes and edges added will repositioned around this point.
 * @returns The nodes and edges added to the graph.
 */
export const importSelectedNodesAndEdges = (
    s: string,
    graph: MultiDirectedGraph<NodeAttributes, EdgeAttributes, GraphAttributes>,
    isMasterDisabled: boolean,
    isParallelDisabled: boolean,
    isGenericLineStyleLayerLimited: boolean,
    x: number,
    y: number
) => {
    const parsed = parseClipboardData(s);
    if (!parsed || parsed.type !== 'elements') {
        throw Error('Clipboard does not contain element data');
    }

    const { nodesWithAttrs: nodes, edgesWithAttrs: edges } = parsed.data as ClipboardData;

    // rename id to be not existed in the current graph
    const renamedMap: { [key in string]: string } = {};
    Object.keys(nodes)
        .filter(node => graph.hasNode(node))
        .forEach(node => {
            const rand = nanoid(10);
            if (node.startsWith('stn_')) renamedMap[node] = `stn_${rand}`;
            else if (node.startsWith('misc_node_')) renamedMap[node] = `misc_node_${rand}`;
            else throw Error(`Unrecognized node id: ${node}`);
        });
    Object.keys(edges)
        .filter(edge => graph.hasEdge(edge))
        .forEach(edge => (renamedMap[edge] = `line_${nanoid(10)}`));
    const renamedS = Object.entries(renamedMap).reduce((_, [k, v]) => _.replaceAll(k, v), s);

    // Filter master nodes if requested.
    // Note users might exceed the current limit (3) if copy and paste 2 master nodes.
    // This will result in a 4 node situation. A finer solution may be implemented.
    const renamedParsed = parseClipboardData(renamedS);
    if (!renamedParsed || renamedParsed.type !== 'elements') {
        throw Error('Clipboard does not contain element data');
    }
    const { nodesWithAttrs, edgesWithAttrs, avgX, avgY } = renamedParsed.data as ClipboardData;
    const filteredNodes = isMasterDisabled
        ? Object.fromEntries(Object.entries(nodesWithAttrs).filter(([_, attrs]) => attrs.type !== MiscNodeType.Master))
        : nodesWithAttrs;
    const filteredEdges = isMasterDisabled
        ? Object.fromEntries(
              Object.entries(edgesWithAttrs).filter(
                  ([_, { source, target }]) => source in filteredNodes && target in filteredNodes
              )
          )
        : edgesWithAttrs;

    // add nodes and edges into the graph
    const [offsetX, offsetY] = [x - avgX, y - avgY];
    Object.entries(filteredNodes).forEach(([node, attr]) => {
        attr.x += offsetX;
        attr.y += offsetY;
        graph.addNode(node, attr);
    });
    Object.entries(filteredEdges).forEach(([edge, { attr, source, target }]) => {
        const nextAttr = structuredClone(attr) as EdgeAttributes;
        if (nextAttr.style === LineStyleType.Generic && isGenericLineStyleLayerLimited) {
            nextAttr[nextAttr.style] = clampGenericStyleAttrs(nextAttr[nextAttr.style] as GenericLineStyleAttrs);
        }

        // tweak parallel index
        if (isParallelDisabled) {
            // Set parallelIndex to -1 (disable) if not enabled.
            // Note users might exceed the current limit (5) if copy and paste 1...4 parallel lines.
            // This will result in a at max 8 parallel lines situation. A finer solution may be implemented.
            nextAttr.parallelIndex = -1;
        } else {
            const { type } = nextAttr;
            if (!supportsParallelLinePath(type)) {
                nextAttr.parallelIndex = -1;
            } else if (!(source in renamedMap || target in renamedMap)) {
                // When the user only copy the lines, not the nodes, from the current graph and paste back,
                // we should recalculate the parallel index to avoid overlap.
                const { startFrom } = nextAttr[type] as ParallelLinePathAttributes;
                nextAttr.parallelIndex = makeParallelIndex(graph, type, source, target, startFrom);
            }
        }

        graph.addDirectedEdgeWithKey(edge, source, target, nextAttr);
    });

    return {
        nodes: new Set(Object.keys(filteredNodes)) as Set<NodeId>,
        edges: new Set(Object.keys(filteredEdges)) as Set<LineId>,
    };
};

/**
 * Export specific attributes of a single node.
 * @param graph The graph.
 * @param nodeId The ID of the node.
 * @returns JSON string of the specific attributes.
 */
export const exportNodeSpecificAttrs = (
    graph: MultiDirectedGraph<NodeAttributes, EdgeAttributes, GraphAttributes>,
    nodeId: NodeId
): string => {
    const nodeType = graph.getNodeAttribute(nodeId, 'type');
    const nodeAttrs = graph.getNodeAttribute(nodeId, nodeType)!;

    let specificAttrs: NodeSpecificAttributes;
    if (STATION_TYPE_VALUES.has(nodeType as StationType)) {
        const { names, ...rest } = nodeAttrs as NonNullable<ExternalStationAttributes[StationType]>;
        specificAttrs = structuredClone(rest) as NodeSpecificAttributes;
    } else if (nodeType === MiscNodeType.Master) {
        const masterAttrs = nodeAttrs as MasterParam;
        const masterSpecificAttrs: MasterSpecificAttrsClipboard = {
            version: masterAttrs.version,
            components: (masterAttrs.components ?? []).map(c => ({
                id: c.id,
                label: c.label,
                ...(c.name !== undefined ? { name: c.name } : {}),
                type: c.type,
                value: structuredClone(c.value !== undefined ? c.value : c.defaultValue),
            })),
            ...(masterAttrs.version !== 4 && masterAttrs.color !== undefined
                ? {
                      color: {
                          value: structuredClone(
                              masterAttrs.color.value !== undefined
                                  ? masterAttrs.color.value
                                  : masterAttrs.color.defaultValue
                          ),
                      },
                  }
                : {}),
        };
        specificAttrs = masterSpecificAttrs;
    } else {
        specificAttrs = structuredClone(nodeAttrs) as NodeSpecificAttributes;
    }

    const data: NodeSpecificAttrsClipboardData = {
        app: 'rmp',
        version: CLIPBOARD_VERSION,
        saveVersion: CURRENT_VERSION,
        type: nodeType,
        specificAttrs,
    };
    return JSON.stringify(data);
};

/**
 * Export specific attributes of a single edge (line).
 * For edges, only roundCornerFactor from path (if present) and all style attributes are copied.
 * @param graph The graph.
 * @param edgeId The ID of the edge.
 * @returns JSON string of the specific attributes.
 */
export const exportEdgeSpecificAttrs = (
    graph: MultiDirectedGraph<NodeAttributes, EdgeAttributes, GraphAttributes>,
    edgeId: LineId
): string => {
    const pathType = graph.getEdgeAttribute(edgeId, 'type');
    const styleType = graph.getEdgeAttribute(edgeId, 'style');
    const pathAttrs = (graph.getEdgeAttribute(edgeId, pathType) ?? {}) as Record<string, unknown>;
    const styleAttrs = (graph.getEdgeAttribute(edgeId, styleType) ?? {}) as Record<string, unknown>;

    const data: EdgeSpecificAttrsClipboardData = {
        app: 'rmp',
        version: CLIPBOARD_VERSION,
        saveVersion: CURRENT_VERSION,
        type: styleType,
        pathType,
        styleAttrs,
    };

    // Only include roundCornerFactor if present in path attributes
    if ('roundCornerFactor' in pathAttrs) {
        data.roundCornerFactor = pathAttrs.roundCornerFactor as number;
    }

    return JSON.stringify(data);
};

/**
 * Parse clipboard text and determine its type.
 * @param s The clipboard text.
 * @returns The parsed clipboard data, or null if invalid or versions don't match.
 */
export const parseClipboardData = (
    s: string
): { type: ClipboardType; data: ClipboardData | SpecificAttrsClipboardData } | null => {
    try {
        const parsed = JSON.parse(s);
        if (parsed.app !== 'rmp' || parsed.version !== CLIPBOARD_VERSION || parsed.saveVersion !== CURRENT_VERSION) {
            return null;
        }

        const { type } = parsed;

        if (type === 'elements') {
            return { type: 'elements', data: parsed as ClipboardData };
        }

        if (
            STATION_TYPE_VALUES.has(type as StationType) ||
            Object.values(MiscNodeType).includes(type as MiscNodeType)
        ) {
            return { type: type as NodeType, data: parsed as NodeSpecificAttrsClipboardData };
        }

        if (Object.values(LineStyleType).includes(type as LineStyleType)) {
            return { type: type as LineStyleType, data: parsed as EdgeSpecificAttrsClipboardData };
        }

        return null;
    } catch {
        return null;
    }
};

const applyMasterSpecificAttrs = (
    targetAttrs: MasterParam,
    sourceData: Partial<MasterSpecificAttrsClipboard & MasterParam>
): MasterParam | null => {
    if (!targetAttrs?.randomId) return null;

    const sourceComponents = Array.isArray(sourceData.components) ? sourceData.components : [];
    let matchedCount = 0;

    const nextComponents = (targetAttrs.components ?? []).map(tc => {
        const matched =
            sourceComponents.find(sc => sc.id === tc.id && sc.type === tc.type) ??
            (tc.label ? sourceComponents.find(sc => sc.label === tc.label && sc.type === tc.type) : undefined);
        if (!matched) return tc;

        const rawVal = matched.value !== undefined ? matched.value : (matched as MasterComponent).defaultValue;
        if (rawVal === undefined) return tc;

        let nextVal: unknown;
        if (tc.type === 'color') {
            const normalized = normalizeTheme(rawVal);
            if (normalized.error || !normalized.value) return tc;
            nextVal = structuredClone(normalized.value);
        } else if (tc.type === 'option') {
            const strVal = String(rawVal);
            if (
                Array.isArray(tc.constraints?.options) &&
                tc.constraints.options.length > 0 &&
                !tc.constraints.options.includes(strVal)
            ) {
                return tc;
            }
            nextVal = strVal;
        } else {
            nextVal = structuredClone(rawVal);
        }

        matchedCount++;
        return { ...tc, value: nextVal };
    });

    let nextColor = targetAttrs.color;
    if (targetAttrs.version !== 4 && targetAttrs.color !== undefined && sourceData.color !== undefined) {
        const rawColorVal = sourceData.color.value ?? (sourceData.color as MasterComponent).defaultValue;
        const normalized = normalizeTheme(rawColorVal);
        if (!normalized.error && normalized.value) {
            nextColor = { ...targetAttrs.color, value: structuredClone(normalized.value) };
            matchedCount++;
        }
    }

    if (matchedCount === 0) return null;

    return {
        ...targetAttrs,
        components: nextComponents,
        ...(nextColor !== undefined ? { color: nextColor } : {}),
    };
};

/**
 * Import specific attributes to nodes.
 * @param graph The graph.
 * @param selected Selected element IDs. Non-node IDs will be ignored.
 * @param data The clipboard data containing node-specific attributes.
 * @returns True if attributes were successfully applied.
 */
export const importNodeSpecificAttrs = (
    graph: MultiDirectedGraph<NodeAttributes, EdgeAttributes, GraphAttributes>,
    selected: Iterable<Id>,
    data: NodeSpecificAttrsClipboardData
): boolean => {
    let success = false;
    for (const id of selected) {
        if (!graph.hasNode(id)) {
            continue;
        }

        const nodeId = id as NodeId;
        const targetNodeType = graph.getNodeAttribute(nodeId, 'type');
        if (targetNodeType === data.type) {
            if (targetNodeType === MiscNodeType.Master) {
                const currentAttrs = graph.getNodeAttribute(nodeId, targetNodeType) as MasterParam | undefined;
                if (!currentAttrs) continue;
                const nextAttrs = applyMasterSpecificAttrs(
                    currentAttrs,
                    data.specificAttrs as Partial<MasterSpecificAttrsClipboard & MasterParam>
                );
                if (!nextAttrs) continue;
                graph.setNodeAttribute(nodeId, targetNodeType, nextAttrs);
            } else if (STATION_TYPE_VALUES.has(targetNodeType as StationType)) {
                const currentAttrs = graph.getNodeAttribute(nodeId, targetNodeType)! as NonNullable<
                    ExternalStationAttributes[StationType]
                >;
                graph.setNodeAttribute(nodeId, targetNodeType, {
                    ...currentAttrs,
                    ...(structuredClone(data.specificAttrs) as NonNullable<ExternalStationAttributes[StationType]>),
                    names: currentAttrs.names, // explicitly preserve names
                });
            } else {
                const currentAttrs = graph.getNodeAttribute(nodeId, targetNodeType)!;
                graph.setNodeAttribute(nodeId, targetNodeType, {
                    ...currentAttrs,
                    ...structuredClone(data.specificAttrs),
                });
            }
            success = true;
        }
    }
    return success;
};

/**
 * Import specific attributes to edges.
 * For edges, roundCornerFactor is applied if the target path has this attribute.
 * Style attrs are only applied if the edge has the same style type.
 * @param graph The graph.
 * @param selected Selected element IDs. Non-edge IDs will be ignored.
 * @param data The clipboard data containing edge-specific attributes.
 * @returns True if attributes were successfully applied.
 */
export const importEdgeSpecificAttrs = (
    graph: MultiDirectedGraph<NodeAttributes, EdgeAttributes, GraphAttributes>,
    selected: Iterable<Id>,
    data: EdgeSpecificAttrsClipboardData,
    isGenericLineStyleLayerLimited: boolean
): boolean => {
    let success = false;
    for (const id of selected) {
        if (!graph.hasEdge(id)) {
            continue;
        }

        const edgeId = id as LineId;
        const targetPathType = graph.getEdgeAttribute(edgeId, 'type');
        const targetStyleType = graph.getEdgeAttribute(edgeId, 'style');

        if (targetStyleType === data.type) {
            let nextStyleAttrs = structuredClone(data.styleAttrs) as LineStyleSpecificAttributes;
            if (targetStyleType === LineStyleType.Generic && isGenericLineStyleLayerLimited) {
                nextStyleAttrs = clampGenericStyleAttrs(nextStyleAttrs as GenericLineStyleAttrs);
            }
            graph.mergeEdgeAttributes(edgeId, {
                [targetStyleType]: nextStyleAttrs,
            });
            success = true;

            // Apply roundCornerFactor if clipboard has it AND target path supports this attribute
            const currentPathAttrs = graph.getEdgeAttribute(edgeId, targetPathType)!;
            if (data.roundCornerFactor !== undefined && 'roundCornerFactor' in currentPathAttrs) {
                graph.mergeEdgeAttributes(edgeId, {
                    [targetPathType]: { ...currentPathAttrs, roundCornerFactor: data.roundCornerFactor },
                });
            }
        }
    }
    return success;
};

/**
 * Check if all selected elements have the same type.
 * @param graph The graph.
 * @param selected Set of selected element IDs.
 * @returns Object containing whether all are same type, the type category ('node' or 'edge'), and the specific type.
 */
export const getSelectedElementsType = (
    graph: MultiDirectedGraph<NodeAttributes, EdgeAttributes, GraphAttributes>,
    selected: Set<Id>
): {
    allSameType: boolean;
    category: 'node' | 'edge' | 'mixed' | null;
    nodeType?: NodeType;
    edgeStyleType?: LineStyleType;
} => {
    if (selected.size === 0) {
        return { allSameType: false, category: null };
    }

    let hasNodes = false;
    let hasEdges = false;
    let nodeType: NodeType | undefined;
    let edgeStyleType: LineStyleType | undefined;
    let allSameNodeType = true;
    let allSameEdgeStyleType = true;

    selected.forEach(id => {
        if (graph.hasNode(id)) {
            hasNodes = true;
            const type = graph.getNodeAttribute(id, 'type');
            if (nodeType === undefined) {
                nodeType = type;
            } else if (nodeType !== type) {
                allSameNodeType = false;
            }
        } else if (graph.hasEdge(id)) {
            hasEdges = true;
            const style = graph.getEdgeAttribute(id, 'style');
            if (edgeStyleType === undefined) {
                edgeStyleType = style;
            } else if (edgeStyleType !== style) {
                allSameEdgeStyleType = false;
            }
        }
    });

    if (hasNodes && hasEdges) {
        return { allSameType: false, category: 'mixed' };
    } else if (hasNodes) {
        return { allSameType: allSameNodeType, category: 'node', nodeType };
    } else if (hasEdges) {
        return { allSameType: allSameEdgeStyleType, category: 'edge', edgeStyleType };
    }

    return { allSameType: false, category: null };
};

import { MultiDirectedGraph } from 'graphology';
import { AttributesWithColor, dynamicColorInjection } from '../components/panels/details/color-field';
import { InterchangeInfo, StationAttributesWithInterchange } from '../components/panels/details/interchange-field';
import { linePaths, lineStyles } from '../components/svgs/lines/lines';
import { LondonTubeBasicStationAttributes } from '../components/svgs/stations/london-tube-basic';
import { OsakaMetroStationAttributes } from '../components/svgs/stations/osaka-metro';
import { ShanghaiSuburbanRailwayStationAttributes } from '../components/svgs/stations/shanghai-suburban-railway';
import { ShmetroBasic2020StationAttributes } from '../components/svgs/stations/shmetro-basic-2020';
import type { TaipeiMetroBasicStationAttributes } from '../components/svgs/stations/taipei-metro-basic';
import type { TaipeiMetroIntStationAttributes } from '../components/svgs/stations/taipei-metro-int';
import stations from '../components/svgs/stations/stations';
import {
    CityCode,
    EdgeAttributes,
    GraphAttributes,
    LineId,
    MiscNodeId,
    NodeAttributes,
    NodeId,
    StnId,
    Theme,
} from '../constants/constants';
import { LinePathType, LineStyleType } from '../constants/lines';
import { MasterParam } from '../constants/master';
import { MiscNodeType } from '../constants/nodes';
import { ExternalStationAttributes, StationType } from '../constants/stations';
import {
    canUseLineCombination,
    DIAGRAM_NATIVE_LINE_PATHS,
    isLinePolicyVisible,
    MAP_NATIVE_LINE_PATHS,
} from './line-path-availability';
import { normalizeTheme } from './master-attr-binding';
import { makeParallelIndex, ParallelLinePathAttributes, supportsParallelLinePath } from './parallel';
import { canReconcileLine } from './reconcile-ui';

const stationsWithoutNameOffset = [
    StationType.ShmetroBasic2020,
    StationType.LondonTubeBasic,
    StationType.ShanghaiSuburbanRailway,
    StationType.OsakaMetro,
];

type StationsWithoutNameOffset =
    | StationType.ShmetroBasic2020
    | StationType.LondonTubeBasic
    | StationType.ShanghaiSuburbanRailway
    | StationType.OsakaMetro;
type StationsWithoutNameOffsetAttributes =
    | ShmetroBasic2020StationAttributes
    | LondonTubeBasicStationAttributes
    | ShanghaiSuburbanRailwayStationAttributes
    | OsakaMetroStationAttributes;
/**
 * Helper to check if a station type supports the transfer/interchange property.
 * Dynamically checks if the station has a 'transfer' property in its attributes.
 */
const supportsTransferProperty = (
    graph: MultiDirectedGraph<NodeAttributes, EdgeAttributes, GraphAttributes>,
    station: StnId
): boolean => {
    const stationType = graph.getNodeAttribute(station, 'type') as StationType;
    const attrs = graph.getNodeAttribute(station, stationType);
    const defaultAttrs = stations[stationType]?.defaultAttrs;
    if (!defaultAttrs) {
        return false;
    }
    return !!((attrs && 'transfer' in attrs) || 'transfer' in defaultAttrs);
};

/**
 * Change a station's type.
 * @param graph Graph.
 * @param selectedFirst Current station's id.
 * @param newStnType New station's type.
 */
export const changeStationType = (
    graph: MultiDirectedGraph<NodeAttributes, EdgeAttributes, GraphAttributes>,
    selectedFirst: string,
    newStnType: StationType
) => {
    const currentStnType = graph.getNodeAttribute(selectedFirst, 'type') as StationType;
    const names = structuredClone(graph.getNodeAttribute(selectedFirst, currentStnType)!.names);
    for (let i = 0; i < Math.abs(stations[newStnType].defaultAttrs.names.length - names.length); i++) {
        if (stations[newStnType].defaultAttrs.names.length > names.length) {
            names.push('Stn');
        } else {
            names.pop();
        }
    }
    const newAttrs = structuredClone(stations[newStnType].defaultAttrs);
    newAttrs.names = names;
    if (
        !Object.values(stationsWithoutNameOffset).includes(currentStnType) ||
        !Object.values(stationsWithoutNameOffset).includes(newStnType)
    ) {
        (
            newAttrs as Exclude<
                ExternalStationAttributes[keyof ExternalStationAttributes],
                StationsWithoutNameOffsetAttributes | undefined
            >
        ).nameOffsetX = graph.getNodeAttribute(
            selectedFirst,
            currentStnType as Exclude<StationType, StationsWithoutNameOffset>
        )!.nameOffsetX;
        (
            newAttrs as Exclude<
                ExternalStationAttributes[keyof ExternalStationAttributes],
                StationsWithoutNameOffsetAttributes | undefined
            >
        ).nameOffsetY = graph.getNodeAttribute(
            selectedFirst,
            currentStnType as Exclude<StationType, StationsWithoutNameOffset>
        )!.nameOffsetY;
    }
    if (dynamicColorInjection.has(newStnType) && dynamicColorInjection.has(currentStnType)) {
        (newAttrs as AttributesWithColor).color = structuredClone(
            (graph.getNodeAttribute(selectedFirst, currentStnType) as AttributesWithColor).color
        );
    }
    if (currentStnType === StationType.TaipeiMetroBasic && newStnType === StationType.TaipeiMetroInt) {
        const current = graph.getNodeAttribute(selectedFirst, currentStnType) as TaipeiMetroBasicStationAttributes;
        const next = newAttrs as TaipeiMetroIntStationAttributes;
        next.secondaryNames = structuredClone(current.secondaryNames ?? ['', '']);
        next.secondaryNameOnNewLine = current.secondaryNameOnNewLine ?? false;
        next.preciseNameOffsets = structuredClone(current.preciseNameOffsets);
        next.transfer = [
            [[...current.color, current.lineCode, current.stationCode, current.filled ? 'filled' : 'hollow']],
        ];
    } else if (currentStnType === StationType.TaipeiMetroInt && newStnType === StationType.TaipeiMetroBasic) {
        const current = graph.getNodeAttribute(selectedFirst, currentStnType) as TaipeiMetroIntStationAttributes;
        const next = newAttrs as TaipeiMetroBasicStationAttributes;
        next.secondaryNames = structuredClone(current.secondaryNames ?? ['', '']);
        next.secondaryNameOnNewLine = current.secondaryNameOnNewLine ?? false;
        next.preciseNameOffsets = structuredClone(current.preciseNameOffsets);
        const remainingColors = getStationLineColors(graph, selectedFirst as StnId).lineColor;
        const remaining = remainingColors.length === 1 ? remainingColors[0] : undefined;
        const entries = current.transfer?.[0] ?? [];
        const entry =
            entries.find(
                info =>
                    remaining &&
                    (remaining[0] === CityCode.Other
                        ? info[0] === CityCode.Other && info[2] === remaining[2] && info[3] === remaining[3]
                        : info[0] === remaining[0] && info[1] === remaining[1])
            ) ?? entries[0];
        if (entry) {
            next.color = [entry[0], entry[1], entry[2], entry[3]];
            next.lineCode = entry[4] ?? '';
            next.stationCode = entry[5] ?? '';
            next.filled = entry[6] === 'filled';
        }
    }
    graph.removeNodeAttribute(selectedFirst, currentStnType);
    graph.mergeNodeAttributes(selectedFirst, { type: newStnType, [newStnType]: newAttrs });
};

/**
 * Change stations' type of currentStnType to newStnType in batch.
 * @param graph Graph.
 * @param currentStnType Current station's type.
 * @param newStnType New station's type.
 * @param stations Selected stations (undefined for all)
 * @returns Nothing.
 */
export const changeStationsTypeInBatch = (
    graph: MultiDirectedGraph<NodeAttributes, EdgeAttributes, GraphAttributes>,
    currentStnType: StationType | 'any',
    newStnType: StationType,
    stations: StnId[]
) =>
    stations
        .filter(node => currentStnType === 'any' || graph.getNodeAttribute(node, 'type') === currentStnType)
        .forEach(stnId => {
            changeStationType(graph, stnId, newStnType);
        });

/**
 * Change a line's path type.
 * @param graph Graph.
 * @param selectedFirst Current line's id.
 * @param newLinePathType New line's path type.
 * @param mapEnabled Whether the map layer is displayed.
 * @param isSubscriber Whether the user may use subscribed line features.
 * @param autoParallel Whether parallel line indexes should be assigned automatically.
 * @returns Whether the edge was changed.
 */
export const changeLinePathType = (
    graph: MultiDirectedGraph<NodeAttributes, EdgeAttributes, GraphAttributes>,
    selectedFirst: string,
    newLinePathType: LinePathType,
    mapEnabled: boolean,
    isSubscriber: boolean,
    autoParallel: boolean
) => {
    const currentLinePathType = graph.getEdgeAttribute(selectedFirst, 'type');
    const currentLineStyleType = graph.getEdgeAttribute(selectedFirst, 'style');
    if (!canUseLineCombination(newLinePathType, currentLineStyleType, mapEnabled, isSubscriber)) return false;
    const newAttrs = structuredClone(linePaths[newLinePathType].defaultAttrs);

    // calculate parallel index before changing the type
    // so that makeParallelIndex won't consider this line as an existing line
    let parallelIndex = -1;
    if (autoParallel && supportsParallelLinePath(newLinePathType)) {
        const [source, target] = graph.extremities(selectedFirst) as [NodeId, NodeId];
        const startFrom = (newAttrs as ParallelLinePathAttributes).startFrom;
        parallelIndex = makeParallelIndex(graph, newLinePathType, source, target, startFrom);
    }
    graph.setEdgeAttribute(selectedFirst, 'parallelIndex', parallelIndex);

    graph.removeEdgeAttribute(selectedFirst, currentLinePathType);
    graph.mergeEdgeAttributes(selectedFirst, { type: newLinePathType, [newLinePathType]: newAttrs });
    if (!canReconcileLine(newLinePathType, currentLineStyleType)) {
        graph.setEdgeAttribute(selectedFirst, 'reconcileId', '');
    }
    return true;
};

/**
 * Change selected lines' path type to newLineStyleType in batch.
 * @param graph Graph.
 * @param currentLinePathType Current lines' path type.
 * @param newLinePathType New lines' path type.
 * @param lines Selected lines. (undefined for all)
 * @param mapEnabled Whether the map layer is displayed.
 * @param isSubscriber Whether the user may use subscribed line features.
 * @param autoParallel Whether parallel line indexes should be assigned automatically.
 * @returns Changed edge IDs.
 */
export const changeLinePathTypeInBatch = (
    graph: MultiDirectedGraph<NodeAttributes, EdgeAttributes, GraphAttributes>,
    currentLinePathType: LinePathType | 'any',
    newLinePathType: LinePathType,
    lines: LineId[],
    mapEnabled: boolean,
    isSubscriber: boolean,
    autoParallel: boolean
) =>
    lines
        .filter(edge => currentLinePathType === 'any' || graph.getEdgeAttribute(edge, 'type') === currentLinePathType)
        .filter(edgeId => changeLinePathType(graph, edgeId, newLinePathType, mapEnabled, isSubscriber, autoParallel));

/**
 * One-click repair for lines that cannot be displayed in the current map
 * context. Keeps each line's style and switches only its path to a native,
 * non-subscription type that supports that style. Lines whose style itself is
 * unavailable are left untouched (they need a manual style change).
 * @returns IDs of the lines actually changed.
 */
export const makeLinePathsAvailable = (
    graph: MultiDirectedGraph<NodeAttributes, EdgeAttributes, GraphAttributes>,
    lineIds: readonly LineId[],
    mapEnabled: boolean,
    isSubscriber: boolean
): LineId[] => {
    const preferred = mapEnabled ? [...MAP_NATIVE_LINE_PATHS] : [...DIAGRAM_NATIVE_LINE_PATHS];
    const candidates = [...preferred, ...(Object.keys(linePaths) as LinePathType[])].filter(
        (type, index, all) => all.indexOf(type) === index
    );
    const changed: LineId[] = [];
    for (const id of lineIds) {
        if (!graph.hasEdge(id)) continue;
        const style = graph.getEdgeAttribute(id, 'style');
        const currentType = graph.getEdgeAttribute(id, 'type');
        if (isLinePolicyVisible({ type: currentType, style }, mapEnabled, isSubscriber)) continue;
        for (const type of candidates) {
            if (type === currentType || !canUseLineCombination(type, style, mapEnabled, isSubscriber)) continue;
            if (changeLinePathType(graph, id, type, mapEnabled, isSubscriber, false)) {
                changed.push(id);
                break;
            }
        }
    }
    return changed;
};

/**
 * Change a line's style type.
 * @param graph Graph.
 * @param selectedFirst Current line's id.
 * @param newLineStyleType New line's style type.
 * @param theme A handy helper to override color to current theme.
 * @param mapEnabled Whether the map layer is displayed.
 * @param isSubscriber Whether the user may use subscribed line features.
 * @returns Whether the edge was changed.
 */
export const changeLineStyleType = (
    graph: MultiDirectedGraph<NodeAttributes, EdgeAttributes, GraphAttributes>,
    selectedFirst: string,
    newLineStyleType: LineStyleType,
    theme: Theme,
    mapEnabled: boolean,
    isSubscriber: boolean
) => {
    const currentLinePathType = graph.getEdgeAttribute(selectedFirst, 'type');
    const currentLineStyleType = graph.getEdgeAttribute(selectedFirst, 'style');
    if (!canUseLineCombination(currentLinePathType, newLineStyleType, mapEnabled, isSubscriber)) return false;
    const oldZIndex = graph.getEdgeAttribute(selectedFirst, 'zIndex');
    const oldAttrs = graph.getEdgeAttribute(selectedFirst, currentLineStyleType);
    graph.removeEdgeAttribute(selectedFirst, currentLineStyleType);
    const newAttrs = structuredClone(lineStyles[newLineStyleType].defaultAttrs);
    if (dynamicColorInjection.has(currentLineStyleType) && dynamicColorInjection.has(newLineStyleType))
        (newAttrs as AttributesWithColor).color = (oldAttrs as AttributesWithColor).color;
    else if (dynamicColorInjection.has(newLineStyleType)) (newAttrs as AttributesWithColor).color = theme;

    // do we really need each hack for each style here?
    const jrEastStyleTypes = new Set([LineStyleType.JREastSingleColor, LineStyleType.JREastSingleColorPattern]);
    if (jrEastStyleTypes.has(currentLineStyleType) && jrEastStyleTypes.has(newLineStyleType)) {
        (newAttrs as { decoration: string; decorationAt: string }).decoration =
            (oldAttrs as { decoration?: string }).decoration ?? (newAttrs as { decoration: string }).decoration;
        (newAttrs as { decoration: string; decorationAt: string }).decorationAt =
            (oldAttrs as { decorationAt?: string }).decorationAt ?? (newAttrs as { decorationAt: string }).decorationAt;
    }

    graph.mergeEdgeAttributes(selectedFirst, { style: newLineStyleType, [newLineStyleType]: newAttrs });
    if (newLineStyleType === LineStyleType.River) graph.setEdgeAttribute(selectedFirst, 'zIndex', -5);
    else graph.setEdgeAttribute(selectedFirst, 'zIndex', oldZIndex ?? 0);
    return true;
};

/**
 * Change the lines' style type of currentLineStyleType to newLineStyleType in batch.
 * @param graph Graph.
 * @param currentLineStyleType Current lines' type.
 * @param newLineStyleType New lines' type.
 * @param theme New theme.
 * @param lines Selected lines. (undefined for all)
 * @returns Changed edge IDs.
 */
export const changeLineStyleTypeInBatch = (
    graph: MultiDirectedGraph<NodeAttributes, EdgeAttributes, GraphAttributes>,
    currentLineStyleType: LineStyleType | 'any',
    newLineStyleType: LineStyleType,
    theme: Theme,
    lines: LineId[],
    mapEnabled: boolean,
    isSubscriber: boolean
) =>
    lines
        .filter(
            edge => currentLineStyleType === 'any' || graph.getEdgeAttribute(edge, 'style') === currentLineStyleType
        )
        .filter(edgeId => changeLineStyleType(graph, edgeId, newLineStyleType, theme, mapEnabled, isSubscriber));

/**
 * Change lines' color from currentLineColor to newLineColor in batch
 * @param graph Graph.
 * @param currentLineColor current theme.
 * @param newLineColor new theme.
 * @param lines selected lines.
 * @returns Changed edge IDs.
 */
export const changeLinesColorInBatch = (
    graph: MultiDirectedGraph<NodeAttributes, EdgeAttributes, GraphAttributes>,
    currentLineColor: Theme | 'any',
    newLineColor: Theme,
    lines: LineId[]
) => {
    const changed: LineId[] = [];
    lines
        .filter(edge => dynamicColorInjection.has(graph.getEdgeAttribute(edge, 'style')))
        .forEach(edge => {
            const attr = graph.getEdgeAttributes(edge);
            const color = (attr[attr.style] as AttributesWithColor).color;
            if (
                currentLineColor === 'any' ||
                (color[0] == currentLineColor[0] &&
                    color[1] == currentLineColor[1] &&
                    color[2] == currentLineColor[2] &&
                    color[3] == currentLineColor[3])
            ) {
                graph.setEdgeAttribute(edge, attr.style, {
                    ...(attr[attr.style] as AttributesWithColor),
                    color: structuredClone(newLineColor),
                });
                changed.push(edge);
            }
        });
    return changed;
};

/**
 * Change lines' color from currentLineColor to newLineColor in batch
 * @param graph Graph.
 * @param currentColor current theme.
 * @param newColor new theme.
 * @param stations selected stations. (undefined for all)
 * @param miscNodes selected misc-nodes. (undefined for all)
 * @returns Nothing.
 */
export const changeNodesColorInBatch = (
    graph: MultiDirectedGraph<NodeAttributes, EdgeAttributes, GraphAttributes>,
    currentColor: Theme | 'any',
    newColor: Theme,
    stations: StnId[],
    miscNodes: MiscNodeId[]
) => {
    [...stations, ...miscNodes].forEach(node => {
        const thisType = graph.getNodeAttributes(node).type;
        const attrs = graph.getNodeAttribute(node, thisType);
        if (thisType === MiscNodeType.Master) {
            const master = attrs as MasterParam | undefined;
            if (master?.version !== 4) return;
            let changed = false;
            const nextComponents = (master.components ?? []).map(component => {
                if (component.type !== 'color') return component;
                const normalized = normalizeTheme(component.value ?? component.defaultValue);
                if (normalized.error || !normalized.value) return component;
                const color = normalized.value;
                if (
                    currentColor === 'any' ||
                    (color[0] == currentColor[0] &&
                        color[1] == currentColor[1] &&
                        color[2] == currentColor[2] &&
                        color[3] == currentColor[3])
                ) {
                    changed = true;
                    return { ...component, value: structuredClone(newColor) };
                }
                return component;
            });
            if (changed) {
                graph.mergeNodeAttributes(node, {
                    [MiscNodeType.Master]: { ...master, components: nextComponents },
                });
            }
            return;
        }
        if ((attrs as AttributesWithColor)['color'] !== undefined) {
            const color = (attrs as AttributesWithColor).color;
            if (
                currentColor === 'any' ||
                (color[0] == currentColor[0] &&
                    color[1] == currentColor[1] &&
                    color[2] == currentColor[2] &&
                    color[3] == currentColor[3])
            ) {
                graph.mergeNodeAttributes(node, {
                    [thisType]: { ...(attrs as AttributesWithColor), color: structuredClone(newColor) },
                });
            }
        }
    });
};

export const changeZIndexInBatch = (
    graph: MultiDirectedGraph<NodeAttributes, EdgeAttributes, GraphAttributes>,
    stations: StnId[],
    miscNodes: MiscNodeId[],
    lines: LineId[],
    value: number
) => {
    [...stations, ...miscNodes].forEach(s => {
        graph.setNodeAttribute(s, 'zIndex', value);
    });
    lines.forEach(s => {
        graph.setEdgeAttribute(s, 'zIndex', value);
    });
};

/**
 * Helper to create transfer info from line colors.
 *
 * InterchangeInfo structure:
 * [CityCode, LineCode, Color, TextColor, StationCode, AdditionalInfo, ...FutureExtensions]
 * - Elements 0-3: Theme information (CityCode, LineCode, Color, TextColor)
 * - Element 4: Station code (empty string for auto-fill)
 * - Element 5: Additional info (empty string for auto-fill)
 * - Element 6+: Reserved for future extensions (e.g., 'foshan' indicator for gzmtr-int-2024)
 */
const createTransferInfo = (lineColors: Theme[]): InterchangeInfo[] => {
    return lineColors.map(color => [color[0], color[1], color[2], color[3], '', ''] as InterchangeInfo);
};

/**
 * Helper to update the transfer property on a station.
 */
const updateStationTransfer = (
    graph: MultiDirectedGraph<NodeAttributes, EdgeAttributes, GraphAttributes>,
    station: StnId,
    stationType: StationType,
    transferInfo: InterchangeInfo[]
) => {
    const attrs = graph.getNodeAttribute(station, stationType) as StationAttributesWithInterchange;
    if (attrs) {
        attrs.transfer = [transferInfo];
        graph.mergeNodeAttributes(station, { [stationType]: attrs });
    }
};

/**
 * Helper to find the corresponding station type when changing between basic and interchange.
 */
const makeStationType = (
    graph: MultiDirectedGraph<NodeAttributes, EdgeAttributes, GraphAttributes>,
    station: StnId,
    direction: 'int' | 'basic'
) => {
    const getDestinationType = (type: string) => {
        if (type.endsWith('-int') && direction === 'basic') {
            return type.replace(/-int$/, '-basic');
        } else if (type.endsWith('-basic') && direction === 'int') {
            return type.replace(/-basic$/, '-int');
        }
        return undefined;
    };

    const currType = graph.getNodeAttribute(station, 'type') as string;
    const destType = getDestinationType(currType);

    if (!destType) return undefined;
    if (!Object.values(StationType).includes(destType as StationType)) {
        return undefined;
    }
    return destType as StationType;
};

/**
 * Helper to get line colors from a station's connected edges.
 */
const getStationLineColors = (
    graph: MultiDirectedGraph<NodeAttributes, EdgeAttributes, GraphAttributes>,
    station: StnId
): { lineColorStr: Set<string>; lineColor: Theme[] } => {
    const lines = graph.directedEdges(station);
    const lineColorStr: Set<string> = new Set<string>();
    const lineColor: Theme[] = [];

    const getColorStr = (theme: Theme) => {
        if (theme[0] !== CityCode.Other) {
            return theme[0].toString() + '/' + theme[1].toString();
        } else {
            return theme[2].toString() + '/' + theme[3].toString();
        }
    };

    for (const l of lines) {
        const style = graph.getEdgeAttributes(l).style;
        if (!dynamicColorInjection.has(style)) continue;
        const color = (graph.getEdgeAttributes(l)[style] as AttributesWithColor).color;
        if (!lineColorStr.has(getColorStr(color))) {
            lineColorStr.add(getColorStr(color));
            lineColor.push(color);
        }
    }

    return { lineColorStr, lineColor };
};

/**
 * Automatically update station type based on the number of distinct line colors.
 * - Changes to interchange type if multiple line colors are detected
 * - Changes to basic type if only one line color is detected
 * - No-op if the station is already the correct type or has one type for both basic and interchange
 *
 * @param graph Graph instance
 * @param station Station ID
 * @returns true if the type was changed, false otherwise
 */
export const autoUpdateStationType = (
    graph: MultiDirectedGraph<NodeAttributes, EdgeAttributes, GraphAttributes>,
    station: StnId
): boolean => {
    const { lineColorStr, lineColor } = getStationLineColors(graph, station);

    if (lineColorStr.size > 1) {
        const type = makeStationType(graph, station, 'int');
        if (type) {
            changeStationType(graph, station, type);
            return true;
        }
    } else if (lineColorStr.size === 1) {
        const type = makeStationType(graph, station, 'basic');
        if (type) {
            changeStationType(graph, station, type);
            changeNodesColorInBatch(graph, 'any', lineColor[0], [station], []);
            return true;
        }
    }

    return false;
};

/**
 * Automatically populate transfer information based on connected line colors.
 * - Merges existing transfer info with new line colors
 * - Filters out transfer info for lines that are no longer connected
 * - Clears transfer info when fewer than two distinct line colors are connected
 * - Only updates stations that support the transfer property
 *
 * @param graph Graph instance
 * @param station Station ID
 * @returns true if transfer info was updated, false otherwise
 */
export const autoPopulateTransfer = (
    graph: MultiDirectedGraph<NodeAttributes, EdgeAttributes, GraphAttributes>,
    station: StnId
): boolean => {
    if (!supportsTransferProperty(graph, station)) {
        return false;
    }

    const { lineColorStr, lineColor } = getStationLineColors(graph, station);
    const currentType = graph.getNodeAttribute(station, 'type') as StationType;

    const getColorStr = (theme: Theme) => {
        if (theme[0] !== CityCode.Other) {
            return theme[0].toString() + '/' + theme[1].toString();
        } else {
            return theme[2].toString() + '/' + theme[3].toString();
        }
    };

    // Get current transfer info
    const currentTransfer =
        (graph.getNodeAttribute(station, currentType) as StationAttributesWithInterchange).transfer?.at(0) ?? [];

    if (lineColorStr.size < 2 && currentType === StationType.MTR) {
        // MTR case: remove transfer info if fewer than 2 lines
        updateStationTransfer(graph, station, currentType, []);
        return true;
    }

    // Filter existing transfer info to keep only those still connected
    const existTransferInfo = currentTransfer.filter(t => lineColorStr.has(getColorStr(t as Theme)));

    // Create transfer info for new lines not already in transfer
    const newTransferInfo = createTransferInfo(
        lineColor.filter(t => !currentTransfer.find(c => getColorStr(t) === getColorStr(c as Theme)))
    );

    // Update only if there are changes
    const combinedTransfer = [...existTransferInfo, ...newTransferInfo];
    if (JSON.stringify(currentTransfer) !== JSON.stringify(combinedTransfer)) {
        updateStationTransfer(graph, station, currentType, combinedTransfer);
        return true;
    }

    return false;
};

/**
 * Automatically change the station type AND populate transfer information based on connected lines.
 * This is a convenience wrapper that calls both autoUpdateStationType and autoPopulateTransfer.
 *
 * @param graph Graph instance
 * @param station Station ID
 * @returns Whether the station type or transfer attributes changed.
 */
export const checkAndChangeStationIntType = (
    graph: MultiDirectedGraph<NodeAttributes, EdgeAttributes, GraphAttributes>,
    station: StnId
) => {
    const typeChanged = autoUpdateStationType(graph, station);
    const transferChanged = autoPopulateTransfer(graph, station);
    return typeChanged || transferChanged;
};

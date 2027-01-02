import { useColorModeValue } from '@chakra-ui/react';
import rmgRuntime from '@railmapgen/rmg-runtime';
import { utils } from '@railmapgen/svg-assets';
import { nanoid } from 'nanoid';
import React from 'react';
import { useTranslation } from 'react-i18next';
import useEvent from 'react-use-event-hook';
import { NODES_MOVE_DISTANCE } from '../constants/canvas';
import { Events, getLinePathAndStyle, Id, NodeId, RuntimeMode, StnId } from '../constants/constants';
import { MAX_MASTER_NODE_FREE } from '../constants/master';
import { MiscNodeType } from '../constants/nodes';
import { StationAttributes, StationType } from '../constants/stations';
import { MAP_MAX_VIEWBOX_ZOOM } from '../map/map-config';
import { useRootDispatch, useRootSelector, useRootStore } from '../redux';
import { setSnapLines } from '../redux/app/app-slice';
import { saveGraph } from '../redux/param/param-slice';
import { redoAction, undoAction } from '../redux/project-history';
import {
    clearSelected,
    refreshEdgesThunk,
    refreshNodesThunk,
    setActive,
    setKeepLastPath,
    setMode,
    setSelected,
} from '../redux/runtime/runtime-slice';
import { checkAndChangeStationIntType } from '../util/change-types';
import { exportSelectedNodesAndEdges, importSelectedNodesAndEdges, parseClipboardData } from '../util/clipboard';
import { findEdgesConnectedByNodes, findNodesInRectangle } from '../util/graph';
import {
    getCanvasSize,
    getMousePosition,
    isMacClient,
    isTouchClient,
    pointerPosToSVGCoord,
    roundToMultiple,
} from '../util/helpers';
import { useFonts, useWindowSize } from '../util/hooks';
import { canUseLine } from '../util/line-path-availability';
import { sendErrorNotification } from '../util/notifications';
import {
    makeParallelIndex,
    MAX_PARALLEL_LINES_FREE,
    ParallelLinePathAttributes,
    supportsParallelLinePath,
} from '../util/parallel';
import { useMakeStationName } from '../util/random-station-names';
import { rotateSelectedNodes } from '../util/transform';
import { useViewportController } from '../util/use-viewport-controller';
import ContextMenu from './context-menu';
import GridLines from './grid-lines';
import MapCanvas, { type MapCanvasHandle } from './map-canvas';
import { AttributesWithColor, dynamicColorInjection } from './panels/details/color-field';
import PredictNextNode from './predict-next-node';
import SvgCanvas from './svg-canvas-graph';
import type { CanvasLineDrawingHandle } from './use-canvas-line-drawing';
import miscNodes from './svgs/nodes/misc-nodes';
import stations from './svgs/stations/stations';
import OpenDetailsButton from './touch/open-details-button';
import TouchOverlay from './touch/touch-overlay';
import VirtualJoystick from './touch/virtual-joystick';

const SvgWrapper = () => {
    const { t } = useTranslation();
    const dispatch = useRootDispatch();
    const store = useRootStore();
    const graph = React.useRef(window.graph);
    const refreshAndSave = React.useCallback(() => {
        dispatch(saveGraph(graph.current.export()));
        dispatch(refreshNodesThunk());
        dispatch(refreshEdgesThunk());
    }, [dispatch]);

    const { activeSubscriptions } = useRootSelector(state => state.account);
    const {
        telemetry: { project: isAllowProjectTelemetry },
        preference: { gridLines, snapLines, predictNextNode, autoParallel, autoChangeStationType },
    } = useRootSelector(state => state.app);
    const { svgViewBoxZoom, svgViewBoxMin, mapEnabled } = useRootSelector(state => state.param.present);
    const {
        selected,
        active,
        mode,
        lastTool,
        keepLastPath,
        theme,
        isMapOverview,
        count: { masters: masterNodesCount, lines: parallelLinesCount },
    } = useRootSelector(state => state.runtime);

    const size = useWindowSize();
    const { height, width } = getCanvasSize(size);
    const canvasFilter = useColorModeValue('none', 'brightness(0.78) contrast(0.95)');
    const mapCanvasRef = React.useRef<MapCanvasHandle>(null);
    const sceneRef = React.useRef<SVGGElement>(null);
    const touchControlsRef = React.useRef<SVGGElement>(null);
    const sceneId = `touch-scene-${React.useId().replace(/:/g, '')}`;
    const backgroundPanPointer = React.useRef<number | null>(null);
    const lineDrawingRef = React.useRef<CanvasLineDrawingHandle>(null);
    // The assets provider recreates its context value on render; keep it outside parent gesture updates.
    const graphCanvas = React.useMemo(
        () => (
            <utils.SvgAssetsContextProvider>
                <SvgCanvas ref={lineDrawingRef} />
            </utils.SvgAssetsContextProvider>
        ),
        []
    );

    /**
     * Intermediate pan/zoom frames bypass Redux for interaction performance.
     * This narrow bridge keeps the sibling map layer synchronized without
     * teaching the reusable viewport controller about maps or tile loading.
     */
    const handleViewportChange = React.useCallback(
        (viewport: { x: number; y: number; zoom: number }) => mapCanvasRef.current?.updateViewport(viewport),
        []
    );

    const isMasterDisabled = !activeSubscriptions.RMP_CLOUD && masterNodesCount + 1 > MAX_MASTER_NODE_FREE;
    const isParallelDisabled =
        !autoParallel || // Disabled if autoParallel is off
        // Or disabled only if autoParallel is on and user has no cloud subscription and exceeds free limit
        (autoParallel && !activeSubscriptions.RMP_CLOUD && parallelLinesCount + 1 > MAX_PARALLEL_LINES_FREE);
    const isGenericLineStyleLayerLimited = !activeSubscriptions.RMP_CLOUD;

    const {
        viewportRef,
        svgRef,
        viewportGetLatest,
        viewportPreview,
        viewportScheduleLiveCommit,
        viewportSchedulePreviewCommit,
        viewportCommitNow,
        panStart,
        panMove,
        panEnd,
    } = useViewportController({
        viewport: { x: svgViewBoxMin.x, y: svgViewBoxMin.y, zoom: svgViewBoxZoom },
        onViewportChange: handleViewportChange,
    });

    const finishBackgroundPan = useEvent((point?: { x: number; y: number }, { clearSelection = true } = {}) => {
        if (backgroundPanPointer.current === null) return;
        backgroundPanPointer.current = null;
        if (touchControlsRef.current) touchControlsRef.current.style.visibility = '';
        panEnd(point);
        // Touch selection changes wait until release so they cannot block the first drag frame.
        const runtime = store.getState().runtime;
        if (clearSelection && runtime.selected.size > 0) dispatch(clearSelected());
        if (runtime.active === 'background') dispatch(setActive(undefined));
    });

    const makeStationName = useMakeStationName();
    useFonts();

    // select related
    const [selectStart, setSelectStart] = React.useState({ x: 0, y: 0 }); // pos in the svg user coordinate system
    const [selectMoving, setSelectMoving] = React.useState({ x: 0, y: 0 }); // pos in the svg user coordinate system

    // context menu related
    const [contextMenu, setContextMenu] = React.useState<{ isOpen: boolean; position: { x: number; y: number } }>({
        isOpen: false,
        position: { x: 0, y: 0 },
    });

    const handleBackgroundDown = useEvent(async (e: React.PointerEvent<SVGSVGElement>) => {
        if (contextMenu.isOpen) {
            // close context menu if it's open
            setContextMenu({ isOpen: false, position: { x: 0, y: 0 } });
        }

        e.currentTarget.setPointerCapture(e.pointerId);

        const { x, y } = getMousePosition(e);
        const currentViewport = viewportGetLatest();
        const currentViewBoxMin = { x: currentViewport.x, y: currentViewport.y };
        if (mode.startsWith('station') || mode.startsWith('misc-node')) {
            dispatch(setMode('free'));
            const rand = nanoid(10);
            const { x: svgX, y: svgY } = pointerPosToSVGCoord(x, y, currentViewport.zoom, currentViewBoxMin);

            const isStation = mode.startsWith('station');
            const id: NodeId = isStation ? `stn_${rand}` : `misc_node_${rand}`;
            const type = (isStation ? mode.slice(8) : mode.slice(10)) as StationType | MiscNodeType;

            // deep copy to prevent mutual reference
            const attr = structuredClone({ ...stations, ...miscNodes }[type].defaultAttrs);
            // inject runtime color if registered in dynamicColorInjection
            if (dynamicColorInjection.has(type)) (attr as AttributesWithColor).color = theme;
            // Add random names for stations
            if (isStation) (attr as StationAttributes).names = await makeStationName(type as StationType);

            graph.current.addNode(id, {
                visible: true,
                zIndex: 0,
                x: roundToMultiple(svgX, 5),
                y: roundToMultiple(svgY, 5),
                type,
                [type]: attr,
            });
            // console.log('down', active, offset);
            if (isAllowProjectTelemetry) rmgRuntime.event(Events.ADD_STATION, { type });
            refreshAndSave();
            dispatch(setSelected(new Set([id])));
        } else if (mode === 'free' || mode.startsWith('line') || mode.startsWith('reconcile-')) {
            // deselect line tool if user clicks on the background
            if (mode.startsWith('line')) {
                dispatch(setMode('free'));
                // also turn keepLastPath off to exit keeping drawing lines
                if (keepLastPath) dispatch(setKeepLastPath(false));
            }
            // exit reconcile assign mode if user clicks on the background
            if (mode.startsWith('reconcile-')) {
                dispatch(setMode('free'));
            }

            if (!e.shiftKey) {
                backgroundPanPointer.current = e.pointerId;
                panStart({ x, y }, { publishLiveViewport: gridLines });
                mapCanvasRef.current?.markViewportInteraction();
                // A touch pan needs no scene-wide Redux update before it can move.
                if (e.pointerType !== 'touch') {
                    dispatch(setActive('background'));
                    if (store.getState().runtime.selected.size > 0) dispatch(clearSelected());
                } else if (touchControlsRef.current) {
                    touchControlsRef.current.style.visibility = 'hidden';
                }
            } else {
                // when user holds shift and mis-clicks the background, preserve the current selection
            }
        } else if (mode === 'select') {
            setSelectStart(pointerPosToSVGCoord(x, y, currentViewport.zoom, currentViewBoxMin));
            setSelectMoving(pointerPosToSVGCoord(x, y, currentViewport.zoom, currentViewBoxMin));
        }
    });
    const handleBackgroundMove = useEvent((e: React.PointerEvent<SVGSVGElement>) => {
        if (mode === 'select') {
            if (selectStart.x != 0 && selectStart.y != 0) {
                const { x, y } = getMousePosition(e);
                const currentViewport = viewportGetLatest();
                setSelectMoving(
                    pointerPosToSVGCoord(x, y, currentViewport.zoom, {
                        x: currentViewport.x,
                        y: currentViewport.y,
                    })
                );
            }
        } else if (backgroundPanPointer.current === e.pointerId) {
            const { x, y } = getMousePosition(e);
            mapCanvasRef.current?.markViewportInteraction();
            panMove({ x, y });
        }
    });
    const handleBackgroundUp = useEvent((e: React.PointerEvent<SVGSVGElement>) => {
        const { x, y } = getMousePosition(e);
        if (e.currentTarget.hasPointerCapture?.(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
        if (mode === 'select') {
            const currentViewport = viewportGetLatest();
            const { x: svgX, y: svgY } = pointerPosToSVGCoord(x, y, currentViewport.zoom, {
                x: currentViewport.x,
                y: currentViewport.y,
            });
            const nodesInRectangle = findNodesInRectangle(graph.current, selectStart.x, selectStart.y, svgX, svgY);
            const edgesInRectangle = findEdgesConnectedByNodes(graph.current, new Set(nodesInRectangle));
            dispatch(
                setSelected(new Set<Id>([...(e.shiftKey ? selected : []), ...nodesInRectangle, ...edgesInRectangle]))
            );
            dispatch(setMode('free'));
            setSelectStart({ x: 0, y: 0 });
            setSelectMoving({ x: 0, y: 0 });
        }
        // backgroundPanPointer is only armed when !shiftKey on pointerdown, so always finish an active pan.
        if (backgroundPanPointer.current === e.pointerId) {
            // Lifting a finger can shift its contact point; only touch moves should advance the pan.
            finishBackgroundPan(e.pointerType === 'touch' ? undefined : { x, y });
        }
    });
    const handleBackgroundCancel = useEvent((e: React.PointerEvent<SVGSVGElement>) => {
        if (e.currentTarget.hasPointerCapture?.(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
        if (mode === 'select' && (selectStart.x !== 0 || selectStart.y !== 0)) {
            setSelectStart({ x: 0, y: 0 });
            setSelectMoving({ x: 0, y: 0 });
        }
        if (backgroundPanPointer.current === e.pointerId) {
            finishBackgroundPan(undefined, { clearSelection: false });
        }
    });

    const handleBackgroundWheel = useEvent((e: React.WheelEvent<SVGSVGElement>) => {
        mapCanvasRef.current?.markViewportInteraction();
        const currentViewport = viewportGetLatest();
        const zoomIntensity = e.ctrlKey || e.metaKey ? 0.0009 : 0.0015;
        const scaleMultiplier = Math.exp(e.deltaY * zoomIntensity);

        let newZoom = currentViewport.zoom * scaleMultiplier;
        // A visible map needs a city-scale overview. Keep the established cap
        // while the map is hidden.
        const maxZoom = mapEnabled ? MAP_MAX_VIEWBOX_ZOOM : 400;
        newZoom = Math.max(1, Math.min(newZoom, maxZoom));
        if (newZoom === currentViewport.zoom) return;

        const { x, y } = getMousePosition(e);
        const nextViewport = {
            x: currentViewport.x + (x * currentViewport.zoom) / 100 - (x * newZoom) / 100,
            y: currentViewport.y + (y * currentViewport.zoom) / 100 - (y * newZoom) / 100,
            zoom: newZoom,
        };

        if (gridLines) {
            viewportPreview(nextViewport, { publishLiveViewport: true });
            viewportScheduleLiveCommit(150);
        } else {
            viewportPreview(nextViewport);
            viewportSchedulePreviewCommit(150);
        }
    });

    const handleContextMenu = useEvent((e: React.MouseEvent<SVGSVGElement>) => {
        e.preventDefault();
        const { x, y } = getMousePosition(e);
        setContextMenu({
            isOpen: true,
            position: { x: e.clientX, y: e.clientY },
        });
    });

    const handleCloseContextMenu = useEvent(() => {
        setContextMenu({ isOpen: false, position: { x: 0, y: 0 } });
        // Restore focus to SVG element to ensure keyboard shortcuts continue working
        const svgElement = document.getElementById('canvas');
        if (svgElement) {
            svgElement.focus();
        }
    });

    const handleKeyDown = useEvent(async (e: React.KeyboardEvent<SVGSVGElement>) => {
        // tabIndex need to be on the element to make onKeyDown worked
        // https://www.delftstack.com/howto/react/onkeydown-react/
        if (isMacClient ? e.key === 'Backspace' : e.key === 'Delete') {
            // remove all the selected nodes and edges
            if (selected.size > 0) {
                selected.forEach(s => {
                    if (graph.current.hasNode(s)) {
                        graph.current.dropNode(s);
                    } else if (graph.current.hasEdge(s)) {
                        const [u, v] = graph.current.extremities(s);
                        graph.current.dropEdge(s);

                        // Automatically change the station type to interchange if the station is connected by lines in a single color.
                        if (autoChangeStationType && u.startsWith('stn'))
                            checkAndChangeStationIntType(graph.current, u as StnId);
                        if (autoChangeStationType && v.startsWith('stn'))
                            checkAndChangeStationIntType(graph.current, v as StnId);
                    }
                });
                dispatch(clearSelected());
                refreshAndSave();
            }
        } else if (e.key.startsWith('Arrow')) {
            const d = 100;
            const x_factor = e.key.endsWith('Left') ? -1 : e.key.endsWith('Right') ? 1 : 0;
            const y_factor = e.key.endsWith('Up') ? -1 : e.key.endsWith('Down') ? 1 : 0;
            const currentViewport = viewportGetLatest();
            const nextMin = pointerPosToSVGCoord(d * x_factor, d * y_factor, currentViewport.zoom, {
                x: currentViewport.x,
                y: currentViewport.y,
            });
            viewportCommitNow({ x: nextMin.x, y: nextMin.y, zoom: currentViewport.zoom });
        } else if (e.key === 'i' || e.key === 'j' || e.key === 'k' || e.key === 'l') {
            const x_factor = (e.key === 'j' ? -1 : e.key === 'l' ? 1 : 0) * NODES_MOVE_DISTANCE;
            const y_factor = (e.key === 'i' ? -1 : e.key === 'k' ? 1 : 0) * NODES_MOVE_DISTANCE;
            if (selected.size > 0) {
                selected.forEach(s => {
                    if (graph.current.hasNode(s)) {
                        graph.current.updateNodeAttribute(s, 'x', x => (x ?? 0) + x_factor);
                        graph.current.updateNodeAttribute(s, 'y', y => (y ?? 0) + y_factor);
                        refreshAndSave();
                    }
                });
            }
        } else if (e.key === 'f' && lastTool) {
            const { path, style } = getLinePathAndStyle(lastTool as RuntimeMode);
            if (!path || !style || canUseLine(path, style, mapEnabled, activeSubscriptions.RMP_CLOUD)) {
                dispatch(setMode(lastTool as RuntimeMode));
            }
        } else if (e.key === 'z' && (isMacClient ? e.metaKey && !e.shiftKey : e.ctrlKey)) {
            if (isMacClient) e.preventDefault(); // Cmd Z will step backward in safari and chrome
            dispatch(undoAction());
        } else if (e.key === 's') {
            dispatch(setMode('select'));
        } else if ((e.key === 'c' || e.key === 'x') && (isMacClient ? e.metaKey && !e.shiftKey : e.ctrlKey)) {
            const s = exportSelectedNodesAndEdges(graph.current, selected);
            navigator.clipboard.writeText(s);
            if (e.key === 'x') {
                dispatch(clearSelected());
                selected.forEach(s => {
                    if (graph.current.hasNode(s)) graph.current.dropNode(s);
                    else if (graph.current.hasEdge(s)) graph.current.dropEdge(s);
                });
                refreshAndSave();
            }
        } else if (e.key === 'v' && (isMacClient ? e.metaKey && !e.shiftKey : e.ctrlKey)) {
            e.preventDefault();
            // Firefox does not allow JavaScript to read the clipboard for privacy reasons.
            // Set dom.events.testing.asyncClipboard and dom.events.asyncClipboard.readText
            // to true in about:config will remove such restrictions.
            // https://www.reddit.com/r/firefox/comments/xlmktf/comment/ipl8y5a/
            let s = '';
            try {
                s = await navigator.clipboard.readText();
            } catch (error) {
                console.warn('Failed to read clipboard:', error);
                sendErrorNotification(t('error'), t('clipboard.errors.readText'));
                return;
            }

            const parsed = parseClipboardData(s);
            if (!parsed || parsed.type !== 'elements') {
                sendErrorNotification(t('error'), t('clipboard.errors.invalidOrIncompatible'));
                return;
            }

            try {
                const currentViewport = viewportGetLatest();
                const { x: svgMidX, y: svgMidY } = pointerPosToSVGCoord(width / 2, height / 2, currentViewport.zoom, {
                    x: currentViewport.x,
                    y: currentViewport.y,
                });
                const { nodes, edges } = importSelectedNodesAndEdges(
                    s,
                    graph.current,
                    isMasterDisabled,
                    isParallelDisabled,
                    isGenericLineStyleLayerLimited,
                    roundToMultiple(svgMidX, 5),
                    roundToMultiple(svgMidY, 5)
                );
                refreshAndSave();
                // select copied nodes automatically
                const allElements = structuredClone(nodes) as Set<Id>;
                edges.forEach(s => allElements.add(s));
                dispatch(setSelected(allElements));
            } catch (error) {
                console.warn('Failed to paste from clipboard:', error);
                sendErrorNotification(t('error'), t('clipboard.errors.invalidOrIncompatible'));
            }
        } else if (
            (isMacClient && e.key === 'z' && e.metaKey && e.shiftKey) ||
            (!isMacClient && e.key === 'y' && e.ctrlKey)
        ) {
            dispatch(redoAction());
        } else if (e.key === 'c') {
            dispatch(setSnapLines(!snapLines));
        } else if (e.key === 'r') {
            const angle = e.altKey ? 5 : 45;
            if (rotateSelectedNodes(graph.current, selected, angle)) {
                refreshAndSave();
            }
        } else if (e.key === 'e') {
            // switch startFrom between 'from' and 'to' when an edge is selected
            const [selectedFirst] = selected;
            if (selected.size === 1 && graph.current.hasEdge(selectedFirst)) {
                const attr = graph.current.getEdgeAttributes(selectedFirst);
                const { type } = attr;

                // only work for line path types that have startFrom
                if (supportsParallelLinePath(type) && attr[type]) {
                    const lineAttrs = attr[type] as ParallelLinePathAttributes;
                    const currentStartFrom = lineAttrs.startFrom || 'from';
                    const newStartFrom = currentStartFrom === 'from' ? 'to' : 'from';

                    // recalculate parallel index if auto parallel is enabled
                    let parallelIndex = attr.parallelIndex;
                    if (autoParallel) {
                        const [source, target] = graph.current.extremities(selectedFirst) as [NodeId, NodeId];
                        parallelIndex = makeParallelIndex(graph.current, type, source, target, newStartFrom);
                    }

                    // update the startFrom attribute
                    const updatedLineAttrs = { ...lineAttrs, startFrom: newStartFrom };
                    graph.current.mergeEdgeAttributes(selectedFirst, { [type]: updatedLineAttrs, parallelIndex });

                    refreshAndSave();
                }
            }
        }
    });

    const [selectCoord, setSelectCoord] = React.useState({ sx: 0, sy: 0, ex: 0, ey: 0 });
    React.useEffect(() => {
        setSelectCoord({
            sx: selectStart.x <= selectMoving.x ? selectStart.x : selectMoving.x,
            ex: selectStart.x > selectMoving.x ? selectStart.x : selectMoving.x,
            sy: selectStart.y <= selectMoving.y ? selectStart.y : selectMoving.y,
            ey: selectStart.y > selectMoving.y ? selectStart.y : selectMoving.y,
        });
    }, [selectMoving.x, selectMoving.y]);

    return (
        <>
            <svg
                xmlns="http://www.w3.org/2000/svg"
                id="canvas"
                style={{
                    position: 'fixed',
                    top: 40,
                    left: 40,
                    userSelect: 'none',
                    touchAction: 'none',
                    backgroundColor: '#ffffff',
                    filter: canvasFilter,
                }}
                height={height}
                width={width}
                viewBox={`0 0 ${width} ${height}`}
                ref={svgRef}
                onPointerDown={handleBackgroundDown}
                onPointerMove={handleBackgroundMove}
                onPointerUp={handleBackgroundUp}
                onPointerCancel={handleBackgroundCancel}
                onWheel={handleBackgroundWheel}
                onContextMenu={handleContextMenu}
                tabIndex={0}
                onKeyDown={handleKeyDown}
            >
                <defs>
                    <pattern id="opaque" width="5" height="5" patternUnits="userSpaceOnUse">
                        <rect x="0" y="0" width="2.5" height="2.5" fill="black" fillOpacity="50%" />
                        <rect x="2.5" y="2.5" width="2.5" height="2.5" fill="black" fillOpacity="50%" />
                    </pattern>
                    <filter id="invisible" colorInterpolationFilters="sRGB">
                        <feColorMatrix type="saturate" values="0" />
                        <feComponentTransfer>
                            <feFuncR type="table" tableValues="0.42 0.84" />
                            <feFuncG type="table" tableValues="0.45 0.86" />
                            <feFuncB type="table" tableValues="0.54 0.92" />
                        </feComponentTransfer>
                    </filter>
                </defs>

                <g
                    // Additional 'transform' such as `translate(${x}, ${y}) scale(${scale})` will be applied to
                    // this group in updateViewportTransform, so all its children will be transformed accordingly.
                    ref={viewportRef}
                >
                    {/*
                     * MapCanvas is a sibling of the editor content so it can own and clear its
                     * imperative tile root without taking ownership of SvgCanvas's React tree.
                     */}
                    <g id={sceneId} ref={sceneRef}>
                        <MapCanvas ref={mapCanvasRef} />
                        {/*
                         * At geographic overview scale, editor geometry is too dense to be useful.
                         * Keep it mounted to preserve editor state, but exclude it from rendering.
                         */}
                        <g data-editor-layer="" display={isMapOverview ? 'none' : undefined}>
                            {gridLines && <GridLines svgWidth={width} svgHeight={height} />}
                            {predictNextNode && selected.size === 1 && mode === 'free' && !active && (
                                <PredictNextNode />
                            )}
                            {/* Provide SvgAssetsContext for components with imperative handle. (fonts bbox after load)  */}
                            {graphCanvas}
                            {mode === 'select' && selectStart.x != 0 && selectStart.y != 0 && (
                                <rect
                                    x={selectCoord.sx}
                                    y={selectCoord.sy}
                                    width={selectCoord.ex - selectCoord.sx}
                                    height={selectCoord.ey - selectCoord.sy}
                                    rx="2"
                                    stroke="#b5b5b6"
                                    strokeWidth="2"
                                    strokeOpacity="0.4"
                                    fill="#b5b5b6"
                                    opacity="0.75"
                                />
                            )}
                        </g>
                    </g>
                    <g ref={touchControlsRef} display={isMapOverview ? 'none' : undefined}>
                        {isTouchClient() &&
                            !mode.startsWith('line') &&
                            [...selected].some(id => id.startsWith('stn_') || id.startsWith('misc_node_')) && (
                                <VirtualJoystick />
                            )}
                    </g>
                    {isTouchClient() && (
                        <TouchOverlay
                            svgRef={svgRef}
                            sceneRef={sceneRef}
                            getViewport={viewportGetLatest}
                            onMenuTakeover={point => finishBackgroundPan(point, { clearSelection: false })}
                            onPinchMove={viewport => {
                                mapCanvasRef.current?.markViewportInteraction();
                                viewportPreview(viewport, { publishLiveViewport: gridLines });
                            }}
                            onPinchEnd={viewportCommitNow}
                            lineDrawingRef={lineDrawingRef}
                            onLinePanStart={point => {
                                panStart(point, { publishLiveViewport: gridLines });
                                mapCanvasRef.current?.markViewportInteraction();
                            }}
                            onLinePanMove={point => {
                                panMove(point);
                                mapCanvasRef.current?.markViewportInteraction();
                            }}
                            onLinePanEnd={panEnd}
                            editorDisabled={isMapOverview}
                        />
                    )}
                </g>
            </svg>
            <ContextMenu isOpen={contextMenu.isOpen} position={contextMenu.position} onClose={handleCloseContextMenu} />
            <OpenDetailsButton />
        </>
    );
};

export default SvgWrapper;

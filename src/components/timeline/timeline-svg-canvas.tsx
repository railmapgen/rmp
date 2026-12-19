import React from 'react';
import { MultiDirectedGraph } from 'graphology';
import useEvent from 'react-use-event-hook';
import { Id, LineId, NodeId } from '../../constants/constants';
import type { TimelineGraph } from '../../timeline/timeline-project-context';
import { getLines, getNodes } from '../../util/process-elements';
import SvgLayer from '../svg-layer';
import { useSvgRenderContext } from '../svg-render-context';

interface TimelineSvgCanvasProps {
    selectedId?: Id;
    selectedIds?: Set<Id>;
    visibleIds?: Set<Id>;
    highlightedIds?: Set<Id>;
    onSelect: (id: Id) => void;
    /** The element of the selected keyframe/enter block; pressing it starts a drag instead of selecting. */
    draggableId?: Id;
    /** Commit a finished drag as a delta in graph coordinates; a press without movement stays a plain select. */
    onDragEnd?: (id: Id, dx: number, dy: number) => void;
    /** Render this node at the given position instead of its base map position (the keyframe's frame). */
    positionOverride?: { id: Id; x: number; y: number };
    graph: TimelineGraph;
    mapEnabled: boolean;
    isSubscriber: boolean;
}

interface CanvasDragState {
    id: Id;
    pointerId: number;
    matrix: DOMMatrix;
    startClient: { x: number; y: number };
    start: DOMPoint;
    dx: number;
    dy: number;
    base: { x: number; y: number };
    group: SVGGElement;
    transform: string;
    moved: boolean;
}

// Presses that stay within this screen distance are clicks and keep opening the appearance editor.
const DRAG_THRESHOLD_PX = 4;

export default function TimelineSvgCanvas({
    selectedId,
    selectedIds,
    visibleIds,
    highlightedIds,
    onSelect,
    draggableId,
    onDragEnd,
    positionOverride,
    graph,
    mapEnabled,
    isSubscriber,
}: TimelineSvgCanvasProps) {
    const { fontRevision } = useSvgRenderContext();
    // While dragging, the node follows the pointer through this live position so connected lines
    // are regenerated every move, exactly like dragging a node in the main editor.
    const [livePosition, setLivePosition] = React.useState<{ id: Id; x: number; y: number }>();
    React.useEffect(() => {
        // Safety net for drags cancelled without a pointerup (alt-tab, device switch).
        const clear = () => setLivePosition(undefined);
        window.addEventListener('pointercancel', clear);
        return () => window.removeEventListener('pointercancel', clear);
    }, []);
    // Render from a cloned graph with the keyframed node moved to its captured position, so
    // connected lines are regenerated through the overridden position like a real node move.
    const viewGraph = React.useMemo(() => {
        const override = livePosition ?? positionOverride;
        if (!override || !graph.hasNode(override.id)) return graph;
        const view = MultiDirectedGraph.from(structuredClone(graph.export())) as TimelineGraph;
        view.setNodeAttribute(override.id, 'x', override.x);
        view.setNodeAttribute(override.id, 'y', override.y);
        return view;
    }, [graph, positionOverride, livePosition]);
    const elements = React.useMemo(
        () =>
            [...getLines(viewGraph), ...getNodes(viewGraph)].filter(
                element => !visibleIds || visibleIds.has(element.id)
            ),
        [viewGraph, visibleIds]
    );
    const selected = React.useMemo(
        () => selectedIds ?? (selectedId ? new Set<Id>([selectedId]) : new Set<Id>()),
        [selectedId, selectedIds]
    );

    const dragRef = React.useRef<CanvasDragState | undefined>(undefined);

    const handlePointerDown = useEvent((node: NodeId, e: React.PointerEvent<SVGElement>) => {
        e.stopPropagation();
        if (e.button !== 0) return;
        const group =
            draggableId === node && onDragEnd
                ? (e.currentTarget as Element).closest<SVGGElement>(`g[id="${node}"]`)
                : null;
        const matrix = group?.getScreenCTM()?.inverse();
        if (!group || !matrix) {
            onSelect(node);
            return;
        }
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        const base =
            positionOverride?.id === node
                ? { x: positionOverride.x, y: positionOverride.y }
                : { x: graph.getNodeAttribute(node, 'x'), y: graph.getNodeAttribute(node, 'y') };
        dragRef.current = {
            id: node,
            pointerId: e.pointerId,
            matrix,
            startClient: { x: e.clientX, y: e.clientY },
            start: new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix),
            dx: 0,
            dy: 0,
            base,
            group,
            transform: group.getAttribute('transform') ?? '',
            moved: false,
        };
    });

    const handlePointerMove = useEvent((node: NodeId, e: React.PointerEvent<SVGElement>) => {
        const drag = dragRef.current;
        if (!drag || drag.pointerId !== e.pointerId) return;
        if (
            !drag.moved &&
            Math.hypot(e.clientX - drag.startClient.x, e.clientY - drag.startClient.y) < DRAG_THRESHOLD_PX
        )
            return;
        drag.moved = true;
        const point = new DOMPoint(e.clientX, e.clientY).matrixTransform(drag.matrix);
        drag.dx = point.x - drag.start.x;
        drag.dy = point.y - drag.start.y;
        drag.group.setAttribute('transform', `translate(${drag.dx},${drag.dy}) ${drag.transform}`);
        setLivePosition({ id: drag.id, x: drag.base.x + drag.dx, y: drag.base.y + drag.dy });
    });

    const handlePointerUp = useEvent((node: NodeId, e: React.PointerEvent<SVGElement>) => {
        const drag = dragRef.current;
        if (!drag || drag.pointerId !== e.pointerId) return;
        dragRef.current = undefined;
        const element = e.currentTarget as Element;
        if (element.hasPointerCapture?.(e.pointerId)) element.releasePointerCapture(e.pointerId);
        drag.group.setAttribute('transform', drag.transform);
        if (drag.moved) onDragEnd?.(drag.id, drag.dx, drag.dy);
        else onSelect(drag.id);
        // Drop the live position: the commit above re-renders from the committed state.
        setLivePosition(undefined);
    });

    const handleEdgePointerDown = useEvent((edge: LineId, e: React.PointerEvent<SVGElement>) => {
        e.stopPropagation();
        if (e.button !== 0) return;
        onSelect(edge);
    });

    return (
        <SvgLayer
            key={fontRevision}
            elements={elements}
            selected={selected}
            highlighted={highlightedIds}
            mapEnabled={mapEnabled}
            isSubscriber={isSubscriber}
            handlePointerDown={handlePointerDown}
            handlePointerMove={handlePointerMove}
            handlePointerUp={handlePointerUp}
            handleEdgePointerDown={handleEdgePointerDown}
            handleEdgeDoubleClick={() => {}}
        />
    );
}

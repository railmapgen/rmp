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
    // Render from a cloned graph with the keyframed node moved to its captured position, so
    // connected lines are regenerated through the overridden position like a real node move.
    const viewGraph = React.useMemo(() => {
        if (!positionOverride || !graph.hasNode(positionOverride.id)) return graph;
        const view = MultiDirectedGraph.from(structuredClone(graph.export())) as TimelineGraph;
        view.setNodeAttribute(positionOverride.id, 'x', positionOverride.x);
        view.setNodeAttribute(positionOverride.id, 'y', positionOverride.y);
        return view;
    }, [graph, positionOverride]);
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

    const dragRef = React.useRef<CanvasDragState>();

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
        dragRef.current = {
            id: node,
            pointerId: e.pointerId,
            matrix,
            startClient: { x: e.clientX, y: e.clientY },
            start: new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix),
            dx: 0,
            dy: 0,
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

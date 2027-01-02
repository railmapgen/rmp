import React from 'react';
import { Provider, useDispatch } from 'react-redux';
import { MultiDirectedGraph } from 'graphology';
import { Id } from '../../constants/constants';
import { TimelineAppearanceSnapshot } from '../../constants/timeline';
import { createStore, RootState, useRootSelector } from '../../redux';
import type { ParamGraph } from '../../redux/param/param-slice';
import { closePaletteAppClip, onPaletteAppClipEmit } from '../../redux/runtime/runtime-slice';
import { TimelineGraph } from '../../timeline/timeline-project-context';
import { applySnapshot } from '../../util/timeline-appearance';
import DetailsPanel from '../panels/details/details';
import RmgPaletteAppClip from '../panels/rmg-palette-app-clip';

interface TimelineDetailsEditorProps {
    graph: TimelineGraph;
    refId: Id;
    appearance?: TimelineAppearanceSnapshot;
    /** Keyframe position shown by the painter's position fields. */
    position?: { x: number; y: number };
    accountState: RootState['account'];
    mapEnabled: boolean;
    onChange: (appearance: TimelineAppearanceSnapshot) => void;
    onPositionChange?: (x: number, y: number) => void;
    onClose: () => void;
    onStructuralChangeIgnored: () => void;
}

const getSerializedAttrs = (serialized: ParamGraph, id: Id): Record<string, unknown> => {
    // graphology export() identifies nodes and edges by `key`, not `id`.
    const node = serialized.nodes.find(item => item.key === id);
    if (node) return node.attributes as unknown as Record<string, unknown>;
    const edge = serialized.edges.find(item => item.key === id);
    return (edge?.attributes ?? {}) as unknown as Record<string, unknown>;
};

/** Keeps the palette app clip working inside the isolated details-panel store. */
const BridgePalette = () => {
    const input = useRootSelector(state => state.runtime.paletteAppClip.input);
    const dispatch = useDispatch();
    return (
        <RmgPaletteAppClip
            isOpen={!!input}
            defaultTheme={input}
            onClose={() => dispatch(closePaletteAppClip())}
            onSelect={theme => dispatch(onPaletteAppClipEmit(theme))}
        />
    );
};

/**
 * Inline appearance editor: runs the painter's unmodified DetailsPanel against a
 * disposable graph copy so a keyframe can be styled with the normal style selectors.
 * On wide editor panes it fills the pane as one connected panel with details on the
 * left and keyframe actions docked on the right; medium panes keep the original
 * 300px side panel with footer actions; very narrow panes use an opaque full-screen
 * panel below the app header. Only attribute edits on the selected element are
 * forwarded to the keyframe.
 */
export default function TimelineDetailsEditor({
    graph,
    refId,
    appearance,
    position,
    accountState,
    mapEnabled,
    onChange,
    onPositionChange,
    onClose,
    onStructuralChangeIgnored,
}: TimelineDetailsEditorProps) {
    const draftRef = React.useRef<TimelineGraph | undefined>(undefined);
    if (!draftRef.current) {
        // Deep-copy so the bridge store's Immer freezing can never reach the live timeline graph.
        const draft = MultiDirectedGraph.from(structuredClone(graph.export())) as TimelineGraph;
        if (appearance) applySnapshot(draft, refId, appearance);
        // The painter's position fields must start from the keyframe, not the base map.
        if (position && draft.hasNode(refId)) draft.mergeNodeAttributes(refId, position);
        draftRef.current = draft;
    }
    const draft = draftRef.current;

    const { store, nodeCount, edgeCount } = React.useMemo(() => {
        const defaults = createStore().getState();
        // The bridge must not share the painter's persistence listeners.
        const bridge = createStore(
            {
                account: accountState,
                runtime: {
                    ...defaults.runtime,
                    selected: new Set<Id>([refId]),
                    isDetailsOpen: 'show',
                    mode: 'free',
                    active: undefined,
                },
                param: {
                    ...defaults.param,
                    present: {
                        ...defaults.param.present,
                        graph: draft.export() as RootState['param']['present']['graph'],
                        mapEnabled,
                    },
                },
            },
            { withListeners: false }
        );
        return { store: bridge, nodeCount: draft.order, edgeCount: draft.size };
        // The editor is intentionally created once per opening.
    }, []);

    // DetailsPanel captures window.graph in a ref at mount, so swap it before render.
    const previousGraphRef = React.useRef<TimelineGraph | undefined>(undefined);
    if (!previousGraphRef.current) previousGraphRef.current = window.graph;
    window.graph = draft;
    React.useEffect(() => {
        window.graph = draft;
        return () => {
            if (previousGraphRef.current) window.graph = previousGraphRef.current;
        };
    }, [draft]);

    React.useEffect(() => {
        // Node positions are keyframe coordinates, not appearance: route them separately so
        // the painter's position fields move the keyframe instead of being dropped.
        const stripPosition = (attrs: Record<string, unknown>) => {
            const { x: _x, y: _y, ...rest } = attrs;
            return rest;
        };
        const initial = getSerializedAttrs(store.getState().param.present.graph, refId);
        let lastAppearance = JSON.stringify(stripPosition(initial));
        let lastPosition =
            typeof initial.x === 'number' && typeof initial.y === 'number' ? { x: initial.x, y: initial.y } : undefined;
        return store.subscribe(() => {
            const state = store.getState();
            if (state.runtime.selected.size === 0) {
                onClose();
                return;
            }
            const serialized = state.param.present.graph;
            if (serialized.nodes.length !== nodeCount || serialized.edges.length !== edgeCount) {
                onStructuralChangeIgnored();
                onClose();
                return;
            }
            const attrs = getSerializedAttrs(serialized, refId);
            const appearanceAttrs = stripPosition(attrs);
            const nextAppearance = JSON.stringify(appearanceAttrs);
            if (nextAppearance !== lastAppearance) {
                lastAppearance = nextAppearance;
                onChange({ attrs: appearanceAttrs });
            }
            if (typeof attrs.x === 'number' && typeof attrs.y === 'number') {
                if (!lastPosition) lastPosition = { x: attrs.x, y: attrs.y };
                else if (attrs.x !== lastPosition.x || attrs.y !== lastPosition.y) {
                    lastPosition = { x: attrs.x, y: attrs.y };
                    onPositionChange?.(attrs.x, attrs.y);
                }
            }
        });
    }, [store, refId, nodeCount, edgeCount, onChange, onPositionChange, onClose, onStructuralChangeIgnored]);

    return (
        <Provider store={store}>
            <DetailsPanel side="left" hideDuplicate hideRemove actionsAtRight />
            <BridgePalette />
        </Provider>
    );
}

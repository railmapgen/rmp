import { Box, Divider, Portal, useOutsideClick } from '@chakra-ui/react';
import rmgRuntime from '@railmapgen/rmg-runtime';
import React from 'react';
import { useTranslation } from 'react-i18next';
import useEvent from 'react-use-event-hook';
import { Events, Id, LineId, NodeId } from '../constants/constants';
import { MAX_MASTER_NODE_FREE } from '../constants/master';
import { useRootDispatch, useRootSelector } from '../redux';
import { saveGraph } from '../redux/param/param-slice';
import { clearSelected, refreshEdgesThunk, refreshNodesThunk, setSelected } from '../redux/runtime/runtime-slice';
import {
    EdgeSpecificAttrsClipboardData,
    exportEdgeSpecificAttrs,
    exportNodeSpecificAttrs,
    exportSelectedNodesAndEdges,
    getSelectedElementsType,
    importEdgeSpecificAttrs,
    importNodeSpecificAttrs,
    importSelectedNodesAndEdges,
    NodeSpecificAttrsClipboardData,
    parseClipboardData,
} from '../util/clipboard';
import { pointerPosToSVGCoord, roundToMultiple } from '../util/helpers';
import { sendErrorNotification } from '../util/notifications';
import { MAX_PARALLEL_LINES_FREE } from '../util/parallel';
import { reconcileSelectedEdges } from '../util/reconcile-ui';
import { flipSelectedNodes, rotateSelectedNodes } from '../util/transform';
import { normalizeEdgeAttributes } from './svgs/lines/lines';

interface ContextMenuProps {
    isOpen: boolean;
    position: { x: number; y: number };
    onClose: () => void;
}

const ContextMenu: React.FC<ContextMenuProps> = ({ isOpen, position, onClose }) => {
    const { t } = useTranslation();
    const dispatch = useRootDispatch();
    const graph = React.useRef(window.graph);
    const { activeSubscriptions } = useRootSelector(state => state.account);
    const {
        preference: { autoParallel },
    } = useRootSelector(state => state.app);
    const { svgViewBoxZoom, svgViewBoxMin } = useRootSelector(state => state.param.present);
    const {
        selected,
        count: { masters: masterNodesCount, lines: parallelLinesCount },
    } = useRootSelector(state => state.runtime);

    const isMasterDisabled = !activeSubscriptions.RMP_CLOUD && masterNodesCount + 1 > MAX_MASTER_NODE_FREE;
    const isParallelDisabled =
        !autoParallel || // Disabled if autoParallel is off
        // Or disabled only if autoParallel is on and user has no cloud subscription and exceeds free limit
        (autoParallel && !activeSubscriptions.RMP_CLOUD && parallelLinesCount + 1 > MAX_PARALLEL_LINES_FREE);
    const isGenericLineStyleLayerLimited = !activeSubscriptions.RMP_CLOUD;

    const hasSelection = selected.size > 0;
    const hasMoreThanOneNodeSelection = React.useMemo(
        () => [...selected].filter(id => graph.current.hasNode(id)).length > 1,
        [selected]
    );
    const hasMultipleEdgeSelection = React.useMemo(
        () => [...selected].filter(id => graph.current.hasEdge(id)).length >= 2,
        [selected]
    );
    const menuRef = React.useRef<HTMLDivElement>(null);

    const canCopyAttrs = selected.size === 1;

    useOutsideClick({
        ref: menuRef,
        handler: onClose,
        enabled: isOpen,
    });

    const refreshAndSave = React.useCallback(() => {
        dispatch(saveGraph(graph.current.export()));
        dispatch(refreshNodesThunk());
        dispatch(refreshEdgesThunk());
    }, [dispatch]);

    const handleCopy = useEvent(() => {
        if (selected.size > 0) {
            const s = exportSelectedNodesAndEdges(graph.current, selected);
            navigator.clipboard.writeText(s);
        }
    });

    const handleCut = useEvent(() => {
        if (selected.size > 0) {
            const s = exportSelectedNodesAndEdges(graph.current, selected);
            navigator.clipboard.writeText(s);
            dispatch(clearSelected());
            selected.forEach(s => {
                if (graph.current.hasNode(s)) graph.current.dropNode(s);
                else if (graph.current.hasEdge(s)) graph.current.dropEdge(s);
            });
            refreshAndSave();
        }
    });

    const handlePaste = useEvent(async () => {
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
            const { x, y } = pointerPosToSVGCoord(position.x, position.y, svgViewBoxZoom, svgViewBoxMin);
            const { nodes, edges } = importSelectedNodesAndEdges(
                s,
                graph.current,
                isMasterDisabled,
                isParallelDisabled,
                isGenericLineStyleLayerLimited,
                roundToMultiple(x, 5),
                roundToMultiple(y, 5)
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
    });

    const handleDelete = useEvent(() => {
        if (selected.size > 0) {
            dispatch(clearSelected());
            selected.forEach(s => {
                if (graph.current.hasNode(s)) graph.current.dropNode(s);
                else if (graph.current.hasEdge(s)) graph.current.dropEdge(s);
            });
            refreshAndSave();
        }
    });

    const handleRefresh = useEvent(() => {
        dispatch(refreshNodesThunk());
        dispatch(refreshEdgesThunk());
    });

    const handleZIndex = useEvent((zIndex: number) => {
        if (selected.size > 0) {
            const clampedZIndex = Math.min(Math.max(zIndex, -10), 10);
            selected.forEach(id => {
                if (graph.current.hasNode(id)) {
                    graph.current.setNodeAttribute(id, 'zIndex', clampedZIndex);
                }
                if (graph.current.hasEdge(id)) {
                    graph.current.setEdgeAttribute(id, 'zIndex', clampedZIndex);
                }
            });
            refreshAndSave();
        }
    });

    const handlePlaceUp = useEvent(() => {
        if (selected.size > 0) {
            const [selectedFirst] = selected;
            const currentZIndex = graph.current.hasNode(selectedFirst)
                ? graph.current.getNodeAttribute(selectedFirst, 'zIndex')
                : graph.current.hasEdge(selectedFirst)
                  ? graph.current.getEdgeAttribute(selectedFirst, 'zIndex')
                  : 0;
            handleZIndex(currentZIndex + 1);
        }
    });

    const handlePlaceDown = useEvent(() => {
        if (selected.size > 0) {
            const [selectedFirst] = selected;
            let currentZIndex = 0;
            if (graph.current.hasNode(selectedFirst)) {
                currentZIndex = graph.current.getNodeAttribute(selectedFirst, 'zIndex');
            } else if (graph.current.hasEdge(selectedFirst)) {
                currentZIndex = graph.current.getEdgeAttribute(selectedFirst, 'zIndex');
            }
            handleZIndex(currentZIndex - 1);
        }
    });

    const handleCopyAttrs = useEvent(() => {
        if (selected.size !== 1) return;
        const [id] = selected;

        if (graph.current.hasNode(id)) {
            const s = exportNodeSpecificAttrs(graph.current, id as NodeId);
            navigator.clipboard.writeText(s);
        } else if (graph.current.hasEdge(id)) {
            const s = exportEdgeSpecificAttrs(graph.current, id as LineId);
            navigator.clipboard.writeText(s);
        }
    });

    const handlePasteAttrs = useEvent(async () => {
        let s = '';
        try {
            s = await navigator.clipboard.readText();
        } catch (error) {
            console.warn('Failed to read clipboard:', error);
            sendErrorNotification(t('error'), t('clipboard.errors.readText'));
            return;
        }

        const parsed = parseClipboardData(s);
        const selectionInfo = getSelectedElementsType(graph.current, selected);
        if (!parsed || parsed.type === 'elements' || !selectionInfo.allSameType || !selectionInfo.category) {
            sendErrorNotification(t('error'), t('clipboard.errors.cannotPasteSpecificAttrs'));
            return;
        }

        if (selectionInfo.category === 'node') {
            if (selectionInfo.nodeType !== parsed.type) {
                sendErrorNotification(t('error'), t('clipboard.errors.cannotPasteSpecificAttrs'));
                return;
            }

            if (!importNodeSpecificAttrs(graph.current, selected, parsed.data as NodeSpecificAttrsClipboardData)) {
                sendErrorNotification(t('error'), t('clipboard.errors.cannotPasteSpecificAttrs'));
                return;
            }

            refreshAndSave();
            return;
        }

        if (selectionInfo.category !== 'edge' || selectionInfo.edgeStyleType !== parsed.type) {
            sendErrorNotification(t('error'), t('clipboard.errors.cannotPasteSpecificAttrs'));
            return;
        }

        if (
            !importEdgeSpecificAttrs(
                graph.current,
                selected,
                parsed.data as EdgeSpecificAttrsClipboardData,
                isGenericLineStyleLayerLimited
            )
        ) {
            sendErrorNotification(t('error'), t('clipboard.errors.cannotPasteSpecificAttrs'));
            return;
        }

        normalizeEdgeAttributes(graph.current, [...selected] as LineId[]);
        dispatch(saveGraph(graph.current.export()));
        dispatch(refreshEdgesThunk());
    });

    const handleRotate = useEvent((angle: number) => {
        if (rotateSelectedNodes(graph.current, selected, angle)) {
            refreshAndSave();
        }
    });

    const handleFlip = useEvent((direction: 'vertical' | 'horizontal' | 'diagonal45' | 'diagonal135') => {
        if (flipSelectedNodes(graph.current, selected, direction)) {
            refreshAndSave();
        }
    });

    const handleReconcile = useEvent(() => {
        if (reconcileSelectedEdges(graph.current, selected)) {
            if (rmgRuntime.isAllowAnalytics()) {
                rmgRuntime.event(Events.USE_FEATURE, { feature: 'reconcile_lines' });
            }
            refreshAndSave();
        }
    });

    if (!isOpen) return null;

    return (
        <Portal>
            <Box
                ref={menuRef}
                position="fixed"
                left={position.x}
                top={position.y}
                zIndex={1000}
                bg="white"
                border="1px solid"
                borderColor="gray.200"
                borderRadius="md"
                boxShadow="lg"
                py={1}
                display="flex"
                _dark={{
                    bg: 'gray.700',
                    borderColor: 'gray.600',
                }}
            >
                <Box minW="150px">
                    <MenuItem
                        onClick={() => {
                            handleRefresh();
                            onClose();
                        }}
                    >
                        {t('contextMenu.refresh')}
                    </MenuItem>
                    <Divider />
                    <MenuItem
                        onClick={() => {
                            handleCopy();
                            onClose();
                        }}
                        isDisabled={!hasSelection}
                    >
                        {t('copy')}
                    </MenuItem>
                    <MenuItem
                        onClick={() => {
                            handleCut();
                            onClose();
                        }}
                        isDisabled={!hasSelection}
                    >
                        {t('contextMenu.cut')}
                    </MenuItem>
                    <MenuItem
                        onClick={() => {
                            handlePaste();
                            onClose();
                        }}
                    >
                        {t('contextMenu.paste')}
                    </MenuItem>
                    <MenuItem
                        onClick={() => {
                            handleDelete();
                            onClose();
                        }}
                        isDisabled={!hasSelection}
                    >
                        {t('contextMenu.delete')}
                    </MenuItem>
                    <Divider />
                    <MenuItem
                        onClick={() => {
                            handleCopyAttrs();
                            onClose();
                        }}
                        isDisabled={!canCopyAttrs}
                    >
                        {t('copyAttrs')}
                    </MenuItem>
                    <MenuItem
                        onClick={() => {
                            handlePasteAttrs();
                            onClose();
                        }}
                    >
                        {t('pasteAttrs')}
                    </MenuItem>
                    <Divider />
                    <MenuItem
                        onClick={() => {
                            handleZIndex(10);
                            onClose();
                        }}
                        isDisabled={!hasSelection}
                    >
                        {t('contextMenu.placeTop')}
                    </MenuItem>
                    <MenuItem
                        onClick={() => {
                            handleZIndex(-10);
                            onClose();
                        }}
                        isDisabled={!hasSelection}
                    >
                        {t('contextMenu.placeBottom')}
                    </MenuItem>
                </Box>
                <Box width="0.5px" bg="gray.200" alignSelf="stretch" _dark={{ bg: 'gray.600' }} />
                <Box minW="150px">
                    <MenuItem
                        onClick={() => {
                            handleZIndex(0);
                            onClose();
                        }}
                        isDisabled={!hasSelection}
                    >
                        {t('contextMenu.placeDefault')}
                    </MenuItem>
                    <MenuItem
                        onClick={() => {
                            handlePlaceUp();
                            onClose();
                        }}
                        isDisabled={!hasSelection}
                    >
                        {t('contextMenu.placeUp')}
                    </MenuItem>
                    <MenuItem
                        onClick={() => {
                            handlePlaceDown();
                            onClose();
                        }}
                        isDisabled={!hasSelection}
                    >
                        {t('contextMenu.placeDown')}
                    </MenuItem>
                    <Divider />
                    <MenuItem
                        onClick={() => {
                            handleRotate(45);
                            onClose();
                        }}
                        isDisabled={!hasMoreThanOneNodeSelection}
                    >
                        {t('contextMenu.rotateCW')}
                    </MenuItem>
                    <MenuItem
                        onClick={() => {
                            handleRotate(-45);
                            onClose();
                        }}
                        isDisabled={!hasMoreThanOneNodeSelection}
                    >
                        {t('contextMenu.rotateCCW')}
                    </MenuItem>
                    <MenuItem
                        onClick={() => {
                            handleFlip('vertical');
                            onClose();
                        }}
                        isDisabled={!hasMoreThanOneNodeSelection}
                    >
                        {t('contextMenu.flipVertical')}
                    </MenuItem>
                    <MenuItem
                        onClick={() => {
                            handleFlip('horizontal');
                            onClose();
                        }}
                        isDisabled={!hasMoreThanOneNodeSelection}
                    >
                        {t('contextMenu.flipHorizontal')}
                    </MenuItem>
                    <MenuItem
                        onClick={() => {
                            handleFlip('diagonal45');
                            onClose();
                        }}
                        isDisabled={!hasMoreThanOneNodeSelection}
                    >
                        {t('contextMenu.flipDiagonal45')}
                    </MenuItem>
                    <MenuItem
                        onClick={() => {
                            handleFlip('diagonal135');
                            onClose();
                        }}
                        isDisabled={!hasMoreThanOneNodeSelection}
                    >
                        {t('contextMenu.flipDiagonal135')}
                    </MenuItem>
                    <Divider />
                    <MenuItem
                        onClick={() => {
                            handleReconcile();
                            onClose();
                        }}
                        isDisabled={!hasMultipleEdgeSelection}
                    >
                        {t('contextMenu.reconcile')}
                    </MenuItem>
                </Box>
            </Box>
        </Portal>
    );
};

// Custom MenuItem component since we're not using Chakra's Menu
const MenuItem: React.FC<{
    children: React.ReactNode;
    onClick: () => void;
    isDisabled?: boolean;
}> = ({ children, onClick, isDisabled = false }) => (
    <Box
        px={3}
        py={2}
        cursor={isDisabled ? 'not-allowed' : 'pointer'}
        opacity={isDisabled ? 0.5 : 1}
        _hover={!isDisabled ? { bg: 'gray.100', _dark: { bg: 'gray.600' } } : {}}
        onClick={isDisabled ? undefined : onClick}
        fontSize="sm"
    >
        {children}
    </Box>
);

export default ContextMenu;

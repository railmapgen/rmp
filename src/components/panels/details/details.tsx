import { Box, Button, Heading, HStack, VStack } from '@chakra-ui/react';
import { RmgSidePanel, RmgSidePanelBody, RmgSidePanelFooter, RmgSidePanelHeader } from '@railmapgen/rmg-components';
import { nanoid } from 'nanoid';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { Id, LineId, NodeId, StnId } from '../../../constants/constants';
import { MAX_MASTER_NODE_FREE } from '../../../constants/master';
import { MiscNodeType } from '../../../constants/nodes';
import { useRootDispatch, useRootSelector } from '../../../redux';
import { saveGraph } from '../../../redux/param/param-slice';
import {
    clearSelected,
    hideDetailsPanel,
    refreshEdgesThunk,
    refreshNodesThunk,
} from '../../../redux/runtime/runtime-slice';
import { checkAndChangeStationIntType } from '../../../util/change-types';
import { reconcileSelectedEdges } from '../../../util/reconcile-ui';
import {
    EdgeSpecificAttrsClipboardData,
    exportEdgeSpecificAttrs,
    exportNodeSpecificAttrs,
    exportSelectedNodesAndEdges,
    getSelectedElementsType,
    importEdgeSpecificAttrs,
    importNodeSpecificAttrs,
    NodeSpecificAttrsClipboardData,
    parseClipboardData,
} from '../../../util/clipboard';
import { isPortraitClient } from '../../../util/helpers';
import { sendErrorNotification } from '../../../util/notifications';
import { normalizeEdgeAttributes } from '../../svgs/lines/lines';
import InfoSection from './info-section';
import LineExtremitiesSection from './line-extremities-section';
import NodePositionSection from './node-position-section';
import { LineSpecificAttributes, NodeSpecificAttributes } from './specific-attrs';

const DetailsPanel = ({
    side = 'right',
    hideDuplicate = false,
    hideRemove = false,
    actionsAtRight = false,
}: {
    side?: 'left' | 'right';
    hideDuplicate?: boolean;
    hideRemove?: boolean;
    actionsAtRight?: boolean;
}) => {
    const { t } = useTranslation();
    const anchorRef = React.useRef<HTMLSpanElement>(null);
    const [editorLayout, setEditorLayout] = React.useState({ paneWidth: 0, headerHeight: 0 });
    React.useLayoutEffect(() => {
        if (!actionsAtRight) return;
        const measure = () => {
            const pane = anchorRef.current?.parentElement;
            const header = document.querySelector('.rmg-window__header');
            setEditorLayout({
                paneWidth: pane?.clientWidth ?? 0,
                headerHeight: header?.getBoundingClientRect().height ?? 0,
            });
        };
        measure();
        const pane = anchorRef.current?.parentElement;
        const header = document.querySelector('.rmg-window__header');
        const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : undefined;
        if (observer) {
            if (pane) observer.observe(pane);
            if (header) observer.observe(header);
        }
        window.addEventListener('resize', measure);
        return () => {
            observer?.disconnect();
            window.removeEventListener('resize', measure);
        };
    }, [actionsAtRight]);
    const fallbackPaneWidth = typeof window === 'undefined' ? 640 : Math.floor(window.innerWidth / 2);
    const paneWidth = editorLayout.paneWidth > 0 ? editorLayout.paneWidth : fallbackPaneWidth;
    const FULL_DETAILS_MIN_WIDTH = 300;
    const FULL_ACTIONS_MAX_WIDTH = 200;
    // A 2-character button (e.g. copy) stays on one line at this column width.
    const FULL_ACTIONS_MIN_WIDTH = 72;
    const layoutMode = !actionsAtRight
        ? 'original'
        : paneWidth >= FULL_DETAILS_MIN_WIDTH + FULL_ACTIONS_MIN_WIDTH
          ? 'full'
          : paneWidth >= 300
            ? 'original'
            : 'fullscreen';
    const showActionsAtRight = actionsAtRight && layoutMode === 'full';
    const actionsWidth = Math.max(
        FULL_ACTIONS_MIN_WIDTH,
        Math.min(FULL_ACTIONS_MAX_WIDTH, paneWidth - FULL_DETAILS_MIN_WIDTH)
    );
    const dispatch = useRootDispatch();
    const graph = React.useRef(window.graph);
    const hardRefresh = React.useCallback(() => {
        dispatch(saveGraph(graph.current.export()));
        dispatch(refreshNodesThunk());
        dispatch(refreshEdgesThunk());
    }, [dispatch, refreshNodesThunk, refreshEdgesThunk, saveGraph]);
    const { activeSubscriptions } = useRootSelector(state => state.account);
    const {
        selected,
        isDetailsOpen,
        count: { masters: masterNodesCount },
    } = useRootSelector(state => state.runtime);
    const {
        preference: { autoChangeStationType },
    } = useRootSelector(state => state.app);
    const [selectedFirst] = selected;

    const isMasterDisabled = !activeSubscriptions.RMP_CLOUD && masterNodesCount + 1 > MAX_MASTER_NODE_FREE;
    const isGenericLineStyleLayerLimited = !activeSubscriptions.RMP_CLOUD;

    const canCopyAttrs = selected.size === 1;
    const hasMultipleEdges = React.useMemo(
        () => [...selected].filter(id => graph.current.hasEdge(id)).length >= 2,
        [selected]
    );

    const handleClose = () => {
        if (!isPortraitClient()) {
            dispatch(clearSelected());
        } else {
            dispatch(hideDetailsPanel());
        }
    };
    const handleDuplicate = (selectedFirst: string) => {
        const allAttr = structuredClone(graph.current.getNodeAttributes(selectedFirst));
        allAttr.x += 50;
        allAttr.y += 50;
        const id = selectedFirst.startsWith('stn') ? `stn_${nanoid(10)}` : `misc_node_${nanoid(10)}`;
        graph.current.addNode(id, allAttr);
        dispatch(saveGraph(graph.current.export()));
        dispatch(refreshNodesThunk());
    };
    const handleCopy = (selected: Set<Id>) => {
        const s = exportSelectedNodesAndEdges(graph.current, selected);
        navigator.clipboard.writeText(s);
    };
    const handleRemove = (selected: Set<Id>) => {
        dispatch(clearSelected());
        selected.forEach(s => {
            if (graph.current.hasNode(s)) graph.current.dropNode(s);
            else if (graph.current.hasEdge(s)) {
                const [u, v] = graph.current.extremities(s);
                graph.current.dropEdge(s);

                // Automatically change the station type to basic if the station is connected by lines in a single color.
                if (autoChangeStationType && u.startsWith('stn'))
                    checkAndChangeStationIntType(graph.current, u as StnId);
                if (autoChangeStationType && v.startsWith('stn'))
                    checkAndChangeStationIntType(graph.current, v as StnId);
            }
        });
        hardRefresh();
    };

    const handleCopyAttrs = () => {
        if (selected.size !== 1) return;
        const id = selectedFirst;

        if (graph.current.hasNode(id)) {
            const s = exportNodeSpecificAttrs(graph.current, id as NodeId);
            navigator.clipboard.writeText(s);
        } else if (graph.current.hasEdge(id)) {
            const s = exportEdgeSpecificAttrs(graph.current, id as LineId);
            navigator.clipboard.writeText(s);
        }
    };

    const handlePasteAttrs = async () => {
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

            hardRefresh();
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
    };

    const handleReconcile = () => {
        if (reconcileSelectedEdges(graph.current, selected)) {
            hardRefresh();
        }
    };

    const footerActions = (
        <VStack spacing={2} align="stretch" width="100%">
            <HStack>
                {selected.size === 1 && graph.current.hasNode(selectedFirst) && !hideDuplicate && (
                    <Button
                        height="auto"
                        minH="32px"
                        py={1.5}
                        whiteSpace="normal"
                        lineHeight="1.25"
                        textAlign="center"
                        size="sm"
                        variant="outline"
                        onClick={() => handleDuplicate(selectedFirst)}
                        isDisabled={
                            graph.current.getNodeAttributes(selectedFirst).type === MiscNodeType.Master &&
                            isMasterDisabled
                        }
                        flex={1}
                    >
                        {t('panel.details.footer.duplicate')}
                    </Button>
                )}
                <Button
                    height="auto"
                    minH="32px"
                    py={1.5}
                    whiteSpace="normal"
                    lineHeight="1.25"
                    textAlign="center"
                    size="sm"
                    variant="outline"
                    onClick={() => handleCopy(selected)}
                    flex={1}
                >
                    {t('copy')}
                </Button>
                {!hideRemove && (
                    <Button
                        height="auto"
                        minH="32px"
                        py={1.5}
                        whiteSpace="normal"
                        lineHeight="1.25"
                        textAlign="center"
                        size="sm"
                        variant="outline"
                        onClick={() => handleRemove(selected)}
                        flex={1}
                    >
                        {t('remove')}
                    </Button>
                )}
            </HStack>

            <Button
                height="auto"
                minH="32px"
                py={1.5}
                whiteSpace="normal"
                lineHeight="1.25"
                textAlign="center"
                size="sm"
                variant="outline"
                onClick={handleCopyAttrs}
                isDisabled={!canCopyAttrs}
            >
                {t('copyAttrs')}
            </Button>
            <Button
                height="auto"
                minH="32px"
                py={1.5}
                whiteSpace="normal"
                lineHeight="1.25"
                textAlign="center"
                size="sm"
                variant="outline"
                onClick={handlePasteAttrs}
            >
                {t('pasteAttrs')}
            </Button>
            {hasMultipleEdges && (
                <Button
                    height="auto"
                    minH="32px"
                    py={1.5}
                    whiteSpace="normal"
                    lineHeight="1.25"
                    textAlign="center"
                    size="sm"
                    variant="outline"
                    onClick={handleReconcile}
                >
                    {t('panel.details.info.reconcile')}
                </Button>
            )}
        </VStack>
    );

    const fillEditorSx = {
        position: 'absolute' as const,
        inset: 0,
        width: '100%',
        maxW: 'none',
        height: '100%',
        maxH: '100%',
        zIndex: 20,
        bg: 'white',
        _dark: { bg: 'gray.800' },
        boxShadow: 'none',
        '&.show-side-panel': {
            maxW: '100%',
            w: '100%',
            visibility: 'initial' as const,
        },
        '& .rmg-side-panel__inner': {
            flexDirection: 'column',
            w: '100%',
            h: '100%',
        },
        '& .rmg-side-panel__footer': {
            display: 'flex',
            justifyContent: 'flex-end',
            flexShrink: 0,
            p: 2,
            bg: 'inherit',
        },
    };
    const panelSx =
        layoutMode === 'full'
            ? {
                  ...fillEditorSx,
                  '& .rmg-side-panel__body': {
                      display: 'flex',
                      flex: 1,
                      minH: 0,
                      flexDirection: 'row',
                      p: 0,
                      overflowY: 'hidden',
                      overflowX: 'hidden',
                  },
              }
            : layoutMode === 'original' && actionsAtRight
              ? {
                    ...fillEditorSx,
                    '& .rmg-side-panel__body': {
                        display: 'flex',
                        flex: 1,
                        minH: 0,
                        flexDirection: 'column',
                        p: 1,
                        overflowY: 'auto',
                        overflowX: 'hidden',
                    },
                }
              : layoutMode === 'fullscreen'
                ? {
                      position: 'fixed' as const,
                      top: `${editorLayout.headerHeight}px`,
                      left: 0,
                      right: 0,
                      bottom: 0,
                      width: '100vw',
                      maxW: 'none',
                      height: editorLayout.headerHeight ? `calc(100dvh - ${editorLayout.headerHeight}px)` : '100dvh',
                      maxH: 'none',
                      zIndex: 100,
                      bg: 'white',
                      _dark: { bg: 'gray.800' },
                      boxShadow: 'none',
                      '&.show-side-panel': {
                          maxW: '100vw',
                          w: '100vw',
                          visibility: 'initial' as const,
                      },
                      '& .rmg-side-panel__inner': {
                          flexDirection: 'column',
                          w: '100vw',
                          h: '100%',
                      },
                      '& .rmg-side-panel__body': {
                          display: 'flex',
                          flex: 1,
                          minH: 0,
                          flexDirection: 'column',
                          p: 1,
                          overflowY: 'auto',
                          overflowX: 'hidden',
                      },
                      '& .rmg-side-panel__footer': {
                          display: 'flex',
                          justifyContent: 'flex-end',
                          flexShrink: 0,
                          p: 2,
                          bg: 'inherit',
                      },
                  }
                : side === 'left'
                  ? { right: 'unset', left: 0, zIndex: 20, bg: 'white', _dark: { bg: 'gray.800' } }
                  : undefined;
    const detailsContent = (
        <Box
            flex={showActionsAtRight ? '1' : undefined}
            minW={showActionsAtRight ? '300px' : undefined}
            minH={showActionsAtRight ? '0' : undefined}
            overflowY={showActionsAtRight ? 'auto' : undefined}
            p={showActionsAtRight ? 1 : undefined}
        >
            <InfoSection />

            {selected.size === 1 && graph.current.hasNode(selectedFirst) && <NodePositionSection />}
            {selected.size === 1 && graph.current.hasEdge(selectedFirst) && <LineExtremitiesSection />}

            {selected.size === 1 && (
                <Box p={1}>
                    <Heading as="h5" size="sm">
                        {t('panel.details.specificAttrsTitle')}
                    </Heading>

                    {window.graph.hasNode(selectedFirst) && <NodeSpecificAttributes />}
                    {window.graph.hasEdge(selectedFirst) && <LineSpecificAttributes />}
                </Box>
            )}
        </Box>
    );

    return (
        <>
            {actionsAtRight && <span ref={anchorRef} style={{ display: 'none' }} />}
            <RmgSidePanel
                isOpen={isDetailsOpen === 'show'}
                width={300}
                header="Dummy header"
                alwaysOverlay
                sx={panelSx}
            >
                <RmgSidePanelHeader onClose={handleClose}>{t('panel.details.header')}</RmgSidePanelHeader>
                <RmgSidePanelBody>
                    {detailsContent}
                    {showActionsAtRight && (
                        <Box
                            width={`${actionsWidth}px`}
                            flexShrink={0}
                            alignSelf="stretch"
                            overflowY="auto"
                            p={2}
                            borderLeftWidth="1px"
                            borderColor="chakra-border-color"
                            bg="inherit"
                        >
                            {footerActions}
                        </Box>
                    )}
                </RmgSidePanelBody>
                {!showActionsAtRight && <RmgSidePanelFooter>{footerActions}</RmgSidePanelFooter>}
            </RmgSidePanel>
        </>
    );
};

export default DetailsPanel;

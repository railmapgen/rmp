import {
    Button,
    Popover,
    PopoverBody,
    PopoverContent,
    PopoverTrigger,
    Portal,
    useDisclosure,
    useToast,
    VStack,
} from '@chakra-ui/react';
import React from 'react';
import { useTranslation } from 'react-i18next';
import {
    MdAdd,
    MdAnimation,
    MdCenterFocusStrong,
    MdEdit,
    MdExitToApp,
    MdKey,
    MdPause,
    MdAudiotrack,
    MdDelete,
    MdDriveFileMove,
    MdCallMerge,
    MdLabel,
    MdSwapHoriz,
    MdZoomOutMap,
} from 'react-icons/md';
import { MultiDirectedGraph } from 'graphology';
import { nanoid } from 'nanoid';
import { Id, LineId, NodeId } from '../../constants/constants';
import { canJoinParallelGroup, isElementEntry } from '../../constants/timeline';
import { useTimelineProjectContext } from '../../timeline/timeline-project-context';
import { TimelineProjectGraph } from '../../timeline/timeline-project';
import {
    commitRevision,
    replaceTimeline,
    setCursor,
    setSelected,
    setSelectedTimelineId,
    useTimelineDispatch,
    useTimelineSelector,
} from '../../timeline/timeline-store';
import {
    insertKeyframeEntry,
    insertTimelineCamera,
    insertTimelineExitEntry,
    insertTimelinePause,
    insertTimelineLabel,
    moveTimelineEntries,
    removeTimelineEntry,
} from '../../util/timeline';
import { reverseGraphEdge } from '../../util/reverse-edge';

interface TimelineActionsProps {
    compact?: boolean;
}

export default function TimelineActions({ compact = false }: TimelineActionsProps) {
    const { t } = useTranslation();
    const toast = useToast();
    const dispatch = useTimelineDispatch();
    const timeline = useTimelineSelector(state => state.project.active!.revision.timeline);
    const active = useTimelineSelector(state => state.project.active);
    const editingLocked = useTimelineSelector(
        state => state.runtime.annotationEditing || state.runtime.fixedResourceEditing
    );
    const selected = useTimelineSelector(state => state.runtime.selected);
    const selectedTimelineId = useTimelineSelector(state => state.runtime.selectedTimelineId);
    const timelineCursor = useTimelineSelector(state => state.runtime.cursor);
    const { graph, saveAudio } = useTimelineProjectContext();
    const audioInputRef = React.useRef<HTMLInputElement>(null);
    const insertMenu = useDisclosure();
    const editMenu = useDisclosure();
    const editingRef = React.useRef(editingLocked);
    const editingGeneration = React.useRef(0);
    if (editingRef.current !== editingLocked) editingGeneration.current++;
    editingRef.current = editingLocked;
    React.useEffect(() => {
        if (!editingLocked) return;
        insertMenu.onClose();
        editMenu.onClose();
    }, [editingLocked, insertMenu.onClose, editMenu.onClose]);

    const selectedElementId = React.useMemo(() => {
        if (selected.size !== 1) return undefined;
        const [id] = selected;
        return (graph.hasNode(id) || graph.hasEdge(id) ? id : undefined) as Id | undefined;
    }, [graph, selected]);
    const selectedNodeId =
        selectedElementId && graph.hasNode(selectedElementId) ? (selectedElementId as NodeId) : undefined;
    const canInsertExit = React.useMemo(
        () =>
            selectedElementId !== undefined &&
            timeline.track.some(
                entry => isElementEntry(entry) && entry.refId === selectedElementId && entry.phase === 'enter'
            ) &&
            !timeline.track.some(
                entry => isElementEntry(entry) && entry.refId === selectedElementId && entry.phase === 'exit'
            ),
        [selectedElementId, timeline.track]
    );
    const selectedNodeEntries = React.useMemo(
        () =>
            selectedNodeId
                ? timeline.track.filter(entry => isElementEntry(entry) && entry.refId === selectedNodeId)
                : [],
        [selectedNodeId, timeline.track]
    );
    const canAdjustAnimation = selectedNodeEntries.length > 0;
    const areSelectedNodeAnimationsShown = selectedNodeEntries.every(
        entry => isElementEntry(entry) && entry.showAnimation
    );

    const handleInsertKeyframe = () => {
        if (editingRef.current || !selectedElementId) return;

        const { document, cursor } = insertKeyframeEntry(timeline, graph, selectedElementId, timelineCursor);
        dispatch(replaceTimeline(document));
        dispatch(setCursor(cursor));
    };
    const handleInsertExit = () => {
        if (editingRef.current || !selectedElementId) return;

        const { document, cursor } = insertTimelineExitEntry(timeline, selectedElementId, timelineCursor);
        if (document === timeline) return;
        dispatch(replaceTimeline(document));
        dispatch(setCursor(cursor));
    };
    const handleInsertPause = (position: 'before' | 'after') => {
        if (editingRef.current) return;
        const { document, cursor } = insertTimelinePause(timeline, position, timelineCursor);
        dispatch(replaceTimeline(document));
        dispatch(setCursor(cursor));
    };
    const handleInsertCamera = (mode: 'focus' | 'overview') => {
        if (editingRef.current) return;
        const { document, cursor } = insertTimelineCamera(timeline, mode, timelineCursor);
        dispatch(replaceTimeline(document));
        dispatch(setCursor(cursor));
    };

    // A selected track item, audio or label clip; audio/label ids never appear in the visual track.
    const selectedTimelineItem = React.useMemo(() => {
        if (!selectedTimelineId) return undefined;
        const entry = timeline.track.find(item => item.id === selectedTimelineId);
        if (entry) return { kind: 'track' as const, entry };
        if (timeline.audioTrack?.some(item => item.id === selectedTimelineId)) return { kind: 'audio' as const };
        if (timeline.labelTrack?.some(item => item.id === selectedTimelineId)) return { kind: 'label' as const };
        return undefined;
    }, [selectedTimelineId, timeline.track, timeline.audioTrack, timeline.labelTrack]);
    const canDeleteSelected = !!selectedTimelineItem;
    const canReverseSelectedEdge = !!selectedElementId && graph.hasEdge(selectedElementId);
    const selectedTrackIndex =
        selectedTimelineItem?.kind === 'track'
            ? timeline.track.findIndex(entry => entry.id === selectedTimelineId)
            : -1;
    // Adjacent slots are no-ops: the cursor directly before or after the block.
    const canMoveSelectedToCursor =
        selectedTrackIndex >= 0 && timelineCursor !== selectedTrackIndex && timelineCursor !== selectedTrackIndex + 1;

    const handleMoveSelectedToCursor = () => {
        if (editingRef.current || !selectedTimelineId || selectedTrackIndex < 0) return;
        const insertAt = timelineCursor > selectedTrackIndex ? timelineCursor - 1 : timelineCursor;
        const document = moveTimelineEntries(timeline, [selectedTimelineId], insertAt);
        if (document === timeline) {
            toast({
                title: t('header.timelinePage.moveConflict'),
                status: 'warning',
                duration: 3000,
                isClosable: true,
            });
            return;
        }
        dispatch(replaceTimeline(document));
        dispatch(setCursor(insertAt));
    };

    const canToggleParallel =
        selectedTimelineItem?.kind === 'track' &&
        canJoinParallelGroup(selectedTimelineItem.entry, timeline.track[selectedTrackIndex - 1]);
    const withPreviousActive =
        selectedTimelineItem?.kind === 'track' &&
        isElementEntry(selectedTimelineItem.entry) &&
        selectedTimelineItem.entry.withPrevious === true;
    const handleToggleParallel = () => {
        if (editingRef.current || !selectedTimelineId || selectedTrackIndex < 0) return;
        dispatch(
            replaceTimeline({
                ...timeline,
                track: timeline.track.map(entry =>
                    entry.id === selectedTimelineId && isElementEntry(entry)
                        ? { ...entry, withPrevious: entry.withPrevious !== true }
                        : entry
                ),
            })
        );
    };
    const handleDeleteSelected = () => {
        if (editingRef.current || !selectedTimelineId) return;
        if (selectedTimelineItem?.kind === 'audio') {
            dispatch(
                replaceTimeline({
                    ...timeline,
                    audioTrack: timeline.audioTrack?.filter(item => item.id !== selectedTimelineId),
                })
            );
        } else if (selectedTimelineItem?.kind === 'label') {
            dispatch(
                replaceTimeline({
                    ...timeline,
                    labelTrack: timeline.labelTrack?.filter(item => item.id !== selectedTimelineId),
                })
            );
        } else {
            const nextDocument = removeTimelineEntry(timeline, selectedTimelineId);
            if (nextDocument === timeline) return;
            const remainingIds = new Set(nextDocument.track.map(entry => entry.id));
            const nextCursor = timeline.track
                .slice(0, timelineCursor)
                .filter(entry => remainingIds.has(entry.id)).length;
            dispatch(replaceTimeline(nextDocument));
            dispatch(setCursor(nextCursor));
        }
        dispatch(setSelectedTimelineId(undefined));
        dispatch(setSelected(new Set()));
    };

    const handleReverseSelectedEdge = () => {
        if (editingRef.current || !selectedElementId || !active || !graph.hasEdge(selectedElementId)) return;
        const draft = MultiDirectedGraph.from(structuredClone(active.revision.graph));
        if (!reverseGraphEdge(draft, selectedElementId as LineId)) return;
        dispatch(commitRevision({ ...active.revision, graph: draft.export() as TimelineProjectGraph }));
        dispatch(setSelected(new Set([selectedElementId])));
    };

    // The viewport mode at the insertion cursor is decided by the last camera entry
    // before it (default follow). Only the opposite mode's button is usable, so
    // focus/overview entries strictly alternate.
    const cameraModeAtCursor = React.useMemo((): 'focus' | 'overview' => {
        for (let index = timelineCursor - 1; index >= 0; index--) {
            const entry = timeline.track[index];
            if (entry.kind === 'camera') return entry.mode;
        }
        return 'focus';
    }, [timeline.track, timelineCursor]);
    const canInsertFocus = cameraModeAtCursor === 'overview';
    const canInsertOverview = cameraModeAtCursor === 'focus';
    const handleToggleSelectedNodeAnimation = () => {
        if (editingRef.current || !canAdjustAnimation) return;
        const showAnimation = !areSelectedNodeAnimationsShown;
        const document = {
            ...timeline,
            track: timeline.track.map(entry =>
                isElementEntry(entry) && entry.refId === selectedNodeId ? { ...entry, showAnimation } : entry
            ),
        };
        dispatch(replaceTimeline(document));
    };
    const handleAudio = async (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (editingRef.current || !file) return;
        const generation = editingGeneration.current;
        const id = `audio_${nanoid(12)}`;
        await saveAudio(id, file, file.name);
        if (editingRef.current || generation !== editingGeneration.current) return;
        dispatch(
            replaceTimeline({
                ...timeline,
                audioTrack: [
                    ...(timeline.audioTrack ?? []),
                    {
                        id: `timeline_${nanoid(10)}`,
                        kind: 'audio',
                        blobId: id,
                        name: file.name,
                        startSlot: 0,
                        endSlot: Math.max(1, timeline.track.length),
                    },
                ],
            })
        );
    };

    return (
        <>
            <Popover
                isOpen={insertMenu.isOpen}
                onOpen={() => !editingRef.current && insertMenu.onOpen()}
                onClose={insertMenu.onClose}
                placement="bottom-start"
            >
                <PopoverTrigger>
                    <Button
                        isDisabled={editingLocked}
                        size="sm"
                        variant="ghost"
                        leftIcon={<MdAdd />}
                        aria-label={t('header.timelinePage.insert')}
                        title={t('header.timelinePage.insert')}
                    >
                        {compact ? null : t('header.timelinePage.insert')}
                    </Button>
                </PopoverTrigger>
                <Portal>
                    <PopoverContent width="auto">
                        <PopoverBody p={1}>
                            <VStack align="stretch" spacing={0} minW="240px">
                                <Button
                                    size="sm"
                                    justifyContent="flex-start"
                                    variant="ghost"
                                    fontWeight="normal"
                                    leftIcon={<MdLabel />}
                                    onClick={() => {
                                        if (editingRef.current) return;
                                        insertMenu.onClose();
                                        dispatch(
                                            replaceTimeline(insertTimelineLabel(timeline, 'Label', timelineCursor))
                                        );
                                    }}
                                >
                                    {t('header.timelinePage.insertLabel')}
                                </Button>
                                <Button
                                    size="sm"
                                    justifyContent="flex-start"
                                    variant="ghost"
                                    fontWeight="normal"
                                    leftIcon={<MdAudiotrack />}
                                    onClick={() => {
                                        insertMenu.onClose();
                                        audioInputRef.current?.click();
                                    }}
                                >
                                    {t('header.timelinePage.insertAudio')}
                                </Button>
                                <Button
                                    size="sm"
                                    justifyContent="flex-start"
                                    variant="ghost"
                                    fontWeight="normal"
                                    leftIcon={<MdKey />}
                                    isDisabled={!selectedElementId}
                                    onClick={() => {
                                        insertMenu.onClose();
                                        handleInsertKeyframe();
                                    }}
                                >
                                    {t('header.timelinePage.insertKeyframe')}
                                </Button>
                                <Button
                                    size="sm"
                                    justifyContent="flex-start"
                                    variant="ghost"
                                    fontWeight="normal"
                                    leftIcon={<MdExitToApp />}
                                    isDisabled={!canInsertExit}
                                    onClick={() => {
                                        insertMenu.onClose();
                                        handleInsertExit();
                                    }}
                                >
                                    {t('header.timelinePage.insertExitAnimation')}
                                </Button>
                                <Button
                                    size="sm"
                                    justifyContent="flex-start"
                                    variant="ghost"
                                    fontWeight="normal"
                                    leftIcon={<MdCenterFocusStrong />}
                                    isDisabled={!canInsertFocus}
                                    onClick={() => {
                                        insertMenu.onClose();
                                        handleInsertCamera('focus');
                                    }}
                                >
                                    {t('header.timelinePage.insertFocus')}
                                </Button>
                                <Button
                                    size="sm"
                                    justifyContent="flex-start"
                                    variant="ghost"
                                    fontWeight="normal"
                                    leftIcon={<MdZoomOutMap />}
                                    isDisabled={!canInsertOverview}
                                    onClick={() => {
                                        insertMenu.onClose();
                                        handleInsertCamera('overview');
                                    }}
                                >
                                    {t('header.timelinePage.insertOverview')}
                                </Button>
                                <Button
                                    size="sm"
                                    justifyContent="flex-start"
                                    variant="ghost"
                                    fontWeight="normal"
                                    leftIcon={<MdPause />}
                                    onClick={() => {
                                        insertMenu.onClose();
                                        handleInsertPause('before');
                                    }}
                                >
                                    {t('header.timelinePage.insertFramePauseBefore')}
                                </Button>
                                <Button
                                    size="sm"
                                    justifyContent="flex-start"
                                    variant="ghost"
                                    fontWeight="normal"
                                    leftIcon={<MdPause />}
                                    onClick={() => {
                                        insertMenu.onClose();
                                        handleInsertPause('after');
                                    }}
                                >
                                    {t('header.timelinePage.insertFramePauseAfter')}
                                </Button>
                                <Button
                                    size="sm"
                                    justifyContent="flex-start"
                                    variant="ghost"
                                    fontWeight="normal"
                                    leftIcon={<MdDriveFileMove />}
                                    isDisabled={!canMoveSelectedToCursor}
                                    onClick={() => {
                                        insertMenu.onClose();
                                        handleMoveSelectedToCursor();
                                    }}
                                >
                                    {t('header.timelinePage.moveSelectedToCursor')}
                                </Button>
                            </VStack>
                        </PopoverBody>
                    </PopoverContent>
                </Portal>
            </Popover>
            <input
                ref={audioInputRef}
                type="file"
                accept="audio/*"
                hidden
                disabled={editingLocked}
                onChange={handleAudio}
            />
            <Popover
                isOpen={editMenu.isOpen}
                onOpen={() => !editingRef.current && editMenu.onOpen()}
                onClose={editMenu.onClose}
                placement="bottom-start"
            >
                <PopoverTrigger>
                    <Button
                        isDisabled={editingLocked}
                        size="sm"
                        variant="ghost"
                        leftIcon={<MdEdit />}
                        aria-label={t('header.edit')}
                        title={t('header.edit')}
                    >
                        {compact ? null : t('header.edit')}
                    </Button>
                </PopoverTrigger>
                <Portal>
                    <PopoverContent width="auto">
                        <PopoverBody p={1}>
                            <VStack align="stretch" spacing={0} minW="240px">
                                <Button
                                    size="sm"
                                    justifyContent="flex-start"
                                    variant="ghost"
                                    fontWeight="normal"
                                    leftIcon={<MdAnimation />}
                                    isDisabled={!canAdjustAnimation}
                                    onClick={() => {
                                        editMenu.onClose();
                                        handleToggleSelectedNodeAnimation();
                                    }}
                                >
                                    {t('header.timelinePage.showAnimation')}
                                </Button>
                                <Button
                                    size="sm"
                                    justifyContent="flex-start"
                                    variant="ghost"
                                    fontWeight="normal"
                                    leftIcon={<MdCallMerge />}
                                    isDisabled={!canToggleParallel}
                                    onClick={() => {
                                        editMenu.onClose();
                                        handleToggleParallel();
                                    }}
                                >
                                    {t(
                                        withPreviousActive
                                            ? 'header.timelinePage.disableWithNext'
                                            : 'header.timelinePage.enableWithNext'
                                    )}
                                </Button>
                                <Button
                                    size="sm"
                                    justifyContent="flex-start"
                                    variant="ghost"
                                    fontWeight="normal"
                                    leftIcon={<MdSwapHoriz />}
                                    isDisabled={!canReverseSelectedEdge}
                                    onClick={() => {
                                        editMenu.onClose();
                                        handleReverseSelectedEdge();
                                    }}
                                >
                                    {t('header.timelinePage.reverseLine')}
                                </Button>
                                <Button
                                    size="sm"
                                    justifyContent="flex-start"
                                    variant="ghost"
                                    fontWeight="normal"
                                    leftIcon={<MdDelete />}
                                    isDisabled={!canDeleteSelected}
                                    onClick={() => {
                                        editMenu.onClose();
                                        handleDeleteSelected();
                                    }}
                                >
                                    {t('header.timelinePage.deleteSelected')}
                                </Button>
                            </VStack>
                        </PopoverBody>
                    </PopoverContent>
                </Portal>
            </Popover>
        </>
    );
}

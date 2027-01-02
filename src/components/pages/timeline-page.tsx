import {
    Badge,
    Box,
    Button,
    Divider,
    Flex,
    Icon,
    Modal,
    ModalBody,
    ModalCloseButton,
    ModalContent,
    ModalFooter,
    ModalHeader,
    ModalOverlay,
    Text,
    Tooltip,
    useColorModeValue,
    useDisclosure,
    useToast,
} from '@chakra-ui/react';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { MdCheck, MdPushPin } from 'react-icons/md';
import { Id, LineId } from '../../constants/constants';
import {
    getTimelineSettings,
    isElementEntry,
    isKeyframeEntry,
    TimelineEntry,
    TimelineKeyframeEntry,
} from '../../constants/timeline';
import {
    getTimelineOverlayModules,
    TimelineOverlayModule,
    TimelineOverlayRegion,
} from '../../constants/timeline-overlays';
import { useTimelineProjectContext } from '../../timeline/timeline-project-context';
import {
    replaceTimeline,
    setCursor,
    setSelected,
    setSelectedTimelineId,
    setViewport,
    setAnnotationEditing,
    setFixedResourceEditing,
    useTimelineDispatch,
    useTimelineSelector,
} from '../../timeline/timeline-store';
import { useWindowSize } from '../../util/hooks';
import {
    getTimelineCoverage,
    moveTimelineOverlayModule,
    setTimelineFixedResources,
    updateElementEntryAppearance,
    updateElementEntryPosition,
    updateKeyframeAppearance,
    updateKeyframePosition,
} from '../../util/timeline';
import TimelinePreview from '../timeline/timeline-preview';
import TimelineTrackPanel from '../timeline/timeline-track-panel';
import { KEYFRAME_ROW_HEIGHT } from '../timeline/timeline-track';
import TimelineSvgWrapper, { TimelineSvgHandle } from '../timeline/timeline-svg-wrapper';
import { TimelinePlaybackTiming } from '../../util/timeline-playback';
import { useTimelineAudioPlayback } from '../timeline/use-timeline-audio-playback';
import { useSvgRenderContext } from '../svg-render-context';
import { useTimelinePlaybackClock } from '../timeline/use-timeline-playback-clock';
import { createVideoTimelinePlayback } from '../../util/video-export/video-export-timeline';
import { createTimelinePreviewOptions } from '../timeline/timeline-preview-options';
import TimelineOverlayPanel from '../timeline/timeline-overlay-panel';
import TimelineFixedResourcesPreview from '../timeline/timeline-fixed-resources-preview';
import TimelineDetailsEditor from '../timeline/timeline-details-editor';

const TRACK_PANEL_BASE_HEIGHT = 324;
const TRACK_PANEL_MIN_HEIGHT_RATIO = 0.3;
const TRACK_PANEL_AUTO_MAX_HEIGHT_RATIO = 0.48;
const MemoTimelineSvgWrapper = React.memo(TimelineSvgWrapper);

export default function TimelinePage() {
    const { t } = useTranslation();
    const toast = useToast();
    const dispatch = useTimelineDispatch();
    const accountState = useTimelineSelector(state => state.account);
    const active = useTimelineSelector(state => state.project.active)!;
    const isSubscriber = useTimelineSelector(state => state.account.activeSubscriptions.RMP_CLOUD);
    const hasExportSubscription = useTimelineSelector(state => state.account.activeSubscriptions.RMP_EXPORT);
    const timeline = active.revision.timeline;
    const timelineCursor = useTimelineSelector(state => state.runtime.cursor);
    const selected = useTimelineSelector(state => state.runtime.selected);
    const annotationEditing = useTimelineSelector(state => state.runtime.annotationEditing);
    const fixedResourceEditing = useTimelineSelector(state => state.runtime.fixedResourceEditing);
    const editingLocked = annotationEditing || fixedResourceEditing;
    const { graph, fonts, getAudio } = useTimelineProjectContext();
    const { getImage } = useSvgRenderContext();
    const { svgViewBoxMin, svgViewBoxZoom, mapEnabled, mapStyle } = active.revision;
    const { height: windowHeight } = useWindowSize();
    const borderColor = useColorModeValue('gray.200', 'whiteAlpha.300');
    const pickerBackground = useColorModeValue('white', 'gray.800');
    const pickerBorder = useColorModeValue('purple.100', 'whiteAlpha.200');
    const pickerMuted = useColorModeValue('gray.600', 'gray.400');
    const pageRef = React.useRef<HTMLDivElement>(null);
    const trackPanelId = React.useId();
    const [pageHeight, setPageHeight] = React.useState<number>();
    const [resizedTrackHeight, setResizedTrackHeight] = React.useState<number>();
    const resizeRef = React.useRef<{ pointerId: number; startY: number; startHeight: number } | null>(null);
    const svgHandleRef = React.useRef<TimelineSvgHandle>(null);
    const selectedId = selected.size === 1 ? [...selected][0] : undefined;
    const [selectedEntryId, setSelectedEntryId] = React.useState<string | undefined>(undefined);
    const [editingAppearance, setEditingAppearance] = React.useState<
        { entryId: string; refId: Id; time: number } | undefined
    >();
    const [showMissingHighlight, setShowMissingHighlight] = React.useState(false);
    const [timing, setTiming] = React.useState<TimelinePlaybackTiming>();
    const [playbackTime, setPlaybackTime] = React.useState(0);
    const [isPlaying, setIsPlaying] = React.useState(false);
    const [selectedOverlayModuleId, setSelectedOverlayModuleId] = React.useState<string>();
    const [addOverlayRegion, setAddOverlayRegion] = React.useState<TimelineOverlayRegion>();
    const [previewOverlayModules, setPreviewOverlayModules] = React.useState<TimelineOverlayModule[]>();
    const [fixedResourceSelection, setFixedResourceSelection] = React.useState<Set<Id>>(new Set());
    const fixedResourceNotice = useDisclosure();
    const overlayModules = React.useMemo(() => getTimelineOverlayModules(timeline), [timeline]);
    const playbackTimeRef = React.useRef(0);
    playbackTimeRef.current = playbackTime;
    const pendingCursorRef = React.useRef(timelineCursor);
    pendingCursorRef.current = timelineCursor;
    const settings = getTimelineSettings(timeline);
    const previewOptions = React.useMemo(
        () => createTimelinePreviewOptions(settings),
        [settings.cameraZoom, settings.speedMultiplier, settings.autoChangeStationType]
    );
    // The scheduler is synchronous, so the track/labels can use the real time
    // axis immediately after an import instead of waiting for preview preparation.
    const provisionalTiming = React.useMemo(() => {
        if (timing) return undefined;
        const playback = createVideoTimelinePlayback(
            graph,
            timeline,
            new Map(
                graph.edges().map(id => {
                    const [source, target] = graph.extremities(id);
                    const from = graph.getNodeAttributes(source);
                    const to = graph.getNodeAttributes(target);
                    return [id, Math.hypot(to.x - from.x, to.y - from.y)] as const;
                })
            ) as Map<LineId, number>,
            new Map(),
            {
                fps: previewOptions.fps,
                drawingSpeed: 100 * settings.speedMultiplier,
                nodeSeconds: 0.4 / settings.speedMultiplier,
            }
        );
        return { duration: playback.duration, cursorTimes: playback.cursorTimes };
    }, [timing, graph, timeline, previewOptions, settings.speedMultiplier]);
    const displayTiming = timing ?? provisionalTiming;
    const handleTimingChange = React.useCallback((next: TimelinePlaybackTiming | undefined) => {
        setTiming(next);
        setIsPlaying(false);
        if (next) setPlaybackTime(Math.min(next.duration, next.cursorTimes[pendingCursorRef.current] ?? 0));
    }, []);
    useTimelineAudioPlayback(timeline, timing, playbackTime, isPlaying, getAudio);
    useTimelinePlaybackClock({
        playing: isPlaying && !!timing,
        duration: timing?.duration ?? 0,
        startTime: playbackTimeRef.current,
        onTick: setPlaybackTime,
        onComplete: () => setIsPlaying(false),
    });
    const handleSeek = React.useCallback(
        (time: number) => {
            if (editingAppearance) return;
            setIsPlaying(false);
            if (!timing) return;
            const next = Math.max(0, Math.min(timing.duration, time));
            setPlaybackTime(next);
        },
        [editingAppearance, timing]
    );
    const handleTogglePlayback = React.useCallback(() => {
        if (editingAppearance) return;
        if (!timing?.duration) return;
        if (!isPlaying && playbackTimeRef.current >= timing.duration) {
            setPlaybackTime(0);
        }
        setIsPlaying(value => !value);
    }, [editingAppearance, timing, isPlaying]);
    const savedViewport = useTimelineSelector(state => state.runtime.viewport);
    const viewport = React.useMemo(
        () =>
            savedViewport ?? {
                x: svgViewBoxMin.x,
                y: svgViewBoxMin.y,
                zoom: svgViewBoxZoom,
            },
        [savedViewport, svgViewBoxMin.x, svgViewBoxMin.y, svgViewBoxZoom]
    );
    const handleViewportChange = React.useCallback(
        (nextViewport: typeof viewport) => dispatch(setViewport(nextViewport)),
        [dispatch]
    );
    const coverage = React.useMemo(() => getTimelineCoverage(graph, timeline), [graph, timeline]);
    const highlightedIds = React.useMemo(
        () => (showMissingHighlight && !coverage.isComplete ? new Set<Id>(coverage.missingIds) : undefined),
        [coverage.isComplete, coverage.missingIds, showMissingHighlight]
    );

    React.useEffect(() => {
        const page = pageRef.current;
        if (!page) return;

        const observer = new ResizeObserver(([entry]) => setPageHeight(entry.contentRect.height));
        observer.observe(page);
        return () => observer.disconnect();
    }, []);

    // Leave room for the time ruler and media lanes until the user chooses a height.
    const keyframeLaneCount = React.useMemo(
        () => new Set(timeline.track.filter(isKeyframeEntry).map(entry => entry.refId)).size,
        [timeline.track]
    );
    const viewportHeight = windowHeight ?? window.innerHeight;
    const minTrackHeight = viewportHeight * TRACK_PANEL_MIN_HEIGHT_RATIO;
    // Keep part of the canvas visible even when the track is fully expanded.
    const maxTrackHeight = Math.max(minTrackHeight, (pageHeight ?? viewportHeight) * 0.8);
    const clampTrackHeight = (height: number) => Math.max(minTrackHeight, Math.min(height, maxTrackHeight));
    const trackPanelHeight = clampTrackHeight(
        resizedTrackHeight ??
            Math.min(
                TRACK_PANEL_BASE_HEIGHT +
                    keyframeLaneCount * KEYFRAME_ROW_HEIGHT +
                    (timeline.audioTrack?.length ?? 0) * 28 +
                    ((timeline.labelTrack?.length ?? 0) > 0 ? 28 + timeline.labelTrack!.length * 28 : 0),
                viewportHeight * TRACK_PANEL_AUTO_MAX_HEIGHT_RATIO
            )
    );

    const handleResizeStart = (e: React.PointerEvent<HTMLDivElement>) => {
        if (e.button !== 0 || resizeRef.current) return;
        e.preventDefault();
        e.currentTarget.focus();
        e.currentTarget.setPointerCapture(e.pointerId);
        resizeRef.current = { pointerId: e.pointerId, startY: e.clientY, startHeight: trackPanelHeight };
    };
    const handleResizeMove = (e: React.PointerEvent<HTMLDivElement>) => {
        const resize = resizeRef.current;
        if (!resize || resize.pointerId !== e.pointerId) return;
        setResizedTrackHeight(clampTrackHeight(resize.startHeight + resize.startY - e.clientY));
    };
    const handleResizeEnd = (e: React.PointerEvent<HTMLDivElement>) => {
        if (resizeRef.current?.pointerId !== e.pointerId) return;
        resizeRef.current = null;
        if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    };
    const handleResizeKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
        let nextHeight: number;
        switch (e.key) {
            case 'ArrowUp':
                nextHeight = trackPanelHeight + 20;
                break;
            case 'ArrowDown':
                nextHeight = trackPanelHeight - 20;
                break;
            case 'Home':
                nextHeight = minTrackHeight;
                break;
            case 'End':
                nextHeight = maxTrackHeight;
                break;
            default:
                return;
        }
        e.preventDefault();
        setResizedTrackHeight(clampTrackHeight(nextHeight));
    };

    // Selection is independent of the insertion cursor: the entry is looked up by id.
    const editableKeyframe = React.useMemo((): TimelineKeyframeEntry | undefined => {
        if (!selectedEntryId) return undefined;
        const entry = timeline.track.find(item => item.id === selectedEntryId);
        if (!entry) return undefined;
        if (isKeyframeEntry(entry) && graph.hasNode(entry.refId)) return entry;
        // Enter blocks are drag-editable like keyframes: the element first appears here.
        if (isElementEntry(entry) && entry.kind === 'node' && entry.phase === 'enter' && graph.hasNode(entry.refId)) {
            return {
                id: entry.id,
                kind: 'keyframe',
                refId: entry.refId,
                x: entry.x ?? graph.getNodeAttribute(entry.refId, 'x'),
                y: entry.y ?? graph.getNodeAttribute(entry.refId, 'y'),
            };
        }
        return undefined;
    }, [selectedEntryId, timeline.track, graph]);
    // Edge keyframes are appearance-only, so they get a hint but no preview drag.
    const editableEdgeKeyframe = React.useMemo((): TimelineKeyframeEntry | undefined => {
        if (!selectedEntryId) return undefined;
        const entry = timeline.track.find(item => item.id === selectedEntryId);
        return entry && isKeyframeEntry(entry) && graph.hasEdge(entry.refId) ? entry : undefined;
    }, [selectedEntryId, timeline.track, graph]);

    // While the appearance panel is open the preview is pinned to the keyframe's own
    // frame, so every property edit is visible immediately at the state it produces.
    const previewTime = editingAppearance ? editingAppearance.time : playbackTime;

    const handleTimelineChange = React.useCallback(
        (nextDocument: typeof timeline) => {
            dispatch(replaceTimeline(nextDocument));
        },
        [dispatch]
    );

    const timelineRef = React.useRef(timeline);
    timelineRef.current = timeline;
    const pendingAppearanceRef = React.useRef<
        | {
              entryId: string;
              appearance: Parameters<typeof updateKeyframeAppearance>[2];
          }
        | undefined
    >(undefined);
    const appearanceTimerRef = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    const flushAppearance = React.useCallback(() => {
        if (appearanceTimerRef.current !== undefined) {
            clearTimeout(appearanceTimerRef.current);
            appearanceTimerRef.current = undefined;
        }
        const pending = pendingAppearanceRef.current;
        if (!pending) return;
        pendingAppearanceRef.current = undefined;
        const entry = timelineRef.current.track.find(item => item.id === pending.entryId);
        const update = entry && isElementEntry(entry) ? updateElementEntryAppearance : updateKeyframeAppearance;
        handleTimelineChange(update(timelineRef.current, pending.entryId, pending.appearance));
    }, [handleTimelineChange]);
    const handleAppearanceChange = React.useCallback(
        (appearance: Parameters<typeof updateKeyframeAppearance>[2]) => {
            if (!editingAppearance) return;
            pendingAppearanceRef.current = { entryId: editingAppearance.entryId, appearance };
            if (appearanceTimerRef.current !== undefined) clearTimeout(appearanceTimerRef.current);
            appearanceTimerRef.current = setTimeout(() => {
                appearanceTimerRef.current = undefined;
                flushAppearance();
            }, 150);
        },
        [editingAppearance, flushAppearance]
    );
    React.useEffect(
        () => () => {
            flushAppearance();
        },
        [editingAppearance?.entryId, flushAppearance]
    );

    const handleCursorChange = React.useCallback(
        (nextCursor: number) => {
            setIsPlaying(false);
            pendingCursorRef.current = nextCursor;
            if (timing) setPlaybackTime(timing.cursorTimes[nextCursor] ?? timing.duration);
            setSelectedEntryId(undefined);
            setEditingAppearance(undefined);
            dispatch(setCursor(nextCursor));
        },
        [dispatch, timing]
    );

    // Selecting an entry previews its moment without moving the insertion cursor.
    const pinPreviewTime = React.useCallback(
        (index: number) => {
            const entryTime = timing?.cursorTimes[index];
            const pinnedTime =
                typeof entryTime === 'number'
                    ? Math.max(0, Math.min(timing!.duration, entryTime))
                    : playbackTimeRef.current;
            setPlaybackTime(pinnedTime);
            return pinnedTime;
        },
        [timing]
    );

    const handleSelectEntry = React.useCallback(
        (entry: TimelineEntry) => {
            const index = timeline.track.findIndex(trackEntry => trackEntry.id === entry.id);
            setIsPlaying(false);
            const pinnedTime = index >= 0 ? pinPreviewTime(index) : undefined;
            if (editingLocked) return;

            setEditingAppearance(undefined);
            setSelectedEntryId(entry.id);
            dispatch(setSelectedTimelineId(entry.id));
            if (isElementEntry(entry)) {
                dispatch(setSelected(new Set<Id>([entry.refId])));
                svgHandleRef.current?.focusElement(entry.refId);
            } else if (isKeyframeEntry(entry) && (graph.hasNode(entry.refId) || graph.hasEdge(entry.refId))) {
                // Reveal the keyframed element so the user can drag it on the canvas,
                // and open its appearance editor directly in the left editor pane.
                dispatch(setSelected(new Set<Id>([entry.refId])));
                svgHandleRef.current?.focusElement(entry.refId);
                if (typeof pinnedTime === 'number') {
                    setEditingAppearance({ entryId: entry.id, refId: entry.refId, time: pinnedTime });
                }
            }
        },
        [dispatch, timeline.track, editingLocked, graph, pinPreviewTime]
    );

    const handleCanvasSelect = React.useCallback(
        (id: Id | undefined) => {
            if (fixedResourceEditing) {
                if (id) {
                    setFixedResourceSelection(current => {
                        const next = new Set(current);
                        if (next.has(id)) next.delete(id);
                        else next.add(id);
                        return next;
                    });
                }
                return;
            }
            // The floating details editor was replaced by inline style controls opened from the
            // right preview. A left-canvas click now only selects the element for dragging.
            setEditingAppearance(undefined);
            if (id) {
                const index = timeline.track.findIndex(entry => isElementEntry(entry) && entry.refId === id);
                if (index >= 0) {
                    setIsPlaying(false);
                    pinPreviewTime(index);
                }
            }
            setSelectedEntryId(undefined);
            dispatch(setSelectedTimelineId(undefined));
            if (id) dispatch(setSelected(new Set<Id>([id])));
            else dispatch(setSelected(new Set()));
        },
        [dispatch, timeline.track, fixedResourceEditing, pinPreviewTime]
    );

    // Clicking a rendered element in the right preview opens the inline appearance editor,
    // but only when a keyframe (or enter block) for that element is selected — i.e. after a
    // keyframe has been created. This mirrors the "click in preview to edit" annotation flow.
    const handlePreviewSelect = React.useCallback(
        (id: Id) => {
            if (editingLocked || fixedResourceEditing) return;
            const entry = selectedEntryId ? timeline.track.find(item => item.id === selectedEntryId) : undefined;
            if (
                !entry ||
                !(isKeyframeEntry(entry) || (isElementEntry(entry) && entry.phase === 'enter')) ||
                entry.refId !== id
            )
                return;
            const index = timeline.track.indexOf(entry);
            setIsPlaying(false);
            const pinnedTime = pinPreviewTime(index);
            setSelectedEntryId(entry.id);
            setEditingAppearance({ entryId: entry.id, refId: id, time: pinnedTime });
        },
        [editingLocked, fixedResourceEditing, timeline.track, selectedEntryId, pinPreviewTime]
    );

    const handleKeyframeMove = React.useCallback(
        (entryId: string, x: number, y: number) => {
            if (editingLocked) return;
            const entry = timeline.track.find(item => item.id === entryId);
            handleTimelineChange(
                entry && isElementEntry(entry)
                    ? updateElementEntryPosition(timeline, entryId, x, y)
                    : updateKeyframePosition(timeline, entryId, x, y)
            );
        },
        [handleTimelineChange, timeline, editingLocked]
    );

    // Dragging the keyframed element in the editor canvas moves the keyframe by the dragged delta;
    // a plain click (no movement) still opens the appearance editor.
    const handleCanvasDragEnd = React.useCallback(
        (id: Id, dx: number, dy: number) => {
            if (editingLocked || !editableKeyframe || editableKeyframe.refId !== id) return;
            handleKeyframeMove(editableKeyframe.id, editableKeyframe.x + dx, editableKeyframe.y + dy);
        },
        [editableKeyframe, handleKeyframeMove, editingLocked]
    );
    // The editor canvas shows the keyframed element at its captured position, so the drag result
    // stays visible after commit and matches the preview.
    const keyframePositionOverride = React.useMemo(
        () =>
            editingLocked || !editableKeyframe
                ? undefined
                : { id: editableKeyframe.refId, x: editableKeyframe.x, y: editableKeyframe.y },
        [editableKeyframe, editingLocked]
    );

    const handleOverlayModulesChange = (modules: TimelineOverlayModule[]) =>
        handleTimelineChange({ ...timeline, overlayModules: modules });
    const startOverlayEditing = () => {
        setPreviewOverlayModules(undefined);
        setIsPlaying(false);
        setSelectedEntryId(undefined);
        setEditingAppearance(undefined);
        setSelectedOverlayModuleId(undefined);
        setAddOverlayRegion(undefined);
        dispatch(setSelected(new Set()));
        dispatch(setAnnotationEditing(true));
    };
    const finishOverlayEditing = () => {
        setPreviewOverlayModules(undefined);
        setAddOverlayRegion(undefined);
        setSelectedOverlayModuleId(undefined);
        dispatch(setAnnotationEditing(false));
    };
    const startFixedResourceEditing = () => {
        setIsPlaying(false);
        setSelectedEntryId(undefined);
        setEditingAppearance(undefined);
        setShowMissingHighlight(false);
        setFixedResourceSelection(new Set(timeline.fixedResources ?? []));
        dispatch(setSelected(new Set()));
        dispatch(setFixedResourceEditing(true));
    };
    const finishFixedResourceEditing = () => {
        const next = setTimelineFixedResources(timeline, [...fixedResourceSelection]);
        dispatch(setFixedResourceEditing(false));
        handleTimelineChange(next);
        handleCursorChange(0);
        setPlaybackTime(0);
        fixedResourceNotice.onOpen();
    };
    const handleAddAllMissingToFixedResources = React.useCallback(() => {
        if (editingLocked || coverage.isComplete) return;
        const next = setTimelineFixedResources(timeline, [...(timeline.fixedResources ?? []), ...coverage.missingIds]);
        handleTimelineChange(next);
        setSelectedEntryId(undefined);
        dispatch(setSelected(new Set()));
        setIsPlaying(false);
    }, [coverage, dispatch, editingLocked, handleTimelineChange, timeline]);

    const selectedTimelineId = useTimelineSelector(state => state.runtime.selectedTimelineId);
    React.useEffect(() => {
        if (
            selectedTimelineId &&
            !timeline.track.some(entry => entry.id === selectedTimelineId) &&
            !timeline.audioTrack?.some(entry => entry.id === selectedTimelineId) &&
            !timeline.labelTrack?.some(entry => entry.id === selectedTimelineId)
        ) {
            dispatch(setSelectedTimelineId(undefined));
        }
    }, [selectedTimelineId, timeline.track, timeline.audioTrack, timeline.labelTrack, dispatch]);

    React.useEffect(() => {
        if (selectedId && !graph.hasNode(selectedId) && !graph.hasEdge(selectedId)) {
            dispatch(setSelected(new Set()));
        }
        if (selectedEntryId && !timeline.track.some(entry => entry.id === selectedEntryId)) {
            setSelectedEntryId(undefined);
        }
        if (editingAppearance && !timeline.track.some(entry => entry.id === editingAppearance.entryId)) {
            setEditingAppearance(undefined);
        }
    }, [graph, selectedId, selectedEntryId, editingAppearance, timeline.track, dispatch]);

    React.useEffect(
        () => () => {
            dispatch(setSelected(new Set()));
        },
        [dispatch]
    );

    React.useEffect(() => {
        if (!coverage.isComplete) return;
        setShowMissingHighlight(false);
    }, [coverage.isComplete]);

    const paneLabelProps = {
        position: 'absolute' as const,
        top: 2,
        left: 2,
        zIndex: 1,
        colorScheme: 'gray',
        variant: 'subtle' as const,
        pointerEvents: 'none' as const,
    };

    const appearanceEditorEntry = editingAppearance
        ? timeline.track.find(entry => entry.id === editingAppearance.entryId)
        : undefined;
    const appearanceEditor =
        editingAppearance &&
        appearanceEditorEntry &&
        (isKeyframeEntry(appearanceEditorEntry) ||
            (isElementEntry(appearanceEditorEntry) && appearanceEditorEntry.phase === 'enter')) &&
        (graph.hasNode(editingAppearance.refId) || graph.hasEdge(editingAppearance.refId)) ? (
            <TimelineDetailsEditor
                key={`${editingAppearance.entryId}:${editingAppearance.refId}`}
                graph={graph}
                refId={editingAppearance.refId}
                appearance={appearanceEditorEntry.appearance}
                position={editableKeyframe ? { x: editableKeyframe.x, y: editableKeyframe.y } : undefined}
                accountState={accountState}
                mapEnabled={mapEnabled}
                onChange={handleAppearanceChange}
                onPositionChange={(x, y) => {
                    if (editingAppearance) handleKeyframeMove(editingAppearance.entryId, x, y);
                }}
                onClose={() => {
                    flushAppearance();
                    setEditingAppearance(undefined);
                }}
                onStructuralChangeIgnored={() =>
                    toast({
                        title: t('header.timelinePage.appearanceEditor.structuralChangeIgnored'),
                        status: 'warning',
                        isClosable: true,
                    })
                }
            />
        ) : undefined;

    return (
        <Flex ref={pageRef} direction="column" height="100%" overflow="hidden" sx={{ position: 'relative' }}>
            <Flex flex="1" minH="0">
                <Flex flex="1" minW="0" minH="0" position="relative" direction="column">
                    <Badge {...paneLabelProps}>{t('header.timelinePage.editorPane')}</Badge>
                    {fixedResourceEditing && (
                        <Flex
                            mt={8}
                            mx={3}
                            p={3}
                            gap={2}
                            direction="column"
                            flexShrink={0}
                            borderRadius="xl"
                            bg={pickerBackground}
                            borderWidth="1px"
                            borderColor={pickerBorder}
                            boxShadow="0 2px 8px rgba(0, 0, 0, 0.04)"
                        >
                            <Flex align="center" gap={2} minW={0}>
                                <Flex
                                    boxSize={7}
                                    flexShrink={0}
                                    align="center"
                                    justify="center"
                                    borderRadius="lg"
                                    bg="purple.50"
                                    color="purple.600"
                                    _dark={{ bg: 'whiteAlpha.100', color: 'purple.200' }}
                                    aria-hidden
                                >
                                    <Icon as={MdPushPin} boxSize={4} />
                                </Flex>
                                <Flex align="center" gap={2} flex={1} minW={0}>
                                    <Text fontSize="sm" fontWeight="semibold" noOfLines={1} minW={0}>
                                        {t('header.timelinePage.fixedResources.title')}
                                    </Text>
                                    <Tooltip
                                        label={t('header.timelinePage.fixedResources.selectedCount', {
                                            count: fixedResourceSelection.size,
                                        })}
                                    >
                                        <Badge
                                            px={1.5}
                                            minW={6}
                                            borderRadius="full"
                                            fontSize="xs"
                                            lineHeight="20px"
                                            textAlign="center"
                                            sx={{ fontVariantNumeric: 'tabular-nums' }}
                                            colorScheme="purple"
                                            flexShrink={0}
                                            aria-label={t('header.timelinePage.fixedResources.selectedCount', {
                                                count: fixedResourceSelection.size,
                                            })}
                                            aria-live="polite"
                                        >
                                            {fixedResourceSelection.size}
                                        </Badge>
                                    </Tooltip>
                                </Flex>
                                <Button
                                    size="sm"
                                    height={7}
                                    px={2.5}
                                    fontSize="xs"
                                    borderRadius="md"
                                    colorScheme="purple"
                                    leftIcon={<MdCheck aria-hidden />}
                                    flexShrink={0}
                                    onClick={finishFixedResourceEditing}
                                >
                                    {t('header.timelinePage.fixedResources.done')}
                                </Button>
                            </Flex>
                            <Text fontSize="xs" lineHeight="tall" color={pickerMuted}>
                                {t('header.timelinePage.fixedResources.hint')}
                            </Text>
                        </Flex>
                    )}
                    <Box flex="1" minH="0">
                        <MemoTimelineSvgWrapper
                            ref={svgHandleRef}
                            selectedId={selectedId}
                            selectedIds={fixedResourceEditing ? fixedResourceSelection : undefined}
                            highlightedIds={highlightedIds}
                            onSelect={handleCanvasSelect}
                            draggableId={editingLocked ? undefined : editableKeyframe?.refId}
                            onDragEnd={handleCanvasDragEnd}
                            positionOverride={keyframePositionOverride}
                            viewport={viewport}
                            onViewportChange={handleViewportChange}
                            graph={graph}
                            mapEnabled={mapEnabled}
                            mapStyle={mapStyle}
                            isSubscriber={isSubscriber}
                            fitToGraph={fixedResourceEditing}
                        />
                    </Box>
                    {annotationEditing && (
                        <TimelineOverlayPanel
                            modules={overlayModules}
                            selectedId={selectedOverlayModuleId}
                            addRegion={addOverlayRegion}
                            hasExportSubscription={hasExportSubscription}
                            mapEnabled={mapEnabled}
                            onChange={handleOverlayModulesChange}
                            onSelect={id => {
                                setSelectedOverlayModuleId(id);
                                setAddOverlayRegion(undefined);
                            }}
                            onCloseCatalog={() => setAddOverlayRegion(undefined)}
                            onDone={finishOverlayEditing}
                        />
                    )}
                    {appearanceEditor}
                </Flex>
                <Divider orientation="vertical" borderColor={borderColor} />
                <Box flex="1" minW="0" position="relative">
                    <Badge {...paneLabelProps}>
                        {t(
                            fixedResourceEditing
                                ? 'header.timelinePage.fixedResources.previewLabel'
                                : 'header.timelinePage.previewPane'
                        )}
                    </Badge>
                    {fixedResourceEditing ? (
                        <TimelineFixedResourcesPreview
                            graph={graph}
                            selectedIds={fixedResourceSelection}
                            mapEnabled={mapEnabled}
                            mapStyle={mapStyle}
                            isSubscriber={isSubscriber}
                        />
                    ) : (
                        <TimelinePreview
                            document={timeline}
                            time={previewTime}
                            options={previewOptions}
                            fonts={fonts}
                            svgViewBoxMin={svgViewBoxMin}
                            svgViewBoxZoom={svgViewBoxZoom}
                            onTimingChange={handleTimingChange}
                            getImage={getImage}
                            editableKeyframe={editingLocked ? undefined : editableKeyframe}
                            onKeyframeMove={handleKeyframeMove}
                            onSelectElement={handlePreviewSelect}
                            graph={graph}
                            mapEnabled={mapEnabled}
                            mapStyle={mapStyle}
                            isSubscriber={isSubscriber}
                            hasExportSubscription={hasExportSubscription}
                            overlayEditing={annotationEditing}
                            selectedOverlayModuleId={selectedOverlayModuleId}
                            onSelectOverlayModule={id => {
                                setSelectedOverlayModuleId(id);
                                setAddOverlayRegion(undefined);
                            }}
                            onAddOverlayModule={region => {
                                setSelectedOverlayModuleId(undefined);
                                setAddOverlayRegion(region);
                            }}
                            onMoveOverlayModule={(id, region, index) =>
                                handleOverlayModulesChange(
                                    moveTimelineOverlayModule(overlayModules, id, region, index, hasExportSubscription)
                                )
                            }
                            previewOverlayModules={previewOverlayModules}
                            onPreviewOverlayModuleMove={(id, region, index) => {
                                const next = moveTimelineOverlayModule(
                                    overlayModules,
                                    id,
                                    region,
                                    index,
                                    hasExportSubscription
                                );
                                setPreviewOverlayModules(current =>
                                    JSON.stringify(current) === JSON.stringify(next) ? current : next
                                );
                            }}
                            onCancelOverlayModuleMove={() => setPreviewOverlayModules(undefined)}
                        />
                    )}
                    {editableKeyframe && !editingLocked && (
                        <Badge
                            position="absolute"
                            bottom={2}
                            left="50%"
                            transform="translateX(-50%)"
                            zIndex={1}
                            colorScheme="purple"
                            variant="solid"
                            pointerEvents="none"
                            textTransform="none"
                            px={2}
                            py={1}
                        >
                            {t('header.timelinePage.keyframeHint')}
                        </Badge>
                    )}
                    {editableEdgeKeyframe && !editingLocked && (
                        <Badge
                            position="absolute"
                            bottom={2}
                            left="50%"
                            transform="translateX(-50%)"
                            zIndex={1}
                            colorScheme="purple"
                            variant="solid"
                            pointerEvents="none"
                            textTransform="none"
                            px={2}
                            py={1}
                        >
                            {t('header.timelinePage.keyframeHintEdge')}
                        </Badge>
                    )}
                </Box>
            </Flex>
            <Flex direction="column" height={`${trackPanelHeight}px`} flexShrink={0} minH="30vh">
                <Flex
                    role="separator"
                    tabIndex={0}
                    aria-label={t('header.timelinePage.resizeTrack')}
                    aria-orientation="horizontal"
                    aria-controls={trackPanelId}
                    aria-valuemin={Math.round(minTrackHeight)}
                    aria-valuemax={Math.round(maxTrackHeight)}
                    aria-valuenow={Math.round(trackPanelHeight)}
                    height="8px"
                    flexShrink={0}
                    align="center"
                    justify="center"
                    borderTopWidth="1px"
                    borderColor={borderColor}
                    cursor="ns-resize"
                    sx={{ touchAction: 'none' }}
                    userSelect="none"
                    _hover={{ bg: 'purple.100' }}
                    _focusVisible={{ outline: '2px solid', outlineColor: 'purple.400', outlineOffset: '-2px' }}
                    onPointerDown={handleResizeStart}
                    onPointerMove={handleResizeMove}
                    onPointerUp={handleResizeEnd}
                    onPointerCancel={handleResizeEnd}
                    onLostPointerCapture={handleResizeEnd}
                    onKeyDown={handleResizeKeyDown}
                >
                    <Box width="32px" height="3px" borderRadius="full" bg={borderColor} />
                </Flex>
                <Box id={trackPanelId} flex="1" minH={0} overflow="auto">
                    <TimelineTrackPanel
                        document={timeline}
                        mapEnabled={mapEnabled}
                        selectedId={selectedId}
                        selectedEntryId={selectedEntryId}
                        missingNodeCount={coverage.missingNodeCount}
                        missingEdgeCount={coverage.missingEdgeCount}
                        isCoverageComplete={coverage.isComplete}
                        isMissingHighlightShown={showMissingHighlight}
                        onToggleMissingHighlight={() => setShowMissingHighlight(value => !value)}
                        onAddAllMissingToFixedResources={handleAddAllMissingToFixedResources}
                        onSelectEntry={handleSelectEntry}
                        onSelectAudioEntry={id => dispatch(setSelectedTimelineId(id))}
                        onCursorChange={handleCursorChange}
                        onDocumentChange={handleTimelineChange}
                        timing={displayTiming}
                        playbackTime={previewTime}
                        isPlaying={isPlaying}
                        onSeek={handleSeek}
                        onTogglePlayback={handleTogglePlayback}
                        graph={graph}
                        insertionIndex={timelineCursor}
                        readOnly={editingLocked}
                        previewLocked={!!editingAppearance}
                        onEditOverlayModules={startOverlayEditing}
                        onEditFixedResources={startFixedResourceEditing}
                    />
                </Box>
            </Flex>
            <Modal isOpen={fixedResourceNotice.isOpen} onClose={fixedResourceNotice.onClose} isCentered>
                <ModalOverlay />
                <ModalContent>
                    <ModalHeader>{t('header.timelinePage.fixedResources.doneNoticeTitle')}</ModalHeader>
                    <ModalCloseButton />
                    <ModalBody>{t('header.timelinePage.fixedResources.doneNotice')}</ModalBody>
                    <ModalFooter>
                        <Button colorScheme="purple" onClick={fixedResourceNotice.onClose}>
                            {t('header.timelinePage.fixedResources.done')}
                        </Button>
                    </ModalFooter>
                </ModalContent>
            </Modal>
        </Flex>
    );
}

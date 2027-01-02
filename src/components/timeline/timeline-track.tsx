import { Box, Button, CloseButton, Flex, Portal, Text, Tooltip } from '@chakra-ui/react';
import { MultiDirectedGraph } from 'graphology';
import React from 'react';
import useEvent from 'react-use-event-hook';
import { useTranslation } from 'react-i18next';
import { MdCenterFocusStrong, MdPinDrop, MdZoomOutMap } from 'react-icons/md';
import { EdgeAttributes, GraphAttributes, Id, NodeAttributes, NodeId } from '../../constants/constants';
import {
    getDisabledCameraEntryIds,
    isCameraEntry,
    isElementEntry,
    isPauseEntry,
    canJoinParallelGroup,
    TimelineDocument,
    TimelineEntry,
    TimelineKeyframeEntry,
} from '../../constants/timeline';
import { getTimelineEntryTitle } from '../../util/timeline';
import { formatTimelineTime, TimelinePlaybackTiming } from '../../util/timeline-playback';
import TimelineClip from './timeline-clip';
import TimelinePauseClip from './timeline-pause-clip';
import TimelineAudioTrack from './timeline-audio-track';
import TimelineLabelTrack from './timeline-label-track';
import {
    TIMELINE_CLIP_WIDTH,
    TIMELINE_CURSOR_WIDTH as CURSOR_WIDTH,
    TIMELINE_KEYFRAME_SLOT_WIDTH as KEYFRAME_SLOT_WIDTH,
    TIMELINE_KEYFRAME_ROW_HEIGHT as KEYFRAME_ROW_HEIGHT,
} from './timeline-track-dimensions';
import { createTimelineTrackTimeScale, getTimelineTrackLayout } from './timeline-track-layout';

interface TimelineTrackProps {
    document: TimelineDocument;
    graph: MultiDirectedGraph<NodeAttributes, EdgeAttributes, GraphAttributes>;
    graphRefresh?: unknown;
    selectedEntryIds: Set<string>;
    insertionIndex: number;
    cardWidth?: number;
    onSelectEntry: (entry: TimelineEntry) => void;
    onToggleAnimation: (entryId: string) => void;
    onToggleParallel: (entryId: string) => void;
    onPauseDurationChange: (entryId: string, duration: number) => void;
    onInsertionIndexChange: (index: number) => void;
    onRemoveEntry: (entryId: string) => void;
    onDragStart: (entryId: string, entryIds?: string[]) => void;
    onDragOver: (contentX: number) => void;
    onDragEnd: () => void;
    onSelectionChange: (entryIds: string[]) => void;
    onToggleSelectedAnimation: (entryId: string) => void;
    onRemoveSelectedEntries: (entryId: string) => void;
    onReverseSelectedEntries: () => void;
    onDocumentChange: (document: TimelineDocument) => void;
    timing?: TimelinePlaybackTiming;
    playbackTime?: number;
    onSeek?: (time: number) => void;
    readOnly?: boolean;
    selectedAudioId?: string;
    onSelectAudio?: (id: string | undefined) => void;
    previewLocked?: boolean;
}

// Keep the insertion target compact so the remaining track gaps can start a range selection.
export { KEYFRAME_ROW_HEIGHT };
const KEYFRAME_COLOR = '#805AD5';

interface KeyframeLane {
    stationId: Id;
    /** Horizontal centre of the element's entrance clip, used for the dashed connector. */
    anchorCenter?: number;
    frames: { entry: TimelineKeyframeEntry; center: number }[];
}

interface InsertionCursorStore {
    isActive: (index: number) => boolean;
    subscribe: (index: number, listener: () => void) => () => void;
    setIndex: (index: number) => void;
}

const createInsertionCursorStore = (initialIndex: number): InsertionCursorStore => {
    let currentIndex = initialIndex;
    const listeners = new Map<number, Set<() => void>>();
    return {
        isActive: index => index === currentIndex,
        subscribe: (index, listener) => {
            const indexedListeners = listeners.get(index) ?? new Set<() => void>();
            indexedListeners.add(listener);
            listeners.set(index, indexedListeners);
            return () => {
                indexedListeners.delete(listener);
                if (!indexedListeners.size) listeners.delete(index);
            };
        },
        setIndex: index => {
            if (index === currentIndex) return;
            const changed = new Set([...(listeners.get(currentIndex) ?? []), ...(listeners.get(index) ?? [])]);
            currentIndex = index;
            changed.forEach(listener => listener());
        },
    };
};

export default function TimelineTrack({
    document,
    graph,
    graphRefresh,
    selectedEntryIds = new Set<string>(),
    insertionIndex,
    cardWidth = TIMELINE_CLIP_WIDTH,
    onSelectEntry: onSelectEntryProp,
    onToggleAnimation: onToggleAnimationProp,
    onToggleParallel: onToggleParallelProp,
    onPauseDurationChange: onPauseDurationChangeProp,
    onInsertionIndexChange: onInsertionIndexChangeProp,
    onRemoveEntry: onRemoveEntryProp,
    onDragStart: onDragStartProp,
    onDragOver: onDragOverProp,
    onDragEnd: onDragEndProp,
    onSelectionChange: onSelectionChangeProp,
    onToggleSelectedAnimation: onToggleSelectedAnimationProp,
    onRemoveSelectedEntries: onRemoveSelectedEntriesProp,
    onReverseSelectedEntries: onReverseSelectedEntriesProp,
    onDocumentChange: onDocumentChangeProp,
    timing,
    playbackTime,
    onSeek,
    readOnly = false,
    selectedAudioId,
    onSelectAudio,
    previewLocked = false,
}: TimelineTrackProps) {
    const { t } = useTranslation();
    const onSelectEntry = useEvent(onSelectEntryProp);
    const onToggleAnimation = useEvent((id: string) => {
        if (!readOnly) onToggleAnimationProp(id);
    });
    const onToggleParallel = useEvent((id: string) => {
        if (!readOnly) onToggleParallelProp(id);
    });
    const onPauseDurationChange = useEvent((id: string, duration: number) => {
        if (!readOnly) onPauseDurationChangeProp(id, duration);
    });
    const onInsertionIndexChange = useEvent(onInsertionIndexChangeProp);
    const onRemoveEntry = useEvent((id: string) => {
        if (!readOnly) onRemoveEntryProp(id);
    });
    const onDragStart = useEvent(onDragStartProp);
    const onDragOver = useEvent(onDragOverProp);
    const onDragEnd = useEvent(onDragEndProp);
    const onSelectionChange = useEvent(onSelectionChangeProp);
    const onToggleSelectedAnimation = useEvent((id: string) => {
        if (!readOnly) onToggleSelectedAnimationProp(id);
    });
    const onRemoveSelectedEntries = useEvent((id: string) => {
        if (!readOnly) onRemoveSelectedEntriesProp(id);
    });
    const onReverseSelectedEntries = useEvent(() => {
        if (!readOnly) onReverseSelectedEntriesProp();
    });
    const onDocumentChange = useEvent((next: TimelineDocument) => {
        if (!readOnly) onDocumentChangeProp(next);
    });
    const [cursorStore] = React.useState(() => createInsertionCursorStore(insertionIndex));
    React.useLayoutEffect(() => cursorStore.setIndex(insertionIndex), [cursorStore, insertionIndex]);
    const trackRef = React.useRef<HTMLDivElement>(null);
    const cardDragRef = React.useRef<
        | {
              pointerId: number;
              startX: number;
              startY: number;
              active: boolean;
              target: HTMLElement;
          }
        | undefined
    >(undefined);
    const suppressNextClickRef = React.useRef(false);
    const [selection, setSelection] = React.useState<{ start: number; current: number } | null>(null);
    const [contextMenu, setContextMenu] = React.useState<{ x: number; y: number; entry: TimelineEntry } | null>(null);

    React.useEffect(() => {
        if (!readOnly) return;
        const drag = cardDragRef.current;
        cardDragRef.current = undefined;
        if (drag?.target.hasPointerCapture(drag.pointerId)) drag.target.releasePointerCapture(drag.pointerId);
        setSelection(null);
        setContextMenu(null);
    }, [readOnly]);

    // Horizontal virtualisation: only cards inside the viewport (plus a buffer) are mounted.
    // Scroll and resize both funnel through a single requestAnimationFrame so layout is read once per frame.
    const [viewport, setViewport] = React.useState(() => ({
        scrollLeft: 0,
        width: typeof window === 'undefined' ? 1280 : window.innerWidth,
    }));
    const viewportFrameRef = React.useRef<number | undefined>(undefined);
    const syncViewport = React.useCallback(() => {
        viewportFrameRef.current = undefined;
        const element = trackRef.current;
        if (!element) return;
        const next = { scrollLeft: element.scrollLeft, width: element.clientWidth };
        setViewport(current =>
            current.scrollLeft === next.scrollLeft && current.width === next.width ? current : next
        );
    }, []);
    const scheduleViewportSync = React.useCallback(() => {
        if (viewportFrameRef.current !== undefined) return;
        viewportFrameRef.current = requestAnimationFrame(syncViewport);
    }, [syncViewport]);
    React.useEffect(() => {
        const element = trackRef.current;
        if (!element) return;
        scheduleViewportSync();
        const observer = new ResizeObserver(scheduleViewportSync);
        observer.observe(element);
        return () => {
            observer.disconnect();
            if (viewportFrameRef.current !== undefined) cancelAnimationFrame(viewportFrameRef.current);
            viewportFrameRef.current = undefined;
        };
    }, [scheduleViewportSync]);

    const { entries: entryLayout, totalWidth } = React.useMemo(
        () => getTimelineTrackLayout(document.track, cardWidth),
        [document.track, cardWidth]
    );
    // Camera entries that break the overview/focus alternation are shown greyed out.
    const disabledCameraIds = React.useMemo(() => getDisabledCameraEntryIds(document.track), [document.track]);
    // Render one viewport of cards on each side so fast scrolling does not reveal blank gaps.
    const virtualRange = React.useMemo(() => {
        const buffer = Math.max(600, viewport.width);
        return { start: viewport.scrollLeft - buffer, end: viewport.scrollLeft + viewport.width + buffer };
    }, [viewport]);
    const visibleLayout = React.useMemo(
        () =>
            entryLayout.filter(({ start, width }) => start + width >= virtualRange.start && start <= virtualRange.end),
        [entryLayout, virtualRange]
    );
    const duration = timing?.duration ?? 0;
    const timeScale = React.useMemo(
        () => createTimelineTrackTimeScale(entryLayout, totalWidth, timing),
        [entryLayout, totalWidth, timing]
    );
    const playheadPosition = timeScale.timeToPosition(playbackTime ?? 0);
    const seekFromRuler = useEvent((event: React.PointerEvent<HTMLDivElement>) => {
        if (previewLocked) return;
        const bounds = event.currentTarget.getBoundingClientRect();
        if (duration && bounds.width) {
            onSeek?.(timeScale.positionToTime(event.clientX - bounds.left));
        }
    });
    const getContentX = (clientX: number) => {
        const element = trackRef.current;
        if (!element) return clientX;
        return clientX - element.getBoundingClientRect().left + element.scrollLeft;
    };
    const handleSelectionStart = (e: React.PointerEvent<HTMLDivElement>) => {
        if (readOnly) return;
        const target = e.target as HTMLElement;
        if (
            e.button !== 0 ||
            target.closest('[data-timeline-card="true"]') ||
            target.closest('[data-timeline-keyframe="true"]') ||
            target.closest('[data-timeline-cursor="true"]') ||
            target.closest('[data-timeline-ruler]')
        )
            return;
        const start = getContentX(e.clientX);
        e.currentTarget.setPointerCapture(e.pointerId);
        setSelection({ start, current: start });
        e.preventDefault();
    };
    const handleSelectionMove = (e: React.PointerEvent<HTMLDivElement>) => {
        if (!selection) return;
        setSelection(current => (current ? { ...current, current: getContentX(e.clientX) } : current));
    };
    const handleSelectionEnd = (e: React.PointerEvent<HTMLDivElement>) => {
        if (!selection) return;
        const end = getContentX(e.clientX);
        const left = Math.min(selection.start, end);
        const right = Math.max(selection.start, end);
        const ids = entryLayout
            .filter(layout => layout.start < right && layout.start + layout.width > left)
            .map(layout => layout.entry.id);
        if (Math.abs(end - selection.start) >= 4) {
            onSelectionChange(ids);
        }
        setSelection(null);
        if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    };
    const handleCardPointerDown = useEvent((event: React.PointerEvent<HTMLElement>, entry: TimelineEntry) => {
        if (readOnly || event.button !== 0 || cardDragRef.current) return;
        suppressNextClickRef.current = false;
        const target = event.target as Element;
        const interactiveButton = target.closest('button');
        if (
            target.closest('input, textarea, select, [contenteditable="true"]') ||
            (interactiveButton && interactiveButton !== event.currentTarget)
        )
            return;
        event.stopPropagation();
        const entryIds = selectedEntryIds.has(entry.id) ? [...selectedEntryIds] : [entry.id];
        if (!selectedEntryIds.has(entry.id)) onSelectionChange([entry.id]);
        cardDragRef.current = {
            pointerId: event.pointerId,
            startX: event.clientX,
            startY: event.clientY,
            active: false,
            target: event.currentTarget,
        };
        onDragStart(entry.id, entryIds);
    });
    const handleCardPointerMove = useEvent((event: React.PointerEvent<HTMLDivElement>) => {
        if (readOnly) return;
        const drag = cardDragRef.current;
        if (!drag || drag.pointerId !== event.pointerId) return;
        if (!drag.active) {
            const dx = event.clientX - drag.startX;
            const dy = event.clientY - drag.startY;
            // Ignore vertical intent so the panel can still scroll on touch.
            if (Math.abs(dx) < 6 || Math.abs(dx) <= Math.abs(dy)) return;
            drag.active = true;
            // Capture only once a horizontal drag is confirmed, leaving touch scrolling intact.
            drag.target.setPointerCapture(event.pointerId);
        }
        event.stopPropagation();
        onDragOver(getContentX(event.clientX));
    });
    const finishCardDrag = useEvent((event: React.PointerEvent<HTMLDivElement>) => {
        if (readOnly) return;
        const drag = cardDragRef.current;
        if (!drag || drag.pointerId !== event.pointerId) return;
        cardDragRef.current = undefined;
        if (drag.target.hasPointerCapture(event.pointerId)) drag.target.releasePointerCapture(event.pointerId);
        if (drag.active) suppressNextClickRef.current = true;
        onDragEnd();
    });
    const handleContextMenu = useEvent((e: React.MouseEvent, entry: TimelineEntry) => {
        e.preventDefault();
        if (readOnly) return;
        if (!selectedEntryIds.has(entry.id)) {
            onSelectionChange([entry.id]);
        }
        setContextMenu({ x: e.clientX, y: e.clientY, entry });
    });
    const handleReverseSelection = () => {
        onReverseSelectedEntries();
        setContextMenu(null);
    };

    // Keyframes are grouped by their referenced element so all of them share a single row.
    // The dashed connector points at the element's entrance clip, whether it is a station or a line.
    const lanes = React.useMemo(() => {
        const elementCenters = new Map<Id, number>();
        entryLayout.forEach(({ entry, center }) => {
            if (isElementEntry(entry) && entry.phase === 'enter') elementCenters.set(entry.refId, center);
        });

        const laneMap = new Map<Id, KeyframeLane>();
        const order: Id[] = [];
        entryLayout.forEach(({ entry, center }) => {
            if (entry.kind !== 'keyframe') return;

            const existing = laneMap.get(entry.refId);
            if (existing) {
                existing.frames.push({ entry, center });
            } else {
                laneMap.set(entry.refId, {
                    stationId: entry.refId,
                    anchorCenter: elementCenters.get(entry.refId),
                    frames: [{ entry, center }],
                });
                order.push(entry.refId);
            }
        });

        return order.map(stationId => laneMap.get(stationId)!);
    }, [entryLayout]);

    const renderInsertionCursor = (index: number) => {
        const label =
            index === document.track.length
                ? t('header.timelinePage.cursorEnd')
                : t('header.timelinePage.cursorBefore', { position: index + 1 });

        return <InsertionCursor index={index} label={label} store={cursorStore} onChange={onInsertionIndexChange} />;
    };

    // Playback moves only the playhead. Keep the card, ruler and audio element trees stable.
    const ruler = React.useMemo(
        () => (
            <Box
                data-timeline-ruler
                position="sticky"
                top={0}
                height="28px"
                flexShrink={0}
                mb={2}
                bg="chakra-body-bg"
                borderBottomWidth="1px"
                zIndex={4}
                cursor={duration && !previewLocked ? 'ew-resize' : 'default'}
                onPointerDown={event => {
                    event.stopPropagation();
                    if (event.button !== 0 || !duration) return;
                    event.preventDefault();
                    event.currentTarget.setPointerCapture(event.pointerId);
                    seekFromRuler(event);
                }}
                onPointerMove={event => {
                    if (event.currentTarget.hasPointerCapture(event.pointerId)) seekFromRuler(event);
                }}
                onPointerUp={event => {
                    if (event.currentTarget.hasPointerCapture(event.pointerId))
                        event.currentTarget.releasePointerCapture(event.pointerId);
                }}
            >
                {timeScale.ticks
                    .filter(({ position }) => position >= virtualRange.start - 40 && position <= virtualRange.end + 40)
                    .map(({ position, time }, index) => (
                        <Box
                            key={index}
                            data-timeline-tick={index}
                            position="absolute"
                            left={`${position}px`}
                            top={0}
                            bottom={0}
                            borderLeftWidth="1px"
                            borderColor="chakra-border-color"
                            pointerEvents="none"
                        >
                            <Text
                                fontSize="10px"
                                color="gray.500"
                                whiteSpace="nowrap"
                                sx={{ fontVariantNumeric: 'tabular-nums' }}
                                transform={
                                    index === timeScale.ticks.length - 1 && index > 0 ? 'translateX(-100%)' : undefined
                                }
                                ml={index === timeScale.ticks.length - 1 && index > 0 ? -1 : 1}
                            >
                                {formatTimelineTime(time)}
                            </Text>
                        </Box>
                    ))}
            </Box>
        ),
        [duration, timeScale, seekFromRuler, previewLocked, virtualRange]
    );
    // Virtualised card row: in-flow spacers preserve the scroll extent while only the
    // visible window of cards is mounted and absolutely positioned inside the middle block.
    // "与上一动作同时" is only offered on entries that directly follow another element.
    const parallelToggleableIds = React.useMemo(() => {
        const set = new Set<string>();
        document.track.forEach((entry, index) => {
            const previous = document.track[index - 1];
            if (canJoinParallelGroup(entry, previous)) set.add(entry.id);
        });
        return set;
    }, [document.track]);
    const cards = React.useMemo(() => {
        const first = visibleLayout[0];
        const last = visibleLayout[visibleLayout.length - 1];
        const middleStart = first ? Math.max(0, first.start - CURSOR_WIDTH) : 0;
        const middleEnd = last ? Math.min(totalWidth, last.start + last.width + CURSOR_WIDTH) : totalWidth;
        const middleWidth = Math.max(0, middleEnd - middleStart);
        const firstVisibleIndex = first?.index ?? 0;
        const lastVisibleIndex = last?.index ?? -1;
        const cursors: React.ReactNode[] = [];
        for (let index = firstVisibleIndex; index <= lastVisibleIndex + 1; index++) {
            const x = index >= entryLayout.length ? totalWidth - CURSOR_WIDTH : entryLayout[index].start - CURSOR_WIDTH;
            cursors.push(
                <Box
                    key={`cursor-${index}`}
                    position="absolute"
                    top={0}
                    bottom={0}
                    left={`${x - middleStart}px`}
                    width={`${CURSOR_WIDTH}px`}
                    display="flex"
                >
                    {renderInsertionCursor(index)}
                </Box>
            );
        }
        return (
            <>
                <Box flexShrink={0} width={`${middleStart}px`} aria-hidden data-timeline-spacer="left" />
                <Box flexShrink={0} position="relative" width={`${middleWidth}px`} data-timeline-virtualized="true">
                    {cursors}
                    {visibleLayout.map(({ entry, start, width }) => (
                        <Box
                            key={entry.id}
                            position="absolute"
                            top={0}
                            bottom={0}
                            left={`${start - middleStart}px`}
                            width={`${width}px`}
                            display="flex"
                        >
                            <TrackCard
                                readOnly={readOnly}
                                entry={entry}
                                graph={graph}
                                graphRefresh={graphRefresh}
                                isSelected={selectedEntryIds.has(entry.id)}
                                isDisabled={disabledCameraIds.has(entry.id)}
                                cardWidth={cardWidth}
                                onSelectEntry={onSelectEntry}
                                onContextMenu={handleContextMenu}
                                onCardPointerDown={handleCardPointerDown}
                                onPauseDurationChange={onPauseDurationChange}
                                onRemoveEntry={onRemoveEntry}
                                onToggleAnimation={onToggleAnimation}
                                onToggleParallel={onToggleParallel}
                                canToggleParallel={parallelToggleableIds.has(entry.id)}
                            />
                        </Box>
                    ))}
                </Box>
                <Box
                    flexShrink={0}
                    width={`${Math.max(0, totalWidth - middleEnd)}px`}
                    aria-hidden
                    data-timeline-spacer="right"
                />
            </>
        );
    }, [
        visibleLayout,
        entryLayout,
        totalWidth,
        document.track.length,
        graph,
        graphRefresh,
        selectedEntryIds,
        disabledCameraIds,
        cardWidth,
        t,
        onSelectEntry,
        handleContextMenu,
        handleCardPointerDown,
        onPauseDurationChange,
        onRemoveEntry,
        onToggleAnimation,
        onToggleParallel,
        parallelToggleableIds,
        onInsertionIndexChange,
        cursorStore,
        readOnly,
    ]);
    const keyframeLanes = React.useMemo(
        () =>
            lanes.length > 0 && (
                <Box
                    position="relative"
                    width={`${totalWidth}px`}
                    height={`${lanes.length * KEYFRAME_ROW_HEIGHT}px`}
                    flexShrink={0}
                >
                    <svg
                        style={{
                            position: 'absolute',
                            top: 0,
                            left: 0,
                            width: '100%',
                            height: '100%',
                            overflow: 'visible',
                        }}
                    >
                        {lanes.map((lane, rowIndex) => {
                            const rowY = rowIndex * KEYFRAME_ROW_HEIGHT + KEYFRAME_ROW_HEIGHT / 2;
                            const xs = lane.frames.map(frame => frame.center);
                            const allX = lane.anchorCenter !== undefined ? [...xs, lane.anchorCenter] : xs;
                            const minX = Math.min(...allX);
                            const maxX = Math.max(...allX);

                            return (
                                <React.Fragment key={lane.stationId}>
                                    {lane.anchorCenter !== undefined && (
                                        <path
                                            d={`M ${lane.anchorCenter} 0 L ${lane.anchorCenter} ${rowY}`}
                                            stroke={KEYFRAME_COLOR}
                                            strokeWidth="1"
                                            strokeDasharray="3 3"
                                            fill="none"
                                            opacity={0.65}
                                        />
                                    )}
                                    <line
                                        x1={minX}
                                        y1={rowY}
                                        x2={maxX}
                                        y2={rowY}
                                        stroke={KEYFRAME_COLOR}
                                        strokeWidth="1"
                                        opacity={0.65}
                                    />
                                </React.Fragment>
                            );
                        })}
                    </svg>

                    {lanes.map((lane, rowIndex) =>
                        lane.frames
                            .filter(
                                ({ center }) => center >= virtualRange.start - 40 && center <= virtualRange.end + 40
                            )
                            .map(({ entry, center }) => {
                                const rowY = rowIndex * KEYFRAME_ROW_HEIGHT + KEYFRAME_ROW_HEIGHT / 2;
                                const isSelected = selectedEntryIds.has(entry.id);
                                const label = `${t('header.timelinePage.keyframe')} · ${getTimelineEntryTitle(
                                    graph,
                                    entry
                                )}`;

                                return (
                                    <Box
                                        key={entry.id}
                                        role="group"
                                        data-timeline-keyframe="true"
                                        position="absolute"
                                        left={`${center}px`}
                                        top={`${rowY}px`}
                                        transform="translate(-50%, -50%)"
                                        zIndex={1}
                                    >
                                        <Tooltip label={label} placement="bottom" openDelay={300}>
                                            <Box
                                                as="button"
                                                type="button"
                                                aria-label={label}
                                                aria-pressed={isSelected}
                                                width="28px"
                                                height="28px"
                                                display="flex"
                                                alignItems="center"
                                                justifyContent="center"
                                                bg="transparent"
                                                border="none"
                                                p={0}
                                                cursor="pointer"
                                                sx={{ touchAction: 'manipulation' }}
                                                onClick={() => onSelectEntry(entry)}
                                            >
                                                <Box
                                                    width="12px"
                                                    height="12px"
                                                    transform="rotate(45deg)"
                                                    borderRadius="2px"
                                                    borderWidth="1px"
                                                    borderColor="purple.600"
                                                    bg={isSelected ? 'purple.500' : 'purple.200'}
                                                    transition="background 0.15s ease"
                                                    _groupHover={{ bg: 'purple.400' }}
                                                />
                                            </Box>
                                        </Tooltip>
                                        <CloseButton
                                            isDisabled={readOnly}
                                            size="xs"
                                            position="absolute"
                                            top="-18px"
                                            left="50%"
                                            transform="translateX(-50%)"
                                            opacity={0}
                                            _groupHover={{ opacity: 1 }}
                                            onClick={e => {
                                                e.stopPropagation();
                                                onRemoveEntry(entry.id);
                                            }}
                                        />
                                    </Box>
                                );
                            })
                    )}
                </Box>
            ),
        [
            lanes,
            totalWidth,
            graph,
            graphRefresh,
            selectedEntryIds,
            t,
            onSelectEntry,
            onRemoveEntry,
            readOnly,
            virtualRange,
        ]
    );
    const audioTrack = React.useMemo(
        () => (
            <TimelineAudioTrack
                readOnly={readOnly}
                document={document}
                totalWidth={totalWidth}
                onChange={onDocumentChange}
                timing={timing}
                timeScale={timeScale}
                selectedId={selectedAudioId}
                onSelect={onSelectAudio}
            />
        ),
        [document, totalWidth, onDocumentChange, timing, timeScale, readOnly, selectedAudioId, onSelectAudio]
    );
    const labelTrack = React.useMemo(
        () => (
            <TimelineLabelTrack
                readOnly={readOnly}
                document={document}
                totalWidth={totalWidth}
                onChange={onDocumentChange}
                timing={timing}
                timeScale={timeScale}
            />
        ),
        [document, totalWidth, onDocumentChange, timing, timeScale, readOnly]
    );

    return (
        <Box
            ref={trackRef}
            height="100%"
            overflow="auto"
            pb={2}
            onScroll={scheduleViewportSync}
            onPointerDown={handleSelectionStart}
            onPointerMove={handleSelectionMove}
            onPointerUp={handleSelectionEnd}
            onContextMenu={e => e.preventDefault()}
            onClickCapture={e => {
                if (suppressNextClickRef.current && (e.target as Element).closest('[data-timeline-card="true"]')) {
                    suppressNextClickRef.current = false;
                    e.stopPropagation();
                    e.preventDefault();
                }
            }}
            onClick={() => setContextMenu(null)}
        >
            <Flex
                direction="column"
                position="relative"
                minHeight="100%"
                width={`${totalWidth}px`}
                minW="100%"
                overflowX="clip"
                data-timeline-track-content
                onPointerMove={handleCardPointerMove}
                onPointerUp={finishCardDrag}
                onPointerCancel={finishCardDrag}
                onLostPointerCapture={finishCardDrag}
            >
                {ruler}
                {duration > 0 && (
                    <>
                        <Box
                            data-timeline-playhead
                            position="absolute"
                            left={`${playheadPosition}px`}
                            top={0}
                            bottom={0}
                            width="2px"
                            transform="translateX(-50%)"
                            bg="purple.500"
                            pointerEvents="none"
                            zIndex={5}
                        />
                        <Box
                            position="absolute"
                            left={`${playheadPosition}px`}
                            transform="translateX(-50%)"
                            top="19px"
                            width="10px"
                            height="9px"
                            bg="purple.500"
                            clipPath="polygon(0 0, 100% 0, 50% 100%)"
                            pointerEvents="none"
                            zIndex={5}
                        />
                    </>
                )}
                <Flex align="stretch" flex="1" minH="96px" position="relative">
                    {selection && (
                        <Box
                            position="absolute"
                            top={0}
                            bottom={0}
                            left={`${Math.min(selection.start, selection.current)}px`}
                            width={`${Math.abs(selection.current - selection.start)}px`}
                            bg="blue.200"
                            opacity={0.35}
                            borderWidth="1px"
                            borderColor="blue.500"
                            pointerEvents="none"
                            zIndex={3}
                        />
                    )}
                    {cards}
                </Flex>

                {keyframeLanes}
                {labelTrack}
                {audioTrack}
            </Flex>
            {contextMenu && (
                <Portal>
                    <Box
                        position="fixed"
                        left={`${contextMenu.x}px`}
                        top={`${contextMenu.y}px`}
                        zIndex={1400}
                        minW="180px"
                        bg="chakra-body-bg"
                        borderWidth="1px"
                        borderRadius="md"
                        boxShadow="lg"
                        p={1}
                        onPointerDown={e => e.stopPropagation()}
                        onClick={e => e.stopPropagation()}
                        onContextMenu={e => {
                            e.preventDefault();
                            e.stopPropagation();
                        }}
                    >
                        <Button
                            width="100%"
                            justifyContent="flex-start"
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                                onToggleSelectedAnimation(contextMenu.entry.id);
                                setContextMenu(null);
                            }}
                            isDisabled={
                                !isElementEntry(contextMenu.entry) &&
                                !document.track.some(entry => selectedEntryIds.has(entry.id) && isElementEntry(entry))
                            }
                        >
                            {t('header.timelinePage.toggleAnimation')}
                        </Button>
                        <Button
                            width="100%"
                            justifyContent="flex-start"
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                                onRemoveSelectedEntries(contextMenu.entry.id);
                                setContextMenu(null);
                            }}
                        >
                            {t('header.timelinePage.deleteEntry')}
                        </Button>
                        {selectedEntryIds.size > 1 && (
                            <Button
                                width="100%"
                                justifyContent="flex-start"
                                size="sm"
                                variant="ghost"
                                onClick={() => {
                                    handleReverseSelection();
                                }}
                            >
                                {t('header.timelinePage.invertSelection')}
                            </Button>
                        )}
                    </Box>
                </Portal>
            )}
        </Box>
    );
}

interface TrackCardProps
    extends Pick<
        TimelineTrackProps,
        | 'graph'
        | 'graphRefresh'
        | 'onSelectEntry'
        | 'onPauseDurationChange'
        | 'onRemoveEntry'
        | 'onToggleAnimation'
        | 'onToggleParallel'
    > {
    entry: TimelineEntry;
    isSelected: boolean;
    isDisabled?: boolean;
    cardWidth?: number;
    canToggleParallel?: boolean;
    onContextMenu: (event: React.MouseEvent, entry: TimelineEntry) => void;
    onCardPointerDown: (event: React.PointerEvent<HTMLElement>, entry: TimelineEntry) => void;
    readOnly?: boolean;
}

// Card content changes independently of playback and insertion cursor subscriptions.
const TrackCard = React.memo(function TrackCard({
    entry,
    graph,
    isSelected,
    isDisabled = false,
    cardWidth = TIMELINE_CLIP_WIDTH,
    canToggleParallel = false,
    onSelectEntry,
    onContextMenu,
    onCardPointerDown,
    onPauseDurationChange,
    onRemoveEntry,
    onToggleAnimation,
    onToggleParallel,
    readOnly,
}: TrackCardProps) {
    const { t } = useTranslation();
    const handlePointerDown = (event: React.PointerEvent<HTMLElement>) => onCardPointerDown(event, entry);
    return entry.kind === 'keyframe' ? (
        <KeyframeSlot
            label={`${t('header.timelinePage.keyframe')} · ${getTimelineEntryTitle(graph, entry)}`}
            isSelected={isSelected}
            onSelect={() => onSelectEntry(entry)}
            onContextMenu={e => onContextMenu(e, entry)}
            onPointerDown={handlePointerDown}
        />
    ) : isPauseEntry(entry) ? (
        <TimelinePauseClip
            readOnly={readOnly}
            entry={entry}
            isSelected={isSelected}
            cardWidth={cardWidth}
            onSelect={() => onSelectEntry(entry)}
            onContextMenu={e => onContextMenu(e, entry)}
            onDurationChange={duration => onPauseDurationChange(entry.id, duration)}
            onRemove={() => onRemoveEntry(entry.id)}
            onPointerDown={handlePointerDown}
        />
    ) : isCameraEntry(entry) ? (
        <Box
            data-timeline-card="true"
            onPointerDown={handlePointerDown}
            onClick={() => onSelectEntry(entry)}
            onContextMenu={e => onContextMenu(e, entry)}
            minW={`${cardWidth}px`}
            maxW={`${cardWidth}px`}
            w={`${cardWidth}px`}
            flexShrink={0}
            px={cardWidth < 80 ? 1.5 : cardWidth < 100 ? 2 : 3}
            py={cardWidth < 80 ? 1 : cardWidth < 100 ? 1.5 : 2}
            borderWidth={isSelected ? '2px' : '1px'}
            borderRadius="md"
            borderColor={isSelected ? 'cyan.500' : 'chakra-border-color'}
            bg={isSelected ? 'cyan.50' : 'chakra-body-bg'}
            _dark={{ bg: isSelected ? 'cyan.900' : undefined }}
            boxShadow={isSelected ? '0 0 0 2px var(--chakra-colors-cyan-500)' : undefined}
            cursor="pointer"
            position="relative"
            overflow="hidden"
            sx={{ touchAction: 'pan-y' }}
            userSelect="none"
            aria-disabled={isDisabled || undefined}
            title={isDisabled ? t('header.timelinePage.cameraDisabled') : undefined}
            opacity={isDisabled ? 0.45 : undefined}
            filter={isDisabled ? 'grayscale(1)' : undefined}
        >
            <Box
                position="absolute"
                top="0"
                left="0"
                bottom="0"
                width={cardWidth < 80 ? '3px' : '4px'}
                bg={isDisabled ? 'gray.400' : 'cyan.500'}
                borderLeftRadius="md"
            />
            <CloseButton
                isDisabled={readOnly}
                size="sm"
                w={cardWidth < 90 ? '18px' : '24px'}
                h={cardWidth < 90 ? '18px' : '24px'}
                fontSize={cardWidth < 90 ? '9px' : '2xs'}
                position="absolute"
                top={cardWidth < 90 ? '2px' : '4px'}
                right={cardWidth < 90 ? '2px' : '4px'}
                onClick={e => {
                    e.stopPropagation();
                    onRemoveEntry(entry.id);
                }}
            />
            <Flex align="center" gap={1} pl={cardWidth < 80 ? 0.5 : 1} minW={0} overflow="hidden">
                {entry.mode === 'focus' ? <MdCenterFocusStrong size="14" /> : <MdZoomOutMap size="14" />}
                <Text
                    fontSize={cardWidth < 90 ? '11px' : cardWidth < 120 ? '12px' : '13px'}
                    fontWeight="bold"
                    lineHeight="1.25"
                    noOfLines={2}
                    pr={cardWidth < 90 ? 3 : 5}
                    wordBreak="break-word"
                    overflowWrap="anywhere"
                    title={t(`header.timelinePage.${entry.mode === 'focus' ? 'insertFocus' : 'insertOverview'}`)}
                >
                    {t(`header.timelinePage.${entry.mode === 'focus' ? 'insertFocus' : 'insertOverview'}`)}
                </Text>
                {entry.target && (
                    <Tooltip label={t('header.timelinePage.cameraTarget')} hasArrow>
                        <Box as={MdPinDrop} size="12" color="cyan.600" flexShrink={0} />
                    </Tooltip>
                )}
            </Flex>
            <Text fontSize="11px" color="gray.500" pl={cardWidth < 80 ? 0.5 : 1} mt={1} noOfLines={1}>
                {entry.duration}
                {cardWidth < 70 ? 's' : ` ${t('header.timelinePage.seconds')}`}
            </Text>
        </Box>
    ) : (
        <TimelineClip
            readOnly={readOnly}
            entry={entry}
            graph={graph}
            isSelected={isSelected}
            cardWidth={cardWidth}
            onSelect={() => onSelectEntry(entry)}
            onContextMenu={e => onContextMenu(e, entry)}
            onToggleAnimation={() => onToggleAnimation(entry.id)}
            canToggleParallel={canToggleParallel}
            onToggleParallel={() => onToggleParallel(entry.id)}
            onRemove={() => onRemoveEntry(entry.id)}
            onPointerDown={handlePointerDown}
        />
    );
});

interface InsertionCursorProps {
    index: number;
    label: string;
    store: InsertionCursorStore;
    onChange: (index: number) => void;
}

const InsertionCursor = React.memo(function InsertionCursor({ index, label, store, onChange }: InsertionCursorProps) {
    const subscribe = React.useCallback((listener: () => void) => store.subscribe(index, listener), [store, index]);
    const getSnapshot = React.useCallback(() => store.isActive(index), [store, index]);
    const isActive = React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
    return (
        <Tooltip label={label} placement="top" openDelay={300}>
            <Box flex={`0 0 ${CURSOR_WIDTH}px`} alignSelf="stretch" position="relative">
                <Box
                    as="button"
                    type="button"
                    data-timeline-cursor="true"
                    aria-label={label}
                    aria-pressed={isActive}
                    position="absolute"
                    top="0"
                    bottom="0"
                    left="50%"
                    width="8px"
                    color={isActive ? 'blue.500' : 'gray.400'}
                    opacity={isActive ? 1 : 0.22}
                    cursor="text"
                    transform="translateX(-50%)"
                    transition="opacity 0.15s ease"
                    _hover={{ opacity: 1 }}
                    _focusVisible={{ opacity: 1, outline: '2px solid', outlineColor: 'blue.300' }}
                    onClick={() => onChange(index)}
                >
                    <Box
                        position="absolute"
                        top="6px"
                        bottom="6px"
                        left="50%"
                        width={isActive ? '3px' : '2px'}
                        bg="currentColor"
                        transform="translateX(-50%)"
                        borderRadius="full"
                    />
                    <Box
                        position="absolute"
                        top="6px"
                        left="50%"
                        width="12px"
                        height="3px"
                        bg="currentColor"
                        transform="translateX(-50%)"
                        borderRadius="full"
                    />
                    <Box
                        position="absolute"
                        bottom="6px"
                        left="50%"
                        width="12px"
                        height="3px"
                        bg="currentColor"
                        transform="translateX(-50%)"
                        borderRadius="full"
                    />
                </Box>
            </Box>
        </Tooltip>
    );
});

interface KeyframeSlotProps {
    label: string;
    isSelected: boolean;
    onSelect: () => void;
    onPointerDown?: (event: React.PointerEvent<HTMLElement>) => void;
    onContextMenu?: (e: React.MouseEvent) => void;
}

function KeyframeSlot({ label, isSelected, onSelect, onPointerDown, onContextMenu }: KeyframeSlotProps) {
    return (
        <Tooltip label={label} placement="top" openDelay={300}>
            <Flex
                data-timeline-card="true"
                as="button"
                type="button"
                onPointerDown={onPointerDown}
                onContextMenu={onContextMenu}
                onClick={onSelect}
                flex={`0 0 ${KEYFRAME_SLOT_WIDTH}px`}
                align="center"
                justify="center"
                borderWidth="1px"
                borderStyle="dashed"
                borderColor={isSelected ? 'purple.500' : 'purple.200'}
                borderRadius="md"
                bg={isSelected ? 'purple.50' : 'transparent'}
                cursor="pointer"
                _hover={{ borderColor: 'purple.400' }}
                aria-label={label}
                aria-pressed={isSelected}
                sx={{ touchAction: 'pan-y' }}
                userSelect="none"
            >
                <Box
                    width="8px"
                    height="8px"
                    transform="rotate(45deg)"
                    borderRadius="1px"
                    bg={isSelected ? 'purple.500' : 'purple.300'}
                />
            </Flex>
        </Tooltip>
    );
}

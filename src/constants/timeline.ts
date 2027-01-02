import { Id, LineId, NodeId } from './constants';
import { getTimelineOverlayModules, type TimelineOverlayModule } from './timeline-overlays';

export const TIMELINE_DOCUMENT_VERSION = 3;

export type TimelinePhase = 'enter' | 'exit';

export interface TimelineElementEntryBase {
    id: string;
    phase: TimelinePhase;
    showAnimation: boolean;
    /**
     * Start together with the first entry of the current parallel group instead of
     * after the previous entry ends. Only consecutive node/edge enter/exit entries
     * may set this; the group's first entry must leave it false.
     */
    withPrevious?: boolean;
    /** Overrides the element's look from the moment it enters, until a later keyframe. */
    appearance?: TimelineAppearanceSnapshot;
    /** Node only: the position where the element first appears. */
    x?: number;
    y?: number;
}

export type TimelineElementEntry =
    | (TimelineElementEntryBase & { kind: 'node'; refId: NodeId })
    | (TimelineElementEntryBase & { kind: 'edge'; refId: LineId });

/** Flat graphology attribute override captured at a keyframe, used for appearance interpolation. */
export interface TimelineAppearanceSnapshot {
    attrs: Record<string, unknown>;
}

export interface TimelineKeyframeEntry {
    id: string;
    kind: 'keyframe';
    refId: Id;
    x: number;
    y: number;
    appearance?: TimelineAppearanceSnapshot;
}

export type TimelinePausePosition = 'before' | 'after';

export interface TimelinePauseEntry {
    id: string;
    kind: 'pause';
    position: TimelinePausePosition;
    duration: number;
    refId?: never;
    phase?: never;
    showAnimation?: never;
}

/** Camera entries retarget the viewport: 'focus' follows elements, 'overview' fits everything visible. */
export type TimelineCameraMode = 'focus' | 'overview';

export const TIMELINE_CAMERA_SECONDS = 3;

export interface TimelineCameraEntry {
    id: string;
    kind: 'camera';
    mode: TimelineCameraMode;
    duration: number;
    /**
     * Authored framing for a focus camera. When present the viewport fits
     * `bounds` (recomputed from `refIds` when missing) instead of following
     * the last drawn element. Optional for compatibility with older v3 data.
     */
    target?: TimelineCameraTarget;
    refId?: never;
    phase?: never;
    showAnimation?: never;
}

export interface TimelineCameraTargetBounds {
    xMin: number;
    yMin: number;
    xMax: number;
    yMax: number;
}

/** Group-level viewport guarantee for a focus camera (parallel group framing). */
export interface TimelineCameraTarget {
    /** Elements the framing must contain. */
    refIds: Id[];
    /** Visual bounding box; recomputed from refIds when missing. */
    bounds?: TimelineCameraTargetBounds;
    /** Extra margin around the bounds as a ratio of their size (default 0.1). */
    paddingRatio?: number;
    /** Upper zoom limit; defaults to the document's settings.cameraZoom. */
    maxZoom?: number;
}

export type TimelineEntry = TimelineElementEntry | TimelineKeyframeEntry | TimelinePauseEntry | TimelineCameraEntry;

/**
 * Audio is deliberately kept out of the visual track so clips may overlap.
 * `startSlot`/`endSlot` are discrete cursor indices (0 = before the first entry,
 * track.length = after the last one), snapped to the centre of each insertion cursor.
 * `startTime`/`endTime`, when set, place clips at exact video times in seconds.
 */
export interface TimelineTimedEntry {
    id: string;
    kind: 'audio' | 'label';
    startSlot: number;
    endSlot: number;
    startTime?: number;
    endTime?: number;
    /** Initial label span in seconds, until its end is placed explicitly. */
    duration?: number;
}

export const TIMELINE_LABEL_DEFAULT_SECONDS = 15;

export interface TimelineAudioEntry extends TimelineTimedEntry {
    kind: 'audio';
    blobId: string;
    name: string;
    /** Seconds into the source material where the audible clip starts. */
    sourceStart?: number;
}

/** Text overlays occupy their own lane and never change the map animation schedule. */
export interface TimelineLabelEntry extends TimelineTimedEntry {
    kind: 'label';
    text: string;
}

export const TIMELINE_CAMERA_ZOOM_LEVELS = [1, 2, 4, 8, 16] as const;
/** 'auto' frames every cluster moment with the parallel-group viewport logic. */
export type TimelineCameraZoom = 'auto' | number;
export const isTimelineCameraZoom = (value: unknown): value is TimelineCameraZoom =>
    value === 'auto' || (typeof value === 'number' && Number.isFinite(value) && value > 0);

export type TimelineLengthUnit = 'km' | 'mi';

export interface TimelineSettings {
    speedMultiplier: number;
    cameraZoom: TimelineCameraZoom;
    autoChangeStationType: boolean;
}

export const DEFAULT_TIMELINE_SETTINGS: TimelineSettings = {
    speedMultiplier: 1,
    cameraZoom: 4,
    autoChangeStationType: true,
};

export interface TimelineDocument {
    version: typeof TIMELINE_DOCUMENT_VERSION;
    track: TimelineEntry[];
    audioTrack?: TimelineAudioEntry[];
    labelTrack?: TimelineLabelEntry[];
    settings?: TimelineSettings;
    overlayModules?: TimelineOverlayModule[];
    /** Drawing resources visible throughout playback, outside the enter/exit track. */
    fixedResources?: Id[];
}

export const getTimelineSettings = (document: TimelineDocument): TimelineSettings => {
    const settings = document.settings;
    return {
        speedMultiplier:
            typeof settings?.speedMultiplier === 'number' && Number.isFinite(settings.speedMultiplier)
                ? Math.max(0.5, Math.min(2, settings.speedMultiplier))
                : DEFAULT_TIMELINE_SETTINGS.speedMultiplier,
        cameraZoom: isTimelineCameraZoom(settings?.cameraZoom)
            ? settings.cameraZoom
            : DEFAULT_TIMELINE_SETTINGS.cameraZoom,
        autoChangeStationType:
            typeof settings?.autoChangeStationType === 'boolean'
                ? settings.autoChangeStationType
                : DEFAULT_TIMELINE_SETTINGS.autoChangeStationType,
    };
};

export const createEmptyTimelineDocument = (): TimelineDocument => ({
    version: TIMELINE_DOCUMENT_VERSION,
    track: [],
    settings: { ...DEFAULT_TIMELINE_SETTINGS },
    overlayModules: getTimelineOverlayModules({}),
    fixedResources: [],
});

export const isNodeTimelineEntry = (id: Id): id is NodeId => !id.startsWith('line_');

export const isElementEntry = (entry: TimelineEntry): entry is TimelineElementEntry =>
    entry.kind === 'node' || entry.kind === 'edge';

export const isKeyframeEntry = (entry: TimelineEntry): entry is TimelineKeyframeEntry => entry.kind === 'keyframe';

export const isPauseEntry = (entry: TimelineEntry): entry is TimelinePauseEntry => entry.kind === 'pause';

export const isCameraEntry = (entry: TimelineEntry): entry is TimelineCameraEntry => entry.kind === 'camera';
export const isAudioEntry = (entry: TimelineAudioEntry): entry is TimelineAudioEntry => entry.kind === 'audio';

/**
 * Camera entries only make sense as an alternating overview/focus sequence.
 * A focus needs an overview before it and may not follow another focus; an
 * overview after a focus may not follow another overview. Entries that break
 * these rules are disabled: shown greyed out, given no time and skipped.
 */
export const getDisabledCameraEntryIds = (track: readonly TimelineEntry[]): Set<string> => {
    const disabled = new Set<string>();
    let lastOverviewIndex = -1;
    let lastFocusIndex = -1;
    track.forEach((entry, index) => {
        if (!isCameraEntry(entry)) return;
        if (entry.mode === 'focus') {
            const hasFocusSinceOverview = track.some(
                (item, itemIndex) =>
                    itemIndex > lastOverviewIndex && itemIndex < index && isCameraEntry(item) && item.mode === 'focus'
            );
            if (lastOverviewIndex < 0 || hasFocusSinceOverview) disabled.add(entry.id);
            lastFocusIndex = index;
        } else {
            const hasOverviewSinceFocus = track.some(
                (item, itemIndex) =>
                    itemIndex > lastFocusIndex && itemIndex < index && isCameraEntry(item) && item.mode === 'overview'
            );
            if (lastFocusIndex >= 0 && hasOverviewSinceFocus) disabled.add(entry.id);
            lastOverviewIndex = index;
        }
    });
    return disabled;
};

/** A parallel group: a consecutive run of element entries sharing one start time. */
export interface TimelineParallelGroup {
    /** Track index of the group's first entry (withPrevious=false). */
    leaderIndex: number;
    /** Track indexes of every member in track order, leader included. */
    memberIndexes: number[];
}

/**
 * Explicit parallel groups from `withPrevious` flags. A group is a run of
 * consecutive element entries; every member after the first must carry
 * `withPrevious: true` and be a station node. Pauses, cameras and keyframes
 * always break a group. The legacy implicit overlap of a node enter followed
 * by an edge enter is handled by the scheduler, not here.
 */
export const isStationTimelineEntry = (entry: TimelineEntry): boolean =>
    isElementEntry(entry) && entry.kind === 'node' && entry.refId.startsWith('stn_');

/**
 * A follower may join the previous element's start time only when it is a
 * station (after any element) or a line block directly after another line
 * block. A line after a station/keyframe/camera is not allowed.
 */
export const canJoinParallelGroup = (entry: TimelineEntry, previous: TimelineEntry | undefined): boolean => {
    if (!previous || !isElementEntry(entry) || !isElementEntry(previous)) return false;
    if (isStationTimelineEntry(entry)) return true;
    return entry.kind === 'edge' && previous.kind === 'edge';
};

export const getTimelineParallelGroups = (track: readonly TimelineEntry[]): TimelineParallelGroup[] => {
    const groups: TimelineParallelGroup[] = [];
    let current: TimelineParallelGroup | undefined;
    track.forEach((entry, index) => {
        if (!isElementEntry(entry)) {
            current = undefined;
            return;
        }
        // Only station entries and line-after-line may join a previous group.
        if (entry.withPrevious === true && canJoinParallelGroup(entry, track[index - 1]) && current) {
            current.memberIndexes.push(index);
        } else {
            current = { leaderIndex: index, memberIndexes: [index] };
            groups.push(current);
        }
    });
    return groups;
};

export type TimelineParallelIssue = 'leader-with-previous' | 'broken-chain' | 'same-element-in-group' | 'non-station';

/**
 * Entries whose `withPrevious` flag cannot be honoured: a group's first entry
 * must not carry it, a flag after a pause/camera/keyframe has no anchor, and
 * one element may not enter and exit inside the same group. Callers refuse or
 * report these instead of silently reordering playback.
 */
export const getInvalidParallelEntryIds = (track: readonly TimelineEntry[]): Map<string, TimelineParallelIssue> => {
    const issues = new Map<string, TimelineParallelIssue>();
    track.forEach((entry, index) => {
        if (isElementEntry(entry)) {
            // Camera/keyframe/pause/audio flags are stripped by the normalizer;
            // line/other node entries cannot join a station parallel group.
            const previous = track[index - 1];
            // A flag with no element anchor is a broken leader (reported below);
            // a flag after an element but in an invalid combination is non-station.
            if (
                entry.withPrevious === true &&
                previous &&
                isElementEntry(previous) &&
                !canJoinParallelGroup(entry, previous)
            ) {
                issues.set(entry.id, 'non-station');
            }
            return;
        }
        if ((entry as { withPrevious?: unknown }).withPrevious !== undefined) {
            issues.set(entry.id, 'broken-chain');
        }
    });
    for (const group of getTimelineParallelGroups(track)) {
        const members = group.memberIndexes.map(memberIndex => track[memberIndex] as TimelineElementEntry);
        if (members[0].withPrevious === true) {
            issues.set(members[0].id, issues.get(members[0].id) ?? 'leader-with-previous');
        }
        const refIds = new Set<string>();
        for (const member of members) {
            if (refIds.has(member.refId)) issues.set(member.id, 'same-element-in-group');
            refIds.add(member.refId);
        }
    }
    return issues;
};

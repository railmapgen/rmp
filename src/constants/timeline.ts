import { Id, LineId, NodeId } from './constants';
import { getTimelineOverlayModules, type TimelineOverlayModule } from './timeline-overlays';

export const TIMELINE_DOCUMENT_VERSION = 3;

export type TimelinePhase = 'enter' | 'exit';

export interface TimelineElementEntryBase {
    id: string;
    phase: TimelinePhase;
    showAnimation: boolean;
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
    refId?: never;
    phase?: never;
    showAnimation?: never;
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
export type TimelineCameraZoom = (typeof TIMELINE_CAMERA_ZOOM_LEVELS)[number];
export const isTimelineCameraZoom = (value: unknown): value is TimelineCameraZoom =>
    typeof value === 'number' && TIMELINE_CAMERA_ZOOM_LEVELS.includes(value as TimelineCameraZoom);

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

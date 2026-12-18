import { MonoColour } from '@railmapgen/rmg-palette-resources';
import { MultiDirectedGraph } from 'graphology';
import { nanoid } from 'nanoid';
import {
    CityCode,
    EdgeAttributes,
    GraphAttributes,
    Id,
    LineId,
    NodeAttributes,
    NodeId,
    Theme,
} from '../constants/constants';
import {
    createEmptyTimelineDocument,
    getTimelineParallelGroups,
    getTimelineSettings,
    isCameraEntry,
    isElementEntry,
    isNodeTimelineEntry,
    isPauseEntry,
    TimelineDocument,
    TimelineAudioEntry,
    TimelineCameraEntry,
    TimelineCameraMode,
    TimelineLabelEntry,
    TIMELINE_CAMERA_SECONDS,
    TIMELINE_LABEL_DEFAULT_SECONDS,
    TimelineAppearanceSnapshot,
    TimelineCameraTarget,
    TimelineCameraTargetBounds,
    TimelineElementEntry,
    TimelineEntry,
    TimelineKeyframeEntry,
    TimelinePauseEntry,
    TimelinePausePosition,
    TimelinePhase,
    TimelineSettings,
    TIMELINE_DOCUMENT_VERSION,
} from '../constants/timeline';
import {
    createTimelineOverlayModule,
    getTimelineOverlayModules,
    TimelineOverlayModule,
    TimelineOverlayRegion,
} from '../constants/timeline-overlays';
import { getStationRangeMapping, getThemeKey } from './line-definitions';
import { normalizeAppearanceSnapshot, snapshotFromGraph } from './timeline-appearance';

type TimelineGraph = MultiDirectedGraph<NodeAttributes, EdgeAttributes, GraphAttributes>;

/** Move at a region-local insertion index; callers commit only after the drop completes. */
export const moveTimelineOverlayModule = (
    modules: readonly TimelineOverlayModule[],
    id: string,
    region: TimelineOverlayRegion,
    index: number,
    isSubscriber: boolean
): TimelineOverlayModule[] => {
    const module = modules.find(item => item.id === id);
    if (!module || (region === 'top-right' && !isSubscriber)) return [...modules];
    const remaining = modules.filter(item => item.id !== id);
    const siblings = remaining.filter(item => item.region === region);
    const target = siblings[Math.max(0, Math.min(siblings.length, index))];
    const position = target
        ? remaining.findIndex(item => item.id === target.id)
        : siblings.length
          ? remaining.findIndex(item => item.id === siblings[siblings.length - 1].id) + 1
          : remaining.length;
    return [...remaining.slice(0, position), { ...module, region }, ...remaining.slice(position)];
};

export interface TimelineCoverage {
    missingNodeIds: NodeId[];
    missingEdgeIds: LineId[];
    missingIds: Id[];
    missingNodeCount: number;
    missingEdgeCount: number;
    isComplete: boolean;
}

const getNodePrimaryName = (graph: TimelineGraph, nodeId: NodeId): string => {
    if (!graph.hasNode(nodeId)) return nodeId;

    const type = graph.getNodeAttribute(nodeId, 'type');
    const attrs = graph.getNodeAttribute(nodeId, type) as Record<string, unknown> | undefined;

    if (Array.isArray(attrs?.names) && typeof attrs.names[0] === 'string' && attrs.names[0].trim()) {
        return attrs.names[0];
    }
    if (typeof attrs?.content === 'string' && attrs.content.trim()) {
        return attrs.content;
    }

    return type;
};

export const createTimelineEntry = (refId: Id, phase: TimelinePhase = 'enter'): TimelineElementEntry => {
    return isNodeTimelineEntry(refId)
        ? { id: `timeline_${nanoid(10)}`, kind: 'node', refId, phase, showAnimation: true }
        : { id: `timeline_${nanoid(10)}`, kind: 'edge', refId, phase, showAnimation: true };
};

export const insertTimelineLabel = (doc: TimelineDocument, text: string, index: number): TimelineDocument => {
    const startSlot = Math.max(0, Math.min(index, doc.track.length - 1));
    return {
        ...doc,
        labelTrack: [
            ...(doc.labelTrack ?? []),
            {
                id: `timeline_${nanoid(10)}`,
                kind: 'label',
                text,
                startSlot,
                endSlot: startSlot + 1,
                duration: TIMELINE_LABEL_DEFAULT_SECONDS,
            },
        ],
    };
};

export const insertTimelineExitEntry = (
    doc: TimelineDocument,
    refId: Id,
    index: number
): { document: TimelineDocument; cursor: number } => {
    if (doc.fixedResources?.includes(refId)) return { document: doc, cursor: index };
    const enterIndex = doc.track.findIndex(
        entry => isElementEntry(entry) && entry.refId === refId && entry.phase === 'enter'
    );
    if (
        enterIndex === -1 ||
        doc.track.some(entry => isElementEntry(entry) && entry.refId === refId && entry.phase === 'exit')
    ) {
        return { document: doc, cursor: index };
    }

    const insertionIndex = Math.max(0, Math.min(index, doc.track.length));
    const lastKeyframeIndex = doc.track.findLastIndex(entry => entry.kind === 'keyframe' && entry.refId === refId);
    const targetIndex = Math.max(insertionIndex, enterIndex + 1, lastKeyframeIndex + 1);
    const track = [...doc.track];
    track.splice(targetIndex, 0, createTimelineEntry(refId, 'exit'));

    return {
        document: { ...doc, track },
        cursor: targetIndex + 1,
    };
};

export const createKeyframeEntry = (
    graph: TimelineGraph,
    refId: Id,
    position?: { x: number; y: number }
): TimelineKeyframeEntry => {
    const center = position ?? getTimelineElementCenter(graph, refId) ?? { x: 0, y: 0 };
    return {
        id: `timeline_${nanoid(10)}`,
        kind: 'keyframe',
        refId,
        x: center.x,
        y: center.y,
        // Capture the element's current look so this keyframe is a complete appearance anchor.
        appearance: snapshotFromGraph(graph, refId),
    };
};

export const createPauseEntry = (position: TimelinePausePosition, duration = 1): TimelinePauseEntry => ({
    id: `timeline_${nanoid(10)}`,
    kind: 'pause',
    position,
    duration,
});

export const insertTimelinePause = (
    doc: TimelineDocument,
    position: TimelinePausePosition,
    index: number
): { document: TimelineDocument; cursor: number } => {
    const insertionIndex = Math.max(0, Math.min(index, doc.track.length));
    const track = [...doc.track];
    track.splice(insertionIndex, 0, createPauseEntry(position));
    return { document: { ...doc, track }, cursor: insertionIndex + 1 };
};

export const createCameraEntry = (mode: TimelineCameraMode): TimelineCameraEntry => ({
    id: `timeline_${nanoid(10)}`,
    kind: 'camera',
    mode,
    duration: TIMELINE_CAMERA_SECONDS,
});

export const insertTimelineCamera = (
    doc: TimelineDocument,
    mode: TimelineCameraMode,
    index: number
): { document: TimelineDocument; cursor: number } => {
    const insertionIndex = Math.max(0, Math.min(index, doc.track.length));
    const track = [...doc.track];
    track.splice(insertionIndex, 0, createCameraEntry(mode));
    return { document: { ...doc, track }, cursor: insertionIndex + 1 };
};

export const updateKeyframePosition = (
    doc: TimelineDocument,
    entryId: string,
    x: number,
    y: number
): TimelineDocument => ({
    ...doc,
    track: doc.track.map(entry => (entry.id === entryId && entry.kind === 'keyframe' ? { ...entry, x, y } : entry)),
});

export const updateKeyframeAppearance = (
    doc: TimelineDocument,
    entryId: string,
    appearance: TimelineAppearanceSnapshot
): TimelineDocument => ({
    ...doc,
    track: doc.track.map(entry =>
        entry.id === entryId && entry.kind === 'keyframe' ? { ...entry, appearance } : entry
    ),
});

/** Enter blocks anchor the element's look at the moment it appears. */
export const updateElementEntryAppearance = (
    doc: TimelineDocument,
    entryId: string,
    appearance: TimelineAppearanceSnapshot
): TimelineDocument => ({
    ...doc,
    track: doc.track.map(entry => (entry.id === entryId && isElementEntry(entry) ? { ...entry, appearance } : entry)),
});

/** Node enter blocks carry the position where the element first appears. */
export const updateElementEntryPosition = (
    doc: TimelineDocument,
    entryId: string,
    x: number,
    y: number
): TimelineDocument => ({
    ...doc,
    track: doc.track.map(entry => (entry.id === entryId && entry.kind === 'node' ? { ...entry, x, y } : entry)),
});

/**
 * Insert a keyframe for `refId` at the given cursor index.
 * A station must enter the frame before it can be keyframed, so the enter entry
 * is added first when it is missing from the track.
 */
export const insertKeyframeEntry = (
    doc: TimelineDocument,
    graph: TimelineGraph,
    refId: Id,
    index: number
): { document: TimelineDocument; cursor: number } => {
    const insertionIndex = Math.max(0, Math.min(index, doc.track.length));
    const track = [...doc.track];
    let cursor = insertionIndex;

    const enterIndex = track.findIndex(
        entry => isElementEntry(entry) && entry.refId === refId && entry.phase === 'enter'
    );
    if (enterIndex === -1 && !doc.fixedResources?.includes(refId)) {
        track.splice(cursor, 0, createTimelineEntry(refId));
        cursor += 1;
    } else {
        cursor = Math.max(cursor, enterIndex + 1);
    }
    const exitIndex = track.findIndex(
        entry => isElementEntry(entry) && entry.refId === refId && entry.phase === 'exit'
    );
    if (exitIndex !== -1) cursor = Math.min(cursor, exitIndex);
    // Two keyframes for the same element that sit next to each other resolve to the same
    // timestamp, so the later one silently overwrites the earlier. Append in that case so
    // the new keyframe still gets a distinct point in the timeline.
    const isSameElementKeyframe = (entry?: TimelineEntry) => entry?.kind === 'keyframe' && entry.refId === refId;
    if (isSameElementKeyframe(track[cursor - 1]) || isSameElementKeyframe(track[cursor])) cursor = track.length;
    track.splice(cursor, 0, createKeyframeEntry(graph, refId));

    return { document: { ...doc, track }, cursor };
};

export const insertTimelineEntry = (doc: TimelineDocument, refId: Id, index: number): TimelineDocument => {
    if (doc.fixedResources?.includes(refId)) return doc;
    if (doc.track.some(entry => isElementEntry(entry) && entry.refId === refId)) return doc;

    const insertionIndex = Math.max(0, Math.min(index, doc.track.length));
    const track = [...doc.track];
    track.splice(insertionIndex, 0, createTimelineEntry(refId));

    return {
        ...doc,
        track,
    };
};

export const appendTimelineEntry = (doc: TimelineDocument, refId: Id): TimelineDocument => {
    return insertTimelineEntry(doc, refId, doc.track.length);
};

export const normalizeTimelineFixedResources = (value: unknown): Id[] =>
    Array.isArray(value)
        ? [...new Set(value.filter((id): id is Id => typeof id === 'string' && /^(stn_|misc_node_|line_).+/.test(id)))]
        : [];

/** Retain clip anchors at the same insertion boundaries when visual entries disappear. */
export const filterTimelineTrack = (
    doc: TimelineDocument,
    predicate: (entry: TimelineEntry, index: number) => boolean
): TimelineDocument => {
    const retainedBefore = [0];
    const track = doc.track.filter((entry, index) => {
        const keep = predicate(entry, index);
        retainedBefore.push(retainedBefore[index] + Number(keep));
        return keep;
    });
    if (track.length === doc.track.length) return doc;
    const mapSlot = (slot: number) =>
        retainedBefore[Math.max(0, Math.min(doc.track.length, Number.isFinite(slot) ? Math.round(slot) : 0))];
    const rebase = <T extends TimelineAudioEntry | TimelineLabelEntry>(entries: T[] | undefined): T[] | undefined =>
        entries?.map(entry => {
            const startSlot = mapSlot(entry.startSlot);
            return { ...entry, startSlot, endSlot: Math.max(startSlot, mapSlot(entry.endSlot)) };
        });
    const audioTrack = rebase(doc.audioTrack);
    const labelTrack = rebase(doc.labelTrack);
    return { ...doc, track, ...(audioTrack ? { audioTrack } : {}), ...(labelTrack ? { labelTrack } : {}) };
};

/** Selecting fixed resources is one undoable edit; deselection does not recreate earlier track cards. */
export const setTimelineFixedResources = (doc: TimelineDocument, ids: Iterable<Id>): TimelineDocument => {
    const fixedResources = normalizeTimelineFixedResources([...ids]);
    const fixed = new Set(fixedResources);
    return filterTimelineTrack({ ...doc, fixedResources }, entry => !isElementEntry(entry) || !fixed.has(entry.refId));
};

export const removeTimelineEntry = (doc: TimelineDocument, entryId: string): TimelineDocument => {
    const removedEntry = doc.track.find(entry => entry.id === entryId);
    if (!removedEntry) return doc;

    // Exit phases and keyframes depend on the enter card and are removed in the same undoable edit.
    const removeDependents = isElementEntry(removedEntry) && removedEntry.phase === 'enter';
    return filterTimelineTrack(doc, entry =>
        removeDependents ? isPauseEntry(entry) || entry.refId !== removedEntry.refId : entry.id !== entryId
    );
};

const isElementPlacementValid = (
    track: TimelineEntry[],
    entry: TimelineEntry,
    fixedResources: readonly Id[] = []
): boolean => {
    if (isPauseEntry(entry) || isCameraEntry(entry)) return true;

    let visible = fixedResources.includes(entry.refId);
    for (const candidate of track) {
        if (isPauseEntry(candidate) || isCameraEntry(candidate)) continue;
        if (candidate.refId !== entry.refId) continue;
        if (isElementEntry(candidate) && candidate.phase === 'enter') visible = true;
        else {
            if (!visible) return false;
            if (isElementEntry(candidate)) visible = false;
        }
    }

    return true;
};

export const moveTimelineEntry = (doc: TimelineDocument, fromIndex: number, toIndex: number): TimelineDocument => {
    if (fromIndex === toIndex || fromIndex < 0 || toIndex < 0) return doc;
    if (fromIndex >= doc.track.length || toIndex >= doc.track.length) return doc;

    const track = [...doc.track];
    const [entry] = track.splice(fromIndex, 1);
    track.splice(toIndex, 0, entry);
    if (!isElementPlacementValid(track, entry, doc.fixedResources)) return doc;

    return {
        ...doc,
        track,
    };
};

/** Moves a block of selected entries together, preserving their relative order. */
export const moveTimelineEntries = (
    doc: TimelineDocument,
    entryIds: Iterable<string>,
    insertAt: number
): TimelineDocument => {
    const selected = new Set(entryIds);
    const block = doc.track.filter(entry => selected.has(entry.id));
    if (!block.length) return doc;

    const remaining = doc.track.filter(entry => !selected.has(entry.id));
    const at = Math.max(0, Math.min(insertAt, remaining.length));
    const track = [...remaining.slice(0, at), ...block, ...remaining.slice(at)];

    if (track.every((entry, index) => entry === doc.track[index])) return doc;
    if (!block.every(entry => isElementPlacementValid(track, entry, doc.fixedResources))) return doc;

    return {
        ...doc,
        track,
    };
};

interface RawTimelineEntry {
    id?: unknown;
    kind?: unknown;
    refId?: unknown;
    phase?: unknown;
    showAnimation?: unknown;
    withPrevious?: unknown;
    x?: unknown;
    y?: unknown;
    appearance?: unknown;
    position?: unknown;
    duration?: unknown;
    mode?: unknown;
    target?: unknown;
}

/** Keys owned by the timeline model per entry kind; everything else rides along untouched. */
const ENTRY_KNOWN_KEYS: Record<string, Set<string>> = {
    pause: new Set(['id', 'kind', 'position', 'duration']),
    camera: new Set(['id', 'kind', 'mode', 'duration', 'target']),
    keyframe: new Set(['id', 'kind', 'refId', 'x', 'y', 'appearance']),
    node: new Set(['id', 'kind', 'refId', 'phase', 'showAnimation', 'withPrevious', 'appearance', 'x', 'y']),
    edge: new Set(['id', 'kind', 'refId', 'phase', 'showAnimation', 'withPrevious', 'appearance']),
};

/**
 * Re-attach fields the normalizer does not model yet (beta v3 documents, future
 * versions) so a load/save round trip never silently drops data.
 */
const preserveUnknownFields = <T extends object>(raw: RawTimelineEntry, known: Set<string>, parsed: T): T => {
    const unknown: Record<string, unknown> = {};
    let found = false;
    for (const key of Object.keys(raw)) {
        if (!known.has(key)) {
            unknown[key] = (raw as Record<string, unknown>)[key];
            found = true;
        }
    }
    return found ? ({ ...parsed, ...unknown } as T) : parsed;
};

const normalizeCameraTargetBounds = (value: unknown): TimelineCameraTargetBounds | undefined => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
    const raw = value as Record<string, unknown>;
    const corners = ['xMin', 'yMin', 'xMax', 'yMax'].map(key => raw[key]);
    if (!corners.every(corner => typeof corner === 'number' && Number.isFinite(corner))) return undefined;
    const [xMin, yMin, xMax, yMax] = corners as number[];
    if (xMin > xMax || yMin > yMax) return undefined;
    return { xMin, yMin, xMax, yMax };
};

/** Field-driven target normalization; missing/invalid fields fall back to legacy focus. */
const normalizeCameraTarget = (value: unknown): TimelineCameraTarget | undefined => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
    const raw = value as Record<string, unknown>;
    const refIds = Array.isArray(raw.refIds)
        ? raw.refIds.filter((id): id is Id => typeof id === 'string' && id.length > 0)
        : [];
    const bounds = normalizeCameraTargetBounds(raw.bounds);
    if (!refIds.length && !bounds) return undefined;
    const paddingRatio =
        typeof raw.paddingRatio === 'number' &&
        Number.isFinite(raw.paddingRatio) &&
        raw.paddingRatio >= 0 &&
        raw.paddingRatio <= 1
            ? raw.paddingRatio
            : undefined;
    const maxZoom =
        typeof raw.maxZoom === 'number' && Number.isFinite(raw.maxZoom) && raw.maxZoom > 0 ? raw.maxZoom : undefined;
    return {
        refIds,
        ...(bounds ? { bounds } : {}),
        ...(paddingRatio !== undefined ? { paddingRatio } : {}),
        ...(maxZoom !== undefined ? { maxZoom } : {}),
    };
};

const normalizeTimelineEntry = (entry?: RawTimelineEntry): TimelineEntry | undefined => {
    if (!entry || typeof entry.id !== 'string') return undefined;

    if (entry.kind === 'pause') {
        const position = entry.position === 'after' ? 'after' : entry.position === 'before' ? 'before' : undefined;
        if (!position || typeof entry.duration !== 'number' || !Number.isFinite(entry.duration)) return undefined;
        return preserveUnknownFields(entry, ENTRY_KNOWN_KEYS.pause, {
            id: entry.id,
            kind: 'pause',
            position,
            duration: Math.max(0, entry.duration),
        } satisfies TimelineEntry);
    }

    if (entry.kind === 'camera') {
        const mode: TimelineCameraMode | undefined =
            entry.mode === 'overview' ? 'overview' : entry.mode === 'focus' ? 'focus' : undefined;
        if (!mode || typeof entry.duration !== 'number' || !Number.isFinite(entry.duration) || entry.duration <= 0)
            return undefined;
        const target = normalizeCameraTarget(entry.target);
        return preserveUnknownFields(entry, ENTRY_KNOWN_KEYS.camera, {
            id: entry.id,
            kind: 'camera',
            mode,
            duration: entry.duration,
            ...(target ? { target } : {}),
        } satisfies TimelineEntry);
    }

    if (typeof entry.refId !== 'string') return undefined;

    if (entry.kind === 'keyframe') {
        if (typeof entry.x !== 'number' || !Number.isFinite(entry.x)) return undefined;
        if (typeof entry.y !== 'number' || !Number.isFinite(entry.y)) return undefined;
        const appearance = normalizeAppearanceSnapshot(entry.appearance);
        return preserveUnknownFields(entry, ENTRY_KNOWN_KEYS.keyframe, {
            id: entry.id,
            kind: 'keyframe',
            refId: entry.refId as Id,
            x: entry.x,
            y: entry.y,
            ...(appearance ? { appearance } : {}),
        } satisfies TimelineEntry);
    }

    if (entry.kind === 'node' || entry.kind === 'edge') {
        const phase = entry.phase === 'exit' ? ('exit' as const) : ('enter' as const);
        const showAnimation = entry.showAnimation !== false;
        const withPrevious = entry.withPrevious === true;
        const appearance = normalizeAppearanceSnapshot(entry.appearance);
        const base = {
            id: entry.id,
            phase,
            showAnimation,
            ...(withPrevious ? { withPrevious: true } : {}),
            ...(appearance ? { appearance } : {}),
        };
        if (entry.kind === 'node') {
            const x = typeof entry.x === 'number' && Number.isFinite(entry.x) ? entry.x : undefined;
            const y = typeof entry.y === 'number' && Number.isFinite(entry.y) ? entry.y : undefined;
            return preserveUnknownFields(entry, ENTRY_KNOWN_KEYS.node, {
                ...base,
                kind: 'node',
                refId: entry.refId as NodeId,
                ...(x !== undefined && y !== undefined ? { x, y } : {}),
            } satisfies TimelineEntry);
        }
        return preserveUnknownFields(entry, ENTRY_KNOWN_KEYS.edge, {
            ...base,
            kind: 'edge',
            refId: entry.refId as LineId,
        } satisfies TimelineEntry);
    }

    return undefined;
};

export type TimelineDocumentLike = Partial<
    Omit<TimelineDocument, 'track' | 'version' | 'overlayModules' | 'fixedResources' | 'settings'>
> & {
    track?: unknown;
    version?: number;
    overlayModules?: unknown;
    fixedResources?: unknown;
    settings?: unknown;
};

/** Sequential content migrations, independent of the painter's save versions. */
export const TIMELINE_DOCUMENT_UPGRADE_COLLECTION: Record<number, (doc: TimelineDocumentLike) => TimelineDocumentLike> =
    {
        1: doc => {
            const modules: TimelineOverlayModule[] = [];
            if (!Array.isArray(doc.overlayModules)) {
                const settings =
                    doc.settings && typeof doc.settings === 'object' ? (doc.settings as Record<string, unknown>) : {};
                if (settings.showYear === true)
                    modules.push(createTimelineOverlayModule('date', 'top-left', 'timeline_overlay_legacy_date'));
                if (settings.showLineName === true)
                    modules.push(
                        createTimelineOverlayModule('line-identity', 'top-left', 'timeline_overlay_legacy_line')
                    );
                if (settings.showLineLength === true) {
                    const length = createTimelineOverlayModule(
                        'line-length',
                        'top-left',
                        'timeline_overlay_legacy_length'
                    );
                    length.settings.unit = settings.lineLengthUnit === 'mi' ? 'mi' : 'km';
                    modules.push(length);
                }
            }
            return {
                ...doc,
                version: 2,
                settings: getTimelineSettings({
                    version: TIMELINE_DOCUMENT_VERSION,
                    track: [],
                    settings: doc.settings as TimelineSettings | undefined,
                }),
                overlayModules: [...modules, ...getTimelineOverlayModules(doc)],
            };
        },
        2: doc => ({ ...doc, version: 3 }),
    };

export const upgradeTimelineDocument = (source: TimelineDocumentLike): TimelineDocumentLike => {
    let doc = source;
    let version = doc.version ?? 1;
    if (!Number.isInteger(version) || version < 1 || version > TIMELINE_DOCUMENT_VERSION) {
        throw new Error(`Unsupported Timeline document version: ${version}`);
    }
    while (version < TIMELINE_DOCUMENT_VERSION) {
        const upgrade = TIMELINE_DOCUMENT_UPGRADE_COLLECTION[version];
        if (!upgrade) throw new Error(`Unsupported Timeline document version: ${version}`);
        doc = upgrade(doc);
        const nextVersion = doc.version;
        if (nextVersion === undefined || nextVersion <= version) throw new Error('Invalid Timeline document upgrade');
        version = nextVersion;
    }
    return doc;
};

export const normalizeTimelineDocument = (source?: TimelineDocumentLike | null): TimelineDocument => {
    if (!source) return createEmptyTimelineDocument();
    const doc = upgradeTimelineDocument(source);
    if (!Array.isArray(doc.track)) return createEmptyTimelineDocument();

    const raw = doc as unknown as Record<string, unknown>;
    const documentKnownKeys = new Set([
        'version',
        'track',
        'audioTrack',
        'labelTrack',
        'settings',
        'overlayModules',
        'fixedResources',
    ]);
    const unknownDocumentFields: Record<string, unknown> = {};
    for (const key of Object.keys(raw)) {
        if (!documentKnownKeys.has(key)) unknownDocumentFields[key] = raw[key];
    }

    const normalized: TimelineDocument = {
        version: TIMELINE_DOCUMENT_VERSION,
        track: (doc.track as RawTimelineEntry[])
            .map(entry => normalizeTimelineEntry(entry))
            .filter((entry): entry is TimelineEntry => !!entry),
        overlayModules: getTimelineOverlayModules(doc),
        fixedResources: normalizeTimelineFixedResources(doc.fixedResources),
        ...(Object.keys(unknownDocumentFields).length ? unknownDocumentFields : {}),
    } as TimelineDocument;
    if (doc.settings && typeof doc.settings === 'object') {
        normalized.settings = getTimelineSettings({ ...normalized, settings: doc.settings as TimelineSettings });
    }
    const audioTrack = (doc as { audioTrack?: unknown }).audioTrack;
    if (Array.isArray(audioTrack)) {
        normalized.audioTrack = audioTrack
            .filter((entry): entry is TimelineAudioEntry => {
                if (!entry || typeof entry !== 'object') return false;
                const candidate = entry as Partial<TimelineAudioEntry>;
                return (
                    candidate.kind === 'audio' &&
                    typeof candidate.id === 'string' &&
                    typeof candidate.blobId === 'string' &&
                    typeof candidate.name === 'string' &&
                    typeof candidate.startSlot === 'number' &&
                    Number.isFinite(candidate.startSlot) &&
                    typeof candidate.endSlot === 'number' &&
                    Number.isFinite(candidate.endSlot) &&
                    candidate.startSlot >= 0 &&
                    candidate.endSlot >= candidate.startSlot
                );
            })
            .map(entry => {
                const normalizedEntry = {
                    ...entry,
                    startSlot: Math.round(entry.startSlot),
                    endSlot: Math.round(entry.endSlot),
                };
                if (typeof entry.startTime !== 'number' || !Number.isFinite(entry.startTime) || entry.startTime < 0) {
                    delete normalizedEntry.startTime;
                }
                if (typeof entry.endTime !== 'number' || !Number.isFinite(entry.endTime) || entry.endTime < 0) {
                    delete normalizedEntry.endTime;
                } else if (normalizedEntry.startTime !== undefined) {
                    normalizedEntry.endTime = Math.max(normalizedEntry.startTime, entry.endTime);
                }
                if (
                    typeof entry.sourceStart === 'number' &&
                    Number.isFinite(entry.sourceStart) &&
                    entry.sourceStart >= 0
                ) {
                    normalizedEntry.sourceStart = entry.sourceStart;
                } else {
                    delete normalizedEntry.sourceStart;
                }
                return normalizedEntry;
            });
    }
    const labelTrack = (doc as { labelTrack?: unknown }).labelTrack;
    if (Array.isArray(labelTrack)) {
        normalized.labelTrack = labelTrack
            .filter((entry): entry is TimelineLabelEntry => {
                if (!entry || typeof entry !== 'object') return false;
                const candidate = entry as Partial<TimelineLabelEntry>;
                return (
                    candidate.kind === 'label' &&
                    typeof candidate.id === 'string' &&
                    typeof candidate.text === 'string' &&
                    typeof candidate.startSlot === 'number' &&
                    Number.isFinite(candidate.startSlot) &&
                    candidate.startSlot >= 0 &&
                    typeof candidate.endSlot === 'number' &&
                    Number.isFinite(candidate.endSlot) &&
                    candidate.endSlot >= candidate.startSlot
                );
            })
            .map(entry => {
                const clip: TimelineLabelEntry = {
                    id: entry.id,
                    kind: 'label',
                    text: entry.text,
                    startSlot: Math.round(entry.startSlot),
                    endSlot: Math.round(entry.endSlot),
                };
                if (typeof entry.startTime === 'number' && Number.isFinite(entry.startTime) && entry.startTime >= 0)
                    clip.startTime = entry.startTime;
                if (typeof entry.duration === 'number' && Number.isFinite(entry.duration) && entry.duration > 0)
                    clip.duration = entry.duration;
                if (typeof entry.endTime === 'number' && Number.isFinite(entry.endTime) && entry.endTime >= 0)
                    clip.endTime = Math.max(clip.startTime ?? 0, entry.endTime);
                return clip;
            });
    }
    return setTimelineFixedResources(normalized, normalized.fixedResources ?? []);
};

export const getTimelineCoverage = (graph: TimelineGraph, doc: TimelineDocument): TimelineCoverage => {
    const addedRefs = new Set<Id>([
        ...(doc.fixedResources ?? []),
        ...doc.track.filter(isElementEntry).map(entry => entry.refId),
    ]);
    const missingNodeIds = graph.nodes().filter(node => !addedRefs.has(node as NodeId)) as NodeId[];
    const missingEdgeIds = graph.edges().filter(edge => !addedRefs.has(edge as LineId)) as LineId[];
    const missingIds = [...missingNodeIds, ...missingEdgeIds];

    return {
        missingNodeIds,
        missingEdgeIds,
        missingIds,
        missingNodeCount: missingNodeIds.length,
        missingEdgeCount: missingEdgeIds.length,
        isComplete: missingIds.length === 0,
    };
};

export const getTimelineEntryTitle = (graph: TimelineGraph, entry: TimelineEntry): string => {
    if (entry.kind === 'pause') return entry.position === 'before' ? 'Frame pause before' : 'Frame pause after';
    if (entry.kind === 'keyframe') {
        if (graph.hasNode(entry.refId)) return getNodePrimaryName(graph, entry.refId as NodeId);
        if (!graph.hasEdge(entry.refId)) return entry.refId;
        const [source, target] = graph.extremities(entry.refId) as [NodeId, NodeId];
        return `${getNodePrimaryName(graph, source)} -> ${getNodePrimaryName(graph, target)}`;
    }

    if (entry.kind === 'node') {
        return getNodePrimaryName(graph, entry.refId);
    }

    if (!graph.hasEdge(entry.refId)) return entry.refId ?? '';

    const [source, target] = graph.extremities(entry.refId) as [NodeId, NodeId];
    return `${getNodePrimaryName(graph, source)} -> ${getNodePrimaryName(graph, target)}`;
};

export const getTimelineEntrySubtitle = (graph: TimelineGraph, entry: TimelineEntry): string => {
    if (entry.kind === 'pause') return `${entry.duration}s`;
    if (entry.kind === 'keyframe') {
        if (!isNodeTimelineEntry(entry.refId)) {
            if (!graph.hasEdge(entry.refId)) return 'Missing edge';
            const attrs = graph.getEdgeAttributes(entry.refId);
            return `${attrs.style} / ${attrs.type}`;
        }
        return `${Math.round(entry.x * 100) / 100}, ${Math.round(entry.y * 100) / 100}`;
    }

    if (entry.kind === 'node') {
        if (!graph.hasNode(entry.refId)) return 'Missing node';
        return graph.getNodeAttribute(entry.refId, 'type');
    }

    if (!graph.hasEdge(entry.refId)) return 'Missing edge';
    const attrs = graph.getEdgeAttributes(entry.refId);
    return `${attrs.style} / ${attrs.type}`;
};

export const getTimelineEntryAccent = (graph: TimelineGraph, entry: TimelineEntry): string[] => {
    if (entry.kind === 'pause') return ['#805AD5'];
    if (entry.kind === 'keyframe') return ['#805AD5'];
    if (entry.kind === 'node' && entry.refId.startsWith('stn_')) return ['#c3e1f3'];
    if (entry.kind === 'node' && entry.refId.startsWith('misc_')) return ['#f3c3e1'];
    if (!graph.hasEdge(entry.refId)) return ['#718096'];

    const attrs = graph.getEdgeAttributes(entry.refId) as Record<string, any>;
    const styleAttrs = attrs[attrs.style] || {};

    if (attrs.style === 'dual-color' || attrs.style === 'mrt-tape-out') {
        const colorA = styleAttrs?.colorA?.[2] ?? '#000000';
        const colorB = styleAttrs?.colorB?.[2] ?? '#000000';
        return [colorA, colorB];
    }

    if (attrs.style === 'london-rail') {
        const colorBackground = styleAttrs?.colorBackground?.[2] ?? '#000000';
        const colorForeground = styleAttrs?.colorForeground?.[2] ?? '#000000';
        return [colorBackground, colorForeground];
    }

    if (attrs.style === 'generic') {
        const layers = styleAttrs?.layers;
        if (Array.isArray(layers) && layers.length > 0) {
            return layers.map((layer: any) => layer?.color?.[2] ?? '#000000');
        }
        return ['#000000'];
    }

    return [styleAttrs?.color?.[2] ?? styleAttrs?.colorA?.[2] ?? styleAttrs?.layers?.[0]?.color?.[2] ?? '#4A5568'];
};

export const getTimelineElementCenter = (graph: TimelineGraph, id: Id): { x: number; y: number } | undefined => {
    if (isNodeTimelineEntry(id)) {
        if (!graph.hasNode(id)) return undefined;
        return {
            x: graph.getNodeAttribute(id, 'x'),
            y: graph.getNodeAttribute(id, 'y'),
        };
    }

    if (!graph.hasEdge(id)) return undefined;

    const [source, target] = graph.extremities(id) as [NodeId, NodeId];
    return {
        x: (graph.getNodeAttribute(source, 'x') + graph.getNodeAttribute(target, 'x')) / 2,
        y: (graph.getNodeAttribute(source, 'y') + graph.getNodeAttribute(target, 'y')) / 2,
    };
};

export const getEdgeTheme = (graph: TimelineGraph, edgeId: LineId): Theme | undefined => {
    if (!graph.hasEdge(edgeId)) return undefined;
    const attrs = graph.getEdgeAttributes(edgeId) as Record<string, any>;
    const styleAttrs = attrs[attrs.style];
    return styleAttrs?.color ?? styleAttrs?.colorA ?? styleAttrs?.layers?.[0]?.color;
};

export const getEdgeColorString = (theme: Theme | undefined): string => {
    return theme ? theme[2] : '#000000';
};

const themeToStr = (theme: Theme | undefined) =>
    getThemeKey(theme ?? [CityCode.Other, 'other', '#000000', MonoColour.black]);

export const getEdgeThemeString = (graph: TimelineGraph, edgeId: LineId): string => {
    if (!graph.hasEdge(edgeId)) return 'unknown';

    const attrs = graph.getEdgeAttributes(edgeId) as Record<string, any>;
    const styleAttrs = attrs[attrs.style] || {};

    if (attrs.style === 'dual-color' || attrs.style === 'mrt-tape-out') {
        const strA = themeToStr(styleAttrs?.colorA);
        const strB = themeToStr(styleAttrs?.colorB);
        return [strA, strB].sort().join('::');
    }

    if (attrs.style === 'london-rail') {
        const strBg = themeToStr(styleAttrs?.colorBackground);
        const strFg = themeToStr(styleAttrs?.colorForeground);
        return [strBg, strFg].join('::');
    }

    if (attrs.style === 'generic') {
        const layers = styleAttrs?.layers;
        if (Array.isArray(layers) && layers.length > 0) {
            return layers.map((layer: any) => themeToStr(layer?.color)).join('::');
        }
        return themeToStr(undefined);
    }

    const theme = getEdgeTheme(graph, edgeId);
    return themeToStr(theme);
};

export const getAdjacentLineColors = (graph: TimelineGraph, nodeId: NodeId) => {
    if (!graph.hasNode(nodeId)) return [];
    const lines = new Map<string, { themeStr: string; color: string[]; label: string }>(); // themeStr -> info
    graph.forEachEdge(nodeId, edge => {
        const edgeId = edge as LineId;
        const theme = getEdgeTheme(graph, edgeId);
        const themeStr = getEdgeThemeString(graph, edgeId);
        if (!lines.has(themeStr)) {
            const label = theme && theme[1] !== 'other' ? theme[1] : '';
            lines.set(themeStr, {
                themeStr,
                color: getTimelineEntryAccent(graph, {
                    kind: 'edge',
                    refId: edgeId,
                    id: '',
                    phase: 'enter',
                    showAnimation: true,
                }),
                label,
            });
        }
    });
    return Array.from(lines.values());
};

export interface TimelinePreviewState {
    visibleIds: Set<Id>;
    /**
     * Interpolated positions of keyframed nodes at the cursor, overriding the graph position.
     */
    positions: Map<NodeId, { x: number; y: number }>;
}

interface TimelineKeyframeAt extends TimelineKeyframeEntry {
    index: number;
}

const interpolateKeyframes = (
    frames: TimelineKeyframeAt[],
    cursor: number,
    origin: { x: number; y: number }
): { x: number; y: number } => {
    let before: TimelineKeyframeAt | undefined;
    let after: TimelineKeyframeAt | undefined;
    for (const frame of frames) {
        if (frame.index <= cursor) before = frame;
        else {
            after = frame;
            break;
        }
    }

    if (before && after) {
        const t = (cursor - before.index) / (after.index - before.index);
        return { x: before.x + (after.x - before.x) * t, y: before.y + (after.y - before.y) * t };
    }
    if (before) return { x: before.x, y: before.y };
    return origin;
};

/**
 * Compute the canvas state at the timeline cursor.
 * The cursor represents the insertion position before the next track entry.
 * Elements are visible after their enter card and through their exit card, inclusive.
 * They disappear only when the cursor moves past the exit card.
 * Keyframed nodes get their position interpolated between the surrounding keyframes.
 */
export const getTimelinePreviewState = (
    graph: TimelineGraph,
    doc: TimelineDocument,
    cursor: number
): TimelinePreviewState => {
    const visibleIds = new Set<Id>(doc.fixedResources ?? []);
    const fixedIds = new Set(doc.fixedResources ?? []);
    const keyframesByRef = new Map<NodeId, TimelineKeyframeAt[]>();
    // Parallel-group members all become visible at the group's shared start time,
    // so the discrete editor cursor must apply them together, not one card at a time.
    const groupLeaderByEntryId = new Map<string, number>();
    for (const group of getTimelineParallelGroups(doc.track)) {
        if (group.memberIndexes.length < 2) continue;
        for (const memberIndex of group.memberIndexes) {
            groupLeaderByEntryId.set(doc.track[memberIndex].id, group.leaderIndex);
        }
    }

    doc.track.forEach((entry, index) => {
        if (entry.kind === 'keyframe') {
            // Only node keyframes carry a position; edge keyframes are appearance-only.
            if (!isNodeTimelineEntry(entry.refId)) return;
            const frames = keyframesByRef.get(entry.refId) ?? [];
            frames.push({ ...entry, index });
            keyframesByRef.set(entry.refId, frames);
            return;
        }

        const effectiveIndex = groupLeaderByEntryId.get(entry.id) ?? index;
        if (effectiveIndex < cursor && isElementEntry(entry) && !fixedIds.has(entry.refId)) {
            if (entry.phase === 'enter') visibleIds.add(entry.refId);
            else visibleIds.delete(entry.refId);
        }
    });

    const positions = new Map<NodeId, { x: number; y: number }>();
    keyframesByRef.forEach((frames, refId) => {
        if (!graph.hasNode(refId)) return;
        const origin = { x: graph.getNodeAttribute(refId, 'x'), y: graph.getNodeAttribute(refId, 'y') };
        positions.set(refId, interpolateKeyframes(frames, cursor - 1, origin));
    });

    return { visibleIds, positions };
};

export const findShortestPathByLine = (
    graph: TimelineGraph,
    startNode: NodeId,
    endNode: NodeId,
    themeStr: string
): Id[] | null => {
    // Virtual nodes inside a station's footprint count as that station (nearest wins), so the
    // search may enter or leave a line through them and reports the station instead.
    const stationRange = getStationRangeMapping(
        new Map(graph.nodes().map(id => [id, graph.getNodeAttributes(id)] as const))
    );
    const resolve = (id: string) => stationRange.get(id) ?? id;

    const queue: { current: NodeId; path: Id[] }[] = [];
    const visited = new Set<NodeId>();
    // Seed every node equivalent to the start station; the selected node itself goes first.
    graph.forEachNode((id, attrs) => {
        const nodeId = id as NodeId;
        if (resolve(nodeId) !== resolve(startNode)) return;
        visited.add(nodeId);
        if (nodeId === startNode) queue.unshift({ current: nodeId, path: [nodeId] });
        else queue.push({ current: nodeId, path: [nodeId] });
    });

    while (queue.length > 0) {
        const { current, path } = queue.shift()!;
        if (resolve(current) === resolve(endNode)) {
            // Report equivalent virtual nodes as the stations they stand for.
            const resolved: Id[] = [];
            for (const id of path) {
                const next = (isNodeTimelineEntry(id) ? (stationRange.get(id) ?? id) : id) as Id;
                if (isNodeTimelineEntry(next) && resolved[resolved.length - 1] === next) continue;
                resolved.push(next);
            }
            return resolved;
        }

        graph.forEachEdge(current, (edge, attr, source, target) => {
            const edgeThemeStr = getEdgeThemeString(graph, edge as LineId);
            if (edgeThemeStr !== themeStr) return;

            const neighbor = (source === current ? target : source) as NodeId;
            if (!visited.has(neighbor)) {
                visited.add(neighbor);
                queue.push({
                    current: neighbor,
                    path: [...path, edge as LineId, neighbor],
                });
            }
        });
    }

    return null;
};

/**
 * Elements whose exit/enter insertion at `index` would contradict the existing
 * animation order. An exit before its entrance (or an entrance after an existing
 * exit) would never play, so the caller refuses the insertion instead of moving it.
 */
export const getTimelineInsertionConflicts = (
    doc: TimelineDocument,
    refIds: Id[],
    index: number,
    phase: TimelinePhase
): Id[] => {
    const insertionIndex = Math.max(0, Math.min(index, doc.track.length));
    const fixed = new Set(doc.fixedResources ?? []);
    const conflicts = new Set<Id>();
    refIds.forEach(refId => {
        if (fixed.has(refId)) return;
        const enterIndex = doc.track.findIndex(
            entry => isElementEntry(entry) && entry.refId === refId && entry.phase === 'enter'
        );
        const exitIndex = doc.track.findIndex(
            entry => isElementEntry(entry) && entry.refId === refId && entry.phase === 'exit'
        );
        if (phase === 'exit') {
            // Only elements that already enter (and do not exit yet) receive an exit.
            if (enterIndex < 0 || exitIndex >= 0) return;
            if (enterIndex >= insertionIndex) conflicts.add(refId);
        } else {
            if (enterIndex >= 0) return;
            // A leftover exit would stay in front of the new entrance and never play.
            if (exitIndex >= 0 && exitIndex < insertionIndex) conflicts.add(refId);
        }
    });
    return [...conflicts];
};

export const insertTimelineEntries = (
    doc: TimelineDocument,
    refIds: Id[],
    index: number,
    phase: TimelinePhase = 'enter'
): TimelineDocument => {
    const fixed = new Set(doc.fixedResources ?? []);
    const existingRefs = new Set<Id>(doc.fixedResources ?? []);
    doc.track.forEach(entry => {
        if (!isElementEntry(entry)) return;
        // Per-phase dedupe: an enter insertion skips elements that already enter,
        // while an exit insertion skips elements that already exit (the enter may stay).
        if (entry.phase === phase) existingRefs.add(entry.refId);
    });
    const entries = refIds
        .filter(refId => {
            if (phase === 'exit') {
                // Exiting requires a prior enter, mirroring insertTimelineExitEntry.
                const hasEnter = doc.track.some(
                    candidate => isElementEntry(candidate) && candidate.refId === refId && candidate.phase === 'enter'
                );
                if (!hasEnter || fixed.has(refId)) return false;
            }
            if (existingRefs.has(refId)) return false;
            existingRefs.add(refId);
            return true;
        })
        .map(refId => createTimelineEntry(refId, phase));

    if (entries.length === 0) return doc;

    // A segment exits in the reverse of the order it entered: the destination
    // disappears first, then each line retracts back towards the origin.
    if (phase === 'exit') entries.reverse();

    const insertionIndex = Math.max(0, Math.min(index, doc.track.length));
    const track = [...doc.track];
    track.splice(insertionIndex, 0, ...entries);

    return {
        ...doc,
        track,
    };
};

export const appendTimelineEntries = (doc: TimelineDocument, refIds: Id[]): TimelineDocument => {
    return insertTimelineEntries(doc, refIds, doc.track.length);
};

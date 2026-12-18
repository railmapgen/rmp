import { MultiDirectedGraph } from 'graphology';
import { EdgeAttributes, GraphAttributes, Id, NodeAttributes, NodeId, LineId } from '../constants/constants';
import {
    isKeyframeEntry,
    isNodeTimelineEntry,
    TimelineAppearanceSnapshot,
    TimelineDocument,
    TimelineKeyframeEntry,
} from '../constants/timeline';

type TimelineGraph = MultiDirectedGraph<NodeAttributes, EdgeAttributes, GraphAttributes>;

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

const isSerializable = (value: unknown, depth = 0): boolean => {
    if (depth > 12) return false;
    if (value === null || typeof value === 'string' || typeof value === 'boolean') return true;
    if (typeof value === 'number') return Number.isFinite(value);
    if (Array.isArray(value)) return value.every(item => isSerializable(item, depth + 1));
    if (isPlainObject(value)) return Object.values(value).every(item => isSerializable(item, depth + 1));
    return false;
};

export const normalizeAppearanceSnapshot = (value: unknown): TimelineAppearanceSnapshot | undefined => {
    if (!isPlainObject(value) || !isPlainObject(value.attrs)) return undefined;
    const attrs: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value.attrs)) {
        // Optional graph attributes are often `undefined`; they carry no override.
        if (item === undefined) continue;
        if (!isSerializable(item)) return undefined;
        attrs[key] = item;
    }
    return { attrs: structuredClone(attrs) };
};

/** Node positions are keyframe coordinates, so they are never part of an appearance snapshot. */
export const snapshotFromGraph = (graph: TimelineGraph, id: Id): TimelineAppearanceSnapshot => {
    const attrs = isNodeTimelineEntry(id)
        ? graph.hasNode(id as NodeId)
            ? (structuredClone(graph.getNodeAttributes(id as NodeId)) as unknown as Record<string, unknown>)
            : {}
        : graph.hasEdge(id as LineId)
          ? (structuredClone(graph.getEdgeAttributes(id as LineId)) as unknown as Record<string, unknown>)
          : {};
    delete attrs.x;
    delete attrs.y;
    for (const key of Object.keys(attrs)) if (attrs[key] === undefined) delete attrs[key];
    return { attrs };
};

export const applySnapshot = (graph: TimelineGraph, id: Id, snapshot: TimelineAppearanceSnapshot): void => {
    // Snapshot objects may be frozen by Immer; never share them with the live graph.
    const attrs = structuredClone(snapshot.attrs);
    delete attrs.x;
    delete attrs.y;
    if (isNodeTimelineEntry(id)) {
        if (!graph.hasNode(id as NodeId)) return;
        graph.mergeNodeAttributes(id as NodeId, attrs as Partial<NodeAttributes>);
    } else {
        if (!graph.hasEdge(id as LineId)) return;
        graph.mergeEdgeAttributes(id as LineId, attrs as Partial<EdgeAttributes>);
    }
};

const lerp = (from: number, to: number, progress: number): number => from + (to - from) * progress;

const lerpHex = (from: string, to: string, progress: number): string => {
    const parse = (hex: string) => [1, 3, 5].map(index => parseInt(hex.slice(index, index + 2), 16));
    const a = parse(from);
    const b = parse(to);
    return `#${a
        .map((channel, index) =>
            Math.round(lerp(channel, b[index], progress))
                .toString(16)
                .padStart(2, '0')
        )
        .join('')}`;
};

const isTheme = (value: unknown): value is [unknown, unknown, string, unknown] =>
    Array.isArray(value) && value.length === 4 && typeof value[2] === 'string' && /^#[0-9a-fA-F]{6}$/.test(value[2]);

const pick = (from: unknown, to: unknown, progress: number): unknown => (progress < 0.5 ? from : to);

const interpolateValue = (from: unknown, to: unknown, progress: number, base: unknown, key?: string): unknown => {
    const a = from === undefined ? base : from;
    const b = to === undefined ? base : to;

    if (typeof a === 'number' && typeof b === 'number' && Number.isFinite(a) && Number.isFinite(b)) {
        const value = lerp(a, b, progress);
        return key === 'zIndex' || key === 'parallelIndex' ? Math.round(value) : value;
    }
    if (isTheme(a) && isTheme(b)) {
        return [
            pick(a[0], b[0], progress),
            pick(a[1], b[1], progress),
            lerpHex(a[2], b[2], progress),
            pick(a[3], b[3], progress),
        ];
    }
    if (Array.isArray(a) && Array.isArray(b) && a.length === b.length) {
        return a.map((item, index) =>
            interpolateValue(item, b[index], progress, Array.isArray(base) ? base[index] : undefined)
        );
    }
    if (isPlainObject(a) && isPlainObject(b)) {
        const merged: Record<string, unknown> = {};
        for (const name of new Set([...Object.keys(a), ...Object.keys(b)])) {
            merged[name] = interpolateValue(
                a[name],
                b[name],
                progress,
                isPlainObject(base) ? base[name] : undefined,
                name
            );
        }
        return merged;
    }
    return pick(a, b, progress);
};

/** Continuous values (numbers, colours) interpolate; discrete values switch at the midpoint. */
export const interpolateSnapshot = (
    before: TimelineAppearanceSnapshot,
    after: TimelineAppearanceSnapshot,
    progress: number,
    base: TimelineAppearanceSnapshot
): TimelineAppearanceSnapshot => {
    const t = Math.max(0, Math.min(1, progress));
    return {
        attrs: interpolateValue(before.attrs, after.attrs, t, base.attrs) as unknown as Record<string, unknown>,
    };
};

export const getAppearanceAnchors = (
    doc: TimelineDocument,
    refId: Id
): { entry: TimelineKeyframeEntry; index: number; snapshot: TimelineAppearanceSnapshot }[] =>
    doc.track.flatMap((entry, index) =>
        isKeyframeEntry(entry) && entry.refId === refId && entry.appearance
            ? [{ entry, index, snapshot: entry.appearance }]
            : []
    );

/** Resolve the full attribute set to display at a discrete track cursor. */
export const getAppearanceAt = (graph: TimelineGraph, doc: TimelineDocument, refId: Id, index: number) => {
    const base = snapshotFromGraph(graph, refId).attrs;
    const anchors = getAppearanceAnchors(doc, refId);
    const previous = [...anchors].reverse().find(anchor => anchor.index <= index);
    if (!previous) return base;
    const next = anchors.find(anchor => anchor.index > index);
    if (!next) return { ...base, ...previous.snapshot.attrs };
    const progress = (index - previous.index) / Math.max(1, next.index - previous.index);
    return interpolateSnapshot(previous.snapshot, next.snapshot, progress, { attrs: base }).attrs;
};

import { MultiDirectedGraph } from 'graphology';
import { nanoid } from 'nanoid';
import { EdgeAttributes, GraphAttributes, LineId, NodeAttributes } from '../constants/constants';
import { LineDefinition } from '../constants/line-definitions';
import { MiscNodeType } from '../constants/nodes';
import {
    TIMELINE_CAMERA_SECONDS,
    TIMELINE_DOCUMENT_VERSION,
    TimelineEntry,
    TimelineLabelEntry,
    TimelineDocument,
} from '../constants/timeline';
import { createTimelineOverlayModule } from '../constants/timeline-overlays';
import { DEFAULT_MAP_STYLE, normalizeMapStyle } from '../map/map-style';
import type { TimelineProjectRevision } from '../timeline/timeline-project';
import { createVideoTimelinePlayback } from './video-export/video-export-timeline';
import {
    ArchiveElementEvent,
    ConversionReport,
    compareArchiveEvents,
    createConversionReport,
    deterministicEntryId,
} from './archive-conversion';
import {
    BarcHistorySegment,
    BarcSave,
    BarcState,
    latestHistoryLine,
    maxEventTime,
    normalizeBarc,
} from './barc-normalize';
import { emptyLineDefinition, getLineTopology, reconcileLineDefinitions } from './line-definitions';
import { fetchImageAsBase64 } from './image';
import {
    AarcConversionResult,
    AarcMetadataOverride,
    AarcSave,
    AarcTimeSpan,
    ScalingFactor,
    StationTypeOption,
    formatAarcDate,
    normalizeAarcLines,
    resolveSlice,
    runAarcConversion,
} from './import-from-aarc';
import { normalizeAppearanceSnapshot, snapshotFromGraph } from './timeline-appearance';
import { planParallelGroupCameras, reportParallelGroupIssues } from './timeline-camera-planning';

type TimelineGraph = MultiDirectedGraph<NodeAttributes, EdgeAttributes, GraphAttributes>;

export interface BarcToRmpOptions {
    /** Snapshot time (epoch ms); defaults to the latest resolved event time. */
    asOf?: number;
    stationTypeOption?: StationTypeOption;
    /** Download textTagIcons and attach them as Image nodes (default true). */
    downloadIcons?: boolean;
    /** Reserve per-span line style overrides where expressible (default true). */
    applyStyleSlices?: boolean;
    /** Drop sections whose status at asOf is 'none' (default false). */
    onlyExistingAtAsOf?: boolean;
}

export interface BarcToRmpResult {
    report: ConversionReport;
    images: { id: string; base64: string }[];
}

export interface BarcHoldSecondsConfig {
    base: number;
    yearsFactor: number;
    min: number;
    max: number;
}

export interface BarcToRmcOptions extends BarcToRmpOptions {
    /** Keep sections whose state is 'none' at asOf so past eras can exit (default true for RMC). */
    keepAllSections?: boolean;
    cameraStrategy?: 'per-date' | 'per-line' | 'none';
    clusterGapDays?: number;
    holdSeconds?: Partial<BarcHoldSecondsConfig>;
    speed?: number;
    cameraZoom?: 1 | 2 | 4 | 8 | 16;
    /** Treat 'suspended' as invisible instead of a grey keyframe (doc §6.2 option). */
    hideSuspended?: boolean;
}

export interface BarcConversionResult {
    name: string;
    revision: TimelineProjectRevision;
    assets: { id: string; kind: 'image' | 'audio'; blob: Blob; name?: string }[];
    report: ConversionReport;
}

const DEFAULT_HOLD: BarcHoldSecondsConfig = { base: 2, yearsFactor: 0.8, min: 2, max: 8 };
const DEFAULT_GAP_DAYS = 1;
const DAY_MS = 86400000;

const isVisibleState = (state: BarcState, hideSuspended: boolean) =>
    state !== 'none' && !(hideSuspended && state === 'suspended');

const STATE_LOOK: Record<Exclude<BarcState, 'none' | 'operating'>, { ratio?: number; hex?: string }> = {
    planned: { ratio: 0.6 },
    construction: { ratio: 0.35 },
    suspended: { hex: '#999999' },
    abandoned: { hex: '#777777' },
};

const mixHexTowardWhite = (hex: string, ratio: number): string => {
    const match = /^#([0-9a-fA-F]{6})$/.exec(hex);
    if (!match) return hex;
    const value = parseInt(match[1], 16);
    const channels = [(value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff].map(channel =>
        Math.round(channel + (255 - channel) * ratio)
    );
    return `#${channels.map(channel => channel.toString(16).padStart(2, '0')).join('')}`;
};

const transformHex = (state: BarcState, hex: string): string => {
    if (state === 'operating') return hex;
    const look = STATE_LOOK[state as Exclude<BarcState, 'none' | 'operating'>];
    if (!look) return hex;
    return look.hex ?? mixHexTowardWhite(hex, look.ratio!);
};

type ThemeLike = [string, string, string, string];

const isThemeLike = (value: unknown): value is ThemeLike =>
    Array.isArray(value) && value.length === 4 && typeof value[2] === 'string' && (value[2] as string).startsWith('#');

/** Apply the state's colour approximation to every theme found in the snapshot (doc §6.2 appearanceFor). */
const applyStateLook = (
    snapshot: { attrs: Record<string, unknown> },
    state: BarcState
): { attrs: Record<string, unknown> } => {
    if (state === 'none' || state === 'operating') return snapshot;
    const attrs = structuredClone(snapshot.attrs);
    const styleKey = typeof attrs.style === 'string' ? attrs.style : undefined;
    const targets: Record<string, unknown>[] = [];
    if (styleKey && attrs[styleKey] && typeof attrs[styleKey] === 'object') {
        targets.push(attrs[styleKey] as Record<string, unknown>);
    }
    if (isThemeLike(attrs.color)) targets.push(attrs);
    for (const target of targets) {
        if (isThemeLike(target.color)) {
            target.color = [target.color[0], target.color[1], transformHex(state, target.color[2]), target.color[3]];
        }
    }
    return { attrs };
};

/** Replace a colour inside a full-attribute snapshot (historyLines colour events, doc §6.3). */
const recolorSnapshot = (
    snapshot: { attrs: Record<string, unknown> },
    hex: string
): { attrs: Record<string, unknown> } => {
    const attrs = structuredClone(snapshot.attrs);
    const styleKey = typeof attrs.style === 'string' ? attrs.style : undefined;
    if (styleKey && isThemeLike((attrs[styleKey] as Record<string, unknown> | undefined)?.color)) {
        const theme = (attrs[styleKey] as Record<string, unknown>).color as ThemeLike;
        (attrs[styleKey] as Record<string, unknown>).color = [theme[0], theme[1], hex, theme[3]];
    }
    if (isThemeLike(attrs.color)) {
        attrs.color = [attrs.color[0], attrs.color[1], hex, attrs.color[3]];
    }
    return { attrs };
};

const lookSignature = (state: BarcState) =>
    state === 'none' || state === 'operating'
        ? ''
        : JSON.stringify(STATE_LOOK[state as Exclude<BarcState, 'none' | 'operating'>]);

const appearanceDiffers = (a: BarcState, b: BarcState) => lookSignature(a) !== lookSignature(b);

/** Initial state before the first event (doc §6.2 initialStateBeforeFirstEvent). */
const initialStateBefore = (events: BarcHistorySegment[]): BarcState => {
    const first = events[0];
    if (first.initialState) return first.initialState;
    if (['open', 'start', 'plan'].includes(first.action)) return 'none';
    return 'operating';
};

const rangesIntersect = (a: [number, number], b: [number, number]) => a[0] <= b[1] && b[0] <= a[1];

const segmentsForRange = (raw: BarcSave, lineId: number, fromIndex: number, toIndex: number): BarcHistorySegment[] =>
    (raw.historySegments ?? [])
        .filter(
            segment =>
                segment.ownerId === lineId &&
                segment.resolvedTime !== undefined &&
                rangesIntersect(
                    [Math.min(segment.fromIndex, segment.toIndex), Math.max(segment.fromIndex, segment.toIndex)],
                    [fromIndex, toIndex]
                )
        )
        .sort((a, b) => a.resolvedTime! - b.resolvedTime! || a.id - b.id);

const stateAt = (segments: BarcHistorySegment[], asOf: number): BarcState => {
    const occurred = segments.filter(segment => (segment.resolvedTime ?? NaN) <= asOf);
    return occurred.length > 0 ? actionToState(occurred.at(-1)!.action) : initialStateBefore(segments);
};

const actionToState = (action: BarcHistorySegment['action']): BarcState => {
    switch (action) {
        case 'plan':
            return 'planned';
        case 'cancelPlan':
            return 'none';
        case 'start':
            return 'construction';
        case 'pause':
            return 'planned';
        case 'open':
            return 'operating';
        case 'close':
            return 'suspended';
        case 'abandon':
            return 'abandoned';
        case 'remove':
            return 'none';
    }
};

const barcStatus = (state: BarcState): LineDefinition['status'] =>
    state === 'operating'
        ? 'operating'
        : state === 'construction'
          ? 'construction'
          : state === 'planned'
            ? 'planned'
            : 'closed';

const barcNotes = (segments: BarcHistorySegment[], asOf: number): string =>
    segments
        .filter(segment => (segment.resolvedTime ?? NaN) <= asOf)
        .map(segment => {
            const date = formatAarcDate(segment.resolvedTime);
            return `BARC ${segment.action}${date ? `: ${date}` : ''}`;
        })
        .join('\n');

interface BarcSpan {
    fromIndex: number;
    toIndex: number;
    segments: BarcHistorySegment[];
}

/** Derive per-line time spans from historySegments (doc §5.3 spansFromHistory / §6.1). */
const buildBarcSpans = (
    raw: BarcSave,
    report: ConversionReport,
    onlyExistingAtAsOf: boolean,
    asOf: number
): Map<number, BarcSpan[]> => {
    const map = new Map<number, BarcSpan[]>();
    for (const line of raw.lines) {
        if (line.type !== 0 || line.isFake || line.isFilled) continue;
        const spans: BarcSpan[] = [];
        let approximatedWrap = false;
        for (const segment of raw.historySegments ?? []) {
            if (segment.ownerId !== line.id || segment.resolvedTime === undefined) continue;
            if (segment.wrap) approximatedWrap = true;
            let range: [number, number] | undefined;
            if (segment.fullCircle) {
                // BARC encodes a whole-line opening as a zero-length segment
                // with fullCircle=true; treating it as [0,0] drops the line.
                range = [0, line.pts.length - 1];
            } else if (Number.isInteger(segment.fromIndex) && Number.isInteger(segment.toIndex)) {
                range = [Math.min(segment.fromIndex, segment.toIndex), Math.max(segment.fromIndex, segment.toIndex)];
            } else {
                range = resolveSlice(line.pts, segment.fromPtId, segment.toPtId) ?? undefined;
            }
            if (!range) {
                report.dropped.push({ reason: 'unresolvable-segment-range', ref: `segment:${segment.id}` });
                continue;
            }
            const existing = spans.find(span => span.fromIndex === range![0] && span.toIndex === range![1]);
            if (existing) existing.segments.push(segment);
            else spans.push({ fromIndex: range[0], toIndex: range[1], segments: [segment] });
        }
        if (approximatedWrap) {
            report.approximated.push({
                feature: `historySegments wrap/fullCircle (line ${line.id})`,
                strategy: 'treated as straight index ranges',
            });
        }
        if (!spans.length) continue;
        for (const span of spans) span.segments.sort((a, b) => a.resolvedTime! - b.resolvedTime! || a.id - b.id);
        spans.sort((a, b) => a.fromIndex - b.fromIndex || a.toIndex - b.toIndex);
        const filtered = onlyExistingAtAsOf ? spans.filter(span => stateAt(span.segments, asOf) !== 'none') : spans;
        if (filtered.length) map.set(line.id, filtered);
    }
    return map;
};

const spansToAarc = (spans: BarcSpan[]): AarcTimeSpan[] =>
    spans.map(span => ({ fromIndex: span.fromIndex, toIndex: span.toIndex }));

/** asOf metadata override: name from historyLines, dates/status from historySegments (doc §5.3). */
const buildMetadataOverride =
    (raw: BarcSave, asOf: number): AarcMetadataOverride =>
    (line, span) => {
        const segments = segmentsForRange(raw, line.id, span.fromIndex, span.toIndex);
        const latest = latestHistoryLine(line.id, asOf, raw.historyLines ?? [], {
            name: line.name,
            nameSub: line.nameSub,
        });
        const override: ReturnType<AarcMetadataOverride> = {};
        if (latest?.name !== undefined || latest?.nameSub !== undefined) {
            override.name = [latest?.name ?? line.name ?? '', latest?.nameSub ?? line.nameSub ?? ''];
        }
        if (segments.length) {
            override.openingDate =
                formatAarcDate(
                    segments.find(segment => segment.action === 'open' && (segment.resolvedTime ?? NaN) <= asOf)
                        ?.resolvedTime
                ) ?? '';
            override.status = barcStatus(stateAt(segments, asOf));
            const notes = barcNotes(segments, asOf);
            if (notes) override.notes = notes;
        }
        return override;
    };

interface PreparedBarc {
    raw: BarcSave;
    asOf: number;
    graph: TimelineGraph;
    kernel: AarcConversionResult;
    spans: Map<number, BarcSpan[]>;
}

const prepareBarcGraph = (
    source: string,
    report: ConversionReport,
    options: BarcToRmpOptions,
    keepAllSections: boolean,
    graph: TimelineGraph
): PreparedBarc => {
    const parsed = JSON.parse(source);
    const raw = normalizeBarc(parsed, report);
    raw.lines = normalizeAarcLines(raw.lines);
    const asOf = options.asOf ?? maxEventTime(raw);
    // Base appearance uses the asOf final name/colour (doc §6.1); historical colours become keyframes.
    for (const line of raw.lines) {
        const latest = latestHistoryLine(line.id, asOf, raw.historyLines ?? [], {
            name: line.name,
            nameSub: line.nameSub,
            color: line.color,
        });
        if (latest?.color) line.color = latest.color;
        if (latest?.name) line.name = latest.name;
        if (latest?.nameSub !== undefined) line.nameSub = latest.nameSub;
    }
    if (options.applyStyleSlices !== false && (raw.styleSlices?.length ?? 0) > 0) {
        report.unsupported.push({
            feature: 'styleSlices',
            reason: 'Time-sliced visual styles have no per-edge equivalent in a static graph; the base appearance is used.',
        });
    }
    if (raw.historyStations?.length) {
        report.approximated.push({
            feature: 'historyStations',
            strategy: 'station-level history is approximated with appearance keyframes',
        });
    }
    const spans = buildBarcSpans(raw, report, keepAllSections ? false : !!options.onlyExistingAtAsOf, asOf);
    const spansByLine = new Map<number, AarcTimeSpan[]>(
        [...spans].map(([lineId, lineSpans]) => [lineId, spansToAarc(lineSpans)])
    );
    // BARC stores text sizes in config.textTagPlain and omits per-tag textOp.
    // Passing tags without textOp makes the AARC importer use its own default
    // size of 10, inflating every BARC text node tenfold.
    const plainFontSize = raw.config?.textTagPlain?.fontSize ?? 1;
    const subFontSize = raw.config?.textTagPlain?.subFontSize ?? 1;
    const textTags = (raw.textTags ?? []).map(tag => ({
        ...tag,
        textOp: { ...tag.textOp, size: tag.textOp?.size ?? plainFontSize, color: tag.textOp?.color ?? '#000000' },
        textSOp: { ...tag.textSOp, size: tag.textSOp?.size ?? subFontSize, color: tag.textSOp?.color ?? '#000000' },
    }));
    const kernel = runAarcConversion(
        { ...raw, textTags } as unknown as AarcSave,
        graph,
        options.stationTypeOption,
        spansByLine,
        buildMetadataOverride(raw, asOf)
    );
    report.counts.nodes = graph.order;
    report.counts.edges = graph.size;
    return { raw, asOf, graph, kernel, spans };
};

interface BarcImageAsset {
    id: string;
    base64: string;
    blob: Blob;
}

/** Fetch textTagIcons with bounded concurrency; failures degrade to warnings (doc §10.7). */
export const collectBarcAssets = async (raw: BarcSave, report: ConversionReport): Promise<BarcImageAsset[]> => {
    const icons = (raw.textTagIcons ?? []).filter(icon => typeof icon?.url === 'string' && icon.url);
    const assets: BarcImageAsset[] = [];
    const queue = [...icons];
    const workers = Array.from({ length: Math.min(6, queue.length) }, async () => {
        while (queue.length > 0) {
            const icon = queue.shift()!;
            try {
                const base64 = await fetchImageAsBase64(icon.url!);
                const blob = await (await fetch(base64)).blob();
                assets.push({ id: `img-l_barc_${icon.id}`, base64, blob });
            } catch {
                report.warnings.push({
                    code: 'icon-fetch-failed',
                    message: `Text tag icon ${icon.id} could not be downloaded; skipped.`,
                    ref: `icon:${icon.id}`,
                });
            }
        }
    });
    await Promise.all(workers);
    return assets;
};

const createBarcImageNode = (graph: TimelineGraph, pos: [number, number], href: string) => {
    const id = `misc_node_${nanoid(10)}`;
    graph.addNode(id, {
        visible: true,
        zIndex: 0,
        x: pos[0] * ScalingFactor,
        y: pos[1] * ScalingFactor,
        type: MiscNodeType.Image,
        [MiscNodeType.Image]: { type: 'local', href, scale: 1, rotate: 0, opacity: 1 },
    });
    return id;
};

/** Attach downloaded icons as Image nodes where a text tag references them. */
const attachBarcImages = (graph: TimelineGraph, raw: BarcSave, assets: BarcImageAsset[], report: ConversionReport) => {
    const byIcon = new Map(assets.map(asset => [asset.id, asset]));
    let attached = 0;
    for (const tag of raw.textTags ?? []) {
        const record = tag as { icon?: number; pos?: [number, number] };
        if (typeof record.icon !== 'number' || !record.pos) continue;
        const asset = byIcon.get(`img-l_barc_${record.icon}`);
        if (!asset) continue;
        createBarcImageNode(graph, record.pos, asset.id);
        attached++;
    }
    if (assets.length > attached) {
        report.approximated.push({
            feature: 'textTagIcons',
            strategy: `${assets.length - attached} downloaded icon(s) without a referencing text tag position were not placed.`,
        });
    }
};

export const convertBarcToRmp = async (
    source: string,
    targetGraph: TimelineGraph,
    options: BarcToRmpOptions = {}
): Promise<BarcToRmpResult> => {
    const report = createConversionReport('barc', 'rmp');
    const prepared = prepareBarcGraph(source, report, options, false, targetGraph);
    const definitions = (targetGraph.getAttributes().lineDefinitions ?? []) as LineDefinition[];
    report.counts.definitions = definitions.length;

    const images: { id: string; base64: string }[] = [];
    if (options.downloadIcons !== false) {
        const assets = await collectBarcAssets(prepared.raw, report);
        const { imageStoreIndexedDB } = await import('./image-store-indexed-db');
        for (const asset of assets) {
            await imageStoreIndexedDB.save(asset.id, asset.base64);
            images.push({ id: asset.id, base64: asset.base64 });
        }
        attachBarcImages(targetGraph, prepared.raw, assets, report);
        report.counts.nodes = targetGraph.order;
        report.counts.edges = targetGraph.size;
    }
    return { report, images };
};

// ---------------------------------------------------------------------------
// Algorithm C: BARC -> RMC (doc §6)
// ---------------------------------------------------------------------------

interface SectionElement {
    kind: 'node' | 'edge';
    id: string;
}

interface SectionBinding {
    sectionKey: string;
    lineId: number;
    lineName: string;
    fromIndex: number;
    toIndex: number;
    segments: BarcHistorySegment[];
    elements: SectionElement[];
    order: number;
}

/** §6.1: every era's edges, cloned when two sections share a physical edge. */
export const buildSectionBindings = (
    graph: TimelineGraph,
    raw: BarcSave,
    kernel: AarcConversionResult,
    spans: Map<number, BarcSpan[]>,
    report: ConversionReport
): { sections: SectionBinding[]; unassigned: string[] } => {
    const sections: SectionBinding[] = [];
    const claimed = new Map<string, string>();
    let order = 0;
    for (const line of raw.lines) {
        if (line.type !== 0 || line.isFake || line.isFilled) continue;
        const segmentPairs = kernel.lineSegments.get(line.id) ?? [];
        const spanList =
            spans.get(line.id) ??
            (line.pts.length >= 2
                ? [
                      {
                          fromIndex: 0,
                          toIndex: line.pts.length - 1,
                          segments: segmentsForRange(raw, line.id, 0, line.pts.length - 1),
                      },
                  ]
                : []);
        for (const span of spanList) {
            const elements: SectionElement[] = [];
            for (let i = span.fromIndex; i <= span.toIndex; i++) {
                const nodeId = kernel.pointNodeIds.get(line.pts[i]);
                if (nodeId && graph.hasNode(nodeId)) elements.push({ kind: 'node', id: nodeId });
                for (const edgeId of segmentPairs[i] ?? []) {
                    if (!graph.hasEdge(edgeId)) continue;
                    const claimedId = claimed.get(edgeId);
                    if (claimedId && claimedId !== edgeId) {
                        // Another section already owns this physical edge; clone it for this section (§6.1.3).
                        const source = graph.source(edgeId);
                        const target = graph.target(edgeId);
                        const attrs = structuredClone(graph.getEdgeAttributes(edgeId));
                        const cloneId = `line_${nanoid(10)}`;
                        graph.addDirectedEdgeWithKey(cloneId, source, target, { ...attrs, parallelIndex: -1 });
                        claimed.set(edgeId, cloneId);
                        elements.push({ kind: 'edge', id: cloneId });
                    } else if (!claimedId) {
                        claimed.set(edgeId, edgeId);
                        elements.push({ kind: 'edge', id: edgeId });
                    }
                }
            }
            if (elements.length === 0) continue;
            sections.push({
                sectionKey: `${line.id}:${span.fromIndex}-${span.toIndex}`,
                lineId: line.id,
                lineName: line.name || String(line.id),
                fromIndex: span.fromIndex,
                toIndex: span.toIndex,
                segments: span.segments,
                elements,
                order: order++,
            });
        }
    }
    const usedEdges = new Set(
        sections.flatMap(section => section.elements.filter(e => e.kind === 'edge').map(e => e.id))
    );
    const unassigned = graph.filterEdges(id => id.startsWith('line_') && !usedEdges.has(id));
    if (unassigned.length) {
        report.approximated.push({
            feature: 'edges outside any history section',
            strategy: `${unassigned.length} edge(s) keep the static map appearance without timeline entries.`,
        });
    }
    return { sections, unassigned };
};

/** §6.1.6: one definition per section so date overlays show the section's own opening date. */
const rebuildDefinitionsFromSections = (
    graph: TimelineGraph,
    raw: BarcSave,
    kernel: AarcConversionResult,
    sections: SectionBinding[],
    unassigned: string[],
    asOf: number
) => {
    const snapshot = graph.export();
    const definitions = sections.map(section => {
        const line = raw.lines.find(candidate => candidate.id === section.lineId)!;
        const group = raw.lineGroups?.find(candidate => candidate.id === (line.group as number | undefined));
        const parent = raw.lines.find(candidate => candidate.id === line.parent);
        const metadata: Partial<LineDefinition> = {};
        if (section.segments.length) {
            metadata.openingDate =
                formatAarcDate(
                    section.segments.find(segment => segment.action === 'open' && (segment.resolvedTime ?? NaN) <= asOf)
                        ?.resolvedTime
                ) ?? '';
            metadata.status = barcStatus(stateAt(section.segments, asOf));
            const notes = barcNotes(section.segments, asOf);
            if (notes) metadata.notes = notes;
        }
        const definition: LineDefinition = {
            ...emptyLineDefinition(section.elements.filter(e => e.kind === 'edge').map(e => e.id)),
            ...metadata,
            name: [line.name || '', line.nameSub || ''],
            notes: [
                metadata.notes ?? '',
                group?.name ? `AARC group: ${group.name}` : '',
                parent ? `AARC parent: ${parent.name || parent.id}` : '',
            ]
                .filter(Boolean)
                .join('\n'),
        };
        const topology = getLineTopology(snapshot, definition);
        definition.exportStartStationId =
            line.pts
                .slice(section.fromIndex, section.toIndex + 1)
                .map(pointId => kernel.pointNodeIds.get(pointId))
                .find(id => id && topology.startCandidates.includes(id)) ??
            topology.startCandidates[0] ??
            '';
        return definition;
    });
    graph.replaceAttributes({
        ...graph.getAttributes(),
        lineDefinitions: definitions,
        unassignedLineEdgeIds: unassigned,
    });
    graph.replaceAttributes(reconcileLineDefinitions(graph.export()).attributes!);
};

interface SectionTransitionPoint {
    at: number;
    state: BarcState;
    summary: string;
}

interface SectionTransitions {
    initial: BarcState;
    points: SectionTransitionPoint[];
}

const ACTION_SUMMARY: Record<BarcHistorySegment['action'], (name: string) => string> = {
    plan: name => `${name} 规划`,
    cancelPlan: name => `${name} 取消规划`,
    start: name => `${name} 开工`,
    pause: name => `${name} 暂停施工`,
    open: name => `${name} 开通`,
    close: name => `${name} 区间停运`,
    abandon: name => `${name} 废弃`,
    remove: name => `${name} 拆除`,
};

/** §6.2 buildStateTimeline; no-op leading/repeated states are merged away. */
export const buildStateTimeline = (section: SectionBinding): SectionTransitions | { fixed: true } => {
    if (!section.segments.length) return { fixed: true };
    const initial = initialStateBefore(section.segments);
    const points: SectionTransitionPoint[] = [];
    for (const segment of section.segments) {
        const state = actionToState(segment.action);
        const last = points.at(-1);
        if (last && last.state === state) continue;
        if (!points.length && state === initial) continue;
        // A reopen after a suspension reads as "resume" rather than a first opening (doc §6.4).
        const summary =
            segment.action === 'open' && last?.state === 'suspended'
                ? `${section.lineName} 区间恢复运营`
                : ACTION_SUMMARY[segment.action](section.lineName);
        points.push({ at: segment.resolvedTime!, state, summary });
    }
    if (!points.length) return { fixed: true };
    return { initial, points };
};

interface BarcEventContext {
    hideSuspended: boolean;
    graph: TimelineGraph;
    fixedIds: Set<string>;
    refCount: Map<string, number>;
}

const emitEnters = (
    section: SectionBinding,
    at: number,
    state: BarcState,
    summary: string,
    context: BarcEventContext,
    events: ArchiveElementEvent[]
) => {
    for (const element of section.elements) {
        if (context.fixedIds.has(element.id)) continue;
        const count = context.refCount.get(element.id) ?? 0;
        if (count === 0) {
            events.push({
                at,
                type: 'enter',
                refKind: element.kind,
                refId: element.id,
                appearance: { attrs: snapshotFromGraph(context.graph, element.id).attrs },
                order: section.order,
                summary,
            });
        }
        context.refCount.set(element.id, count + 1);
    }
};

const emitExits = (section: SectionBinding, at: number, context: BarcEventContext, events: ArchiveElementEvent[]) => {
    // Exit walks the section backwards so edge exits precede their endpoint nodes (§6.2).
    for (const element of [...section.elements].reverse()) {
        if (context.fixedIds.has(element.id)) continue;
        const count = context.refCount.get(element.id) ?? 0;
        if (count <= 1) {
            if (count === 1) {
                events.push({ at, type: 'exit', refKind: element.kind, refId: element.id, order: section.order });
            }
            context.refCount.delete(element.id);
        } else {
            context.refCount.set(element.id, count - 1);
        }
    }
};

const emitStateEvents = (
    section: SectionBinding,
    transitions: SectionTransitions,
    context: BarcEventContext,
    events: ArchiveElementEvent[]
) => {
    let prev: { visible: boolean; state: BarcState } = {
        visible: isVisibleState(transitions.initial, context.hideSuspended),
        state: transitions.initial,
    };
    for (const point of transitions.points) {
        const visible = isVisibleState(point.state, context.hideSuspended);
        if (!prev.visible && visible) {
            emitEnters(section, point.at, point.state, point.summary, context, events);
        } else if (prev.visible && !visible) {
            emitExits(section, point.at, context, events);
        } else if (prev.visible && visible && appearanceDiffers(prev.state, point.state)) {
            for (const element of section.elements) {
                if (context.fixedIds.has(element.id)) continue;
                events.push({
                    at: point.at,
                    type: 'keyframe',
                    refKind: element.kind,
                    refId: element.id,
                    appearance: { attrs: snapshotFromGraph(context.graph, element.id).attrs },
                    order: section.order,
                    summary: point.summary,
                });
            }
        }
        prev = { visible, state: point.state };
    }
};

const elementCenter = (graph: TimelineGraph, refId: string, kind: 'node' | 'edge'): { x: number; y: number } => {
    if (kind === 'node' && graph.hasNode(refId)) {
        return { x: graph.getNodeAttribute(refId, 'x'), y: graph.getNodeAttribute(refId, 'y') };
    }
    if (kind === 'edge' && graph.hasEdge(refId)) {
        const source = graph.source(refId);
        const target = graph.target(refId);
        return {
            x: (graph.getNodeAttribute(source, 'x') + graph.getNodeAttribute(target, 'x')) / 2,
            y: (graph.getNodeAttribute(source, 'y') + graph.getNodeAttribute(target, 'y')) / 2,
        };
    }
    return { x: 0, y: 0 };
};

export interface CompiledTrack {
    track: TimelineEntry[];
    /** Track-end index (number of entries so far) for each kept event. */
    entryIndexByEvent: Map<ArchiveElementEvent, number>;
    /** Track entry id for each kept event, for post-insertion slot lookups. */
    entryIdByEvent: Map<ArchiveElementEvent, string>;
}

/** §4.4 compileTrack: drop invalid/orphan events, stable sort, emit entries with deterministic ids. */
export const compileElementEvents = (
    events: ArchiveElementEvent[],
    graph: TimelineGraph,
    report: ConversionReport,
    idPrefix = 'barc'
): CompiledTrack => {
    const sorted = [...events].sort(compareArchiveEvents);
    const track: TimelineEntry[] = [];
    const entryIndexByEvent = new Map<ArchiveElementEvent, number>();
    const entryIdByEvent = new Map<ArchiveElementEvent, string>();
    const usedIds = new Set<string>();
    const refState = new Map<string, { entered: boolean; exited: boolean }>();
    let collision = 0;
    const entryId = (event: ArchiveElementEvent) => {
        let id = deterministicEntryId(idPrefix, event.refKind, event.refId, event.type, event.at, event.order);
        while (usedIds.has(id)) id = `${id}_${collision++}`;
        usedIds.add(id);
        return id;
    };
    for (const event of sorted) {
        const exists = event.refKind === 'node' ? graph.hasNode(event.refId) : graph.hasEdge(event.refId);
        const state = refState.get(event.refId) ?? { entered: false, exited: false };
        let entry: TimelineEntry | undefined;
        if (!exists) {
            report.dropped.push({ reason: 'missing-element', ref: event.refId, at: event.at });
        } else if (event.type === 'enter') {
            if (state.entered) {
                report.dropped.push({ reason: 'duplicate-enter', ref: event.refId, at: event.at });
            } else {
                state.entered = true;
                entry = {
                    id: entryId(event),
                    kind: event.refKind,
                    refId: event.refId,
                    phase: 'enter',
                    showAnimation: event.showAnimation ?? true,
                    ...(event.withPrevious ? { withPrevious: true } : {}),
                    ...(event.refKind === 'node' && event.x !== undefined && event.y !== undefined
                        ? { x: event.x, y: event.y }
                        : {}),
                    ...(event.appearance ? { appearance: normalizeAppearanceSnapshot(event.appearance) } : {}),
                } as TimelineEntry;
            }
        } else if (event.type === 'exit') {
            if (!state.entered || state.exited) {
                report.dropped.push({
                    reason: state.exited ? 'duplicate-exit' : 'exit-before-enter',
                    ref: event.refId,
                    at: event.at,
                });
            } else {
                state.exited = true;
                entry = {
                    id: entryId(event),
                    kind: event.refKind,
                    refId: event.refId,
                    phase: 'exit',
                    showAnimation: true,
                    ...(event.withPrevious ? { withPrevious: true } : {}),
                } as TimelineEntry;
            }
        } else {
            // keyframes must live between enter and exit (§8.1)
            if (!state.entered || state.exited) {
                report.dropped.push({ reason: 'keyframe-outside-enter-exit', ref: event.refId, at: event.at });
            } else {
                const center = elementCenter(graph, event.refId, event.refKind);
                entry = {
                    id: entryId(event),
                    kind: 'keyframe',
                    refId: event.refId,
                    x: event.x ?? center.x,
                    y: event.y ?? center.y,
                    ...(event.appearance ? { appearance: normalizeAppearanceSnapshot(event.appearance) } : {}),
                } as TimelineEntry;
            }
        }
        if (entry) {
            track.push(entry);
            entryIndexByEvent.set(event, track.length);
            entryIdByEvent.set(event, entry.id);
        }
        refState.set(event.refId, state);
    }
    return { track, entryIndexByEvent, entryIdByEvent };
};

const formatDate = (ms: number) => formatAarcDate(ms) || String(ms);

/**
 * Optional parallel-group policy: the multi-section openings sharing one
 * resolved date compile as withPrevious parallel groups. Only enter runs that
 * sit adjacent in the compiled track are marked; anything else stays serial.
 */
export const markParallelGroupOpenings = (
    sortedEvents: ArchiveElementEvent[],
    compiled: CompiledTrack,
    report: ConversionReport
): TimelineEntry[] => {
    const enterEventsByAt = new Map<number, ArchiveElementEvent[]>();
    for (const event of sortedEvents) {
        if (event.type !== 'enter') continue;
        const list = enterEventsByAt.get(event.at) ?? [];
        list.push(event);
        enterEventsByAt.set(event.at, list);
    }
    const positionById = new Map(compiled.track.map((entry, index) => [entry.id, index]));
    const toMark = new Set<string>();
    for (const events of enterEventsByAt.values()) {
        if (events.length < 2) continue;
        const ordered = events
            .map(event => ({ event, position: positionById.get(compiled.entryIdByEvent.get(event) ?? '') }))
            .filter((item): item is { event: ArchiveElementEvent; position: number } => item.position !== undefined)
            .sort((a, b) => a.position - b.position);
        for (let i = 1; i < ordered.length; i++) {
            const candidate = compiled.track[ordered[i].position];
            // Only station nodes may join a parallel group; line entries and
            // other nodes stay serial.
            if (candidate.kind !== 'node' || !candidate.refId.startsWith('stn_')) continue;
            const previous = compiled.track[ordered[i].position - 1];
            if (!previous || (previous.kind !== 'node' && previous.kind !== 'edge') || previous.phase !== 'enter') {
                continue;
            }
            const entryId = compiled.entryIdByEvent.get(ordered[i].event);
            if (entryId) toMark.add(entryId);
        }
    }
    if (!toMark.size) return compiled.track;
    report.approximated.push({
        feature: 'parallel opening groups',
        strategy: `${toMark.size} same-date opening(s) compiled as withPrevious parallel groups`,
    });
    return compiled.track.map(entry =>
        toMark.has(entry.id) && (entry.kind === 'node' || entry.kind === 'edge')
            ? { ...entry, withPrevious: true }
            : entry
    );
};

interface EventGroup {
    key: string;
    date: number;
    events: ArchiveElementEvent[];
    summaries: string[];
}

/** §6.4: group element events into date clusters by calendar gap. */
export const clusterDates = (sortedEvents: ArchiveElementEvent[], gapDays: number): EventGroup[] => {
    const groups: EventGroup[] = [];
    for (const event of sortedEvents) {
        const last = groups.at(-1);
        if (last && event.at - (last.events.at(-1)?.at ?? last.date) <= gapDays * DAY_MS) {
            last.events.push(event);
        } else {
            groups.push({ key: formatDate(event.at), date: event.at, events: [event], summaries: [] });
        }
    }
    return fillGroupSummaries(groups);
};

/** §6.4 per-line camera groups; boundaries fall after the last event of each line. */
const groupEventsByLine = (sortedEvents: ArchiveElementEvent[]): EventGroup[] => {
    const groups: EventGroup[] = [];
    for (const event of sortedEvents) {
        const key = `line:${event.order}`;
        const last = groups.at(-1);
        if (last && last.key === key) last.events.push(event);
        else groups.push({ key, date: event.at, events: [event], summaries: [] });
    }
    return fillGroupSummaries(groups);
};

const fillGroupSummaries = (groups: EventGroup[]): EventGroup[] => {
    for (const group of groups) {
        const seen = new Set<string>();
        for (const event of group.events) {
            if (event.summary && !seen.has(event.summary)) {
                seen.add(event.summary);
                group.summaries.push(event.summary);
            }
        }
    }
    return groups;
};

const holdSecondsFor = (yearsSincePrev: number, config: BarcHoldSecondsConfig) =>
    Math.min(
        config.max,
        Math.max(config.min, config.base + config.yearsFactor * Math.log2(1 + Math.max(0, yearsSincePrev)))
    );

interface CameraInsertion {
    index: number;
    entries: TimelineEntry[];
    label: TimelineLabelEntry;
}

const buildCameraInsertions = (
    groups: EventGroup[],
    entryIndexByEvent: Map<ArchiveElementEvent, number>,
    hold: BarcHoldSecondsConfig
): CameraInsertion[] => {
    // Insert before the group's FIRST compiled event so the overview/focus
    // block precedes the whole date's opening sequence instead of splitting it.
    const insertionOf = (group: EventGroup) => {
        for (const event of group.events) {
            const index = entryIndexByEvent.get(event);
            if (index !== undefined) return index;
        }
        return 0;
    };
    const insertions: CameraInsertion[] = [];
    groups.forEach((group, c) => {
        const yearsSincePrev = c === 0 ? 0 : (group.date - groups[c - 1].date) / (365 * DAY_MS);
        const duration = holdSecondsFor(yearsSincePrev, hold);
        const index = insertionOf(group);
        const isLast = c === groups.length - 1;
        const overview: TimelineEntry = {
            id: deterministicEntryId('barc', 'camera', 'overview', group.key, c),
            kind: 'camera',
            mode: 'overview',
            duration: TIMELINE_CAMERA_SECONDS,
        };
        const pause: TimelineEntry = {
            id: deterministicEntryId('barc', 'pause', group.key, c),
            kind: 'pause',
            position: 'after',
            duration,
        };
        const entries: TimelineEntry[] = isLast
            ? [overview, pause]
            : [
                  overview,
                  pause,
                  {
                      id: deterministicEntryId('barc', 'camera', 'focus', group.key, c),
                      kind: 'camera',
                      mode: 'focus',
                      duration: TIMELINE_CAMERA_SECONDS,
                  },
              ];
        insertions.push({
            index,
            entries,
            label: {
                id: deterministicEntryId('barc', 'label', group.key, c),
                kind: 'label',
                text: [formatDate(group.date), ...group.summaries].join('\n'),
                startSlot: index,
                endSlot: index + entries.length,
                duration,
            },
        });
    });
    return insertions;
};

/** Merge sorted insertions into the compiled track in one ascending pass. */
export const applyInsertions = (
    track: TimelineEntry[],
    insertions: { index: number; entries: TimelineEntry[]; label?: TimelineLabelEntry }[]
) => {
    const ordered = [...insertions].sort((a, b) => a.index - b.index);
    const result: TimelineEntry[] = [];
    let cursor = 0;
    for (const insertion of ordered) {
        const index = Math.max(cursor, Math.min(insertion.index, track.length));
        result.push(...track.slice(cursor, index));
        if (insertion.label) {
            insertion.label.startSlot = result.length;
            result.push(...insertion.entries);
            insertion.label.endSlot = result.length;
        } else {
            result.push(...insertion.entries);
        }
        cursor = index;
    }
    result.push(...track.slice(cursor));
    return result;
};

const computeViewport = (graph: TimelineGraph) => {
    if (graph.order === 0) return { svgViewBoxZoom: 100, svgViewBoxMin: { x: 0, y: 0 } };
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const id of graph.nodes()) {
        const x = graph.getNodeAttribute(id, 'x');
        const y = graph.getNodeAttribute(id, 'y');
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x);
        maxY = Math.max(maxY, y);
    }
    const zoom = Math.max(50, Math.min(1000, Math.ceil(Math.max(maxX - minX, maxY - minY)) || 100));
    return { svgViewBoxZoom: zoom, svgViewBoxMin: { x: Math.floor(minX - 5), y: Math.floor(minY - 5) } };
};

export const convertBarcToRmc = async (
    source: string,
    options: BarcToRmcOptions = {}
): Promise<BarcConversionResult> => {
    const report = createConversionReport('barc', 'rmc');
    const graph = new MultiDirectedGraph<NodeAttributes, EdgeAttributes, GraphAttributes>();
    const prepared = prepareBarcGraph(source, report, options, options.keepAllSections !== false, graph);
    const { sections, unassigned } = buildSectionBindings(graph, prepared.raw, prepared.kernel, prepared.spans, report);
    // Process sections chronologically so a station shared by several lines is
    // claimed by its EARLIEST opening, not by whichever line appears first in
    // the save (e.g. 汽车城 belongs to 5号线 1996, not 3号线 later that year).
    const sectionStart = (section: (typeof sections)[number]) => {
        const times = section.segments.map(segment => segment.resolvedTime).filter(Number.isFinite) as number[];
        return times.length ? Math.min(...times) : Infinity;
    };
    sections.sort((a, b) => sectionStart(a) - sectionStart(b) || a.order - b.order);
    rebuildDefinitionsFromSections(graph, prepared.raw, prepared.kernel, sections, unassigned, prepared.asOf);
    report.counts.definitions = sections.length;

    // 1. state machine -> element events (§6.6 step 1)
    const hideSuspended = !!options.hideSuspended;
    const fixedIds = new Set<string>();
    const context: BarcEventContext = { hideSuspended, graph, fixedIds, refCount: new Map() };
    const events: ArchiveElementEvent[] = [];
    for (const section of sections) {
        const transitions = buildStateTimeline(section);
        if ('fixed' in transitions) {
            for (const element of section.elements) fixedIds.add(element.id);
            continue;
        }
        emitStateEvents(section, transitions, context, events);
    }

    // 2. name/colour history -> keyframes + labels; station history -> keyframes (§6.6 step 2)
    const nameLabels: { at: number; text: string }[] = [];
    for (const event of prepared.raw.historyLines ?? []) {
        const at = event.resolvedTime ?? NaN;
        if (!Number.isFinite(at)) continue;
        if (typeof event.color === 'string') {
            for (const section of sections.filter(candidate => candidate.lineId === event.lineId)) {
                for (const element of section.elements) {
                    if (element.kind !== 'edge' || fixedIds.has(element.id)) continue;
                    events.push({
                        at,
                        type: 'keyframe',
                        refKind: 'edge',
                        refId: element.id,
                        appearance: recolorSnapshot(snapshotFromGraph(graph, element.id), event.color),
                        order: section.order,
                        summary: `${section.lineName} 更名/改色`,
                    });
                }
            }
        }
        if (typeof event.name === 'string') {
            nameLabels.push({ at, text: `${event.name}` });
        }
    }
    for (const stationEvent of prepared.raw.historyStations ?? []) {
        const record = stationEvent as { resolvedTime?: number; ptId?: number };
        const at = record.resolvedTime ?? NaN;
        const nodeId = typeof record.ptId === 'number' ? prepared.kernel.pointNodeIds.get(record.ptId) : undefined;
        if (!Number.isFinite(at) || !nodeId || fixedIds.has(nodeId) || !graph.hasNode(nodeId)) continue;
        events.push({
            at,
            type: 'keyframe',
            refKind: 'node',
            refId: nodeId,
            appearance: { attrs: snapshotFromGraph(graph, nodeId).attrs },
            order: Number.MAX_SAFE_INTEGER,
        });
    }

    // 3. compile the track (§6.6 step 3)
    // Sections hold elements in authored geometry order; carry that position
    // into each event so station/line alternation survives the stable sort.
    const sequenceByRef = new Map<string, number>();
    for (const section of sections) {
        section.elements.forEach((element, index) => {
            if (!sequenceByRef.has(element.id)) sequenceByRef.set(element.id, index);
        });
    }
    for (const event of events) {
        const sequence = sequenceByRef.get(event.refId);
        if (sequence !== undefined) event.sequence = sequence;
    }
    const sortedEvents = [...events].sort(compareArchiveEvents);
    const compiled = compileElementEvents(sortedEvents, graph, report);
    // BARC openings stay serial: same-date sections are never compiled into
    // parallel groups (no option, no withPrevious flags).
    report.counts.events = compiled.track.length;

    // 4. Date labels only — BARC imports keep the authored element sequence and
    // never add camera actions or pauses of their own.
    const labelTrack: TimelineLabelEntry[] = [];
    const strategy = options.cameraStrategy ?? 'per-date';
    if (strategy !== 'none' && sortedEvents.length > 0) {
        const groups =
            strategy === 'per-date'
                ? clusterDates(sortedEvents, options.clusterGapDays ?? DEFAULT_GAP_DAYS)
                : groupEventsByLine(sortedEvents);
        const hold = { ...DEFAULT_HOLD, ...options.holdSeconds };
        groups.forEach((group, index) => {
            const slots = group.events
                .map(event => compiled.entryIndexByEvent.get(event))
                .filter((slot): slot is number => slot !== undefined);
            if (!slots.length) return;
            const yearsSincePrev = index === 0 ? 0 : (group.date - groups[index - 1].date) / (365 * DAY_MS);
            labelTrack.push({
                id: deterministicEntryId('barc', 'date', group.key, index),
                kind: 'label',
                text: [formatDate(group.date), ...group.summaries].join('\n'),
                startSlot: Math.min(...slots),
                endSlot: Math.max(...slots) + 1,
                duration: holdSecondsFor(yearsSincePrev, hold),
            });
        });
    }

    // 5. label track: cluster labels + historyLines name labels (§6.6 step 5)
    for (const nameChange of nameLabels) {
        let slot = 0;
        for (const event of sortedEvents) {
            const entryId = compiled.entryIdByEvent.get(event);
            if (event.at > nameChange.at) break;
            if (!entryId) continue;
            const index = compiled.track.findIndex(entry => entry.id === entryId);
            if (index >= 0) slot = index + 1;
        }
        labelTrack.push({
            id: deterministicEntryId('barc', 'namelabel', String(nameChange.at), nameChange.text),
            kind: 'label',
            text: nameChange.text,
            startSlot: Math.min(slot, compiled.track.length),
            endSlot: Math.min(slot + 1, compiled.track.length),
            duration: TIMELINE_CAMERA_SECONDS,
        });
    }

    // Give every label a real time range from the same scheduler the preview
    // uses; slot-only labels lose their position when the preview is not ready.
    const speed = Math.min(2, Math.max(0.5, options.speed ?? 1));
    const edgeLengths = new Map<LineId, number>();
    for (const id of graph.edges()) {
        const [source, target] = graph.extremities(id);
        const from = graph.getNodeAttributes(source);
        const to = graph.getNodeAttributes(target);
        edgeLengths.set(id, Math.hypot(to.x - from.x, to.y - from.y));
    }
    const playback = createVideoTimelinePlayback(
        graph,
        { version: TIMELINE_DOCUMENT_VERSION, track: compiled.track },
        edgeLengths,
        new Map(),
        { fps: 30, drawingSpeed: 100 * speed, nodeSeconds: 0.4 / speed }
    );
    const cursorAt = (slot: number) =>
        playback.cursorTimes[Math.min(Math.max(0, slot), playback.cursorTimes.length - 1)] ?? 0;
    for (const label of labelTrack) {
        const startTime = cursorAt(label.startSlot);
        const endTime = Math.max(startTime, cursorAt(label.endSlot));
        label.startTime = startTime;
        label.endTime = endTime;
    }

    // 6. settings, overlays, fixed resources (§6.6 step 6)
    const timeline: TimelineDocument = {
        version: TIMELINE_DOCUMENT_VERSION,
        track: compiled.track,
        labelTrack,
        settings: {
            speedMultiplier: speed,
            cameraZoom: options.cameraZoom ?? 4,
            autoChangeStationType: true,
        },
        overlayModules: [
            createTimelineOverlayModule('date', 'top-left'),
            createTimelineOverlayModule('line-identity', 'top-left'),
            createTimelineOverlayModule('line-length', 'top-left'),
        ],
        fixedResources: [...fixedIds],
    };

    // Assets: textTagIcons (§6.6 collectAssets)
    let assets: BarcConversionResult['assets'] = [];
    if (options.downloadIcons !== false) {
        const imageAssets = await collectBarcAssets(prepared.raw, report);
        attachBarcImages(graph, prepared.raw, imageAssets, report);
        assets = imageAssets.map(asset => ({ id: asset.id, kind: 'image' as const, blob: asset.blob }));
    }

    const viewport = computeViewport(graph);
    const revision: TimelineProjectRevision = {
        rmpVersion: 83,
        graph: graph.export(),
        mapEnabled: false,
        mapStyle: normalizeMapStyle(DEFAULT_MAP_STYLE),
        ...viewport,
        timeline,
    };

    return {
        name: prepared.raw.meta?.name ?? 'BARC Import',
        revision,
        assets,
        report,
    };
};

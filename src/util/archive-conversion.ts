import { TIMELINE_PROJECT_APP } from '../timeline/timeline-project';

/**
 * Shared helpers for archive conversion (see docs/archive-conversion-design.md).
 * Covers the conversion report model (§3.3), the stable event sort key (§3.2),
 * deterministic entry ids (§8.3) and multi-format archive detection.
 */

export type ArchiveFormat = 'timeline-project' | 'barc' | 'aarc' | 'rmh' | 'rmp' | 'unknown';

export interface ConversionReport {
    sourceFormat: 'rmh' | 'barc' | 'aarc';
    targetFormat: 'rmp' | 'rmc';
    counts: { nodes: number; edges: number; definitions: number; events: number };
    timing?: { targetSeconds: number; actualSeconds: number; driftSeconds: number };
    warnings: { code: string; message: string; ref?: string }[];
    dropped: { reason: string; ref?: string; at?: number }[];
    approximated: { feature: string; strategy: string }[];
    unsupported: { feature: string; reason: string }[];
}

export const createConversionReport = (
    sourceFormat: ConversionReport['sourceFormat'],
    targetFormat: ConversionReport['targetFormat']
): ConversionReport => ({
    sourceFormat,
    targetFormat,
    counts: { nodes: 0, edges: 0, definitions: 0, events: 0 },
    warnings: [],
    dropped: [],
    approximated: [],
    unsupported: [],
});

export type ArchiveEventPhase = 'keyframe' | 'exit' | 'enter' | 'pause' | 'camera' | 'label';

export interface ArchiveElementEvent {
    at: number;
    type: ArchiveEventPhase;
    refKind: 'node' | 'edge';
    refId: string;
    appearance?: Record<string, unknown>;
    x?: number;
    y?: number;
    showAnimation?: boolean;
    /** Heuristically synthesized run: start together with the previous action's elements. */
    withPrevious?: boolean;
    reverse?: boolean;
    order: number;
    /** Position of the element inside its line section (geometry order). */
    sequence?: number;
}

const PHASE_RANK: Record<ArchiveEventPhase, number> = {
    keyframe: 0,
    exit: 1,
    enter: 2,
    pause: 3,
    camera: 4,
    label: 5,
};

const REF_KIND_RANK: Record<'node' | 'edge', number> = { node: 0, edge: 1 };

/**
 * §3.2 stable sort key:
 * [at, phaseRank(keyframe0/exit1/enter2/pause3/camera4/label5), order, refKindRank(node0/edge1), refId].
 * The doc's recommended order (keyframe -> exit -> enter) avoids illegal enter->exit
 * sequences for the same element at the same instant.
 */
export const compareArchiveEvents = (a: ArchiveElementEvent, b: ArchiveElementEvent): number => {
    if (a.at !== b.at) return a.at - b.at;
    const phaseDelta = PHASE_RANK[a.type] - PHASE_RANK[b.type];
    if (phaseDelta !== 0) return phaseDelta;
    if (a.order !== b.order) return a.order - b.order;
    // Within one section preserve the authored station-line-station geometry
    // order instead of grouping all stations before all lines.
    if (a.sequence !== undefined && b.sequence !== undefined && a.sequence !== b.sequence)
        return a.sequence - b.sequence;
    const kindDelta = REF_KIND_RANK[a.refKind] - REF_KIND_RANK[b.refKind];
    if (kindDelta !== 0) return kindDelta;
    return a.refId.localeCompare(b.refId);
};

/** FNV-1a 32-bit hash of the joined parts, rendered as hex. */
const fnv1a = (text: string): string => {
    let hash = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) {
        hash ^= text.charCodeAt(i);
        hash = Math.imul(hash, 0x01000193);
    }
    return (hash >>> 0).toString(16).padStart(8, '0');
};

/**
 * §8.3 deterministic timeline entry id: `timeline_<hash.slice(0,10)>`.
 * Callers append an index suffix on collision within one track.
 */
export const deterministicEntryId = (...parts: (string | number)[]): string =>
    `timeline_${fnv1a(parts.join('|'))}`.slice(0, 19);

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

const hasAarcBaseStructure = (raw: Record<string, unknown>): boolean =>
    typeof raw.idIncre === 'number' &&
    Array.isArray(raw.points) &&
    Array.isArray(raw.lines) &&
    Array.isArray(raw.cvsSize) &&
    isPlainObject(raw.config);

/** New-model (BARC history era) top-level fields, per doc §2.4. */
const hasBarcHistoryFields = (raw: Record<string, unknown>): boolean =>
    Array.isArray(raw.historySegments) ||
    Array.isArray(raw.historyLines) ||
    Array.isArray(raw.historyLineNames) ||
    Array.isArray(raw.historyLineColors) ||
    Array.isArray(raw.historyStations) ||
    Array.isArray(raw.timeVars) ||
    raw.styleSlices !== undefined ||
    raw.historyMode !== undefined ||
    raw.historyTime !== undefined ||
    raw.historyVisualStyles !== undefined;

/**
 * Field-feature detection (§2.4: BARC carries no unified version field).
 * Order matters — first match wins. Never rely on the file extension.
 */
export const detectArchiveFormat = (raw: unknown): ArchiveFormat => {
    if (!isPlainObject(raw)) return 'unknown';
    if (raw.app === TIMELINE_PROJECT_APP) return 'timeline-project';
    if (hasAarcBaseStructure(raw)) {
        return hasBarcHistoryFields(raw) ? 'barc' : 'aarc';
    }
    if (
        Number.isInteger(raw.version) &&
        isPlainObject(raw.graph) &&
        Array.isArray(raw.graph.nodes) &&
        Array.isArray(raw.graph.edges)
    ) {
        return isPlainObject(raw.timeline) ? 'rmh' : 'rmp';
    }
    return 'unknown';
};

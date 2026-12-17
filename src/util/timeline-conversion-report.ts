/**
 * Generic conversion-report primitives shared by the RMC timeline camera
 * planner and archive import. Kept free of any archive-format detection so
 * that both features can depend on it without coupling to each other.
 */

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

/** FNV-1a 32-bit hash of the joined parts, rendered as hex. */
const fnv1a = (text: string): string => {
    let hash = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) {
        hash ^= text.charCodeAt(i);
        hash = Math.imul(hash, 0x01000193);
    }
    return (hash >>> 0).toString(16).padStart(8, '0');
};

/** Deterministic timeline entry id: `timeline_<hash.slice(0,10)>`. */
export const deterministicEntryId = (...parts: (string | number)[]): string =>
    `timeline_${fnv1a(parts.join('|'))}`.slice(0, 19);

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

/** Stable sort key: [at, phaseRank, order, sequence, refKindRank, refId]. */
export const compareArchiveEvents = (a: ArchiveElementEvent, b: ArchiveElementEvent): number => {
    if (a.at !== b.at) return a.at - b.at;
    const phaseDelta = PHASE_RANK[a.type] - PHASE_RANK[b.type];
    if (phaseDelta !== 0) return phaseDelta;
    if (a.order !== b.order) return a.order - b.order;
    if (a.sequence !== undefined && b.sequence !== undefined && a.sequence !== b.sequence)
        return a.sequence - b.sequence;
    const kindDelta = REF_KIND_RANK[a.refKind] - REF_KIND_RANK[b.refKind];
    if (kindDelta !== 0) return kindDelta;
    return a.refId.localeCompare(b.refId);
};

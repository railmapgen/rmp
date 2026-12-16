import { TIMELINE_PROJECT_APP } from '../timeline/timeline-project';

/**
 * Archive-format detection plus re-exports of the generic conversion-report
 * primitives that live in the neutral `timeline-conversion-report` module
 * (shared with the RMC camera planner).
 */

export type { ArchiveElementEvent, ArchiveEventPhase, ConversionReport } from './timeline-conversion-report';
export { compareArchiveEvents, createConversionReport, deterministicEntryId } from './timeline-conversion-report';

export type ArchiveFormat = 'timeline-project' | 'barc' | 'aarc' | 'rmh' | 'rmp' | 'unknown';

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

const hasAarcBaseStructure = (raw: Record<string, unknown>): boolean =>
    typeof raw.idIncre === 'number' &&
    Array.isArray(raw.points) &&
    Array.isArray(raw.lines) &&
    Array.isArray(raw.cvsSize) &&
    isPlainObject(raw.config);

/** New-model (BARC history era) top-level fields. */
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
 * Field-feature detection: BARC carries no unified version field, so detection is
 * by structure. Order matters — first match wins. Never rely on the file extension.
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

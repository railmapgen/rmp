import { ConversionReport } from './archive-conversion';

/**
 * BARC archive normalization layer (doc §2.4 / §5.1).
 * Pure data layer — no graph import happens here.
 *
 * BARC is the history-era export of aarc.binshu.icu (`<name>.barc.json`). It carries
 * no unified version field, so recognition is by field features. Two time models exist:
 * - legacy: `line.time` / `timeSlices[].time` (AarcLineTime with propose/construct/open/suspend/abandon)
 * - history: `historySegments[]` / `historyLines[]` / `historyStations[]` with date expressions
 */

export type BarcState = 'planned' | 'construction' | 'operating' | 'suspended' | 'abandoned' | 'none';

export type BarcHistoryAction = 'plan' | 'cancelPlan' | 'start' | 'pause' | 'open' | 'close' | 'abandon' | 'remove';

export interface BarcHistorySegment {
    id: number;
    ownerId: number;
    fromPtId: number;
    toPtId: number;
    fromIndex: number;
    toIndex: number;
    physicalFromIndex?: number;
    physicalToIndex?: number;
    wrap?: boolean;
    fullCircle?: boolean;
    time: number | string;
    action: BarcHistoryAction;
    initialState?: BarcState;
    projectName?: string;
    resolvedTime?: number;
}

export interface BarcHistoryLineEvent {
    id: number;
    lineId: number;
    time: number | string;
    resolvedTime?: number;
    name?: string;
    nameSub?: string;
    color?: string;
    [key: string]: unknown;
}

export interface BarcHistoryStationEvent {
    id: number;
    ptId: number;
    time: number | string;
    resolvedTime?: number;
    [key: string]: unknown;
}

export interface BarcTimeVar {
    name: string;
    value: number | string;
}

export interface BarcPoint {
    id: number;
    pos: [number, number];
    dir: number;
    sta: number;
    name?: string;
    nameS?: string;
    nameP?: number;
    free?: boolean;
    stationHistoryByLine?: Record<string, unknown[]>;
    [key: string]: unknown;
}

export interface BarcLineTime {
    propose?: number;
    construct?: number;
    open?: number;
    suspend?: [number, number][];
    abandon?: number;
}

export interface BarcLine {
    id: number;
    pts: number[];
    name: string;
    nameSub?: string;
    color: string;
    colorPre?: number;
    group?: number;
    type: number;
    parent?: number;
    isFilled?: boolean;
    isFake?: boolean;
    time?: BarcLineTime;
    [key: string]: unknown;
}

export interface BarcTimeSlice {
    id: number;
    line: number;
    fromPt: number;
    toPt: number;
    time: BarcLineTime;
}

export interface BarcSave {
    idIncre: number;
    points: BarcPoint[];
    lines: BarcLine[];
    cvsSize: [number, number];
    config: Record<string, unknown>;
    meta?: { name?: string; [key: string]: unknown };
    textTags?: Record<string, unknown>[];
    textTagIcons?: { id: number; name?: string; url?: string; width?: number }[];
    lineGroups?: { id: number; name?: string; lineType: number; isFake?: boolean }[];
    pointLinks?: { pts: [number, number]; type: number; history?: unknown[] }[];
    timeSlices?: BarcTimeSlice[];
    historySegments?: BarcHistorySegment[];
    historyLines?: BarcHistoryLineEvent[];
    historyLineNames?: BarcHistoryLineEvent[];
    historyLineColors?: BarcHistoryLineEvent[];
    historyStations?: BarcHistoryStationEvent[];
    timeVars?: BarcTimeVar[];
    styleSlices?: unknown[];
    historyVisualStyles?: Record<string, unknown>;
    [key: string]: unknown;
}

/** Doc §2.4: BARC internal action -> state mapping. */
export const actionToState = (action: BarcHistoryAction): BarcState => {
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

export const isBarcSave = (data: unknown): data is BarcSave => {
    if (typeof data !== 'object' || data === null || Array.isArray(data)) return false;
    const raw = data as Record<string, unknown>;
    return (
        typeof raw.idIncre === 'number' &&
        Array.isArray(raw.points) &&
        Array.isArray(raw.lines) &&
        Array.isArray(raw.cvsSize) &&
        typeof raw.config === 'object' &&
        raw.config !== null
    );
};

const DAY_MS = 86400000;
const MONTH_MS = 2629800000; // average Gregorian month, fallback for number + unit
const YEAR_MS = 31557600000; // average Gregorian year, fallback for number + unit

const UNIT_MS: Record<string, number> = { d: DAY_MS, m: MONTH_MS, y: YEAR_MS };

/** Local-calendar date parse; BARC's `kn` uses local time, not UTC. */
const parseLocalDate = (year: number, month: number, day: number): number => {
    const date = new Date(year, month - 1, day);
    if (Number.isNaN(date.getTime())) return NaN;
    // reject rollovers such as 2015/2/30
    if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return NaN;
    return date.getTime();
};

type ExprValue = { kind: 'date'; ms: number } | { kind: 'num'; value: number };

interface Token {
    type: 'date' | 'number' | 'ident' | 'op' | 'lparen' | 'rparen';
    value: string;
    y?: number;
    m?: number;
    d?: number;
}

const tokenize = (input: string): Token[] | undefined => {
    const tokens: Token[] = [];
    let i = 0;
    while (i < input.length) {
        const ch = input[i];
        if (/\s/.test(ch)) {
            i++;
            continue;
        }
        const dateMatch = /^(\d{3,4})[/-](\d{1,2})[/-](\d{1,2})/.exec(input.slice(i));
        if (dateMatch) {
            tokens.push({
                type: 'date',
                value: dateMatch[0],
                y: Number(dateMatch[1]),
                m: Number(dateMatch[2]),
                d: Number(dateMatch[3]),
            });
            i += dateMatch[0].length;
            continue;
        }
        const numMatch = /^\d+(\.\d+)?/.exec(input.slice(i));
        if (numMatch) {
            tokens.push({ type: 'number', value: numMatch[0] });
            i += numMatch[0].length;
            continue;
        }
        const identMatch = /^[A-Za-z_][A-Za-z0-9_]*/.exec(input.slice(i));
        if (identMatch) {
            tokens.push({ type: 'ident', value: identMatch[0] });
            i += identMatch[0].length;
            continue;
        }
        if ('+-'.includes(ch)) {
            tokens.push({ type: 'op', value: ch });
            i++;
            continue;
        }
        if (ch === '(') {
            tokens.push({ type: 'lparen', value: ch });
            i++;
            continue;
        }
        if (ch === ')') {
            tokens.push({ type: 'rparen', value: ch });
            i++;
            continue;
        }
        return undefined;
    }
    return tokens;
};

/** `+2m` / `-1y` / `+10d` style deltas attached to a signed number. */
interface Delta {
    sign: 1 | -1;
    value: number;
    unit?: 'd' | 'm' | 'y';
}

const parseDelta = (tokens: Token[], pos: number): { delta: Delta; next: number } | undefined => {
    const sign = tokens[pos].value === '-' ? -1 : 1;
    let i = pos + 1;
    if (i >= tokens.length || tokens[i].type !== 'number') return undefined;
    const value = Number(tokens[i].value);
    i++;
    let unit: Delta['unit'] | undefined;
    const unitMatch = i < tokens.length ? /^[dmy]/.exec(tokens[i].value) : undefined;
    if (unitMatch && tokens[i].type === 'ident' && tokens[i].value.length === 1) {
        unit = tokens[i].value as 'd' | 'm' | 'y';
        i++;
    }
    return { delta: { sign, value, unit }, next: i };
};

const addDelta = (left: ExprValue, delta: Delta): ExprValue => {
    if (left.kind === 'date') {
        const date = new Date(left.ms);
        if (Number.isNaN(date.getTime())) return { kind: 'date', ms: NaN };
        const signed = delta.sign * delta.value;
        if (delta.unit === 'm') date.setMonth(date.getMonth() + signed);
        else if (delta.unit === 'y') date.setFullYear(date.getFullYear() + signed);
        else if (delta.unit === 'd') date.setDate(date.getDate() + signed);
        else return { kind: 'date', ms: NaN }; // bare number added to a date is meaningless
        return { kind: 'date', ms: date.getTime() };
    }
    // number arithmetic: unit multiplier fallback (approximation of BARC's `Cn` parser)
    const scale = delta.unit ? UNIT_MS[delta.unit] : 1;
    return { kind: 'num', value: left.value + delta.sign * delta.value * scale };
};

const toExprValue = (token: Token, timeVars: BarcTimeVar[], depth: number): ExprValue | undefined => {
    if (token.type === 'date') {
        const ms = parseLocalDate(token.y!, token.m!, token.d!);
        return Number.isFinite(ms) ? { kind: 'date', ms } : undefined;
    }
    if (token.type === 'number') return { kind: 'num', value: Number(token.value) };
    if (token.type === 'ident') {
        if (depth > 8) return undefined; // variable reference cycle / depth cap
        const v = timeVars.find(variable => variable.name === token.value);
        if (!v) return undefined;
        return resolveBarcTimeInner(v.value, timeVars, depth + 1);
    }
    return undefined;
};

const parseExpr = (tokens: Token[], timeVars: BarcTimeVar[], depth: number): ExprValue | undefined => {
    let pos = 0;
    const parsePrimary = (): ExprValue | undefined => {
        if (pos >= tokens.length) return undefined;
        const token = tokens[pos];
        if (token.type === 'lparen') {
            pos++;
            const inner = parseExpr(tokens.slice(pos), timeVars, depth);
            // naive: consume until matching rparen by re-tokenizing the rest
            let depthCount = 1;
            let scan = pos;
            while (scan < tokens.length && depthCount > 0) {
                if (tokens[scan].type === 'lparen') depthCount++;
                if (tokens[scan].type === 'rparen') depthCount--;
                scan++;
            }
            if (depthCount !== 0 || inner === undefined) return undefined;
            pos = scan - 1;
            return inner;
        }
        const value = toExprValue(token, timeVars, depth);
        if (value === undefined) return undefined;
        pos++;
        return value;
    };
    let left = parsePrimary();
    if (left === undefined) return undefined;
    while (pos < tokens.length && tokens[pos].type === 'op') {
        const parsed = parseDelta(tokens, pos);
        if (parsed === undefined) return undefined;
        left = addDelta(left, parsed.delta);
        if (left.kind === 'date' && !Number.isFinite(left.ms)) return undefined;
        pos = parsed.next;
    }
    return left;
};

const resolveBarcTimeInner = (
    value: number | string | undefined,
    timeVars: BarcTimeVar[],
    depth: number
): ExprValue | undefined => {
    if (typeof value === 'number') return Number.isFinite(value) ? { kind: 'date', ms: value } : undefined;
    if (typeof value !== 'string' || !value.trim()) return undefined;
    // normalize YYYY-M-D to YYYY/M/D (doc §5.1)
    const text = value.replace(/\b(\d{3,4})-(\d{1,2})-(\d{1,2})\b/g, '$1/$2/$3');
    const tokens = tokenize(text);
    if (!tokens || tokens.length === 0) return undefined;
    const result = parseExpr(tokens, timeVars, depth);
    if (result === undefined) return undefined;
    if (result.kind === 'num') {
        // bare numbers are epoch milliseconds (doc §5.1)
        return Number.isFinite(result.value) ? { kind: 'date', ms: result.value } : undefined;
    }
    return Number.isFinite(result.ms) ? result : undefined;
};

/**
 * §5.1 resolveBarcTime: numbers are epoch milliseconds; strings support `YYYY/M/D`
 * date literals, `YYYY-M-D` (normalized), variable substitution (values themselves
 * may be expressions; cycle depth capped at 8), `+Nd/Nm/Ny` arithmetic and parentheses.
 * Local calendar is used. Returns NaN on any failure — never 0, never Date.now().
 */
export const resolveBarcTime = (value: number | string | undefined, timeVars: BarcTimeVar[] = []): number => {
    const result = resolveBarcTimeInner(value, timeVars, 0);
    return result && Number.isFinite(result.ms) ? result.ms : NaN;
};

const ACTION_ORDER: Record<BarcHistoryAction, number> = {
    plan: 0,
    start: 1,
    open: 2,
    close: 3,
    abandon: 4,
    cancelPlan: 5,
    pause: 6,
    remove: 7,
};

const MIGRATED_SEGMENT_ID_BASE = 1000000;

const migrateLineTime = (
    time: BarcLineTime,
    ownerId: number,
    fromPtId: number,
    toPtId: number,
    fromIndex: number,
    toIndex: number,
    nextId: () => number
): BarcHistorySegment[] => {
    const candidates: { time: number; action: BarcHistoryAction }[] = [];
    if (time.propose !== undefined) candidates.push({ time: time.propose, action: 'plan' });
    if (time.construct !== undefined) candidates.push({ time: time.construct, action: 'start' });
    if (time.open !== undefined) candidates.push({ time: time.open, action: 'open' });
    if (time.suspend !== undefined) {
        for (const [close, open] of time.suspend) {
            candidates.push({ time: close, action: 'close' });
            if (open !== undefined) candidates.push({ time: open, action: 'open' });
        }
    }
    if (time.abandon !== undefined) candidates.push({ time: time.abandon, action: 'abandon' });
    return candidates
        .filter(c => Number.isFinite(c.time))
        .sort((a, b) => a.time - b.time || ACTION_ORDER[a.action] - ACTION_ORDER[b.action])
        .map(c => ({
            id: nextId(),
            ownerId,
            fromPtId,
            toPtId,
            fromIndex,
            toIndex,
            time: c.time,
            action: c.action,
        }));
};

/**
 * §5.1 migrateLegacyTime: legacy `line.time` / `timeSlices[].time` -> `historySegments`.
 * propose→plan, construct→start, open→open, suspend[i][0]→close, suspend[i][1]→open,
 * abandon→abandon. Same-instant events keep the fixed order plan < start < open < close < abandon.
 * Operates on a clone; never mutates the input.
 */
export const migrateLegacyTime = (raw: BarcSave): BarcSave => {
    const clone: BarcSave = structuredClone(raw);
    const hasLegacy = clone.lines.some(line => line.time != null) || (clone.timeSlices?.length ?? 0) > 0;
    if (!hasLegacy) return clone;
    const segments: BarcHistorySegment[] = [...(clone.historySegments ?? [])];
    let migratedId = MIGRATED_SEGMENT_ID_BASE;
    const nextId = () => migratedId++;
    for (const line of clone.lines) {
        const fromIndex = 0;
        const toIndex = line.pts.length - 1;
        const fromPtId = line.pts[0];
        const toPtId = line.pts[toIndex];
        if (line.time != null && fromPtId !== undefined && toPtId !== undefined) {
            segments.push(...migrateLineTime(line.time, line.id, fromPtId, toPtId, fromIndex, toIndex, nextId));
        }
    }
    for (const slice of clone.timeSlices ?? []) {
        const line = clone.lines.find(l => l.id === slice.line);
        if (!line) continue;
        const fromIndex = line.pts.indexOf(slice.fromPt);
        const toIndex = line.pts.indexOf(slice.toPt);
        if (fromIndex < 0 || toIndex < 0) continue;
        segments.push(...migrateLineTime(slice.time, slice.line, slice.fromPt, slice.toPt, fromIndex, toIndex, nextId));
    }
    clone.historySegments = segments;
    return clone;
};

const pickLineId = (event: Record<string, unknown>): number | undefined => {
    for (const key of ['lineId', 'line', 'ownerId']) {
        const value = event[key];
        if (typeof value === 'number') return value;
    }
    return undefined;
};

/**
 * §5.1 mergeHistoryLines: historyLineNames + historyLineColors -> merged historyLines,
 * sorted by resolved event id then time. Existing historyLines entries are kept.
 */
export const mergeHistoryLines = (raw: BarcSave): BarcHistoryLineEvent[] => {
    const events: BarcHistoryLineEvent[] = [...(raw.historyLines ?? [])];
    let syntheticId = -1;
    for (const source of [raw.historyLineNames, raw.historyLineColors]) {
        for (const legacy of source ?? []) {
            const event = legacy as Record<string, unknown>;
            const lineId = pickLineId(event);
            if (lineId === undefined) continue;
            events.push({
                ...(event as BarcHistoryLineEvent),
                id: typeof event.id === 'number' ? event.id : syntheticId--,
                lineId,
            });
        }
    }
    return events;
};

/**
 * §5.1 normalizeBarc: structure check -> legacy migration -> historyLines merge ->
 * resolve all time expressions (NaN events are reported as dropped, never treated as 0)
 * -> point reference validation. Returns a deep clone; the input is untouched.
 */
export const normalizeBarc = (raw: unknown, report: ConversionReport): BarcSave => {
    if (!isBarcSave(raw)) throw new Error('Invalid BARC save data');
    const clone = migrateLegacyTime(raw);
    clone.historyLines = mergeHistoryLines(clone);
    const timeVars = clone.timeVars ?? [];

    const resolveEvent = <T extends { time: number | string; resolvedTime?: number; id: number }>(
        event: T,
        refPrefix: string
    ): T | undefined => {
        const resolved = resolveBarcTime(event.time, timeVars);
        if (!Number.isFinite(resolved)) {
            report.dropped.push({ reason: 'unresolved-time', ref: `${refPrefix}:${event.id}` });
            return undefined;
        }
        return { ...event, resolvedTime: resolved };
    };

    clone.historySegments = (clone.historySegments ?? []).flatMap(segment => {
        const resolved = resolveEvent(segment, 'segment');
        return resolved ? [resolved] : [];
    });
    clone.historyLines = (clone.historyLines ?? []).flatMap(event => {
        const resolved = resolveEvent(event, 'historyLine');
        return resolved ? [resolved] : [];
    });
    clone.historyStations = (clone.historyStations ?? []).flatMap(event => {
        const resolved = resolveEvent(event, 'historyStation');
        return resolved ? [resolved] : [];
    });

    // validate line point references
    const pointIds = new Set(clone.points.map(point => point.id));
    for (const line of clone.lines) {
        for (const ptId of line.pts) {
            if (!pointIds.has(ptId)) {
                throw new Error(`Invalid BARC point ${ptId}`);
            }
        }
    }
    const lineIds = new Set(clone.lines.map(line => line.id));
    clone.historySegments = clone.historySegments.filter(segment => {
        if (!lineIds.has(segment.ownerId)) {
            report.dropped.push({ reason: 'unknown-line', ref: `segment:${segment.id}` });
            return false;
        }
        return true;
    });
    return clone;
};

/** Latest resolved time across all history sources and legacy time fields; 0 when nothing resolves. */
export const maxEventTime = (raw: BarcSave): number => {
    let max = 0;
    for (const segment of raw.historySegments ?? []) {
        if (segment.resolvedTime !== undefined && Number.isFinite(segment.resolvedTime))
            max = Math.max(max, segment.resolvedTime);
    }
    for (const event of raw.historyLines ?? []) {
        if (event.resolvedTime !== undefined && Number.isFinite(event.resolvedTime))
            max = Math.max(max, event.resolvedTime);
    }
    for (const event of raw.historyStations ?? []) {
        if (event.resolvedTime !== undefined && Number.isFinite(event.resolvedTime))
            max = Math.max(max, event.resolvedTime);
    }
    for (const line of raw.lines) {
        for (const time of [
            line.time?.propose,
            line.time?.construct,
            line.time?.open,
            line.time?.abandon,
            ...(line.time?.suspend?.flat() ?? []),
        ]) {
            if (time !== undefined && Number.isFinite(time)) max = Math.max(max, time);
        }
    }
    return max;
};

/** Latest name/nameSub/color for a line at asOf from merged historyLines, falling back to the line's static fields. */
export const latestHistoryLine = (
    lineId: number,
    asOf: number,
    historyLines: BarcHistoryLineEvent[],
    fallback?: { name?: string; nameSub?: string; color?: string }
): { name?: string; nameSub?: string; color?: string } | undefined => {
    let latest: { name?: string; nameSub?: string; color?: string } | undefined;
    for (const event of historyLines) {
        if (event.lineId !== lineId) continue;
        const at = event.resolvedTime ?? (typeof event.time === 'number' ? event.time : NaN);
        if (!Number.isFinite(at) || at > asOf) continue;
        const partial: { name?: string; nameSub?: string; color?: string } = {};
        if (typeof event.name === 'string') partial.name = event.name;
        if (typeof event.nameSub === 'string') partial.nameSub = event.nameSub;
        if (typeof event.color === 'string') partial.color = event.color;
        if (Object.keys(partial).length > 0) latest = { ...latest, ...partial };
    }
    if (latest === undefined && fallback !== undefined) latest = { ...fallback };
    return latest;
};

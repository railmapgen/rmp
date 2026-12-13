const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';

type TileLevel = 'overview' | 'zoomed';

interface LabelClassMetadata {
    order: number;
    priority: number;
    zoomedSize: number;
    overviewSize?: number;
}

interface LabelBounds {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
}

interface LabelCandidate {
    sourceIndex: number;
    groupClassAttr: string;
    labelClass: string;
    order: number;
    priority: number;
    size: number;
    elementIndex: number;
    x: number;
    y: number;
    text: string;
    element: SVGTextElement;
}

interface MergedPathGroup {
    classAttr: string;
    semanticClass: string;
    order: number;
    paintRoleRank: number;
    firstSeenIndex: number;
    singlePath: boolean;
    pathData: string[];
    elements: Element[];
}

/**
 * Matches rmp-tiles/src/render/class-catalog.ts so multi-owner merged SVGs
 * interleave casing/detail and polygon layers in the exact same z-order.
 */
const PATH_CLASS_ORDER: Readonly<Record<string, number>> = {
    'area-water': 10,
    'landuse-residential': 20,
    'landuse-commercial': 21,
    'landuse-industrial': 22,
    'landuse-education': 23,
    'landuse-healthcare': 24,
    'area-farmland': 30,
    'area-forest': 31,
    'area-grass': 32,
    'area-park': 33,
    'area-cemetery': 34,
    building: 40,
    'road-area': 45,
    'boundary-national': 50,
    'boundary-provincial': 51,
    'road-path': 60,
    'road-local': 61,
    'road-collector': 62,
    'road-arterial': 63,
    'rail-national': 70,
    'rail-metro': 71,
};

/**
 * Semi-transparent polygon layers concatenate all subpaths into one `<path>`
 * so positive-winding overlaps render in a single `fill-opacity` pass with
 * `fill-rule: nonzero` instead of darkening where regional extracts overlap.
 */
const SINGLE_PATH_AREA_CLASSES = new Set([
    'area-water',
    'area-farmland',
    'area-forest',
    'area-grass',
    'area-park',
    'area-cemetery',
]);

const LABEL_CLASS_METADATA: Readonly<Record<string, LabelClassMetadata>> = {
    'label-place-major': { order: 100, priority: 0, zoomedSize: 12.8, overviewSize: 10 },
    'label-transport-airport': { order: 101, priority: 1, zoomedSize: 4 },
    'label-transport-rail': { order: 102, priority: 1, zoomedSize: 4 },
    'label-place-medium': { order: 103, priority: 2, zoomedSize: 4 },
    'label-transport-metro': { order: 104, priority: 2, zoomedSize: 4 },
    'label-place-minor': { order: 105, priority: 4, zoomedSize: 4 },
    'label-transport-platform': { order: 106, priority: 5, zoomedSize: 4 },
    'label-transport-entrance': { order: 107, priority: 6, zoomedSize: 4 },
    'label-road-arterial': { order: 110, priority: 5, zoomedSize: 4 },
    'label-road-collector': { order: 111, priority: 5, zoomedSize: 4 },
    'label-building': { order: 112, priority: 5, zoomedSize: 4 },
    'label-area-residential': { order: 113, priority: 5, zoomedSize: 4 },
    'label-area-commercial': { order: 114, priority: 5, zoomedSize: 4 },
    'label-area-industrial': { order: 115, priority: 5, zoomedSize: 4 },
    'label-area-education': { order: 116, priority: 4, zoomedSize: 4 },
    'label-area-healthcare': { order: 117, priority: 3, zoomedSize: 4 },
    'label-area-park': { order: 118, priority: 5, zoomedSize: 4 },
    'label-area-grass': { order: 119, priority: 5, zoomedSize: 4 },
    'label-area-forest': { order: 120, priority: 5, zoomedSize: 4 },
    'label-area-farmland': { order: 121, priority: 5, zoomedSize: 4 },
    'label-area-cemetery': { order: 122, priority: 5, zoomedSize: 4 },
    'label-area-water': { order: 123, priority: 5, zoomedSize: 4 },
};

const UNKNOWN_PATH_ORDER = 80;
const UNKNOWN_LABEL_METADATA: LabelClassMetadata = { order: 199, priority: 6, zoomedSize: 4 };

const compareText = (left: string, right: string) => (left < right ? -1 : left > right ? 1 : 0);

const classTokens = (classAttr: string) => classAttr.trim().split(/\s+/).filter(Boolean);

const resolvePathGroupMeta = (tokens: readonly string[]) => {
    let semanticClass = '';
    let order = UNKNOWN_PATH_ORDER;
    for (const token of tokens) {
        const knownOrder = PATH_CLASS_ORDER[token];
        if (knownOrder !== undefined) {
            semanticClass = token;
            order = knownOrder;
            break;
        }
    }
    const paintRoleRank = tokens.includes('detail') ? 1 : 0;
    return {
        semanticClass,
        order,
        paintRoleRank,
        singlePath: SINGLE_PATH_AREA_CLASSES.has(semanticClass),
    };
};

const estimateTextWidth = (text: string, size: number) => {
    let units = 0;
    for (const character of text) {
        units += /[\u3000-\u9fff\uff00-\uffef]/u.test(character) ? 1 : 0.58;
    }
    return Math.max(size, units * size);
};

const labelBounds = (x: number, y: number, text: string, size: number): LabelBounds => {
    const padding = Math.max(1.4, size * 0.55);
    const width = estimateTextWidth(text, size) + padding * 2;
    const height = size * 1.25 + padding * 2;
    return {
        minX: x - width / 2,
        minY: y - height / 2,
        maxX: x + width / 2,
        maxY: y + height / 2,
    };
};

const boundsOverlap = (left: LabelBounds, right: LabelBounds) =>
    left.minX < right.maxX && left.maxX > right.minX && left.minY < right.maxY && left.maxY > right.minY;

const labelDedupeKey = (labelClass: string, text: string): string | undefined => {
    const normalized = text.trim().replace(/\s+/gu, ' ').toLowerCase();
    if (!normalized) return undefined;
    if (labelClass === 'label-transport-rail' || labelClass === 'label-transport-metro') {
        return `station:${normalized}`;
    }
    if (labelClass.startsWith('label-road-')) return `road:${labelClass}:${normalized}`;
    return undefined;
};

/**
 * Merges two or more regional SVG tile templates for the same logical tile into
 * a single detached `<svg>` element without mutating any input template.
 */
export const mergeSvgTileTemplates = (templates: readonly SVGSVGElement[]): SVGSVGElement => {
    if (templates.length === 0) throw new Error('Expected at least one SVG tile template to merge');
    if (templates.length === 1) return templates[0].cloneNode(true) as SVGSVGElement;

    const ownerDocument = templates[0].ownerDocument;
    const merged = templates[0].cloneNode(false) as SVGSVGElement;
    const level: TileLevel = merged.getAttribute('data-level') === 'overview' ? 'overview' : 'zoomed';

    const pathGroups = new Map<string, MergedPathGroup>();
    const looseElements: Element[] = [];
    const labelCandidates: LabelCandidate[] = [];
    const nonTextLabelChildren = new Map<string, { order: number; labelClass: string; elements: Element[] }>();

    let groupSequence = 0;
    let labelSequence = 0;

    templates.forEach((template, sourceIndex) => {
        for (const child of Array.from(template.children)) {
            if (child.localName !== 'g') {
                looseElements.push(child.cloneNode(true) as Element);
                continue;
            }
            const classAttr = child.getAttribute('class')?.trim() ?? '';
            const tokens = classTokens(classAttr);
            if (tokens.includes('labels')) {
                const labelClass = tokens.find(token => token.startsWith('label-')) ?? classAttr;
                const metadata = LABEL_CLASS_METADATA[labelClass] ?? UNKNOWN_LABEL_METADATA;
                const size =
                    level === 'overview' ? (metadata.overviewSize ?? metadata.zoomedSize) : metadata.zoomedSize;
                for (const labelChild of Array.from(child.children)) {
                    if (labelChild.localName !== 'text') {
                        const bucket = nonTextLabelChildren.get(classAttr) ?? {
                            order: metadata.order,
                            labelClass,
                            elements: [],
                        };
                        bucket.elements.push(labelChild.cloneNode(true) as Element);
                        nonTextLabelChildren.set(classAttr, bucket);
                        continue;
                    }
                    const textElement = labelChild as SVGTextElement;
                    labelCandidates.push({
                        sourceIndex,
                        groupClassAttr: classAttr,
                        labelClass,
                        order: metadata.order,
                        priority: metadata.priority,
                        size,
                        elementIndex: labelSequence++,
                        x: Number(textElement.getAttribute('x')),
                        y: Number(textElement.getAttribute('y')),
                        text: textElement.textContent ?? '',
                        element: textElement,
                    });
                }
                continue;
            }

            let group = pathGroups.get(classAttr);
            if (!group) {
                const meta = resolvePathGroupMeta(tokens);
                group = {
                    classAttr,
                    semanticClass: meta.semanticClass,
                    order: meta.order,
                    paintRoleRank: meta.paintRoleRank,
                    firstSeenIndex: groupSequence++,
                    singlePath: meta.singlePath,
                    pathData: [],
                    elements: [],
                };
                pathGroups.set(classAttr, group);
            }

            for (const shape of Array.from(child.children)) {
                if (group.singlePath && shape.localName === 'path') {
                    const d = shape.getAttribute('d');
                    if (d && d.length > 0) group.pathData.push(d);
                } else {
                    group.elements.push(shape.cloneNode(true) as Element);
                }
            }
        }
    });

    const orderedPathGroups = [...pathGroups.values()].sort(
        (left, right) =>
            left.order - right.order ||
            compareText(left.semanticClass, right.semanticClass) ||
            left.paintRoleRank - right.paintRoleRank ||
            left.firstSeenIndex - right.firstSeenIndex
    );

    for (const group of orderedPathGroups) {
        if (group.pathData.length === 0 && group.elements.length === 0) continue;
        const g = ownerDocument.createElementNS(SVG_NAMESPACE, 'g');
        if (group.classAttr) g.setAttribute('class', group.classAttr);
        if (group.singlePath && group.pathData.length > 0) {
            const path = ownerDocument.createElementNS(SVG_NAMESPACE, 'path');
            path.setAttribute('d', group.pathData.join(''));
            g.append(path);
        }
        if (group.elements.length > 0) g.append(...group.elements);
        merged.append(g);
    }

    if (looseElements.length > 0) merged.append(...looseElements);

    labelCandidates.sort(
        (left, right) =>
            left.priority - right.priority ||
            left.sourceIndex - right.sourceIndex ||
            left.order - right.order ||
            left.elementIndex - right.elementIndex
    );

    const acceptedBounds: LabelBounds[] = [];
    const dedupeKeys = new Set<string>();
    const acceptedLabelGroups = new Map<string, { order: number; labelClass: string; elements: Element[] }>();

    for (const [classAttr, bucket] of nonTextLabelChildren) {
        acceptedLabelGroups.set(classAttr, {
            order: bucket.order,
            labelClass: bucket.labelClass,
            elements: [...bucket.elements],
        });
    }

    for (const candidate of labelCandidates) {
        const hasCoordinates = Number.isFinite(candidate.x) && Number.isFinite(candidate.y);
        if (hasCoordinates && candidate.text.trim().length > 0) {
            const dedupeKey = labelDedupeKey(candidate.labelClass, candidate.text);
            if (dedupeKey !== undefined && dedupeKeys.has(dedupeKey)) continue;
            const bounds = labelBounds(candidate.x, candidate.y, candidate.text, candidate.size);
            if (acceptedBounds.some(existing => boundsOverlap(existing, bounds))) continue;
            acceptedBounds.push(bounds);
            if (dedupeKey !== undefined) dedupeKeys.add(dedupeKey);
        }
        const bucket = acceptedLabelGroups.get(candidate.groupClassAttr) ?? {
            order: candidate.order,
            labelClass: candidate.labelClass,
            elements: [],
        };
        bucket.elements.push(candidate.element.cloneNode(true) as Element);
        acceptedLabelGroups.set(candidate.groupClassAttr, bucket);
    }

    const orderedLabelGroups = [...acceptedLabelGroups.entries()].sort(
        ([, left], [, right]) => left.order - right.order || compareText(left.labelClass, right.labelClass)
    );
    for (const [classAttr, bucket] of orderedLabelGroups) {
        if (bucket.elements.length === 0) continue;
        const g = ownerDocument.createElementNS(SVG_NAMESPACE, 'g');
        if (classAttr) g.setAttribute('class', classAttr);
        g.append(...bucket.elements);
        merged.append(g);
    }

    return merged;
};

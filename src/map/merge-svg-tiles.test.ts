import { describe, expect, it } from 'vitest';
import { mergeSvgTileTemplates } from './merge-svg-tiles';

const parseSvg = (markup: string): SVGSVGElement => {
    const parsed = new DOMParser().parseFromString(markup, 'image/svg+xml');
    return document.importNode(parsed.documentElement, true) as unknown as SVGSVGElement;
};

const tileSvg = (level: 'overview' | 'zoomed', body: string) =>
    parseSvg(
        `<svg xmlns="http://www.w3.org/2000/svg" class="rmp-map-tile rmp-z8" width="256" height="256" viewBox="51968 28672 256 256" overflow="hidden" data-level="${level}" data-z="8" data-x="203" data-y="112">${body}</svg>`
    );

describe('mergeSvgTileTemplates', () => {
    it('clones a single template without mutating the input', () => {
        const primary = tileSvg('overview', '<g class="area area-water"><path d="M0 0L10 0L10 10Z"/></g>');
        const merged = mergeSvgTileTemplates([primary]);

        expect(merged).not.toBe(primary);
        expect(merged.outerHTML).toBe(primary.outerHTML);
    });

    it('interleaves semantic layers in catalog order and merges semi-transparent area fills into one path', () => {
        const primary = tileSvg(
            'zoomed',
            `
            <g class="area area-water"><path d="M0 0L10 0L10 10Z"/></g>
            <g class="area landuse landuse-residential"><path d="M1 1L2 1L2 2Z"/></g>
            <g class="area area-forest"><path d="M2 2L8 2L8 8Z"/></g>
            <g class="road road-arterial casing"><path d="M0 5L10 5"/></g>
            <g class="road road-arterial detail"><path d="M0 5L10 5"/></g>
            <g class="labels label-place-major"><text x="52000" y="28700">东兴市</text></g>
            `
        );
        const overlay = tileSvg(
            'zoomed',
            `
            <g class="area area-water"><path d="M5 0L15 0L15 10Z"/></g>
            <g class="area landuse landuse-residential"><path d="M3 3L4 3L4 4Z"/></g>
            <g class="area area-forest"><path d="M6 2L12 2L12 8Z"/></g>
            <g class="road road-arterial casing"><path d="M10 5L20 5"/></g>
            <g class="road road-arterial detail"><path d="M10 5L20 5"/></g>
            <g class="rail rail-national casing"><path d="M0 8L20 8"/></g>
            <g class="rail rail-national detail"><path d="M0 8L20 8"/></g>
            <g class="labels label-place-major"><text x="52150" y="28850">Hà Nội</text></g>
            `
        );
        const primarySnapshot = primary.outerHTML;
        const overlaySnapshot = overlay.outerHTML;

        const merged = mergeSvgTileTemplates([primary, overlay]);
        const groupClasses = Array.from(merged.children).map(element => element.getAttribute('class'));

        expect(groupClasses).toEqual([
            'area area-water',
            'area landuse landuse-residential',
            'area area-forest',
            'road road-arterial casing',
            'road road-arterial detail',
            'rail rail-national casing',
            'rail rail-national detail',
            'labels label-place-major',
        ]);

        // Semi-transparent polygon layers merge into a single <path> to prevent opacity darkening.
        const waterPaths = merged.querySelectorAll('.area-water > path');
        expect(waterPaths).toHaveLength(1);
        expect(waterPaths[0].getAttribute('d')).toBe('M0 0L10 0L10 10ZM5 0L15 0L15 10Z');

        const forestPaths = merged.querySelectorAll('.area-forest > path');
        expect(forestPaths).toHaveLength(1);
        expect(forestPaths[0].getAttribute('d')).toBe('M2 2L8 2L8 8ZM6 2L12 2L12 8Z');

        // Opaque polygons and lines keep separate <path> children in source order.
        expect(merged.querySelectorAll('.landuse-residential > path')).toHaveLength(2);
        expect(merged.querySelectorAll('.road-arterial.casing > path')).toHaveLength(2);
        expect(merged.querySelectorAll('.road-arterial.detail > path')).toHaveLength(2);

        // Input templates remain untouched for safe reuse from tileCache.
        expect(primary.outerHTML).toBe(primarySnapshot);
        expect(overlay.outerHTML).toBe(overlaySnapshot);
    });

    it('prunes same-coordinate bilingual duplicates and prioritizes higher-priority classes over lower-priority primary labels', () => {
        const primary = tileSvg(
            'zoomed',
            `
            <g class="labels label-place-medium"><text x="52050" y="28750">芒街</text></g>
            <g class="labels label-road-collector"><text x="52100" y="28800">边境小路</text></g>
            <g class="labels label-transport-rail"><text x="52020" y="28710">凭祥站</text></g>
            `
        );
        const overlay = tileSvg(
            'zoomed',
            `
            <g class="labels label-place-medium"><text x="52050" y="28750">Móng Cái</text></g>
            <g class="labels label-place-major"><text x="52100" y="28800">Hà Nội</text></g>
            <g class="labels label-transport-rail"><text x="52180" y="28710">凭祥站</text></g>
            <g class="labels label-place-medium"><text x="52190" y="28880">Hải Phòng</text></g>
            `
        );

        const merged = mergeSvgTileTemplates([primary, overlay]);
        const labels = Array.from(merged.querySelectorAll('text')).map(node => ({
            className: node.parentElement?.getAttribute('class'),
            text: node.textContent,
        }));

        expect(labels).toEqual([
            // Higher-priority overlay label beats lower-priority primary road label at the same coordinate.
            { className: 'labels label-place-major', text: 'Hà Nội' },
            // Same-name rail station is deduplicated across sources.
            { className: 'labels label-transport-rail', text: '凭祥站' },
            // Same-class bilingual duplicate keeps primary; non-overlapping overlay label is preserved.
            { className: 'labels label-place-medium', text: '芒街' },
            { className: 'labels label-place-medium', text: 'Hải Phòng' },
        ]);
    });
});

import { describe, expect, it } from 'vitest';
import { compileMapStyleCss, DEFAULT_MAP_STYLE, MAP_LABEL_KINDS, normalizeMapStyle } from './map-style';

describe('map style', () => {
    it('compiles scoped level-aware SVG rules', () => {
        const style = structuredClone(DEFAULT_MAP_STYLE);
        style.roads.local.enabled = false;
        style.roads.arterial.widthScale = 2;
        style.roads.trunk.color = '#123456';
        style.roads.trunk.widthScale = 2;
        style.roads.motorway.enabled = false;
        style.roads.motorway.casingColor = '#654321';
        style.roads.motorway.widthScale = 2;
        style.rails.metro.enabled = false;
        style.rails.national.color = '#112233';
        style.rails.national.widthScale = 2;
        style.labels.categories['place-major'].enabled = false;
        style.labels.categories['place-major'].color = '#123456';
        style.labels.categories['place-major'].strokeColor = '#abcdef';
        style.labels.categories['place-major'].sizeScale = 1.5;
        style.labels.categories['transport-platform'].sizeScale = 2;

        const css = compileMapStyleCss(style);

        expect(css).toContain('.area-water {\n    fill: #aacfe0;');
        expect(css).toContain('.building {\n    fill: #e8e5dc;');
        expect(css).toContain('.boundary-provincial.detail');
        expect(css).toContain('stroke-dasharray: 3 2');
        expect(css).toContain('.labels.label-area-water {\n    display: inline;\n    fill: #477285;');
        expect(css).toContain('[data-map-layer] .rmp-map-tile[data-level="overview"] .road-arterial.detail');
        expect(css).toContain('.road-local { display: none; }');
        expect(css).toContain('.road-motorway { display: none; }');
        expect(css).toContain('.road-trunk.detail { stroke: #123456; }');
        expect(css).toContain('.road-motorway.casing { stroke: #654321; }');
        expect(css).toContain(
            '[data-map-layer] .rmp-map-tile[data-level="zoomed"] .road-trunk.casing { stroke-width: 4.6; }'
        );
        expect(css).toContain(
            '[data-map-layer] .rmp-map-tile[data-level="overview"] .road-trunk.detail { stroke-width: 1.5; }'
        );
        expect(css).toContain(
            '[data-map-layer] .rmp-map-tile[data-level="zoomed"] .road-motorway.detail { stroke-width: 3.2; }'
        );
        expect(css).toContain(
            '[data-map-layer] .rmp-map-tile[data-level="overview"] .road-motorway.casing { stroke-width: 3.2; }'
        );
        expect(css).toContain('.road-area { display: none; }');
        expect(css).toContain('stroke-width: 1.6');
        expect(css).toContain('.rail-metro { display: none; }');
        expect(css).toContain('.rail-national.casing { stroke: #112233; }');
        expect(css).toContain('[data-level="overview"] .rail-national.detail { stroke-width: 0.8; }');
        expect(css).toContain(
            '.labels.label-place-major {\n    display: none;\n    fill: #123456;\n    stroke: #abcdef;'
        );
        expect(css).toContain('.labels.label-place-major { font-size: 19.2px; }');
        expect(css).toContain('[data-level="overview"] .labels.label-place-major { font-size: 15px; }');
        expect(css).toContain('.labels.label-transport-platform { font-size: 8px; }');
        MAP_LABEL_KINDS.forEach(kind => expect(css).toContain(`.labels.label-${kind}`));
    });

    it('uses the master label switch without losing category settings', () => {
        const style = structuredClone(DEFAULT_MAP_STYLE);
        style.labels.enabled = false;
        style.labels.categories['transport-metro'].enabled = true;

        const css = compileMapStyleCss(style);

        expect(css).toContain('.labels { display: none; }');
        expect(css).toContain('.labels.label-transport-metro {\n    display: none;');
    });

    it('fills categories missing from older partial map styles', () => {
        const style = normalizeMapStyle({
            roads: { arterial: { enabled: false, color: '#123456' } },
            labels: { enabled: true, categories: { building: { enabled: false } } },
        });

        expect(style.roads.arterial.enabled).toBe(false);
        expect(style.roads.arterial.color).toBe('#123456');
        expect(style.roads.arterial.widthScale).toBe(DEFAULT_MAP_STYLE.roads.arterial.widthScale);
        expect(style.roads.trunk).toEqual(DEFAULT_MAP_STYLE.roads.trunk);
        expect(style.roads.motorway).toEqual(DEFAULT_MAP_STYLE.roads.motorway);
        expect(style.labels.categories.building.enabled).toBe(false);
        expect(style.labels.categories['place-major']).toEqual(DEFAULT_MAP_STYLE.labels.categories['place-major']);
        expect(() => compileMapStyleCss(style)).not.toThrow();
    });
});

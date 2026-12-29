import { MonoColour } from '@railmapgen/rmg-palette-resources';
import { fireEvent } from '@testing-library/react';
import { MultiDirectedGraph } from 'graphology';
import { describe, expect, it, vi } from 'vitest';
import { CityCode, EdgeAttributes, GraphAttributes, NodeAttributes } from '../../../constants/constants';
import { LinePathType, LineStyleType } from '../../../constants/lines';
import { Station, StationType } from '../../../constants/stations';
import { render } from '../../../test-utils';
import { autoUpdateStationType } from '../../../util/change-types';
import { dynamicColorInjection } from '../../panels/details/color-field';
import { getCapsuleLabelExtents, getRotatedCapsuleHalfExtents } from './shenzhen-common';
import shenzhenMetroBasicStation from './shenzhen-metro-basic';
import shenzhenMetroIntStation from './shenzhen-metro-int';
import shenzhenSkyshuttleStation from './shenzhen-skyshuttle';
import shenzhenTramBasicStation from './shenzhen-tram-basic';
import shenzhenTramIntStation from './shenzhen-tram-int';

const renderStation = (
    resource: Station<any>,
    type: StationType,
    overrides: Record<string, unknown> = {},
    id: `stn_${string}` = 'stn_sz_test'
) => {
    const Component = resource.component;
    const handlePointerDown = vi.fn();
    return {
        ...render(
            <svg>
                <Component
                    id={id}
                    x={0}
                    y={0}
                    attrs={{ [type]: { ...structuredClone(resource.defaultAttrs), ...overrides } }}
                    handlePointerDown={handlePointerDown}
                    handlePointerMove={vi.fn()}
                    handlePointerUp={vi.fn()}
                />
            </svg>
        ),
        handlePointerDown,
    };
};

describe('Shenzhen station resources', () => {
    it('renders Shenzhen Metro basic station with projection-calibrated circle and bilingual typography', () => {
        const { container, handlePointerDown } = renderStation(
            shenzhenMetroBasicStation,
            StationType.ShenzhenMetroBasic,
            {
                names: ['香蜜湖', 'Xiangmihu'],
                color: [CityCode.Shenzhen, 'sz1', '#07AC56', MonoColour.white],
            }
        );

        const core = container.querySelector('#stn_core_stn_sz_test')!;
        expect(core.tagName).toBe('circle');
        expect(core.getAttribute('r')).toBe('3.25');
        expect(core.getAttribute('stroke')).toBe('#07AC56');
        expect(core.getAttribute('stroke-width')).toBe('1.1');
        expect(core.getAttribute('fill')).toBe('white');

        const texts = Array.from(container.querySelectorAll('text'));
        const zh = texts.find(el => el.textContent === '香蜜湖')!;
        const en = texts.find(el => el.textContent === 'Xiangmihu')!;
        expect(zh.getAttribute('font-size')).toBe('12');
        expect(zh.getAttribute('fill')).toBe('#231815');
        expect(en.getAttribute('font-size')).toBe('6');
        expect(en.getAttribute('fill')).toBe('#231815');

        fireEvent.pointerDown(core);
        expect(handlePointerDown).toHaveBeenCalledWith('stn_sz_test', expect.anything());
    });

    it('renders Shenzhen Metro interchange station as a rotatable white capsule with black stroke', () => {
        const { container } = renderStation(shenzhenMetroIntStation, StationType.ShenzhenMetroInt, {
            names: ['车公庙', 'Chegongmiao'],
            width: 29.4,
            height: 7.6,
            rotate: 90,
        });

        const core = container.querySelector('#stn_core_stn_sz_test')!;
        expect(core.tagName).toBe('rect');
        expect(core.getAttribute('width')).toBe('29.4');
        expect(core.getAttribute('height')).toBe('7.6');
        expect(core.getAttribute('rx')).toBe('3.8');
        expect(core.getAttribute('ry')).toBe('3.8');
        expect(core.getAttribute('stroke')).toBe('#231815');
        expect(core.getAttribute('stroke-width')).toBe('1.55');
        expect(core.getAttribute('fill')).toBe('white');
        expect(core.parentElement!.getAttribute('transform')).toBe('rotate(90)');
    });

    it('renders Shenzhen Tram basic/interchange and Skyshuttle stations with calibrated gray dimensions', () => {
        const tramBasic = renderStation(
            shenzhenTramBasicStation,
            StationType.ShenzhenTramBasic,
            { names: ['下围', 'Xiawei'] },
            'stn_sz_tram_basic'
        );
        const tramBasicCore = tramBasic.container.querySelector('#stn_core_stn_sz_tram_basic')!;
        expect(tramBasicCore.getAttribute('r')).toBe('2.45');
        expect(tramBasicCore.getAttribute('stroke')).toBe('#B4B4B5');
        expect(tramBasicCore.getAttribute('stroke-width')).toBe('0.95');
        expect(tramBasic.container.querySelector('text')!.getAttribute('font-size')).toBe('8');

        const tramInt = renderStation(
            shenzhenTramIntStation,
            StationType.ShenzhenTramInt,
            { names: ['大和', 'Dahe'], rotate: 135 },
            'stn_sz_tram_int'
        );
        const tramIntCore = tramInt.container.querySelector('#stn_core_stn_sz_tram_int')!;
        expect(tramIntCore.getAttribute('width')).toBe('8.9');
        expect(tramIntCore.getAttribute('height')).toBe('5.3');
        expect(tramIntCore.getAttribute('rx')).toBe('2.65');
        expect(tramIntCore.getAttribute('stroke')).toBe('#B4B4B5');
        expect(tramIntCore.getAttribute('stroke-width')).toBe('0.95');
        expect(tramIntCore.parentElement!.getAttribute('transform')).toBe('rotate(135)');

        const skyshuttle = renderStation(
            shenzhenSkyshuttleStation,
            StationType.ShenzhenSkyshuttle,
            { names: ['比亚迪北', 'BYD North'] },
            'stn_sz_skyshuttle'
        );
        const skyCore = skyshuttle.container.querySelector('#stn_core_stn_sz_skyshuttle')!;
        expect(skyCore.getAttribute('r')).toBe('2.45');
        expect(skyCore.getAttribute('stroke')).toBe('#B4B4B5');
        expect(skyCore.getAttribute('stroke-width')).toBe('0.95');
    });

    it('computes exact rotated capsule bounds across 0, 45, and 90 degrees', () => {
        const deg0 = getRotatedCapsuleHalfExtents(12.6, 7.6, 0, 1.55);
        expect(deg0.halfWidth).toBeCloseTo(7.075);
        expect(deg0.halfHeight).toBeCloseTo(4.575);

        const deg90 = getRotatedCapsuleHalfExtents(12.6, 7.6, 90, 1.55);
        expect(deg90.halfWidth).toBeCloseTo(4.575);
        expect(deg90.halfHeight).toBeCloseTo(7.075);

        const deg45 = getRotatedCapsuleHalfExtents(12.6, 7.6, 45, 1.55);
        expect(deg45.halfWidth).toBeCloseTo(2.5 * Math.SQRT1_2 + 3.8 + 0.775);
        expect(deg45.halfHeight).toBeCloseTo(deg45.halfWidth);

        // Corner labels on vertical/horizontal capsules tuck beside the minor radius instead of the far AABB tip.
        const vertCorner = getCapsuleLabelExtents(12.6, 7.6, 90, 1.55, 'right', 'bottom');
        expect(vertCorner.halfWidth).toBeCloseTo(4.575);
        expect(vertCorner.halfHeight).toBeCloseTo(4.575);

        const horizCorner = getCapsuleLabelExtents(29.2, 7.6, 0, 1.55, 'right', 'bottom');
        expect(horizCorner.halfWidth).toBeCloseTo(4.575);
        expect(horizCorner.halfHeight).toBeCloseTo(4.575);

        // Diagonal 45° empty quadrant stays tight while tip quadrant clears the protruding capsule end on X.
        const diagEmpty = getCapsuleLabelExtents(12.6, 7.6, 45, 1.55, 'left', 'bottom');
        expect(diagEmpty.halfWidth).toBeCloseTo(4.575);
        expect(diagEmpty.halfHeight).toBeCloseTo(4.575);

        const diagTip = getCapsuleLabelExtents(12.6, 7.6, 45, 1.55, 'right', 'bottom');
        expect(diagTip.halfWidth).toBeCloseTo(deg45.halfWidth);
        expect(diagTip.halfHeight).toBeCloseTo(4.575);

        // Cardinal placements still clear the full rotated axis-aligned extents.
        const vertCardinal = getCapsuleLabelExtents(18.6, 7.6, 90, 1.55, 'middle', 'bottom');
        expect(vertCardinal.halfHeight).toBeCloseTo(10.075);
    });

    it('registers only ShenzhenMetroBasic for dynamic color injection and auto-switches basic <-> int', () => {
        expect(dynamicColorInjection.has(StationType.ShenzhenMetroBasic)).toBe(true);
        expect(dynamicColorInjection.has(StationType.ShenzhenTramBasic)).toBe(false);
        expect(dynamicColorInjection.has(StationType.ShenzhenTramInt)).toBe(false);
        expect(dynamicColorInjection.has(StationType.ShenzhenSkyshuttle)).toBe(false);

        const graph = new MultiDirectedGraph<NodeAttributes, EdgeAttributes, GraphAttributes>();
        graph.addNode('stn_1', {
            visible: true,
            zIndex: 0,
            x: 0,
            y: 0,
            type: StationType.ShenzhenMetroBasic,
            [StationType.ShenzhenMetroBasic]: structuredClone(shenzhenMetroBasicStation.defaultAttrs),
        });
        graph.addNode('stn_2', {
            visible: true,
            zIndex: 0,
            x: 100,
            y: 0,
            type: StationType.ShenzhenMetroBasic,
            [StationType.ShenzhenMetroBasic]: structuredClone(shenzhenMetroBasicStation.defaultAttrs),
        });
        graph.addNode('stn_3', {
            visible: true,
            zIndex: 0,
            x: 0,
            y: 100,
            type: StationType.ShenzhenMetroBasic,
            [StationType.ShenzhenMetroBasic]: structuredClone(shenzhenMetroBasicStation.defaultAttrs),
        });

        graph.addDirectedEdgeWithKey('line_1', 'stn_1', 'stn_2', {
            visible: true,
            zIndex: 0,
            type: LinePathType.Simple,
            [LinePathType.Simple]: { offset: 0 },
            style: LineStyleType.SingleColor,
            [LineStyleType.SingleColor]: { color: [CityCode.Shenzhen, 'sz1', '#00B140', MonoColour.white] },
            reconcileId: '',
            parallelIndex: -1,
        });
        graph.addDirectedEdgeWithKey('line_2', 'stn_1', 'stn_3', {
            visible: true,
            zIndex: 0,
            type: LinePathType.Simple,
            [LinePathType.Simple]: { offset: 0 },
            style: LineStyleType.SingleColor,
            [LineStyleType.SingleColor]: { color: [CityCode.Shenzhen, 'sz4', '#DE271A', MonoColour.white] },
            reconcileId: '',
            parallelIndex: -1,
        });

        expect(autoUpdateStationType(graph, 'stn_1')).toBe(true);
        expect(graph.getNodeAttribute('stn_1', 'type')).toBe(StationType.ShenzhenMetroInt);

        graph.dropEdge('line_2');
        expect(autoUpdateStationType(graph, 'stn_1')).toBe(true);
        expect(graph.getNodeAttribute('stn_1', 'type')).toBe(StationType.ShenzhenMetroBasic);
    });
});

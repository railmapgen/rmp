import { render } from '@testing-library/react';
import { MonoColour } from '@railmapgen/rmg-palette-resources';
import { describe, expect, it } from 'vitest';
import { CityCode } from '../../../../constants/constants';
import { LinePathType, LineStyleType } from '../../../../constants/lines';
import { makeLinearPath, makePoint } from '../../../../constants/path';
import { dynamicColorInjection } from '../../../panels/details/color-field';
import regionalBoundary from './regional-boundary';
import shenzhenMetroOutOfStation from './shenzhen-metro-out-of-station';
import shenzhenSkyshuttle from './shenzhen-skyshuttle';
import shenzhenTram from './shenzhen-tram';

const path = makeLinearPath(makePoint(0, 0), makePoint(100, 0));
const baseProps = {
    id: 'line_sz_test' as const,
    type: LinePathType.Simple,
    path,
    newLine: false,
    handlePointerDown: () => undefined,
};

describe('Shenzhen and regional boundary line styles', () => {
    it('renders RegionalBoundary with double-dash-dot municipal pattern and calibrated stroke width', () => {
        const Component = regionalBoundary.component;
        const { container, rerender } = render(
            <svg>
                <Component {...baseProps} styleAttrs={regionalBoundary.defaultAttrs} />
            </svg>
        );
        const line = container.querySelector('path')!;
        expect(line.getAttribute('stroke')).toBe('#C8C8C8');
        expect(line.getAttribute('stroke-width')).toBe('1.9');
        expect(line.getAttribute('stroke-dasharray')).toBe('10.15 4.55 10.15 4.55 2.75 4.55');
        expect(line.getAttribute('stroke-linecap')).toBe('butt');

        rerender(
            <svg>
                <Component
                    {...baseProps}
                    styleAttrs={{ color: [CityCode.Other, 'other', '#999999', MonoColour.black] }}
                />
            </svg>
        );
        expect(line.getAttribute('stroke')).toBe('#999999');
        expect(regionalBoundary.metadata.supportsReconcile).toBe(true);
    });

    it('renders ShenzhenMetroOutOfStation with calibrated gray short dashes', () => {
        const Component = shenzhenMetroOutOfStation.component;
        const { container } = render(
            <svg>
                <Component {...baseProps} styleAttrs={shenzhenMetroOutOfStation.defaultAttrs} />
            </svg>
        );
        const line = container.querySelector('path')!;
        expect(line.getAttribute('stroke')).toBe('#898989');
        expect(line.getAttribute('stroke-width')).toBe('3');
        expect(line.getAttribute('stroke-dasharray')).toBe('3.4 2.2');
        expect(line.getAttribute('stroke-linecap')).toBe('butt');
        expect(shenzhenMetroOutOfStation.metadata.supportsReconcile).toBe(true);
    });

    it.each([
        [LineStyleType.ShenzhenTram, shenzhenTram],
        [LineStyleType.ShenzhenSkyshuttle, shenzhenSkyshuttle],
    ] as const)('renders %s at calibrated 3.5 width and #B4B4B5 default gray', (styleType, style) => {
        const Component = style.component;
        const { container } = render(
            <svg>
                <Component {...baseProps} styleAttrs={style.defaultAttrs} />
            </svg>
        );
        const line = container.querySelector('path')!;
        expect(line.getAttribute('stroke')).toBe('#B4B4B5');
        expect(line.getAttribute('stroke-width')).toBe('3.5');
        expect(line.getAttribute('stroke-linecap')).toBe('round');
        expect(style.metadata.supportsReconcile).toBe(true);
        expect(dynamicColorInjection.has(styleType)).toBe(false);
    });

    it('keeps RegionalBoundary outside dynamic color injection so metro themes do not overwrite gray defaults', () => {
        expect(dynamicColorInjection.has(LineStyleType.RegionalBoundary)).toBe(false);
    });
});

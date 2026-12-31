import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { LinePathType, LineStyleType } from '../../../../constants/lines';
import { makeLinearPath, makePoint } from '../../../../constants/path';
import { dynamicColorInjection } from '../../../panels/details/color-field';
import shenzhenMetroOutOfStation from './shenzhen-metro-out-of-station';
import shenzhenRegionalBoundary from './shenzhen-regional-boundary';
import shenzhenTram from './shenzhen-tram';

const path = makeLinearPath(makePoint(0, 0), makePoint(100, 0));
const baseProps = {
    id: 'line_sz_test' as const,
    type: LinePathType.Simple,
    path,
    newLine: false,
    handlePointerDown: () => undefined,
};

describe('Shenzhen line styles', () => {
    it('renders ShenzhenRegionalBoundary with fixed #C8C8C8 double-dash-dot pattern and calibrated stroke width', () => {
        const Component = shenzhenRegionalBoundary.component;
        const { container } = render(
            <svg>
                <Component {...baseProps} styleAttrs={shenzhenRegionalBoundary.defaultAttrs} />
            </svg>
        );
        const line = container.querySelector('path')!;
        expect(line.getAttribute('stroke')).toBe('#C8C8C8');
        expect(line.getAttribute('stroke-width')).toBe('1.9');
        expect(line.getAttribute('stroke-dasharray')).toBe('10.15 4.55 10.15 4.55 2.75 4.55');
        expect(line.getAttribute('stroke-linecap')).toBe('butt');
        expect(shenzhenRegionalBoundary.metadata.supportsReconcile).toBe(true);
        expect(dynamicColorInjection.has(LineStyleType.ShenzhenRegionalBoundary)).toBe(false);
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

    it('renders ShenzhenTram with fixed #B4B4B5 gray and calibrated 3.5 width', () => {
        const Component = shenzhenTram.component;
        const { container } = render(
            <svg>
                <Component {...baseProps} styleAttrs={shenzhenTram.defaultAttrs} />
            </svg>
        );
        const line = container.querySelector('path')!;
        expect(line.getAttribute('stroke')).toBe('#B4B4B5');
        expect(line.getAttribute('stroke-width')).toBe('3.5');
        expect(line.getAttribute('stroke-linecap')).toBe('round');
        expect(shenzhenTram.metadata.supportsReconcile).toBe(true);
        expect(dynamicColorInjection.has(LineStyleType.ShenzhenTram)).toBe(false);
    });
});

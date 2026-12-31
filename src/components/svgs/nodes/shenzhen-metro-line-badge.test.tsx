import { fireEvent, render } from '@testing-library/react';
import { MonoColour } from '@railmapgen/rmg-palette-resources';
import { describe, expect, it, vi } from 'vitest';
import { CityCode } from '../../../constants/constants';
import { MiscNodeType } from '../../../constants/nodes';
import { dynamicColorInjection } from '../../panels/details/color-field';
import shenzhenMetroLineBadge from './shenzhen-metro-line-badge';
import shenzhenMetroNumLineBadge from './shenzhenmetro-num-line-badge';

const events = {
    id: 'misc_node_sz_badge' as const,
    x: 0,
    y: 0,
    handlePointerDown: vi.fn(),
    handlePointerMove: vi.fn(),
    handlePointerUp: vi.fn(),
};

describe('Shenzhen Metro line badge', () => {
    it('renders a 27x27 square rounded badge for single-digit lines', () => {
        const Component = shenzhenMetroLineBadge.component;
        const handlePointerDown = vi.fn();
        const { container } = render(
            <svg>
                <Component
                    {...events}
                    handlePointerDown={handlePointerDown}
                    attrs={{
                        ...shenzhenMetroLineBadge.defaultAttrs,
                        num: 4,
                        color: [CityCode.Shenzhen, 'sz4', '#D23119', MonoColour.white],
                    }}
                />
            </svg>
        );

        const group = container.querySelector('svg > g')!;
        expect(group.getAttribute('transform')).toBe('scale(1)');
        const rect = container.querySelector('rect')!;
        expect(rect.getAttribute('width')).toBe('27');
        expect(rect.getAttribute('height')).toBe('27');
        expect(rect.getAttribute('rx')).toBe('1.8');
        expect(rect.getAttribute('fill')).toBe('#D23119');

        const text = container.querySelector('text')!;
        expect(text.textContent).toBe('4');
        expect(text.getAttribute('font-size')).toBe('23.5');
        expect(text.getAttribute('fill')).toBe(MonoColour.white);

        fireEvent.pointerDown(group);
        expect(handlePointerDown).toHaveBeenCalledWith(events.id, expect.anything());
    });

    it('horizontally condenses multi-digit numbers, scales down in tram mode, and respects dark foreground color', () => {
        const Component = shenzhenMetroLineBadge.component;
        const { container } = render(
            <svg>
                <Component
                    {...events}
                    attrs={{
                        ...shenzhenMetroLineBadge.defaultAttrs,
                        num: 14,
                        tram: true,
                        color: [CityCode.Shenzhen, 'sz14', '#E8CC64', MonoColour.black],
                    }}
                />
            </svg>
        );

        expect(container.querySelector('svg > g')!.getAttribute('transform')).toBe(`scale(${14 / 27})`);
        const text = container.querySelector('text')!;
        expect(text.textContent).toBe('14');
        expect(text.getAttribute('transform')).toBe('translate(0, 8.4) scale(0.96, 1)');
        expect(text.getAttribute('font-size')).toBe('24.5');
        expect(text.getAttribute('letter-spacing')).toBe('0.3');
        expect(text.getAttribute('fill')).toBe(MonoColour.black);
    });

    it('renders branch lines with the subscript 支 glyph', () => {
        const Component = shenzhenMetroLineBadge.component;
        const { container } = render(
            <svg>
                <Component
                    {...events}
                    attrs={{
                        ...shenzhenMetroLineBadge.defaultAttrs,
                        num: 6,
                        isBranch: true,
                        color: [CityCode.Shenzhen, 'sz6b', '#018881', MonoColour.white],
                    }}
                />
            </svg>
        );

        const texts = Array.from(container.querySelectorAll('text'));
        expect(texts).toHaveLength(2);
        expect(texts[0].textContent).toBe('6');
        expect(texts[0].getAttribute('transform')).toBe('translate(-4.9, 8.0) scale(0.88, 1)');
        expect(texts[1].textContent).toBe('支');
        expect(texts[1].getAttribute('font-size')).toBe('10.8');
    });

    it('registers for dynamic color injection while preserving the legacy horizontal badge intact', () => {
        expect(dynamicColorInjection.has(MiscNodeType.ShenzhenMetroLineBadge)).toBe(true);
        expect(dynamicColorInjection.has(MiscNodeType.ShenzhenMetroNumLineBadge)).toBe(true);

        const LegacyComponent = shenzhenMetroNumLineBadge.component;
        const { container } = render(
            <svg>
                <LegacyComponent {...events} attrs={shenzhenMetroNumLineBadge.defaultAttrs} />
            </svg>
        );
        expect(container.querySelector('rect')!.getAttribute('height')).toBe('16');
        expect(container.textContent).toContain('号线');
    });
});

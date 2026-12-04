import { act, fireEvent } from '@testing-library/react';
import { MonoColour } from '@railmapgen/rmg-palette-resources';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { CityCode } from '../../../../constants/constants';
import { LinePathType, LineStyleType } from '../../../../constants/lines';
import {
    cubicTo,
    lineTo,
    makeComplexOpenPath,
    makeCubicPath,
    makeEmptyOpenPath,
    makeLinearPath,
    makePoint,
    makeRoundedTurnPath,
    makeSharpTurnPath,
    moveTo,
} from '../../../../constants/path';
import { createStore } from '../../../../redux';
import { onPaletteAppClipEmit } from '../../../../redux/runtime/runtime-slice';
import { render } from '../../../../test-utils';
import { ColorFieldContext } from '../../../panels/details/color-field';
import taipeiMaokongGondolaTransfer from './taipei-maokong-gondola-transfer';
import taipeiMetroOutOfStation from './taipei-metro-out-of-station';
import taipeiTaiwanRailway from './taipei-taiwan-railway';

const props = {
    id: 'line_test' as const,
    type: LinePathType.Simple,
    path: makeLinearPath(makePoint(0, 0), makePoint(100, 0)),
    newLine: false,
    handlePointerDown: () => undefined,
};

const geometries = [
    props.path,
    makeSharpTurnPath(makePoint(0, 0), makePoint(50, 0), makePoint(50, 50)),
    makeRoundedTurnPath(
        makePoint(0, 0),
        makePoint(40, 0),
        makePoint(45, 0),
        makePoint(50, 5),
        makePoint(50, 10),
        makePoint(50, 50)
    ),
    makeCubicPath(makePoint(-80, 0), makePoint(-40, -90), makePoint(40, 90), makePoint(80, 0)),
    makeCubicPath(makePoint(-80, 0), makePoint(-80, 0), makePoint(80, 0), makePoint(80, 0)),
    makeComplexOpenPath([
        moveTo(makePoint(0, 0)),
        lineTo(makePoint(30, 0)),
        cubicTo(makePoint(50, -30), makePoint(80, 30), makePoint(100, 0)),
        lineTo(makePoint(130, 0)),
    ]),
];

describe('Taipei Taiwan Railway', () => {
    const Component = taipeiTaiwanRailway.component;
    const baseProps = { ...props, styleAttrs: taipeiTaiwanRailway.defaultAttrs };

    it('leaves transparent central slots in the calibrated translucent railway', () => {
        const { container, rerender } = render(
            <svg>
                <Component {...baseProps} />
            </svg>
        );
        const paths = container.querySelectorAll('svg > g > path');
        const clip = container.querySelector('defs > [id]')!;
        const clipPath = clip.querySelector('path')!;
        expect(container.querySelector('svg > g')).toHaveAttribute('opacity', '0.25');
        expect(paths[0]).toHaveAttribute('stroke-width', '3.3');
        expect(paths[0]).toHaveAttribute('stroke', '#767475');
        expect(paths[0]).toHaveAttribute('clip-path', `url(#${clip.id})`);
        expect(paths[1]).toHaveAttribute('stroke-width', '1.7');
        expect(paths[1]).toHaveAttribute('stroke-dasharray', '6 6');
        expect(paths[1]).toHaveAttribute('stroke-dashoffset', '6');
        expect(clipPath).toHaveAttribute('clip-rule', 'evenodd');
        expect(clipPath).toHaveAttribute('fill', 'black');
        const outlines = clipPath.getAttribute('d')!.split('Z').filter(Boolean);
        expect(outlines).toHaveLength(2);
        outlines.forEach((outline, index) => {
            const coordinates = outline.match(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi)!.map(Number);
            const yCoordinates = coordinates.filter((_, index) => index % 2 === 1);
            expect(new Set(yCoordinates)).toEqual(new Set(index === 0 ? [-1.65, 1.65] : [-0.85, 0.85]));
        });
        expect(container.querySelector('svg')!.outerHTML).not.toMatch(/stroke="white"|fill="white"|<mask/);
        rerender(
            <svg>
                <Component {...baseProps} styleAttrs={{ ...taipeiTaiwanRailway.defaultAttrs, opacity: 'opaque' }} />
            </svg>
        );
        expect(container.querySelector('svg > g')).toHaveAttribute('opacity', '1');
    });

    it('applies a selected color to both rails and crossbars while retaining opacity and transparent slots', () => {
        const { container } = render(
            <svg>
                <Component
                    {...baseProps}
                    styleAttrs={{ color: [CityCode.Taipei, 'railway', '#BE8841', MonoColour.white], opacity: 'preset' }}
                />
            </svg>
        );
        expect(container.querySelector('svg > g')).toHaveAttribute('opacity', '0.25');
        for (const paintedPath of container.querySelectorAll('svg > g > path')) {
            expect(paintedPath).toHaveAttribute('stroke', '#BE8841');
            expect(paintedPath).toHaveAttribute('fill', 'none');
        }
        expect(container.querySelector('defs path')).toHaveAttribute('clip-rule', 'evenodd');
        expect(container.querySelectorAll('svg > g > path')[1]).toHaveAttribute('stroke-dasharray', '6 6');
    });

    it.each(geometries)('keeps straight and curved railway outlines finite (%#)', path => {
        const { container } = render(
            <svg>
                <Component {...baseProps} path={path} />
            </svg>
        );
        const clipD = container.querySelector('defs path')!.getAttribute('d');
        expect(clipD).not.toBe('');
        expect(clipD).not.toMatch(/NaN|Infinity/);
    });

    it('keeps the canvas and tool preview clipping resources independent', () => {
        const { container } = render(
            <>
                <svg>
                    <Component {...baseProps} />
                </svg>
                <svg>
                    <Component {...baseProps} newLine />
                </svg>
            </>
        );
        const clips = [...container.querySelectorAll('defs > [id]')];
        expect(new Set(clips.map(clip => clip.id)).size).toBe(2);
        expect(container.querySelectorAll('svg > g')[1]).toHaveAttribute('pointer-events', 'none');
    });

    it('offers only preset and opaque appearance modes and preserves the selected color', () => {
        const AttrsComponent = taipeiTaiwanRailway.attrsComponent;
        const handleAttrsUpdate = vi.fn();
        const { getByRole, queryByRole } = render(
            <AttrsComponent
                id="line_test"
                attrs={taipeiTaiwanRailway.defaultAttrs}
                reconcileId=""
                handleAttrsUpdate={handleAttrsUpdate}
            />
        );
        const select = getByRole('combobox');
        expect(select).toHaveValue('preset');
        expect(Array.from(select.querySelectorAll('option')).map(option => option.value)).toEqual(['preset', 'opaque']);
        expect(queryByRole('spinbutton')).toBeNull();
        fireEvent.change(select, { target: { value: 'opaque' } });
        expect(handleAttrsUpdate).toHaveBeenLastCalledWith('line_test', {
            ...taipeiTaiwanRailway.defaultAttrs,
            opacity: 'opaque',
        });
        fireEvent.change(select, { target: { value: 'preset' } });
        expect(handleAttrsUpdate).toHaveBeenLastCalledWith('line_test', {
            ...taipeiTaiwanRailway.defaultAttrs,
            opacity: 'preset',
        });
    });

    it('changes the palette color through the details field while preserving opacity', () => {
        const AttrsComponent = taipeiTaiwanRailway.attrsComponent;
        const attrs = { ...taipeiTaiwanRailway.defaultAttrs, opacity: 'opaque' as const };
        const handleAttrsUpdate = vi.fn();
        const store = createStore();
        const { container } = render(
            <ColorFieldContext.Provider value={{ type: LineStyleType.TaipeiTaiwanRailway, attrs, handleAttrsUpdate }}>
                <AttrsComponent id="line_test" attrs={attrs} reconcileId="" handleAttrsUpdate={vi.fn()} />
            </ColorFieldContext.Provider>,
            { store }
        );
        const color = [CityCode.Taipei, 'railway', '#BE8841', MonoColour.white] as const;
        fireEvent.click(container.querySelector('button')!);
        act(() => {
            store.dispatch(onPaletteAppClipEmit([...color]));
        });
        expect(handleAttrsUpdate).toHaveBeenLastCalledWith({ color: [...color], opacity: 'opaque' });
    });

    it.each([
        [1, '1'],
        [0.6, '0.25'],
        [0, '0.25'],
    ] as const)('maps legacy numeric opacity %s to the corresponding appearance mode', (opacity, expected) => {
        const { container } = render(
            <svg>
                <Component {...baseProps} styleAttrs={{ ...taipeiTaiwanRailway.defaultAttrs, opacity }} />
            </svg>
        );
        expect(container.querySelector('svg > g')).toHaveAttribute('opacity', expected);
    });
});

describe('Taipei Maokong Gondola walking connection', () => {
    const Component = taipeiMaokongGondolaTransfer.component;
    const baseProps = { ...props, styleAttrs: taipeiMaokongGondolaTransfer.defaultAttrs };

    it('renders a trimmed gray dashed shaft with geometric outward arrows at both ends and no SVG markers', () => {
        const { container } = render(
            <svg>
                <Component {...baseProps} />
            </svg>
        );
        const shaft = container.querySelector('[data-taipei-walking-shaft]')!;
        const startArrow = container.querySelector('[data-taipei-walking-arrow="start"]')!;
        const endArrow = container.querySelector('[data-taipei-walking-arrow="end"]')!;
        expect(shaft).toHaveAttribute('stroke-width', '1.5');
        expect(shaft).toHaveAttribute('stroke-dasharray', '1.35 0.6');
        expect(shaft).toHaveAttribute('stroke', '#767475');
        expect(shaft).not.toHaveAttribute('marker-start');
        expect(shaft).not.toHaveAttribute('marker-end');
        const shaftCoords = shaft
            .getAttribute('d')!
            .match(/-?\d+(?:\.\d+)?/g)!
            .map(Number);
        expect(shaftCoords[0]).toBeCloseTo(3.7);
        expect(shaftCoords[1]).toBeCloseTo(0);
        expect(shaftCoords[2]).toBeCloseTo(96.3);
        expect(shaftCoords[3]).toBeCloseTo(0);
        expect(startArrow).toHaveAttribute('fill', '#767475');
        expect(endArrow).toHaveAttribute('fill', '#767475');
        expect(container.querySelector('marker')).toBeNull();
        expect(container.querySelector('text')).toBeNull();
    });

    it.each(geometries)('builds finite trimmed shaft and endpoint arrow geometry (%#)', path => {
        const { container } = render(
            <svg>
                <Component {...baseProps} path={path} />
            </svg>
        );
        const shaftD = container.querySelector('[data-taipei-walking-shaft]')!.getAttribute('d')!;
        const startD = container.querySelector('[data-taipei-walking-arrow="start"]')!.getAttribute('d')!;
        const endD = container.querySelector('[data-taipei-walking-arrow="end"]')!.getAttribute('d')!;
        expect(shaftD).not.toBe('');
        expect(startD).not.toBe('');
        expect(endD).not.toBe('');
        expect(`${shaftD} ${startD} ${endD}`).not.toMatch(/NaN|Infinity/);
    });

    it('omits the dashed shaft on very short segments so dashes never overlap arrows', () => {
        const shortPath = makeLinearPath(makePoint(0, 0), makePoint(6, 0));
        const { container } = render(
            <svg>
                <Component {...baseProps} path={shortPath} />
            </svg>
        );
        expect(container.querySelector('[data-taipei-walking-shaft]')).toHaveAttribute('d', '');
        expect(container.querySelector('[data-taipei-walking-arrow="start"]')).not.toBeNull();
        expect(container.querySelector('[data-taipei-walking-arrow="end"]')).not.toBeNull();
    });

    it('supports hiding arrows via showArrows=false to render a full-length dashed corridor', () => {
        const { container } = render(
            <svg>
                <Component {...baseProps} styleAttrs={{ showArrows: false }} />
            </svg>
        );
        expect(container.querySelector('[data-taipei-walking-shaft]')).toHaveAttribute('d', props.path.d);
        expect(container.querySelector('[data-taipei-walking-arrow="start"]')).toBeNull();
        expect(container.querySelector('[data-taipei-walking-arrow="end"]')).toBeNull();

        const AttrsComponent = taipeiMaokongGondolaTransfer.attrsComponent;
        const handleAttrsUpdate = vi.fn();
        const { getByRole } = render(
            <AttrsComponent
                id="line_test"
                attrs={taipeiMaokongGondolaTransfer.defaultAttrs}
                reconcileId=""
                handleAttrsUpdate={handleAttrsUpdate}
            />
        );
        const toggle = getByRole('checkbox');
        expect(toggle).toBeChecked();
        fireEvent.click(toggle);
        expect(handleAttrsUpdate).toHaveBeenLastCalledWith('line_test', { showArrows: false });
    });
});

describe('Taipei additional connection style compatibility', () => {
    for (const style of [taipeiTaiwanRailway, taipeiMaokongGondolaTransfer]) {
        it.each([makeEmptyOpenPath(), makeLinearPath(makePoint(0, 0), makePoint(0, 0))])(
            `does not draw empty or coincident geometry for ${style.metadata.displayName} (%#)`,
            path => {
                const Component = style.component;
                const { container } = render(
                    <svg>
                        <Component
                            {...props}
                            styleAttrs={{ ...taipeiTaiwanRailway.defaultAttrs, ...style.defaultAttrs }}
                            path={path}
                        />
                    </svg>
                );
                if (style === taipeiTaiwanRailway) {
                    expect(container.querySelector('defs path')).toHaveAttribute('d', '');
                } else {
                    expect(container.querySelector('svg > g > path')).toHaveAttribute('d', '');
                }
            }
        );
        it(`supports all seven open paths and reconcile for ${style.metadata.displayName}`, () => {
            expect(style.metadata.supportLinePathType).toEqual(expect.arrayContaining(Object.values(LinePathType)));
            expect(style.metadata.supportsReconcile).toBe(true);
        });
    }
});

describe('Taipei video frame SVG resources', () => {
    it.each([taipeiMetroOutOfStation, taipeiTaiwanRailway, taipeiMaokongGondolaTransfer])(
        'isolates edge definitions across independent static render batches (%#)',
        style => {
            const Component = style.component;
            const markup = (['line_first', 'line_second'] as const).map((id, index) =>
                renderToStaticMarkup(
                    <svg>
                        <Component
                            {...props}
                            id={id}
                            path={geometries[index]}
                            styleAttrs={{ ...taipeiTaiwanRailway.defaultAttrs, ...style.defaultAttrs }}
                        />
                    </svg>
                )
            );
            const svg = new DOMParser().parseFromString(
                `<svg xmlns="http://www.w3.org/2000/svg">${markup.join('')}</svg>`,
                'image/svg+xml'
            ).documentElement;
            if (style === taipeiMaokongGondolaTransfer) {
                expect(svg.querySelectorAll('defs > [id]')).toHaveLength(0);
                Array.from(svg.children).forEach(group => {
                    expect(group.querySelector('[data-taipei-walking-shaft]')!.getAttribute('d')).not.toBe('');
                    expect(group.querySelector('[data-taipei-walking-arrow="start"]')).not.toBeNull();
                    expect(group.querySelector('[data-taipei-walking-arrow="end"]')).not.toBeNull();
                });
            } else {
                const definitions = Array.from(svg.querySelectorAll('defs > [id]'));
                expect(new Set(definitions.map(definition => definition.id)).size).toBe(2);
                Array.from(svg.children).forEach((group, index) => {
                    const path = group.querySelector('path')!;
                    const definition = group.querySelector('defs > [id]')!;
                    expect(path.getAttribute('d')).toBe(geometries[index].d);
                    expect(path.getAttribute('clip-path')).toBe(`url(#${definition.id})`);
                });
            }
        }
    );
});

// eslint-disable-next-line import/no-unassigned-import
import '@testing-library/jest-dom/vitest';
import { MonoColour } from '@railmapgen/rmg-palette-resources';
import { fireEvent, render } from '@testing-library/react';
import React from 'react';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { CityCode, MiscNodeId, Theme } from '../../../constants/constants';
import { defaultMasterTransform } from '../../../constants/master';
import { NodeComponentProps } from '../../../constants/nodes';
import type { MasterAttributes } from './master';

vi.mock('@chakra-ui/react', () => ({
    Alert: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
    AlertDescription: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
    AlertIcon: () => <span />,
    AlertTitle: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
    Button: ({ children, onClick }: React.PropsWithChildren<{ onClick?: () => void }>) => (
        <button onClick={onClick}>{children}</button>
    ),
    Flex: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
    IconButton: ({ onClick, 'aria-label': ariaLabel }: { onClick?: () => void; 'aria-label'?: string }) => (
        <button aria-label={ariaLabel} onClick={onClick} />
    ),
    Spacer: () => <span />,
}));

vi.mock('@railmapgen/rmg-components', () => ({
    RmgFields: ({ fields }: { fields: any[] }) => (
        <div>
            {fields.map((field, index) => {
                if (field.type === 'select') {
                    return (
                        <label key={index}>
                            <span>{field.label}</span>
                            <select
                                aria-label={field.label}
                                value={field.value}
                                onChange={e => field.onChange?.(e.target.value)}
                            >
                                {Object.entries(field.options ?? {}).map(([key, val]) => (
                                    <option key={key} value={key}>
                                        {String(val)}
                                    </option>
                                ))}
                            </select>
                        </label>
                    );
                }
                if (field.type === 'input' || field.type === 'textarea') {
                    return (
                        <label key={index}>
                            <span>{field.label}</span>
                            <input
                                aria-label={field.label}
                                value={field.value ?? ''}
                                onChange={e => field.onChange?.(e.target.value)}
                            />
                        </label>
                    );
                }
                return <div key={index}>{field.component}</div>;
            })}
        </div>
    ),
    RmgLabel: ({ children }: React.PropsWithChildren) => <label>{children}</label>,
    RmgLineBadge: ({ name, bg, fg }: { name: string; bg?: string; fg?: string }) => (
        <span data-testid="master-badge" data-name={name} data-bg={bg} data-fg={fg}>
            {name}
        </span>
    ),
}));

vi.mock('react-i18next', async () => {
    const actual = await vi.importActual('react-i18next');
    return {
        ...actual,
        useTranslation: () => ({ t: (key: string) => key }),
    };
});

let lastMockMasterImportOnSubmit: ((param: MasterAttributes) => void) | undefined;

vi.mock('../../page-header/master-import', () => ({
    MasterImport: ({ isOpen, onSubmit }: { isOpen: boolean; onSubmit: (param: MasterAttributes) => void }) => {
        lastMockMasterImportOnSubmit = onSubmit;
        return isOpen ? <div data-testid="mock-master-import" /> : null;
    },
}));

vi.mock('../../page-header/master-manager', () => ({
    MasterManager: () => null,
}));

vi.mock('../../panels/theme-button', () => ({
    default: () => null,
}));

vi.mock('../../../util/hooks', () => ({
    usePaletteTheme: () => ({ theme: undefined, requestThemeChange: () => undefined }),
}));

const theme: Theme = [CityCode.Shanghai, 'sh1', '#E4002B', MonoColour.white];
const secondTheme: Theme = [CityCode.Guangzhou, 'gz1', '#F3D03E', MonoColour.black];
const updatedTheme: Theme = [CityCode.Beijing, 'bj1', '#C23A30', MonoColour.white];
let MasterNodeComponent: React.FC<NodeComponentProps<MasterAttributes>>;
let MasterAttrsComponent: React.FC<{
    id: string;
    attrs: MasterAttributes;
    handleAttrsUpdate: (id: string, attrs: MasterAttributes) => void;
}>;
let scopeMasterCss: (cssString: string, id: string) => string;

const baseProps = {
    id: 'misc_node_master' as MiscNodeId,
    x: 0,
    y: 0,
    handlePointerDown: vi.fn(),
    handlePointerMove: vi.fn(),
    handlePointerUp: vi.fn(),
};

describe('MasterNode rendering', () => {
    beforeAll(async () => {
        const masterNode = await import('./master');
        MasterNodeComponent = masterNode.default.component;
        MasterAttrsComponent = masterNode.default.attrsComponent as typeof MasterAttrsComponent;
        scopeMasterCss = masterNode.scopeMasterCss;
    });

    it('renders legacy v2/v3 masters through attrs and top-level color', () => {
        const attrs: MasterAttributes = {
            randomId: 'legacy',
            version: 3,
            transform: defaultMasterTransform,
            nodeType: 'MiscNode',
            components: [{ id: 'width', label: 'width', type: 'number', defaultValue: 6, value: 6 }],
            color: { id: 'color', label: 'color', type: 'color', defaultValue: theme },
            svgs: [
                {
                    id: 'rect',
                    type: 'rect',
                    attrs: {
                        x: '=width',
                        y: '=width + 1',
                        width: '=10',
                        height: '=5',
                        fill: '=color[2]',
                    },
                },
            ],
        };

        const { container } = render(
            <svg>
                <MasterNodeComponent {...baseProps} attrs={attrs} />
            </svg>
        );

        const rect = container.querySelector('rect');
        expect(container.querySelector('g[transform="translate(6, 7)"]')).not.toBeNull();
        expect(rect?.getAttribute('x')).toBe('0');
        expect(rect?.getAttribute('y')).toBe('0');
        expect(rect?.getAttribute('fill')).toBe(theme[2]);
    });

    it('renders v4 masters from attrBindings without attrs or top-level color', () => {
        const attrs: MasterAttributes = {
            randomId: 'v4',
            version: 4,
            transform: defaultMasterTransform,
            nodeType: 'MiscNode',
            components: [
                { id: 'primary', label: 'param_color', name: 'Line color', type: 'color', defaultValue: theme },
            ],
            svgs: [
                {
                    id: 'rect',
                    type: 'rect',
                    attrBindings: {
                        x: { kind: 'literal', value: 3 },
                        y: { kind: 'literal', value: 4 },
                        width: { kind: 'literal', value: 10 },
                        height: { kind: 'literal', value: 5 },
                        fill: { kind: 'variable', componentId: 'primary', path: 'hex' },
                        stroke: { kind: 'literal', value: '#111111' },
                        'stroke-width': { kind: 'literal', value: 2 },
                        strokeWidth: { kind: 'literal', value: 0 },
                        'fill-rule': { kind: 'literal', value: 'evenodd' },
                        class: { kind: 'literal', value: 'master-shape' },
                    },
                },
            ],
        };

        const { container } = render(
            <svg>
                <MasterNodeComponent {...baseProps} attrs={attrs} />
            </svg>
        );

        const rect = container.querySelector('rect');
        expect(container.querySelector('g[transform="translate(3, 4)"]')).not.toBeNull();
        expect(rect?.getAttribute('x')).toBe('0');
        expect(rect?.getAttribute('y')).toBe('0');
        expect(rect?.getAttribute('fill')).toBe(theme[2]);
        expect(rect?.getAttribute('stroke')).toBe('#111111');
        expect(rect?.getAttribute('stroke-width')).toBe('2');
        expect(rect?.getAttribute('fill-rule')).toBe('evenodd');
        expect(rect?.getAttribute('class')).toBe('master-shape');
    });

    it('normalizes SVG style strings for React rendering', () => {
        const attrs: MasterAttributes = {
            randomId: 'v4-style',
            version: 4,
            transform: defaultMasterTransform,
            nodeType: 'MiscNode',
            components: [],
            svgs: [
                {
                    id: 'path',
                    type: 'path',
                    attrBindings: {
                        d: { kind: 'literal', value: 'M0 0L10 0' },
                        style: { kind: 'literal', value: 'fill: none; stroke: #123456; stroke-width: 3' },
                    },
                },
            ],
        };

        const { container } = render(
            <svg>
                <MasterNodeComponent {...baseProps} attrs={attrs} />
            </svg>
        );

        const path = container.querySelector('path');
        expect(path?.style.fill).toBe('none');
        expect(path?.style.stroke).toBe('#123456');
        expect(path?.style.strokeWidth).toBe('3');
    });

    it('uses the whole wrapper as the station core for v4 station masters without core', () => {
        const handlePointerDown = vi.fn();
        const attrs: MasterAttributes = {
            randomId: 'v4-station',
            version: 4,
            transform: defaultMasterTransform,
            nodeType: 'Station',
            components: [],
            svgs: [
                {
                    id: 'rect',
                    type: 'rect',
                    attrBindings: {
                        x: { kind: 'literal', value: 0 },
                        y: { kind: 'literal', value: 0 },
                        width: { kind: 'literal', value: 10 },
                        height: { kind: 'literal', value: 5 },
                    },
                },
            ],
        };

        const { container } = render(
            <svg>
                <MasterNodeComponent {...baseProps} handlePointerDown={handlePointerDown} attrs={attrs} />
            </svg>
        );

        const core = container.querySelector('[id="stn_core_misc_node_master"]');
        expect(container.querySelectorAll('[id="stn_core_misc_node_master"]')).toHaveLength(1);
        expect(core?.tagName.toLowerCase()).toBe('g');

        fireEvent.pointerDown(core!);
        expect(handlePointerDown).toHaveBeenCalledWith(baseProps.id, expect.anything());
    });

    it('ignores stale core fields for v4 station masters', () => {
        const attrs: MasterAttributes = {
            randomId: 'v4-station',
            version: 4,
            transform: defaultMasterTransform,
            nodeType: 'Station',
            components: [],
            core: 'rect',
            svgs: [
                {
                    id: 'rect',
                    type: 'rect',
                    attrBindings: {
                        x: { kind: 'literal', value: 0 },
                        y: { kind: 'literal', value: 0 },
                        width: { kind: 'literal', value: 10 },
                        height: { kind: 'literal', value: 5 },
                    },
                },
            ],
        };

        const { container } = render(
            <svg>
                <MasterNodeComponent {...baseProps} attrs={attrs} />
            </svg>
        );

        const coreElements = container.querySelectorAll('[id="stn_core_misc_node_master"]');
        expect(coreElements).toHaveLength(1);
        expect(coreElements[0].tagName.toLowerCase()).toBe('g');
    });

    it('keeps legacy station master core on the configured child element', () => {
        const attrs: MasterAttributes = {
            randomId: 'legacy-station',
            version: 3,
            transform: defaultMasterTransform,
            nodeType: 'Station',
            components: [{ id: 'width', label: 'width', type: 'number', defaultValue: 10, value: 10 }],
            core: 'rect',
            svgs: [
                {
                    id: 'rect',
                    type: 'rect',
                    attrs: {
                        x: '=0',
                        y: '=0',
                        width: '=width',
                        height: '=5',
                    },
                },
            ],
        };

        const { container } = render(
            <svg>
                <MasterNodeComponent {...baseProps} attrs={attrs} />
            </svg>
        );

        const coreElements = container.querySelectorAll('[id="stn_core_misc_node_master"]');
        expect(coreElements).toHaveLength(1);
        expect(coreElements[0].tagName.toLowerCase()).toBe('rect');
    });

    it('renders and updates multiple v4 color variables independently', () => {
        const makeAttrs = (primary: Theme, secondary: Theme): MasterAttributes => ({
            randomId: 'v4',
            version: 4,
            transform: defaultMasterTransform,
            nodeType: 'MiscNode',
            components: [
                { id: 'primary', label: 'param_primary', type: 'color', defaultValue: theme, value: primary },
                {
                    id: 'secondary',
                    label: 'param_secondary',
                    type: 'color',
                    defaultValue: secondTheme,
                    value: secondary,
                },
            ],
            svgs: [
                {
                    id: 'rect',
                    type: 'rect',
                    attrBindings: {
                        x: { kind: 'literal', value: 0 },
                        y: { kind: 'literal', value: 0 },
                        width: { kind: 'literal', value: 10 },
                        height: { kind: 'literal', value: 5 },
                        fill: { kind: 'formula', expression: '{param_primary}' },
                        stroke: { kind: 'formula', expression: '{param_secondary.hex}' },
                        color: { kind: 'formula', expression: '{param_secondary.text}' },
                    },
                },
            ],
        });

        const { container, rerender } = render(
            <svg>
                <MasterNodeComponent {...baseProps} attrs={makeAttrs(theme, secondTheme)} />
            </svg>
        );

        let rect = container.querySelector('rect');
        expect(rect?.getAttribute('fill')).toBe(theme[2]);
        expect(rect?.getAttribute('stroke')).toBe(secondTheme[2]);
        expect(rect?.getAttribute('color')).toBe(secondTheme[3]);

        rerender(
            <svg>
                <MasterNodeComponent {...baseProps} attrs={makeAttrs(updatedTheme, secondTheme)} />
            </svg>
        );

        rect = container.querySelector('rect');
        expect(rect?.getAttribute('fill')).toBe(updatedTheme[2]);
        expect(rect?.getAttribute('stroke')).toBe(secondTheme[2]);
        expect(rect?.getAttribute('color')).toBe(secondTheme[3]);
    });

    it('renders v4 station-name composite with multiline TextCh (grow up) and TextEn (grow down) via MultilineText', () => {
        const yCond = (top: number, bottom: number, middle: number) => ({
            kind: 'conditional' as const,
            if: {
                left: { source: 'variable' as const, componentId: 'component_nameOffsetY' },
                operator: 'eq' as const,
                right: { source: 'literal' as const, value: 'top' },
            },
            then: { kind: 'literal' as const, value: top },
            else: {
                kind: 'conditional' as const,
                if: {
                    left: { source: 'variable' as const, componentId: 'component_nameOffsetY' },
                    operator: 'eq' as const,
                    right: { source: 'literal' as const, value: 'bottom' },
                },
                then: { kind: 'literal' as const, value: bottom },
                else: { kind: 'literal' as const, value: middle },
            },
        });
        const makeStationAttrs = (offsetY: 'top' | 'middle' | 'bottom'): MasterAttributes => ({
            randomId: 'v4-station-name',
            version: 4,
            transform: defaultMasterTransform,
            nodeType: 'Station',
            components: [
                {
                    id: 'component_nameOffsetY',
                    label: 'nameOffsetY',
                    type: 'option',
                    defaultValue: 'top',
                    value: offsetY,
                    constraints: { options: ['top', 'middle', 'bottom'] },
                },
                {
                    id: 'component_TextCh',
                    label: 'TextCh',
                    type: 'textarea',
                    defaultValue: '车站',
                    value: '上海\n虹桥',
                },
                {
                    id: 'component_TextEn',
                    label: 'TextEn',
                    type: 'textarea',
                    defaultValue: 'Station',
                    value: 'Shanghai\nHongqiao',
                },
            ],
            svgs: [
                {
                    id: 'id_station_name',
                    type: 'g',
                    compositePresetId: 'station-name',
                    attrBindings: {},
                    children: [
                        {
                            id: 'id_text_ch',
                            type: 'text',
                            attrBindings: {
                                _rmp_children_text: { kind: 'variable', componentId: 'component_TextCh' },
                                x: { kind: 'literal', value: 10 },
                                y: yCond(-22, 14, -4),
                                'dominant-baseline': { kind: 'literal', value: 'central' },
                                'font-size': { kind: 'literal', value: 12 },
                                className: { kind: 'literal', value: 'rmp-name__zh' },
                            },
                        },
                        {
                            id: 'id_text_en',
                            type: 'text',
                            attrBindings: {
                                _rmp_children_text: { kind: 'variable', componentId: 'component_TextEn' },
                                x: { kind: 'literal', value: 10 },
                                y: yCond(-11.25, 24.75, 6.75),
                                'dominant-baseline': { kind: 'literal', value: 'central' },
                                'font-size': { kind: 'literal', value: 6.5 },
                                className: { kind: 'literal', value: 'rmp-name__en' },
                            },
                        },
                    ],
                },
            ],
        });

        const { container, rerender } = render(
            <svg>
                <MasterNodeComponent {...baseProps} attrs={makeStationAttrs('top')} />
            </svg>
        );

        const zhTexts = Array.from(container.querySelectorAll('text.rmp-name__zh'));
        const enTexts = Array.from(container.querySelectorAll('text.rmp-name__en'));

        expect(zhTexts.map(el => el.textContent)).toEqual(['虹桥', '上海']);
        expect(Number(zhTexts[1].getAttribute('dy'))).toBeCloseTo(-13.8, 2);
        expect(enTexts.map(el => el.textContent)).toEqual(['Shanghai', 'Hongqiao']);
        expect(Number(enTexts[1].getAttribute('dy'))).toBeCloseTo(7.47, 2);

        const compositeGroup = enTexts[0].closest('g')?.parentElement?.parentElement?.parentElement;
        expect(compositeGroup?.getAttribute('transform')).toBe('translate(0, -7.47)');

        rerender(
            <svg>
                <MasterNodeComponent {...baseProps} attrs={makeStationAttrs('bottom')} />
            </svg>
        );
        const bottomCompositeGroup = container.querySelector('text.rmp-name__zh')?.closest('g')?.parentElement
            ?.parentElement?.parentElement;
        expect(bottomCompositeGroup?.getAttribute('transform')).toBe('translate(0, 13.8)');
    });
});

describe('scopeMasterCss', () => {
    it('scopes multi-rule and comma-separated selectors and preserves @keyframes', () => {
        const css =
            '.cls-1{fill:red;}.cls-2, .cls-3{fill:blue;}@media (min-width:10px){.cls-4{fill:green;}}@keyframes spin{from{opacity:0;}to{opacity:1;}}';
        const scoped = scopeMasterCss(css, 'node_a');

        expect(scoped).toContain('#node_a .cls-1{fill:red;}');
        expect(scoped).toContain('#node_a .cls-2, #node_a .cls-3{fill:blue;}');
        expect(scoped).toContain('@media (min-width:10px){#node_a .cls-4{fill:green;}}');
        expect(scoped).toContain('@keyframes spin{from{opacity:0;}to{opacity:1;}}');
        expect(scopeMasterCss('#node_a .cls-1{fill:red;}', 'node_a')).toBe('#node_a .cls-1{fill:red;}');
    });
});

describe('MasterNode attrsComponent', () => {
    it('renders randomId badge on the left with labelColorBg and label badge on the right with #19B3EA', () => {
        const attrs: MasterAttributes = {
            randomId: 'abc123',
            label: 'Custom Label',
            labelColorBg: '#123456',
            labelColorFg: MonoColour.white,
            version: 4,
            transform: defaultMasterTransform,
            nodeType: 'MiscNode',
            svgs: [],
            components: [],
        };

        const { getAllByTestId } = render(
            <MasterAttrsComponent id="misc_node_1" attrs={attrs} handleAttrsUpdate={vi.fn()} />
        );

        const badges = getAllByTestId('master-badge');
        expect(badges[0]).toHaveAttribute('data-name', 'abc123');
        expect(badges[0]).toHaveAttribute('data-bg', '#123456');
        expect(badges[1]).toHaveAttribute('data-name', 'Custom Label');
        expect(badges[1]).toHaveAttribute('data-bg', '#19B3EA');
    });

    it('renders v4 option components as select inputs and updates immutably', () => {
        const handleAttrsUpdate = vi.fn();
        const attrs: MasterAttributes = {
            randomId: 'opt123',
            label: 'Option Node',
            version: 4,
            transform: defaultMasterTransform,
            nodeType: 'MiscNode',
            svgs: [],
            components: [
                {
                    id: 'shape',
                    label: 'shape',
                    name: 'Shape',
                    type: 'option',
                    constraints: { options: ['circle', 'square'] },
                    defaultValue: 'circle',
                    value: 'circle',
                },
            ],
        };

        const { getByLabelText } = render(
            <MasterAttrsComponent id="misc_node_opt" attrs={attrs} handleAttrsUpdate={handleAttrsUpdate} />
        );

        const select = getByLabelText('Shape') as HTMLSelectElement;
        expect(select.value).toBe('circle');

        fireEvent.change(select, { target: { value: 'square' } });
        expect(handleAttrsUpdate).toHaveBeenCalledTimes(1);
        const updated = handleAttrsUpdate.mock.calls[0][1] as MasterAttributes;
        expect(updated.components[0].value).toBe('square');
        expect(attrs.components[0].value).toBe('circle');
    });

    it('deep-clones imported params so two nodes using the same template do not share mutable state', () => {
        const sharedTemplate: MasterAttributes = {
            randomId: 'tpl_1',
            label: 'Shared',
            version: 4,
            transform: { ...defaultMasterTransform },
            nodeType: 'MiscNode',
            svgs: [],
            components: [{ id: 'txt', label: 'txt', type: 'text', defaultValue: 'init', value: 'init' }],
        };

        const updates: Record<string, MasterAttributes> = {};
        const emptyAttrs: MasterAttributes = {
            randomId: undefined,
            label: undefined,
            transform: defaultMasterTransform,
            nodeType: 'MiscNode',
            svgs: [],
            components: [],
        };

        render(
            <MasterAttrsComponent
                id="misc_node_a"
                attrs={emptyAttrs}
                handleAttrsUpdate={(nodeId, next) => {
                    updates[nodeId] = next;
                }}
            />
        );
        lastMockMasterImportOnSubmit?.(sharedTemplate);

        render(
            <MasterAttrsComponent
                id="misc_node_b"
                attrs={emptyAttrs}
                handleAttrsUpdate={(nodeId, next) => {
                    updates[nodeId] = next;
                }}
            />
        );
        lastMockMasterImportOnSubmit?.(sharedTemplate);

        expect(updates.misc_node_a).not.toBe(updates.misc_node_b);
        expect(updates.misc_node_a.components[0]).not.toBe(updates.misc_node_b.components[0]);

        const afterEditUpdates: Record<string, MasterAttributes> = {};
        const { getByLabelText } = render(
            <MasterAttrsComponent
                id="misc_node_a"
                attrs={updates.misc_node_a}
                handleAttrsUpdate={(nodeId, next) => {
                    afterEditUpdates[nodeId] = next;
                }}
            />
        );
        fireEvent.change(getByLabelText('txt'), { target: { value: 'changed' } });
        expect(afterEditUpdates.misc_node_a.components[0].value).toBe('changed');
        expect(updates.misc_node_b.components[0].value).toBe('init');
    });
});

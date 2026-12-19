import { Alert, AlertDescription, AlertIcon, AlertTitle, Button, Flex, IconButton, Spacer } from '@chakra-ui/react';
import { RmgFields, RmgFieldsField, RmgLabel, RmgLineBadge } from '@railmapgen/rmg-components';
import { MonoColour } from '@railmapgen/rmg-palette-resources';
import React, { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { MdSettings, MdUpload } from 'react-icons/md';
import { MultilineText } from '../common/multiline-text';
import { SameStyleLineEndpointOverlay } from '../common/same-style-line-endpoint-overlay';
import { AttrsProps, Theme } from '../../../constants/constants';
import { defaultMasterTransform, MasterComponent, MasterParam, MasterSvgsElem } from '../../../constants/master';
import { Node, NodeComponentProps } from '../../../constants/nodes';
import { usePaletteTheme } from '../../../util/hooks';
import { collectMasterSvgAttrErrors, evaluateMasterSvgAttrs, normalizeTheme } from '../../../util/master-attr-binding';
import { MasterImport } from '../../page-header/master-import';
import { MasterManager } from '../../page-header/master-manager';
import ThemeButton from '../../panels/theme-button';

const STATION_NAME_LINE_HEIGHT_RATIO = 1.15;
const round2 = (value: number) => Number(value.toFixed(2));
const getLineHeight = (fontSize: unknown, fallback: number) => {
    const n = Number(fontSize);
    return round2((Number.isFinite(n) && n > 0 ? n : fallback) * STATION_NAME_LINE_HEIGHT_RATIO);
};

const getStationNameGroupDy = (
    elem: MasterSvgsElem,
    components: MasterComponent[],
    evalAttrs: (child: MasterSvgsElem) => Record<string, any>
) => {
    const [textCh, textEn] = elem.children ?? [];
    if (!textCh || !textEn) return 0;
    const chAttrs = evalAttrs(textCh);
    const enAttrs = evalAttrs(textEn);
    const chLines = Math.max(1, String(chAttrs._rmp_children_text ?? '').split(/\r?\n/).length);
    const enLines = Math.max(1, String(enAttrs._rmp_children_text ?? '').split(/\r?\n/).length);
    if (chLines === 1 && enLines === 1) return 0;

    const yCond = textCh.attrBindings?.y?.kind === 'conditional' ? textCh.attrBindings.y.if : undefined;
    const left = typeof yCond === 'object' && yCond && 'left' in yCond ? yCond.left : undefined;
    const offsetYId =
        left && (('source' in left && left.source === 'variable') || ('kind' in left && left.kind === 'variable'))
            ? left.componentId
            : undefined;
    const comp =
        (offsetYId ? components.find(c => c.id === offsetYId || c.label === offsetYId) : undefined) ??
        components.find(c => c.label === 'nameOffsetY');
    const curY = comp ? (comp.value ?? comp.defaultValue) : 'top';
    const extraCh = (chLines - 1) * getLineHeight(chAttrs['font-size'], 12);
    const extraEn = (enLines - 1) * getLineHeight(enAttrs['font-size'], 6.5);
    return curY === 'bottom' ? round2(extraCh) : curY === 'middle' ? round2((extraCh - extraEn) / 2) : round2(-extraEn);
};

const svgAttrNameOverrides: Record<string, string> = {
    class: 'className',
    'xlink:href': 'xlinkHref',
    'xml:space': 'xmlSpace',
    'xmlns:xlink': 'xmlnsXlink',
};

const normalizeSvgAttrName = (attrName: string) => {
    if (attrName in svgAttrNameOverrides) return svgAttrNameOverrides[attrName];
    if (attrName.startsWith('aria-') || attrName.startsWith('data-')) return attrName;
    return attrName.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase());
};

const normalizeSvgStyleForReact = (style: unknown) => {
    if (typeof style !== 'string') return style;

    return Object.fromEntries(
        style
            .split(';')
            .map(rule => rule.trim())
            .filter(Boolean)
            .map(rule => {
                const separatorIndex = rule.indexOf(':');
                if (separatorIndex === -1) return undefined;

                const property = rule.slice(0, separatorIndex).trim();
                const value = rule.slice(separatorIndex + 1).trim();
                if (!property) return undefined;

                return [normalizeSvgAttrName(property), value];
            })
            .filter((entry): entry is [string, string] => !!entry)
    );
};

const normalizeSvgAttrsForReact = (attrs: Record<string, any>) => {
    const reactAttrs: Record<string, any> = {};
    const attrPriorities: Record<string, number> = {};

    Object.entries(attrs)
        .filter(([attrName]) => attrName !== '_rmp_children_text')
        .forEach(([attrName, value]) => {
            const reactAttrName = normalizeSvgAttrName(attrName);
            const priority = attrName.includes('-') || attrName.includes(':') || attrName === 'class' ? 1 : 0;

            if (reactAttrName in reactAttrs && priority < attrPriorities[reactAttrName]) return;

            reactAttrs[reactAttrName] = attrName === 'style' ? normalizeSvgStyleForReact(value) : value;
            attrPriorities[reactAttrName] = priority;
        });

    return reactAttrs;
};

const splitCssSelectors = (selectorText: string): string[] => {
    const selectors: string[] = [];
    let current = '';
    let parenDepth = 0;
    let bracketDepth = 0;
    let quote: string | null = null;

    for (let i = 0; i < selectorText.length; i++) {
        const ch = selectorText[i];
        if (quote) {
            current += ch;
            if (ch === '\\' && i + 1 < selectorText.length) {
                current += selectorText[++i];
            } else if (ch === quote) {
                quote = null;
            }
            continue;
        }
        if (ch === '"' || ch === "'") {
            quote = ch;
            current += ch;
        } else if (ch === '(') {
            parenDepth++;
            current += ch;
        } else if (ch === ')') {
            parenDepth = Math.max(0, parenDepth - 1);
            current += ch;
        } else if (ch === '[') {
            bracketDepth++;
            current += ch;
        } else if (ch === ']') {
            bracketDepth = Math.max(0, bracketDepth - 1);
            current += ch;
        } else if (ch === ',' && parenDepth === 0 && bracketDepth === 0) {
            selectors.push(current);
            current = '';
        } else {
            current += ch;
        }
    }
    selectors.push(current);
    return selectors;
};

const scopeSelectorList = (selectorText: string, id: string): string => {
    const escapedId = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const alreadyScopedRe = new RegExp(`^#${escapedId}(?:$|[\\s>+~.:\\[])`);
    return splitCssSelectors(selectorText)
        .map(raw => {
            const trimmed = raw.trim();
            if (!trimmed) return raw;
            if (alreadyScopedRe.test(trimmed)) return trimmed;
            return `#${id} ${trimmed}`;
        })
        .join(', ');
};

/**
 * Fix #843: Add an ID filter to apply styles only under this node's ID.
 * Properly scopes every rule block and comma-separated selector while
 * recursing into conditional @-rules and leaving @keyframes/@font-face intact.
 */
export const scopeMasterCss = (cssString: string, id: string): string => {
    let result = '';
    let i = 0;
    let segmentStart = 0;
    let quote: string | null = null;

    while (i < cssString.length) {
        const ch = cssString[i];

        if (quote) {
            if (ch === '\\' && i + 1 < cssString.length) {
                i += 2;
                continue;
            }
            if (ch === quote) quote = null;
            i++;
            continue;
        }

        if (ch === '/' && cssString[i + 1] === '*') {
            const endComment = cssString.indexOf('*/', i + 2);
            i = endComment === -1 ? cssString.length : endComment + 2;
            continue;
        }

        if (ch === '"' || ch === "'") {
            quote = ch;
            i++;
            continue;
        }

        if (ch === ';' && segmentStart <= i) {
            result += cssString.slice(segmentStart, i + 1);
            i++;
            segmentStart = i;
            continue;
        }

        if (ch === '{') {
            const rawHeader = cssString.slice(segmentStart, i);
            const leadingWsMatch = rawHeader.match(/^\s*/);
            const leadingWs = leadingWsMatch ? leadingWsMatch[0] : '';
            const header = rawHeader.trim();

            let depth = 1;
            const bodyStart = i + 1;
            let j = bodyStart;
            let bodyQuote: string | null = null;

            while (j < cssString.length && depth > 0) {
                const bch = cssString[j];
                if (bodyQuote) {
                    if (bch === '\\' && j + 1 < cssString.length) {
                        j += 2;
                        continue;
                    }
                    if (bch === bodyQuote) bodyQuote = null;
                    j++;
                    continue;
                }
                if (bch === '/' && cssString[j + 1] === '*') {
                    const endComment = cssString.indexOf('*/', j + 2);
                    j = endComment === -1 ? cssString.length : endComment + 2;
                    continue;
                }
                if (bch === '"' || bch === "'") {
                    bodyQuote = bch;
                } else if (bch === '{') {
                    depth++;
                } else if (bch === '}') {
                    depth--;
                    if (depth === 0) break;
                }
                j++;
            }

            if (depth !== 0) {
                result += cssString.slice(segmentStart);
                return result;
            }

            const body = cssString.slice(bodyStart, j);
            if (header.startsWith('@')) {
                const scopedBody = /^@(?:media|supports|layer|container|document)\b/i.test(header)
                    ? scopeMasterCss(body, id)
                    : body;
                result += `${leadingWs}${header}{${scopedBody}}`;
            } else {
                const scopedHeader = scopeSelectorList(header, id);
                result += `${leadingWs}${scopedHeader}{${body}}`;
            }

            i = j + 1;
            segmentStart = i;
            continue;
        }

        i++;
    }

    if (segmentStart < cssString.length) {
        result += cssString.slice(segmentStart);
    }

    return result;
};

const MasterNode = React.memo((props: NodeComponentProps<MasterAttributes>) => {
    const { id, attrs, handlePointerDown, handlePointerMove, handlePointerUp } = props;

    const onPointerDown = React.useCallback(
        (e: React.PointerEvent<SVGElement>) => handlePointerDown(id, e),
        [id, handlePointerDown]
    );
    const onPointerMove = React.useCallback(
        (e: React.PointerEvent<SVGElement>) => handlePointerMove(id, e),
        [id, handlePointerMove]
    );
    const onPointerUp = React.useCallback(
        (e: React.PointerEvent<SVGElement>) => handlePointerUp(id, e),
        [id, handlePointerUp]
    );

    const calcFunc = (str: string, ...rest: string[]) => new Function(...rest, `return ${str}`);

    const modifyAttributes = <T extends Record<string, any>>(
        t: T | undefined,
        varValues: string[],
        varType: string[]
    ): T => {
        const modifiedAttrs: Record<string, any> = {};

        for (const key in t ?? {}) {
            if (Object.prototype.hasOwnProperty.call(t, key)) {
                try {
                    modifiedAttrs[key] = calcFunc(
                        (t![key] as string).slice(1),
                        ...attrs.components.map(s => s.label),
                        'color'
                    )(
                        ...varValues.map((v, varI) =>
                            varType[varI] === 'number' && !Number.isNaN(Number(v)) ? Number(v) : v
                        ),
                        attrs.color ? (attrs.color.value ?? attrs.color.defaultValue) : ''
                    );
                } catch (e) {
                    modifiedAttrs[key] = '' as any;
                }
            }
        }

        return modifiedAttrs as T;
    };

    const gPointerEvents =
        attrs.nodeType === 'MiscNode' ? { onPointerDown, onPointerMove, onPointerUp, style: { cursor: 'move' } } : {};
    const v4StationCoreProps =
        attrs.version === 4 && attrs.nodeType === 'Station'
            ? { id: `stn_core_${id}`, onPointerDown, onPointerMove, onPointerUp, style: { cursor: 'move' } }
            : {};

    const evalAttrs = (s: MasterSvgsElem): Record<string, any> =>
        attrs.version === 4
            ? evaluateMasterSvgAttrs(s, attrs.components).attrs
            : modifyAttributes(
                  s.attrs,
                  attrs.components.map(c => c.value),
                  attrs.components.map(c => c.type)
              );

    const dfsCreateElement = (svgs: MasterSvgsElem[], isStationNameChild = false): ReactNode => {
        return svgs.map((s, idx) => {
            const coreProps =
                attrs.version !== 4 && attrs.nodeType === 'Station' && attrs.core && attrs.core === s.id
                    ? { id: `stn_core_${id}`, onPointerDown, onPointerMove, onPointerUp, style: { cursor: 'move' } }
                    : {};
            const calcAttrs = evalAttrs(s);
            const reactAttrs = normalizeSvgAttrsForReact(calcAttrs);
            const isStationName = s.compositePresetId === 'station-name';
            const groupDy = isStationName ? getStationNameGroupDy(s, attrs.components, evalAttrs) : 0;
            const translateY = groupDy ? round2(Number(calcAttrs.y ?? 0) + groupDy) : (calcAttrs.y ?? 0);
            const rawText = !s.children && '_rmp_children_text' in calcAttrs ? calcAttrs._rmp_children_text : undefined;

            return (
                <g key={s.id} transform={`translate(${calcAttrs.x ?? 0}, ${translateY})`}>
                    {s.type === 'text' && typeof rawText === 'string' && rawText.includes('\n') ? (
                        <MultilineText
                            text={rawText.split(/\r?\n/).map(line => line || '\u200B')}
                            lineHeight={getLineHeight(calcAttrs['font-size'], 12)}
                            grow={isStationNameChild && idx === 0 ? 'up' : 'down'}
                            baseOffset={0}
                            dominantBaseline={reactAttrs.dominantBaseline ?? 'auto'}
                            {...reactAttrs}
                            x={0}
                            y={0}
                            {...coreProps}
                        />
                    ) : (
                        React.createElement(
                            s.type,
                            {
                                ...reactAttrs,
                                x: 0,
                                y: 0,
                                ...coreProps,
                            },
                            s.children
                                ? dfsCreateElement(s.children, isStationName)
                                : !('_rmp_children_text' in calcAttrs)
                                  ? null
                                  : s.type === 'style'
                                    ? scopeMasterCss(String(calcAttrs._rmp_children_text), id)
                                    : String(calcAttrs._rmp_children_text)
                        )
                    )}
                </g>
            );
        });
    };

    const masterTransform = attrs.transform ?? defaultMasterTransform;

    const elements = React.useMemo(
        () => dfsCreateElement(attrs.svgs),
        [
            id,
            attrs.version,
            attrs.nodeType,
            attrs.core,
            attrs.svgs,
            attrs.components,
            attrs.color,
            onPointerDown,
            onPointerMove,
            onPointerUp,
        ]
    );

    return React.createElement(
        'g',
        { ...gPointerEvents },
        attrs.randomId ? (
            <g
                {...v4StationCoreProps}
                transform={`translate(${masterTransform.translateX}, ${masterTransform.translateY}) scale(${masterTransform.scale}) rotate(${masterTransform.rotate})`}
            >
                {elements}
            </g>
        ) : (
            <g>
                <circle r="5.5" />
                <g transform="translate(-4.7, -5) scale(0.8)">
                    <polygon
                        points="6,1 7.5,4.25 11,4.65 8.5,7.1 9.2,10.75 6,9 2.8,10.75 3.5,7.1 1,4.65 4.5,4.25"
                        fill="white"
                    />
                </g>
            </g>
        )
    );
});

export interface MasterAttributes extends MasterParam {}

const MasterComponentThemeButton = (props: {
    component: MasterParam['components'][number];
    onChange: (theme: Theme) => void;
}) => {
    const { component, onChange } = props;
    const normalizedThemeResult = normalizeTheme(component.value ?? component.defaultValue);
    const { theme, requestThemeChange } = usePaletteTheme({
        ...(normalizedThemeResult.value ? { theme: normalizedThemeResult.value } : {}),
        onThemeApplied: onChange,
    });

    return <ThemeButton theme={theme} onClick={requestThemeChange} />;
};

const defaultMasterAttributes: MasterAttributes = {
    randomId: undefined,
    label: undefined,
    transform: defaultMasterTransform,
    nodeType: 'MiscNode',
    svgs: [],
    components: [],
};

const attrsComponent = (props: AttrsProps<MasterAttributes>) => {
    const { id, attrs, handleAttrsUpdate } = props;
    const { t } = useTranslation();
    const [openImport, setOpenImport] = React.useState(false);
    const [openManager, setOpenManager] = React.useState(false);
    const masterAttrErrors = React.useMemo(
        () => (attrs.version === 4 ? collectMasterSvgAttrErrors(attrs.svgs, attrs.components) : []),
        [attrs.components, attrs.svgs, attrs.version]
    );

    const handleImportParam = (param: MasterParam) => {
        const nextParam = structuredClone(param);
        nextParam.components = nextParam.components.map(c => {
            const existing = attrs.components.find(prev => prev.id === c.id && prev.type === c.type);
            return {
                ...c,
                value: existing
                    ? structuredClone(existing.value ?? existing.defaultValue)
                    : structuredClone(c.defaultValue),
            };
        });
        if (nextParam.color !== undefined) {
            nextParam.color = {
                ...nextParam.color,
                value: attrs.color
                    ? structuredClone(attrs.color.value ?? attrs.color.defaultValue)
                    : structuredClone(nextParam.color.defaultValue),
            };
        }
        handleAttrsUpdate(id, nextParam);
    };

    const updateComponentValue = (index: number, value: unknown) => {
        const nextValue = structuredClone(value);
        const components = attrs.components.map((component, componentIndex) =>
            componentIndex === index ? { ...component, value: nextValue } : component
        );
        handleAttrsUpdate(id, { ...attrs, components });
    };

    const componentField: RmgFieldsField[] = attrs.components.map((c, i) => {
        const { type, defaultValue, value } = c;
        const label = c.name || c.label;
        if (type === 'number' || type === 'text') {
            return {
                label: t(label),
                type: 'input',
                value: value ?? defaultValue,
                onChange: v => {
                    updateComponentValue(i, v);
                },
            };
        } else if (type === 'switch') {
            return {
                label: t(label),
                type: 'switch',
                isChecked: value !== undefined ? !!value : defaultValue,
                onChange: v => {
                    updateComponentValue(i, v);
                },
            };
        } else if (type === 'textarea') {
            return {
                label: t(label),
                type: 'textarea',
                value: value ?? defaultValue,
                onChange: v => {
                    updateComponentValue(i, v);
                },
            };
        } else if (type === 'color') {
            return {
                type: 'custom',
                label: t(label),
                component: (
                    <MasterComponentThemeButton component={c} onChange={theme => updateComponentValue(i, theme)} />
                ),
            };
        } else if (type === 'option') {
            const rawOptions = Array.isArray(c.constraints?.options) ? c.constraints.options : [];
            const optionList = Array.from(
                new Set(rawOptions.map(opt => String(opt).trim()).filter(opt => opt.length > 0))
            );
            const fallbackOption = String(defaultValue ?? '').trim();
            if (optionList.length === 0 && fallbackOption) {
                optionList.push(fallbackOption);
            }
            const currentValue = String(value ?? defaultValue ?? optionList[0] ?? '');
            if (currentValue && !optionList.includes(currentValue)) {
                optionList.unshift(currentValue);
            }
            return {
                label: t(label),
                type: 'select',
                value: currentValue,
                options: Object.fromEntries(optionList.map(opt => [opt, opt])),
                onChange: v => {
                    updateComponentValue(i, String(v));
                },
            };
        } else {
            return {
                type: 'input',
                label: 'undefined',
                value: 'none',
            };
        }
    });

    const handleChangeColor = (theme: Theme) => {
        if (attrs.color) {
            handleAttrsUpdate(id, {
                ...attrs,
                color: { ...attrs.color, value: structuredClone(theme) },
            });
        }
    };

    const { theme, requestThemeChange } = usePaletteTheme({
        theme: attrs.color?.value ?? attrs.color?.defaultValue,
        onThemeApplied: handleChangeColor,
    });

    const colorField: RmgFieldsField[] = [
        {
            type: 'custom',
            label: t('color'),
            component: <ThemeButton theme={theme} onClick={requestThemeChange} />,
        },
    ];

    return (
        <>
            <Flex direction="row" mr="auto" width="100%">
                <RmgLabel width="100%" overflow="hidden" label={t('panel.details.nodes.master.type')}>
                    <Flex width="100%" overflow="hidden">
                        <RmgLineBadge
                            name={attrs.randomId ?? 'UNDEFINED'}
                            fg={attrs.labelColorFg ?? MonoColour.white}
                            bg={attrs.labelColorBg ?? '#000000'}
                            sx={{ display: 'inline-block', flexShrink: 0 }}
                            mr={1}
                        />
                        <RmgLineBadge
                            name={attrs.label ?? t('panel.details.nodes.master.undefined')}
                            fg={MonoColour.white}
                            bg={attrs.randomId ? '#19B3EA' : '#000000'}
                            title={attrs.label ?? t('panel.details.nodes.master.undefined')}
                            sx={{
                                display: 'inline-block',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                            }}
                            mr={1}
                        />
                    </Flex>
                </RmgLabel>
                <Spacer />
                <IconButton icon={<MdUpload />} onClick={() => setOpenImport(true)} aria-label={t('upload')} />
            </Flex>
            <Button width="100%" leftIcon={<MdSettings />} onClick={() => setOpenManager(true)}>
                {t('header.settings.procedures.masterManager.title')}
            </Button>
            {masterAttrErrors.length > 0 && (
                <Alert status="error" variant="left-accent" borderRadius="md" alignItems="flex-start" width="100%">
                    <AlertIcon mt={1} />
                    <Flex direction="column" minW={0}>
                        <AlertTitle fontSize="sm">{t('panel.details.nodes.master.attrBindingError')}</AlertTitle>
                        <AlertDescription fontSize="xs" wordBreak="break-word">
                            {masterAttrErrors[0]}
                            {masterAttrErrors.length > 1 ? ` (+${masterAttrErrors.length - 1})` : ''}
                        </AlertDescription>
                    </Flex>
                </Alert>
            )}
            {attrs.randomId && <RmgFields fields={componentField} minW="full" />}
            {attrs.randomId && attrs.version !== 4 && attrs.color !== undefined && (
                <RmgFields fields={colorField} minW="full" />
            )}
            <MasterImport isOpen={openImport} onClose={() => setOpenImport(false)} onSubmit={handleImportParam} />
            <MasterManager isOpen={openManager} onClose={() => setOpenManager(false)} />
        </>
    );
};

const masterIcon = (
    <svg viewBox="0 0 24 24" height={40} width={40} focusable={false}>
        <circle cx="12" cy="12" r="6" stroke="currentColor" fill="none" />
        <g transform="translate(7.25, 7) scale(0.8)">
            <polygon
                points="6,1 7.5,4.25 11,4.65 8.5,7.1 9.2,10.75 6,9 2.8,10.75 3.5,7.1 1,4.65 4.5,4.25"
                fill="currentColor"
            />
        </g>
    </svg>
);

const masterNode: Node<MasterAttributes> = {
    component: MasterNode,
    overlayComponent: SameStyleLineEndpointOverlay,
    icon: masterIcon,
    defaultAttrs: defaultMasterAttributes,
    attrsComponent,
    metadata: {
        displayName: 'panel.details.nodes.master.displayName',
        tags: [],
    },
};

export default masterNode;

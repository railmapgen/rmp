import { RmgFields, RmgFieldsField } from '@railmapgen/rmg-components';
import { MonoColour } from '@railmapgen/rmg-palette-resources';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { AttrsProps, CityCode } from '../../../constants/constants';
import { MiscNodeType, Node, NodeComponentProps } from '../../../constants/nodes';
import { getLangStyle, TextLanguage } from '../../../util/fonts';
import { ColorAttribute, ColorField } from '../../panels/details/color-field';

export const SHENZHEN_LINE_BADGE_BASE_SIZE = 27;
export const SHENZHEN_LINE_BADGE_RADIUS = 1.8;

const isPositiveFiniteNumber = (val: string): boolean => {
    const trimmed = val.trim();
    if (!trimmed) return false;
    const num = Number(trimmed);
    return Number.isFinite(num) && num > 0;
};

const ShenzhenMetroLineBadge = (props: NodeComponentProps<ShenzhenMetroLineBadgeAttributes>) => {
    const { id, attrs, handlePointerDown, handlePointerMove, handlePointerUp } = props;
    const {
        num = defaultShenzhenMetroLineBadgeAttributes.num,
        color = defaultShenzhenMetroLineBadgeAttributes.color,
        isBranch = defaultShenzhenMetroLineBadgeAttributes.isBranch,
        size = defaultShenzhenMetroLineBadgeAttributes.size,
    } = attrs ?? defaultShenzhenMetroLineBadgeAttributes;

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

    const fgColor = color[3];
    const numStr = String(num);
    const isTwoDigit = numStr.length === 2;
    const isThreeOrMoreDigits = numStr.length >= 3;
    const scale = size / SHENZHEN_LINE_BADGE_BASE_SIZE;

    return (
        <g
            transform={`scale(${scale})`}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            style={{ cursor: 'move' }}
        >
            <rect
                x={-SHENZHEN_LINE_BADGE_BASE_SIZE / 2}
                y={-SHENZHEN_LINE_BADGE_BASE_SIZE / 2}
                width={SHENZHEN_LINE_BADGE_BASE_SIZE}
                height={SHENZHEN_LINE_BADGE_BASE_SIZE}
                rx={SHENZHEN_LINE_BADGE_RADIUS}
                ry={SHENZHEN_LINE_BADGE_RADIUS}
                fill={color[2]}
            />
            {isBranch ? (
                <>
                    <text
                        {...getLangStyle(TextLanguage.en)}
                        transform="translate(-4.9, 8.0) scale(0.88, 1)"
                        textAnchor="middle"
                        fontSize={23.5}
                        fill={fgColor}
                    >
                        {numStr}
                    </text>
                    <text
                        {...getLangStyle(TextLanguage.zh)}
                        x={6.5}
                        y={7.5}
                        textAnchor="middle"
                        fontSize={10.8}
                        fill={fgColor}
                    >
                        支
                    </text>
                </>
            ) : isThreeOrMoreDigits ? (
                <text
                    {...getLangStyle(TextLanguage.en)}
                    transform="translate(0, 8.0) scale(0.68, 1)"
                    textAnchor="middle"
                    fontSize={23.5}
                    letterSpacing={-0.3}
                    fill={fgColor}
                >
                    {numStr}
                </text>
            ) : isTwoDigit ? (
                <text
                    {...getLangStyle(TextLanguage.en)}
                    transform="translate(0, 8.4) scale(0.96, 1)"
                    textAnchor="middle"
                    fontSize={24.5}
                    letterSpacing={0.3}
                    fill={fgColor}
                >
                    {numStr}
                </text>
            ) : (
                <text
                    {...getLangStyle(TextLanguage.en)}
                    x={0}
                    y={8.0}
                    textAnchor="middle"
                    fontSize={23.5}
                    fill={fgColor}
                >
                    {numStr}
                </text>
            )}
        </g>
    );
};

/**
 * ShenzhenMetroLineBadge specific props.
 */
export interface ShenzhenMetroLineBadgeAttributes extends ColorAttribute {
    num: number;
    isBranch: boolean;
    size: number;
}

const defaultShenzhenMetroLineBadgeAttributes: ShenzhenMetroLineBadgeAttributes = {
    num: 1,
    color: [CityCode.Shenzhen, 'sz1', '#00B140', MonoColour.white],
    isBranch: false,
    size: SHENZHEN_LINE_BADGE_BASE_SIZE,
};

const shenzhenMetroLineBadgeAttrsComponent = (props: AttrsProps<ShenzhenMetroLineBadgeAttributes>) => {
    const { id, attrs, handleAttrsUpdate } = props;
    const { t } = useTranslation();

    const fields: RmgFieldsField[] = [
        {
            type: 'input',
            label: t('panel.details.nodes.common.num'),
            value: String(attrs.num ?? defaultShenzhenMetroLineBadgeAttributes.num),
            validator: (val: string) => val.trim() !== '' && !Number.isNaN(Number(val)),
            onChange: (val: string | number) => {
                const parsed = Number(val);
                if (!Number.isNaN(parsed)) {
                    attrs.num = parsed;
                    handleAttrsUpdate(id, attrs);
                }
            },
            minW: 'full',
        },
        {
            type: 'input',
            label: t('panel.details.nodes.shenzhenMetroLineBadge.size'),
            variant: 'number',
            value: String(attrs.size ?? defaultShenzhenMetroLineBadgeAttributes.size),
            validator: isPositiveFiniteNumber,
            onChange: val => {
                if (!isPositiveFiniteNumber(val)) return;
                attrs.size = Number(val);
                handleAttrsUpdate(id, attrs);
            },
            minW: 'full',
        },
        {
            type: 'custom',
            label: t('color'),
            component: (
                <ColorField
                    type={MiscNodeType.ShenzhenMetroLineBadge}
                    defaultTheme={defaultShenzhenMetroLineBadgeAttributes.color}
                />
            ),
            minW: 'full',
        },
        {
            type: 'switch',
            label: t('panel.details.nodes.shenzhenMetroLineBadge.branch'),
            oneLine: true,
            isChecked: attrs.isBranch ?? defaultShenzhenMetroLineBadgeAttributes.isBranch,
            onChange: (val: boolean) => {
                attrs.isBranch = val;
                handleAttrsUpdate(id, attrs);
            },
            minW: 'full',
        },
    ];

    return <RmgFields fields={fields} />;
};

const shenzhenMetroLineBadgeIcon = (
    <svg viewBox="0 0 24 24" height={40} width={40} focusable={false}>
        <rect fill="currentColor" x="4" y="4" width="16" height="16" rx="1.5" ry="1.5" />
        <text x="12" y="16.5" textAnchor="middle" fill="var(--chakra-colors-chakra-body-bg)" fontSize="13.5">
            1
        </text>
    </svg>
);

const shenzhenMetroLineBadge: Node<ShenzhenMetroLineBadgeAttributes> = {
    component: ShenzhenMetroLineBadge,
    icon: shenzhenMetroLineBadgeIcon,
    defaultAttrs: defaultShenzhenMetroLineBadgeAttributes,
    attrsComponent: shenzhenMetroLineBadgeAttrsComponent,
    metadata: {
        displayName: 'panel.details.nodes.shenzhenMetroLineBadge.displayName',
        tags: [],
    },
};

export default shenzhenMetroLineBadge;

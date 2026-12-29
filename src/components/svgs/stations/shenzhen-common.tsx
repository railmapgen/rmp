import { RmgFieldsField } from '@railmapgen/rmg-components';
import { MonoColour } from '@railmapgen/rmg-palette-resources';
import { TFunction } from 'i18next';
import { AttrsProps, CityCode, Theme } from '../../../constants/constants';
import {
    NameOffsetX,
    NameOffsetY,
    StationAttributes,
    StationComponentProps,
    StationType,
} from '../../../constants/stations';
import { getLangStyle, TextLanguage } from '../../../util/fonts';
import {
    NameLayout,
    getPreciseNameOffsetsSelectState,
    useDraggableStationName,
} from '../../../util/use-draggable-station-name';
import StationNameTranslateButton from '../../panels/details/station-name-translate-button';
import { MultilineText } from '../common/multiline-text';

/**
 * Projection-calibrated geometry constants normalized to LINE_WIDTH = 5 (5.75 px in the 2000x2000 official map).
 */
export const SHENZHEN_METRO_DEFAULT_COLOR: Theme = [CityCode.Shenzhen, 'sz1', '#00B140', MonoColour.white];
export const SHENZHEN_METRO_BASIC_R = 3.25;
export const SHENZHEN_METRO_BASIC_STROKE_WIDTH = 1.1;

export const SHENZHEN_METRO_INT_WIDTH = 12.6;
export const SHENZHEN_METRO_INT_HEIGHT = 7.6;
export const SHENZHEN_METRO_INT_STROKE_WIDTH = 1.55;
export const SHENZHEN_METRO_INT_STROKE = '#231815';

export const SHENZHEN_LIGHT_RAIL_COLOR: Theme = [CityCode.Other, 'other', '#B4B4B5', MonoColour.white];
export const SHENZHEN_LIGHT_RAIL_BASIC_R = 2.45;
export const SHENZHEN_LIGHT_RAIL_BASIC_STROKE_WIDTH = 0.95;

export const SHENZHEN_TRAM_INT_WIDTH = 8.9;
export const SHENZHEN_TRAM_INT_HEIGHT = 5.3;
export const SHENZHEN_TRAM_INT_STROKE_WIDTH = 0.95;

export const SHENZHEN_TEXT_COLOR = '#231815';

interface ShenzhenNameTypography {
    zhSize: number;
    zhLineHeight: number;
    zhBaseOffset: number;
    enSize: number;
    enLineHeight: number;
    enBaseOffset: number;
    gapX: number;
    gapY: number;
}

export const SHENZHEN_NAME_TYPOGRAPHY: Record<'metro' | 'light-rail', ShenzhenNameTypography> = {
    metro: {
        zhSize: 12,
        zhLineHeight: 12,
        zhBaseOffset: 0.8,
        enSize: 6,
        enLineHeight: 6,
        enBaseOffset: 0.6,
        gapX: 1.9,
        gapY: 1.1,
    },
    'light-rail': {
        zhSize: 8,
        zhLineHeight: 8,
        zhBaseOffset: 0.5,
        enSize: 4.6,
        enLineHeight: 4.6,
        enBaseOffset: 0.5,
        gapX: 1.5,
        gapY: 0.9,
    },
};

export interface ShenzhenStationNameAttributes extends StationAttributes {
    nameOffsetX: NameOffsetX;
    nameOffsetY: NameOffsetY;
}

/**
 * Computes the exact axis-aligned outer half-width and half-height of a rotated stadium (capsule) shape.
 */
export const getRotatedCapsuleHalfExtents = (
    width: number,
    height: number,
    rotate: number,
    strokeWidth: number
): { halfWidth: number; halfHeight: number } => {
    const safeWidth = Math.max(0, width);
    const safeHeight = Math.max(0, height);
    const r = Math.min(safeWidth, safeHeight) / 2;
    const halfSeg = Math.abs(safeWidth - safeHeight) / 2;
    const rad = (rotate * Math.PI) / 180;
    const cos = Math.abs(Math.cos(rad));
    const sin = Math.abs(Math.sin(rad));
    const halfWidth = (safeWidth >= safeHeight ? cos : sin) * halfSeg + r + strokeWidth / 2;
    const halfHeight = (safeWidth >= safeHeight ? sin : cos) * halfSeg + r + strokeWidth / 2;
    return { halfWidth, halfHeight };
};

/**
 * Computes the effective clearance extents for placing a station label relative to a rotated capsule.
 * Cardinal placements clear the full axis-aligned bounds, while corner placements tuck beside the
 * capsule's minor radius instead of floating outside the far diagonal corner of its bounding box.
 */
export const getCapsuleLabelExtents = (
    width: number,
    height: number,
    rotate: number,
    strokeWidth: number,
    nameOffsetX: NameOffsetX,
    nameOffsetY: NameOffsetY
): { halfWidth: number; halfHeight: number } => {
    if (nameOffsetX === 'middle' || nameOffsetY === 'middle') {
        return getRotatedCapsuleHalfExtents(width, height, rotate, strokeWidth);
    }

    const safeWidth = Math.max(0, width);
    const safeHeight = Math.max(0, height);
    const outerRadius = Math.min(safeWidth, safeHeight) / 2 + strokeWidth / 2;
    const halfSeg = Math.abs(safeWidth - safeHeight) / 2;
    const rad = (rotate * Math.PI) / 180;
    const ux = safeWidth >= safeHeight ? Math.cos(rad) : -Math.sin(rad);
    const uy = safeWidth >= safeHeight ? Math.sin(rad) : Math.cos(rad);
    const sx = nameOffsetX === 'right' ? 1 : -1;
    const sy = nameOffsetY === 'bottom' ? 1 : -1;
    const quadAlign = Math.max(0, 2 * sx * sy * ux * uy);

    return {
        halfWidth: outerRadius + quadAlign * Math.abs(ux) * halfSeg,
        halfHeight: outerRadius,
    };
};

interface ShenzhenStationNameProps {
    id: StationComponentProps['id'];
    type: StationType;
    attrs: ShenzhenStationNameAttributes;
    iconHalfWidth: number;
    iconHalfHeight: number;
    variant: 'metro' | 'light-rail';
}

export const ShenzhenStationName = ({
    id,
    type,
    attrs,
    iconHalfWidth,
    iconHalfHeight,
    variant,
}: ShenzhenStationNameProps) => {
    const { names, nameOffsetX, nameOffsetY, preciseNameOffsets } = attrs;
    const typo = SHENZHEN_NAME_TYPOGRAPHY[variant];
    const zhLines = (names[0] ?? '').split('\n');
    const enText = names[1] ?? '';
    const enLines = enText ? enText.split('\n') : [];

    const textAnchor = nameOffsetX === 'left' ? 'end' : nameOffsetX === 'right' ? 'start' : 'middle';
    const textX =
        nameOffsetX === 'left' ? -(iconHalfWidth + typo.gapX) : nameOffsetX === 'right' ? iconHalfWidth + typo.gapX : 0;

    let textY = 0;
    if (nameOffsetY === 'top') {
        const enBlock = enLines.length > 0 ? typo.enBaseOffset + enLines.length * typo.enLineHeight : 0;
        textY = -(iconHalfHeight + typo.gapY + enBlock);
    } else if (nameOffsetY === 'bottom') {
        textY =
            iconHalfHeight +
            typo.gapY +
            typo.zhBaseOffset +
            (zhLines.length - 1) * typo.zhLineHeight +
            typo.zhSize * 0.82;
    } else {
        // Optically center the Chinese + English pair on the station horizontal axis.
        textY = (typo.zhSize * 0.85 - (enLines.length > 0 ? typo.enSize : 0)) / 2;
    }

    const defaultNameLayout: NameLayout = {
        x: textX,
        y: textY,
        anchor: textAnchor,
    };
    const { canDrag, dragHandlers, previewPreciseNameOffsets } = useDraggableStationName<StationAttributes>(
        id,
        type,
        defaultNameLayout
    );
    const nameLayout = previewPreciseNameOffsets ?? preciseNameOffsets ?? defaultNameLayout;

    return (
        <g
            id={`stn_name_${id}`}
            transform={`translate(${nameLayout.x}, ${nameLayout.y})`}
            textAnchor={nameLayout.anchor}
            style={{ cursor: canDrag ? 'grab' : undefined }}
            {...dragHandlers}
        >
            <MultilineText
                text={zhLines}
                fontSize={typo.zhSize}
                lineHeight={typo.zhLineHeight}
                grow="up"
                baseOffset={typo.zhBaseOffset}
                fill={SHENZHEN_TEXT_COLOR}
                {...getLangStyle(TextLanguage.zh)}
            />
            {enLines.length > 0 && (
                <MultilineText
                    text={enLines}
                    fontSize={typo.enSize}
                    lineHeight={typo.enLineHeight}
                    grow="down"
                    baseOffset={typo.enBaseOffset}
                    fill={SHENZHEN_TEXT_COLOR}
                    {...getLangStyle(TextLanguage.en)}
                />
            )}
        </g>
    );
};

export const getShenzhenStationNameFields = <T extends ShenzhenStationNameAttributes>(
    { id, attrs, handleAttrsUpdate }: AttrsProps<T>,
    t: TFunction,
    defaultNames: [string, string]
): RmgFieldsField[] => {
    const customLabel = t('panel.details.stations.common.custom');
    const nameOffsetXSelect = getPreciseNameOffsetsSelectState({
        attrs,
        value: attrs.nameOffsetX,
        options: {
            left: t('panel.details.stations.common.left'),
            middle: t('panel.details.stations.common.middle'),
            right: t('panel.details.stations.common.right'),
        },
        customLabel,
        disabledOptions: attrs.nameOffsetY === 'middle' ? ['middle'] : [],
    });
    const nameOffsetYSelect = getPreciseNameOffsetsSelectState({
        attrs,
        value: attrs.nameOffsetY,
        options: {
            top: t('panel.details.stations.common.top'),
            middle: t('panel.details.stations.common.middle'),
            bottom: t('panel.details.stations.common.bottom'),
        },
        customLabel,
        disabledOptions: attrs.nameOffsetX === 'middle' ? ['middle'] : [],
    });

    return [
        {
            type: 'textarea',
            label: t('panel.details.stations.common.nameZh'),
            value: attrs.names[0],
            onChange: val => {
                attrs.names[0] = val;
                handleAttrsUpdate(id, attrs);
            },
            minW: 'full',
        },
        {
            type: 'textarea',
            label: t('panel.details.stations.common.nameEn'),
            value: attrs.names.at(1) ?? defaultNames[1],
            onChange: val => {
                attrs.names[1] = val;
                handleAttrsUpdate(id, attrs);
            },
            minW: 'full',
        },
        {
            type: 'custom',
            label: '',
            component: <StationNameTranslateButton id={id} attrs={attrs} handleAttrsUpdate={handleAttrsUpdate} />,
            minW: 'full',
        },
        {
            type: 'select',
            label: t('panel.details.stations.common.nameOffsetX'),
            value: nameOffsetXSelect.value,
            options: nameOffsetXSelect.options,
            disabledOptions: nameOffsetXSelect.disabledOptions,
            onChange: val => {
                attrs.nameOffsetX = val as NameOffsetX;
                delete attrs.preciseNameOffsets;
                handleAttrsUpdate(id, attrs);
            },
            minW: 'full',
        },
        {
            type: 'select',
            label: t('panel.details.stations.common.nameOffsetY'),
            value: nameOffsetYSelect.value,
            options: nameOffsetYSelect.options,
            disabledOptions: nameOffsetYSelect.disabledOptions,
            onChange: val => {
                attrs.nameOffsetY = val as NameOffsetY;
                delete attrs.preciseNameOffsets;
                handleAttrsUpdate(id, attrs);
            },
            minW: 'full',
        },
    ];
};

export const isPositiveFiniteNumber = (val: string): boolean => {
    const trimmed = val.trim();
    if (!trimmed) return false;
    const num = Number(trimmed);
    return Number.isFinite(num) && num > 0;
};

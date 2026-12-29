import { RmgFields, RmgFieldsField } from '@railmapgen/rmg-components';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { AttrsProps, CanvasType, CategoriesType, CityCode } from '../../../constants/constants';
import {
    defaultStationAttributes,
    Rotate,
    Station,
    StationComponentProps,
    StationType,
} from '../../../constants/stations';
import { ColorAttribute, ColorField } from '../../panels/details/color-field';
import { RotateField } from '../../panels/details/rotate-field';
import { SameStyleLineEndpointOverlay } from '../common/same-style-line-endpoint-overlay';
import {
    getCapsuleLabelExtents,
    getShenzhenStationNameFields,
    isPositiveFiniteNumber,
    SHENZHEN_LIGHT_RAIL_COLOR,
    SHENZHEN_TRAM_INT_HEIGHT,
    SHENZHEN_TRAM_INT_STROKE_WIDTH,
    SHENZHEN_TRAM_INT_WIDTH,
    ShenzhenStationName,
    ShenzhenStationNameAttributes,
} from './shenzhen-common';

const ShenzhenTramIntStation = (props: StationComponentProps) => {
    const { id, attrs, handlePointerDown, handlePointerMove, handlePointerUp } = props;
    const stationAttrs = {
        ...defaultShenzhenTramIntStationAttributes,
        ...(attrs[StationType.ShenzhenTramInt] ?? {}),
    };
    const {
        color = defaultShenzhenTramIntStationAttributes.color,
        rotate = defaultShenzhenTramIntStationAttributes.rotate,
        width = defaultShenzhenTramIntStationAttributes.width,
        height = defaultShenzhenTramIntStationAttributes.height,
    } = stationAttrs;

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

    const radius = Math.min(width, height) / 2;
    const { halfWidth, halfHeight } = getCapsuleLabelExtents(
        width,
        height,
        rotate,
        SHENZHEN_TRAM_INT_STROKE_WIDTH,
        stationAttrs.nameOffsetX,
        stationAttrs.nameOffsetY
    );

    return (
        <g>
            <g transform={`rotate(${rotate})`}>
                <rect
                    id={`stn_core_${id}`}
                    x={-width / 2}
                    y={-height / 2}
                    width={width}
                    height={height}
                    rx={radius}
                    ry={radius}
                    stroke={color[2]}
                    strokeWidth={SHENZHEN_TRAM_INT_STROKE_WIDTH}
                    fill="white"
                    onPointerDown={onPointerDown}
                    onPointerMove={onPointerMove}
                    onPointerUp={onPointerUp}
                    style={{ cursor: 'move' }}
                />
            </g>
            <ShenzhenStationName
                id={id}
                type={StationType.ShenzhenTramInt}
                attrs={stationAttrs}
                iconHalfWidth={halfWidth}
                iconHalfHeight={halfHeight}
                variant="light-rail"
            />
        </g>
    );
};

/**
 * ShenzhenTramIntStation specific props.
 */
export interface ShenzhenTramIntStationAttributes extends ShenzhenStationNameAttributes, ColorAttribute {
    rotate: Rotate;
    width: number;
    height: number;
}

const defaultShenzhenTramIntStationAttributes: ShenzhenTramIntStationAttributes = {
    ...defaultStationAttributes,
    color: SHENZHEN_LIGHT_RAIL_COLOR,
    nameOffsetX: 'right',
    nameOffsetY: 'bottom',
    rotate: 0,
    width: SHENZHEN_TRAM_INT_WIDTH,
    height: SHENZHEN_TRAM_INT_HEIGHT,
};

const shenzhenTramIntAttrsComponent = (props: AttrsProps<ShenzhenTramIntStationAttributes>) => {
    const { id, attrs, handleAttrsUpdate } = props;
    const { t } = useTranslation();

    const fields: RmgFieldsField[] = [
        ...getShenzhenStationNameFields(props, t, [
            defaultShenzhenTramIntStationAttributes.names[0],
            defaultShenzhenTramIntStationAttributes.names[1] ?? 'Stn',
        ]),
        {
            type: 'input',
            label: t('panel.details.stations.shenzhenTramInt.width'),
            variant: 'number',
            value: String(attrs.width ?? defaultShenzhenTramIntStationAttributes.width),
            validator: isPositiveFiniteNumber,
            onChange: val => {
                if (!isPositiveFiniteNumber(val)) return;
                attrs.width = Number(val);
                handleAttrsUpdate(id, attrs);
            },
            minW: 'full',
        },
        {
            type: 'input',
            label: t('panel.details.stations.shenzhenTramInt.height'),
            variant: 'number',
            value: String(attrs.height ?? defaultShenzhenTramIntStationAttributes.height),
            validator: isPositiveFiniteNumber,
            onChange: val => {
                if (!isPositiveFiniteNumber(val)) return;
                attrs.height = Number(val);
                handleAttrsUpdate(id, attrs);
            },
            minW: 'full',
        },
        {
            type: 'custom',
            label: t('panel.details.stations.common.rotate'),
            component: (
                <RotateField
                    type={StationType.ShenzhenTramInt}
                    defaultAttributes={defaultShenzhenTramIntStationAttributes}
                />
            ),
            minW: 'full',
        },
        {
            type: 'custom',
            label: t('color'),
            component: (
                <ColorField
                    type={StationType.ShenzhenTramInt}
                    defaultTheme={defaultShenzhenTramIntStationAttributes.color}
                />
            ),
        },
    ];

    return <RmgFields fields={fields} />;
};

const shenzhenTramIntStationIcon = (
    <svg viewBox="0 0 24 24" height={40} width={40} focusable={false}>
        <rect x="6.5" y="9" width="11" height="6" rx="3" ry="3" stroke="currentColor" strokeWidth="1.3" fill="none" />
    </svg>
);

const shenzhenTramIntStation: Station<ShenzhenTramIntStationAttributes> = {
    component: ShenzhenTramIntStation,
    overlayComponent: SameStyleLineEndpointOverlay,
    icon: shenzhenTramIntStationIcon,
    defaultAttrs: defaultShenzhenTramIntStationAttributes,
    attrsComponent: shenzhenTramIntAttrsComponent,
    metadata: {
        displayName: 'panel.details.stations.shenzhenTramInt.displayName',
        cities: [CityCode.Shenzhen],
        canvas: [CanvasType.RailMap],
        categories: [CategoriesType.LightRail],
        tags: ['interchange'],
    },
};

export default shenzhenTramIntStation;

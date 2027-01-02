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
import { RotateField } from '../../panels/details/rotate-field';
import { SameStyleLineEndpointOverlay } from '../common/same-style-line-endpoint-overlay';
import {
    getCapsuleLabelExtents,
    getShenzhenStationNameFields,
    isPositiveFiniteNumber,
    SHENZHEN_METRO_INT_HEIGHT,
    SHENZHEN_METRO_INT_STROKE,
    SHENZHEN_METRO_INT_STROKE_WIDTH,
    SHENZHEN_METRO_INT_WIDTH,
    ShenzhenStationName,
    ShenzhenStationNameAttributes,
} from './shenzhen-common';

const ShenzhenMetroIntStation = (props: StationComponentProps) => {
    const { id, attrs, handlePointerDown, handlePointerMove, handlePointerUp } = props;
    const stationAttrs = {
        ...defaultShenzhenMetroIntStationAttributes,
        ...(attrs[StationType.ShenzhenMetroInt] ?? {}),
    };
    const {
        rotate = defaultShenzhenMetroIntStationAttributes.rotate,
        width = defaultShenzhenMetroIntStationAttributes.width,
        height = defaultShenzhenMetroIntStationAttributes.height,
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
        SHENZHEN_METRO_INT_STROKE_WIDTH,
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
                    stroke={SHENZHEN_METRO_INT_STROKE}
                    strokeWidth={SHENZHEN_METRO_INT_STROKE_WIDTH}
                    fill="white"
                    onPointerDown={onPointerDown}
                    onPointerMove={onPointerMove}
                    onPointerUp={onPointerUp}
                    style={{ cursor: 'move' }}
                />
            </g>
            <ShenzhenStationName
                id={id}
                type={StationType.ShenzhenMetroInt}
                attrs={stationAttrs}
                iconHalfWidth={halfWidth}
                iconHalfHeight={halfHeight}
                variant="metro"
            />
        </g>
    );
};

/**
 * ShenzhenMetroIntStation specific props.
 */
export interface ShenzhenMetroIntStationAttributes extends ShenzhenStationNameAttributes {
    rotate: Rotate;
    width: number;
    height: number;
}

const defaultShenzhenMetroIntStationAttributes: ShenzhenMetroIntStationAttributes = {
    ...defaultStationAttributes,
    nameOffsetX: 'right',
    nameOffsetY: 'top',
    rotate: 0,
    width: SHENZHEN_METRO_INT_WIDTH,
    height: SHENZHEN_METRO_INT_HEIGHT,
};

const shenzhenMetroIntAttrsComponent = (props: AttrsProps<ShenzhenMetroIntStationAttributes>) => {
    const { id, attrs, handleAttrsUpdate } = props;
    const { t } = useTranslation();

    const fields: RmgFieldsField[] = [
        ...getShenzhenStationNameFields(props, t, [
            defaultShenzhenMetroIntStationAttributes.names[0],
            defaultShenzhenMetroIntStationAttributes.names[1] ?? 'Stn',
        ]),
        {
            type: 'input',
            label: t('panel.details.stations.shenzhenMetroInt.width'),
            variant: 'number',
            value: String(attrs.width ?? defaultShenzhenMetroIntStationAttributes.width),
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
            label: t('panel.details.stations.shenzhenMetroInt.height'),
            variant: 'number',
            value: String(attrs.height ?? defaultShenzhenMetroIntStationAttributes.height),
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
                    type={StationType.ShenzhenMetroInt}
                    defaultAttributes={defaultShenzhenMetroIntStationAttributes}
                />
            ),
            minW: 'full',
        },
    ];

    return <RmgFields fields={fields} />;
};

const shenzhenMetroIntStationIcon = (
    <svg viewBox="0 0 24 24" height={40} width={40} focusable={false}>
        <rect
            x="4.5"
            y="7.5"
            width="15"
            height="9"
            rx="4.5"
            ry="4.5"
            stroke="currentColor"
            strokeWidth="1.8"
            fill="none"
        />
    </svg>
);

const shenzhenMetroIntStation: Station<ShenzhenMetroIntStationAttributes> = {
    component: ShenzhenMetroIntStation,
    overlayComponent: SameStyleLineEndpointOverlay,
    icon: shenzhenMetroIntStationIcon,
    defaultAttrs: defaultShenzhenMetroIntStationAttributes,
    attrsComponent: shenzhenMetroIntAttrsComponent,
    metadata: {
        displayName: 'panel.details.stations.shenzhenMetroInt.displayName',
        cities: [CityCode.Shenzhen],
        canvas: [CanvasType.RailMap],
        categories: [CategoriesType.Metro],
        tags: ['interchange'],
    },
};

export default shenzhenMetroIntStation;

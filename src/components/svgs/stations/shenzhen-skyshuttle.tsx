import { RmgFields, RmgFieldsField } from '@railmapgen/rmg-components';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { AttrsProps, CanvasType, CategoriesType, CityCode } from '../../../constants/constants';
import { defaultStationAttributes, Station, StationComponentProps, StationType } from '../../../constants/stations';
import { ColorAttribute, ColorField } from '../../panels/details/color-field';
import { SameStyleLineEndpointOverlay } from '../common/same-style-line-endpoint-overlay';
import {
    getShenzhenStationNameFields,
    SHENZHEN_LIGHT_RAIL_BASIC_R,
    SHENZHEN_LIGHT_RAIL_BASIC_STROKE_WIDTH,
    SHENZHEN_LIGHT_RAIL_COLOR,
    ShenzhenStationName,
    ShenzhenStationNameAttributes,
} from './shenzhen-common';

const ShenzhenSkyshuttleStation = (props: StationComponentProps) => {
    const { id, attrs, handlePointerDown, handlePointerMove, handlePointerUp } = props;
    const stationAttrs = {
        ...defaultShenzhenSkyshuttleStationAttributes,
        ...(attrs[StationType.ShenzhenSkyshuttle] ?? {}),
    };
    const { color = defaultShenzhenSkyshuttleStationAttributes.color } = stationAttrs;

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

    const outerRadius = SHENZHEN_LIGHT_RAIL_BASIC_R + SHENZHEN_LIGHT_RAIL_BASIC_STROKE_WIDTH / 2;

    return (
        <g>
            <circle
                id={`stn_core_${id}`}
                r={SHENZHEN_LIGHT_RAIL_BASIC_R}
                stroke={color[2]}
                strokeWidth={SHENZHEN_LIGHT_RAIL_BASIC_STROKE_WIDTH}
                fill="white"
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                style={{ cursor: 'move' }}
            />
            <ShenzhenStationName
                id={id}
                type={StationType.ShenzhenSkyshuttle}
                attrs={stationAttrs}
                iconHalfWidth={outerRadius}
                iconHalfHeight={outerRadius}
                variant="light-rail"
            />
        </g>
    );
};

/**
 * ShenzhenSkyshuttleStation specific props.
 */
export interface ShenzhenSkyshuttleStationAttributes extends ShenzhenStationNameAttributes, ColorAttribute {}

const defaultShenzhenSkyshuttleStationAttributes: ShenzhenSkyshuttleStationAttributes = {
    ...defaultStationAttributes,
    color: SHENZHEN_LIGHT_RAIL_COLOR,
    nameOffsetX: 'middle',
    nameOffsetY: 'bottom',
};

const shenzhenSkyshuttleAttrsComponent = (props: AttrsProps<ShenzhenSkyshuttleStationAttributes>) => {
    const { t } = useTranslation();

    const fields: RmgFieldsField[] = [
        ...getShenzhenStationNameFields(props, t, [
            defaultShenzhenSkyshuttleStationAttributes.names[0],
            defaultShenzhenSkyshuttleStationAttributes.names[1] ?? 'Stn',
        ]),
        {
            type: 'custom',
            label: t('color'),
            component: (
                <ColorField
                    type={StationType.ShenzhenSkyshuttle}
                    defaultTheme={defaultShenzhenSkyshuttleStationAttributes.color}
                />
            ),
        },
    ];

    return <RmgFields fields={fields} />;
};

const shenzhenSkyshuttleStationIcon = (
    <svg viewBox="0 0 24 24" height={40} width={40} focusable={false}>
        <circle cx="12" cy="12" r="3.4" stroke="currentColor" strokeWidth="1.3" fill="none" />
        <line x1="4" y1="12" x2="8.6" y2="12" stroke="currentColor" strokeWidth="1.3" />
        <line x1="15.4" y1="12" x2="20" y2="12" stroke="currentColor" strokeWidth="1.3" />
    </svg>
);

const shenzhenSkyshuttleStation: Station<ShenzhenSkyshuttleStationAttributes> = {
    component: ShenzhenSkyshuttleStation,
    overlayComponent: SameStyleLineEndpointOverlay,
    icon: shenzhenSkyshuttleStationIcon,
    defaultAttrs: defaultShenzhenSkyshuttleStationAttributes,
    attrsComponent: shenzhenSkyshuttleAttrsComponent,
    metadata: {
        displayName: 'panel.details.stations.shenzhenSkyshuttle.displayName',
        cities: [CityCode.Shenzhen],
        canvas: [CanvasType.RailMap],
        categories: [CategoriesType.LightRail],
        tags: [],
    },
};

export default shenzhenSkyshuttleStation;

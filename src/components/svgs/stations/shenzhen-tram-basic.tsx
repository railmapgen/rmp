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

const ShenzhenTramBasicStation = (props: StationComponentProps) => {
    const { id, attrs, handlePointerDown, handlePointerMove, handlePointerUp } = props;
    const stationAttrs = {
        ...defaultShenzhenTramBasicStationAttributes,
        ...(attrs[StationType.ShenzhenTramBasic] ?? {}),
    };
    const { color = defaultShenzhenTramBasicStationAttributes.color } = stationAttrs;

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
                type={StationType.ShenzhenTramBasic}
                attrs={stationAttrs}
                iconHalfWidth={outerRadius}
                iconHalfHeight={outerRadius}
                variant="light-rail"
            />
        </g>
    );
};

/**
 * ShenzhenTramBasicStation specific props.
 */
export interface ShenzhenTramBasicStationAttributes extends ShenzhenStationNameAttributes, ColorAttribute {}

const defaultShenzhenTramBasicStationAttributes: ShenzhenTramBasicStationAttributes = {
    ...defaultStationAttributes,
    color: SHENZHEN_LIGHT_RAIL_COLOR,
    nameOffsetX: 'right',
    nameOffsetY: 'middle',
};

const shenzhenTramBasicAttrsComponent = (props: AttrsProps<ShenzhenTramBasicStationAttributes>) => {
    const { t } = useTranslation();

    const fields: RmgFieldsField[] = [
        ...getShenzhenStationNameFields(props, t, [
            defaultShenzhenTramBasicStationAttributes.names[0],
            defaultShenzhenTramBasicStationAttributes.names[1] ?? 'Stn',
        ]),
        {
            type: 'custom',
            label: t('color'),
            component: (
                <ColorField
                    type={StationType.ShenzhenTramBasic}
                    defaultTheme={defaultShenzhenTramBasicStationAttributes.color}
                />
            ),
        },
    ];

    return <RmgFields fields={fields} />;
};

const shenzhenTramBasicStationIcon = (
    <svg viewBox="0 0 24 24" height={40} width={40} focusable={false}>
        <circle cx="12" cy="12" r="3.4" stroke="currentColor" strokeWidth="1.3" fill="none" />
    </svg>
);

const shenzhenTramBasicStation: Station<ShenzhenTramBasicStationAttributes> = {
    component: ShenzhenTramBasicStation,
    overlayComponent: SameStyleLineEndpointOverlay,
    icon: shenzhenTramBasicStationIcon,
    defaultAttrs: defaultShenzhenTramBasicStationAttributes,
    attrsComponent: shenzhenTramBasicAttrsComponent,
    metadata: {
        displayName: 'panel.details.stations.shenzhenTramBasic.displayName',
        cities: [CityCode.Shenzhen],
        canvas: [CanvasType.RailMap],
        categories: [CategoriesType.LightRail],
        tags: [],
    },
};

export default shenzhenTramBasicStation;

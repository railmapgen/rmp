import { RmgFields, RmgFieldsField } from '@railmapgen/rmg-components';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { AttrsProps, CanvasType, CategoriesType, CityCode } from '../../../constants/constants';
import { defaultStationAttributes, Station, StationComponentProps, StationType } from '../../../constants/stations';
import { ColorAttribute, ColorField } from '../../panels/details/color-field';
import { SameStyleLineEndpointOverlay } from '../common/same-style-line-endpoint-overlay';
import {
    getShenzhenStationNameFields,
    SHENZHEN_METRO_BASIC_R,
    SHENZHEN_METRO_BASIC_STROKE_WIDTH,
    SHENZHEN_METRO_DEFAULT_COLOR,
    ShenzhenStationName,
    ShenzhenStationNameAttributes,
} from './shenzhen-common';

const ShenzhenMetroBasicStation = (props: StationComponentProps) => {
    const { id, attrs, handlePointerDown, handlePointerMove, handlePointerUp } = props;
    const stationAttrs = {
        ...defaultShenzhenMetroBasicStationAttributes,
        ...(attrs[StationType.ShenzhenMetroBasic] ?? {}),
    };
    const { color = defaultShenzhenMetroBasicStationAttributes.color } = stationAttrs;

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

    const outerRadius = SHENZHEN_METRO_BASIC_R + SHENZHEN_METRO_BASIC_STROKE_WIDTH / 2;

    return (
        <g>
            <circle
                id={`stn_core_${id}`}
                r={SHENZHEN_METRO_BASIC_R}
                stroke={color[2]}
                strokeWidth={SHENZHEN_METRO_BASIC_STROKE_WIDTH}
                fill="white"
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                style={{ cursor: 'move' }}
            />
            <ShenzhenStationName
                id={id}
                type={StationType.ShenzhenMetroBasic}
                attrs={stationAttrs}
                iconHalfWidth={outerRadius}
                iconHalfHeight={outerRadius}
                variant="metro"
            />
        </g>
    );
};

/**
 * ShenzhenMetroBasicStation specific props.
 */
export interface ShenzhenMetroBasicStationAttributes extends ShenzhenStationNameAttributes, ColorAttribute {}

const defaultShenzhenMetroBasicStationAttributes: ShenzhenMetroBasicStationAttributes = {
    ...defaultStationAttributes,
    color: SHENZHEN_METRO_DEFAULT_COLOR,
    nameOffsetX: 'right',
    nameOffsetY: 'top',
};

const shenzhenMetroBasicAttrsComponent = (props: AttrsProps<ShenzhenMetroBasicStationAttributes>) => {
    const { t } = useTranslation();

    const fields: RmgFieldsField[] = [
        ...getShenzhenStationNameFields(props, t, [
            defaultShenzhenMetroBasicStationAttributes.names[0],
            defaultShenzhenMetroBasicStationAttributes.names[1] ?? 'Stn',
        ]),
        {
            type: 'custom',
            label: t('color'),
            component: (
                <ColorField
                    type={StationType.ShenzhenMetroBasic}
                    defaultTheme={defaultShenzhenMetroBasicStationAttributes.color}
                />
            ),
        },
    ];

    return <RmgFields fields={fields} />;
};

const shenzhenMetroBasicStationIcon = (
    <svg viewBox="0 0 24 24" height={40} width={40} focusable={false}>
        <circle cx="12" cy="12" r="4.5" stroke="currentColor" strokeWidth="1.5" fill="none" />
    </svg>
);

const shenzhenMetroBasicStation: Station<ShenzhenMetroBasicStationAttributes> = {
    component: ShenzhenMetroBasicStation,
    overlayComponent: SameStyleLineEndpointOverlay,
    icon: shenzhenMetroBasicStationIcon,
    defaultAttrs: defaultShenzhenMetroBasicStationAttributes,
    attrsComponent: shenzhenMetroBasicAttrsComponent,
    metadata: {
        displayName: 'panel.details.stations.shenzhenMetroBasic.displayName',
        cities: [CityCode.Shenzhen],
        canvas: [CanvasType.RailMap],
        categories: [CategoriesType.Metro],
        tags: [],
    },
};

export default shenzhenMetroBasicStation;

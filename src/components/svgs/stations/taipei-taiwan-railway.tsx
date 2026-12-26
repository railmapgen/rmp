import { RmgFields, RmgFieldsField } from '@railmapgen/rmg-components';
import { MonoColour } from '@railmapgen/rmg-palette-resources';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { AttrsProps, CanvasType, CategoriesType, CityCode } from '../../../constants/constants';
import { Station, StationComponentProps, StationType } from '../../../constants/stations';
import {
    getTaipeiOpacityMode,
    getTaipeiOpacityOptions,
    resolveTaipeiOpacity,
    TaipeiOpacitySetting,
} from '../../../util/taipei-opacity';
import { ColorAttribute, ColorField } from '../../panels/details/color-field';
import { SameStyleLineEndpointOverlay } from '../common/same-style-line-endpoint-overlay';
import {
    getTaipeiStationNameFields,
    TaipeiGlyphTheme,
    TaipeiStationHitTarget,
    TaipeiStationName,
    TaipeiStationNameAttributes,
} from './taipei-common';

const TAIPEI_TAIWAN_RAILWAY_DIAMETER = 6;
const TAIPEI_TAIWAN_RAILWAY_STROKE_WIDTH = 0.9;

export interface TaipeiTaiwanRailwayStationAttributes extends TaipeiStationNameAttributes, ColorAttribute {
    opacity?: TaipeiOpacitySetting;
    textOpacity?: TaipeiOpacitySetting;
}

const defaultAttrs: TaipeiTaiwanRailwayStationAttributes = {
    names: ['萬華', 'Wanhua'],
    secondaryNames: ['', ''],
    secondaryNameOnNewLine: false,
    nameOffsetX: 'right',
    nameOffsetY: 'middle',
    opacity: 'preset',
    textOpacity: 'preset',
    color: [CityCode.Taipei, 'railway', '#767475', MonoColour.white],
};

export const TaipeiTaiwanRailwayBadge = ({ color, opacity = 1 }: { color: TaipeiGlyphTheme; opacity?: number }) => (
    <g data-taipei-taiwan-railway-badge="">
        <circle data-taipei-taiwan-railway-background="" r={TAIPEI_TAIWAN_RAILWAY_DIAMETER / 2} fill="white" />
        <circle
            data-taipei-taiwan-railway-outline=""
            r={(TAIPEI_TAIWAN_RAILWAY_DIAMETER - TAIPEI_TAIWAN_RAILWAY_STROKE_WIDTH) / 2}
            fill="none"
            stroke={color[2]}
            strokeWidth={TAIPEI_TAIWAN_RAILWAY_STROKE_WIDTH}
            opacity={opacity}
        />
    </g>
);

const TaipeiTaiwanRailwayStation = (props: StationComponentProps) => {
    const attrs = { ...defaultAttrs, ...props.attrs[StationType.TaipeiTaiwanRailway] };
    const opacity = resolveTaipeiOpacity(attrs.opacity, 0.45);
    const textOpacity = resolveTaipeiOpacity(attrs.textOpacity, 0.55);
    return (
        <g>
            <TaipeiTaiwanRailwayBadge color={attrs.color} opacity={opacity} />
            <TaipeiStationHitTarget
                {...props}
                width={TAIPEI_TAIWAN_RAILWAY_DIAMETER}
                height={TAIPEI_TAIWAN_RAILWAY_DIAMETER}
            />
            <g opacity={textOpacity}>
                <TaipeiStationName
                    id={props.id}
                    type={StationType.TaipeiTaiwanRailway}
                    attrs={attrs}
                    width={TAIPEI_TAIWAN_RAILWAY_DIAMETER}
                    height={TAIPEI_TAIWAN_RAILWAY_DIAMETER}
                />
            </g>
        </g>
    );
};

const TaipeiTaiwanRailwayAttrs = (props: AttrsProps<TaipeiTaiwanRailwayStationAttributes>) => {
    const { id, attrs, handleAttrsUpdate } = props;
    const { t } = useTranslation();
    const fields: RmgFieldsField[] = [
        ...getTaipeiStationNameFields(props, t),
        ...(['opacity', 'textOpacity'] as const).map(
            (key): RmgFieldsField => ({
                type: 'select',
                label: t(
                    key === 'opacity'
                        ? 'panel.details.lines.generic.opacity'
                        : 'panel.details.stations.taipeiLightRail.textOpacity'
                ),
                value: getTaipeiOpacityMode(attrs[key]),
                options: getTaipeiOpacityOptions(t),
                onChange: value => {
                    attrs[key] = value === 'opaque' ? 'opaque' : 'preset';
                    handleAttrsUpdate(id, attrs);
                },
                minW: 'full',
            })
        ),
        {
            type: 'custom',
            label: t('color'),
            component: <ColorField type={StationType.TaipeiTaiwanRailway} defaultTheme={defaultAttrs.color} />,
        },
    ];
    return <RmgFields fields={fields} />;
};

const taipeiTaiwanRailwayStation: Station<TaipeiTaiwanRailwayStationAttributes> = {
    component: TaipeiTaiwanRailwayStation,
    overlayComponent: SameStyleLineEndpointOverlay,
    icon: (
        <svg viewBox="-10 -10 20 20" width={40} height={40} focusable={false}>
            <TaipeiTaiwanRailwayBadge color={[CityCode.Taipei, '', 'currentColor', MonoColour.white]} />
        </svg>
    ),
    defaultAttrs,
    attrsComponent: TaipeiTaiwanRailwayAttrs,
    metadata: {
        displayName: 'panel.details.stations.taipeiTaiwanRailway.displayName',
        cities: [CityCode.Taipei],
        canvas: [CanvasType.RailMap],
        categories: [CategoriesType.NationalRail],
        tags: [],
    },
};

export default taipeiTaiwanRailwayStation;

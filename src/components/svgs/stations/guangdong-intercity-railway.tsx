import { RmgFields, RmgFieldsField } from '@railmapgen/rmg-components';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { useSvgLayoutEffect } from '../../svg-layout';
import { SameStyleLineEndpointOverlay } from '../common/same-style-line-endpoint-overlay';
import StationNameTranslateButton from '../../panels/details/station-name-translate-button';
import { AttrsProps, CanvasType, CategoriesType, CityCode } from '../../../constants/constants';
import {
    defaultStationAttributes,
    NameOffsetX,
    NameOffsetY,
    Station,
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
import { MultilineText, NAME_DY } from '../common/multiline-text';
import { SecondaryNameText } from './secondary-name';
import { NAME_DY_SH_BASIC } from './shmetro-basic';

type GuangdongIntercityRailwayStationColor = 'blue' | 'gray';

const GUANGDONG_INTERCITY_RAILWAY_STATION_COLORS: Record<GuangdongIntercityRailwayStationColor, string> = {
    blue: '#2559a8',
    gray: '#515151',
};

const GuangdongIntercityRailwayStation = (props: StationComponentProps) => {
    const { id, attrs, handlePointerDown, handlePointerMove, handlePointerUp } = props;
    const {
        names = defaultStationAttributes.names,
        preciseNameOffsets = defaultStationAttributes.preciseNameOffsets,
        nameOffsetX = defaultGuangdongIntercityRailwayStationAttributes.nameOffsetX,
        nameOffsetY = defaultGuangdongIntercityRailwayStationAttributes.nameOffsetY,
        secondaryNames = defaultGuangdongIntercityRailwayStationAttributes.secondaryNames,
        interchange = defaultGuangdongIntercityRailwayStationAttributes.interchange,
        color = defaultGuangdongIntercityRailwayStationAttributes.color,
    } = attrs[StationType.GuangdongIntercityRailway] ?? defaultGuangdongIntercityRailwayStationAttributes;
    const strokeColor =
        GUANGDONG_INTERCITY_RAILWAY_STATION_COLORS[color] ??
        GUANGDONG_INTERCITY_RAILWAY_STATION_COLORS[defaultGuangdongIntercityRailwayStationAttributes.color];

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

    const textX = nameOffsetX === 'left' ? -13.33 : nameOffsetX === 'right' ? 13.33 : 0;
    const textY =
        (names[NAME_DY[nameOffsetY].namesPos].split('\n').length * NAME_DY_SH_BASIC[nameOffsetY].lineHeight +
            NAME_DY_SH_BASIC[nameOffsetY].offset) *
        NAME_DY[nameOffsetY].polarity;
    const textAnchor = nameOffsetX === 'left' ? 'end' : nameOffsetX === 'right' ? 'start' : 'middle';

    const secondaryTextRef = React.useRef<SVGGElement | null>(null);
    const [secondaryTextWidth, setSecondaryTextWidth] = React.useState(0);
    useSvgLayoutEffect(
        ({ measureBBox }) =>
            setSecondaryTextWidth(secondaryTextRef.current ? measureBBox(secondaryTextRef.current).width : 0),
        [...secondaryNames]
    );

    const textRef = React.useRef<SVGGElement | null>(null);
    const [textWidth, setTextWidth] = React.useState(0);
    useSvgLayoutEffect(
        ({ measureBBox }) => setTextWidth(textRef.current ? measureBBox(textRef.current).width : 0),
        [...names, nameOffsetX]
    );

    const defaultNameLayout: NameLayout = {
        x: textX,
        y: textY,
        anchor: textAnchor,
    };
    const { canDrag, dragHandlers, previewPreciseNameOffsets } = useDraggableStationName<StationAttributes>(
        id,
        StationType.GuangdongIntercityRailway,
        defaultNameLayout
    );
    const nameLayout = previewPreciseNameOffsets ?? preciseNameOffsets ?? defaultNameLayout;
    const secondaryWidth = secondaryTextWidth + 12 * 2;
    const secondaryDirection = nameLayout.anchor === 'end' ? -1 : 1;
    const secondaryDx =
        nameLayout.anchor === 'middle'
            ? textWidth / 2 + secondaryWidth / 2
            : (textWidth + secondaryWidth / 2) * secondaryDirection;

    return (
        <g>
            <circle r={5} stroke={strokeColor} strokeWidth="1.5" fill="white" />
            {interchange && <circle r={2.5} stroke={strokeColor} strokeWidth="1" fill="white" />}

            {/* Below is an overlay element that has all event hooks but can not be seen. */}
            <circle
                id={`stn_core_${id}`}
                r={5 + 1.33 / 2}
                fill="white"
                fillOpacity="0"
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                style={{ cursor: 'move' }}
                className="removeMe"
            />
            <g
                ref={textRef}
                id={`stn_name_${id}`}
                transform={`translate(${nameLayout.x}, ${nameLayout.y})`}
                textAnchor={nameLayout.anchor}
                className="rmp-name-outline"
                strokeWidth="1"
                style={{ cursor: canDrag ? 'grab' : undefined }}
                {...dragHandlers}
            >
                <MultilineText
                    text={names[0].split('\n')}
                    fontSize={13.13}
                    lineHeight={13.13}
                    grow="up"
                    baseOffset={1}
                    {...getLangStyle(TextLanguage.zh)}
                />
                <MultilineText
                    text={names[1].split('\n')}
                    dx={nameOffsetX === 'right' ? 1.67 : 0}
                    fontSize={5.83}
                    lineHeight={5.83}
                    grow="down"
                    baseOffset={1.5}
                    {...getLangStyle(TextLanguage.en)}
                />
            </g>
            {secondaryNames.join('') !== '' && (
                <g
                    transform={`translate(${nameLayout.x + secondaryDx}, ${nameLayout.y})`}
                    textAnchor="middle"
                    className="rmp-name-outline"
                    strokeWidth="1"
                >
                    <text
                        fontSize="13.13"
                        dx={-(secondaryTextWidth + 5) / 2}
                        textAnchor="end"
                        dominantBaseline="middle"
                        {...getLangStyle(TextLanguage.zh)}
                    >
                        （
                    </text>
                    <text
                        fontSize="13.13"
                        dx={(secondaryTextWidth + 5) / 2}
                        textAnchor="start"
                        dominantBaseline="middle"
                        {...getLangStyle(TextLanguage.zh)}
                    >
                        ）
                    </text>
                    <SecondaryNameText ref={secondaryTextRef} names={secondaryNames} />
                </g>
            )}
        </g>
    );
};

/**
 * GuangdongIntercityRailwayStation specific props.
 */
export interface GuangdongIntercityRailwayStationAttributes extends StationAttributes {
    nameOffsetX: NameOffsetX;
    nameOffsetY: NameOffsetY;
    secondaryNames: [string, string];
    interchange: boolean;
    color: GuangdongIntercityRailwayStationColor;
}

const defaultGuangdongIntercityRailwayStationAttributes: GuangdongIntercityRailwayStationAttributes = {
    ...defaultStationAttributes,
    nameOffsetX: 'right',
    nameOffsetY: 'top',
    secondaryNames: ['', ''],
    interchange: false,
    color: 'blue',
};

const guangdongIntercityRailwayAttrsComponent = (props: AttrsProps<GuangdongIntercityRailwayStationAttributes>) => {
    const { id, attrs, handleAttrsUpdate } = props;
    const { t } = useTranslation();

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

    const fields: RmgFieldsField[] = [
        {
            type: 'textarea',
            label: t('panel.details.stations.common.nameZh'),
            value: attrs.names[0],
            onChange: val => {
                attrs.names[0] = val.toString();
                handleAttrsUpdate(id, attrs);
            },
            minW: 'full',
        },
        {
            type: 'textarea',
            label: t('panel.details.stations.common.nameEn'),
            value: attrs.names.at(1) ?? defaultGuangdongIntercityRailwayStationAttributes.names[1],
            onChange: val => {
                attrs.names[1] = val.toString();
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
        {
            type: 'switch',
            label: t('panel.details.stations.interchange.title'),
            oneLine: true,
            isChecked: attrs.interchange,
            onChange: val => {
                attrs.interchange = val;
                handleAttrsUpdate(id, attrs);
            },
            minW: 'full',
        },
        {
            type: 'select',
            label: t('panel.details.stations.guangdongIntercityRailway.color'),
            value: attrs.color ?? defaultGuangdongIntercityRailwayStationAttributes.color,
            options: {
                blue: t('panel.details.stations.guangdongIntercityRailway.blue'),
                gray: t('panel.details.stations.guangdongIntercityRailway.gray'),
            },
            onChange: val => {
                attrs.color = val as GuangdongIntercityRailwayStationColor;
                handleAttrsUpdate(id, attrs);
            },
            minW: 'full',
        },
        {
            type: 'input',
            label: t('panel.details.stations.guangdongIntercityRailway.secondaryNameZh'),
            value: attrs.secondaryNames[0],
            onChange: val => {
                attrs.secondaryNames[0] = val.toString();
                handleAttrsUpdate(id, attrs);
            },
            minW: 'full',
        },
        {
            type: 'input',
            label: t('panel.details.stations.guangdongIntercityRailway.secondaryNameEn'),
            value: attrs.secondaryNames[1],
            onChange: val => {
                attrs.secondaryNames[1] = val.toString();
                handleAttrsUpdate(id, attrs);
            },
            minW: 'full',
        },
    ];

    return <RmgFields fields={fields} />;
};

const guangdongIntercityRailwayStationIcon = (
    <svg viewBox="0 0 24 24" height="40" width="40" focusable={false}>
        <circle
            cx="12"
            cy="12"
            r="8"
            stroke="currentColor"
            strokeWidth="2.25"
            fill="var(--chakra-colors-chakra-body-bg)"
        />
        <circle
            cx="12"
            cy="12"
            r="4"
            stroke="currentColor"
            strokeWidth="1.5"
            fill="var(--chakra-colors-chakra-body-bg)"
        />
    </svg>
);

const guangdongIntercityRailwayStation: Station<GuangdongIntercityRailwayStationAttributes> = {
    component: GuangdongIntercityRailwayStation,
    overlayComponent: SameStyleLineEndpointOverlay,
    icon: guangdongIntercityRailwayStationIcon,
    defaultAttrs: defaultGuangdongIntercityRailwayStationAttributes,
    attrsComponent: guangdongIntercityRailwayAttrsComponent,
    metadata: {
        displayName: 'panel.details.stations.guangdongIntercityRailway.displayName',
        cities: [CityCode.Shanghai],
        canvas: [CanvasType.RailMap],
        categories: [CategoriesType.Metro],
        tags: [],
    },
};

export default guangdongIntercityRailwayStation;

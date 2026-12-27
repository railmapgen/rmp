import { RmgFieldsField } from '@railmapgen/rmg-components';
import React from 'react';
import { TFunction } from 'i18next';
import { useSvgLayoutEffect } from '../../svg-layout';
import { AttrsProps, Theme } from '../../../constants/constants';
import {
    NameOffsetX,
    NameOffsetY,
    StationAttributes,
    StationComponentProps,
    StationType,
} from '../../../constants/stations';
import { getLangStyle, TextLanguage } from '../../../util/fonts';
import {
    getPreciseNameOffsetsSelectState,
    NameLayout,
    useDraggableStationName,
} from '../../../util/use-draggable-station-name';
import StationNameTranslateButton from '../../panels/details/station-name-translate-button';
import { MultilineText } from '../common/multiline-text';

export const TAIPEI_METRO_BADGE_WIDTH = 9.5;
export const TAIPEI_METRO_BADGE_HEIGHT = 12.2;
const TAIPEI_NAME_ZH_FONT_SIZE = 8;
const TAIPEI_NAME_EN_FONT_SIZE = 5.05;
const TAIPEI_NAME_EN_LINE_HEIGHT = 5.2;
const TAIPEI_NAME_EN_BASE_OFFSET = 1.4;
const TAIPEI_LIGHT_RAIL_FONT_SCALE = 0.75;
const SECONDARY_ZH_FONT_SIZE = 4.7;
const SECONDARY_EN_FONT_SIZE = 2.67;
const SECONDARY_ZH_LINE_HEIGHT = 5;
const SECONDARY_EN_LINE_HEIGHT = 3.4;
// Align the bundled Taipei/RMG Sans glyph bounds with one 8-unit Chinese station-name row.
// Hanging baselines add internal leading, so a negative offset still leaves a visible language gap.
const SECONDARY_LANGUAGE_GAP = -0.024;
const SECONDARY_TEXT_TOP_INSET = 0.787;
const SECONDARY_NEW_LINE_GAP = 0.5;
export type TaipeiGlyphTheme = readonly [unknown, unknown, string, string];

interface TaipeiNameTypography {
    zhFontSize: number;
    zhLineHeight: number;
    enFontSize: number;
    enLineHeight: number;
    enBaseOffset: number;
    secondaryTopInline: number;
    secondaryZhFontSize: number;
    secondaryEnFontSize: number;
    secondaryZhLineHeight: number;
    secondaryEnLineHeight: number;
    secondaryLanguageGap: number;
    secondaryTextTopInset: number;
    secondaryNewLineGap: number;
}

const getTaipeiNameTypography = (type: StationType): TaipeiNameTypography => {
    const scale =
        type === StationType.TaipeiLightRail || type === StationType.TaipeiTaiwanRailway
            ? TAIPEI_LIGHT_RAIL_FONT_SCALE
            : 1;
    return {
        zhFontSize: TAIPEI_NAME_ZH_FONT_SIZE * scale,
        zhLineHeight: TAIPEI_NAME_ZH_FONT_SIZE * scale,
        enFontSize: TAIPEI_NAME_EN_FONT_SIZE * scale,
        enLineHeight: TAIPEI_NAME_EN_LINE_HEIGHT * scale,
        enBaseOffset: TAIPEI_NAME_EN_BASE_OFFSET * scale,
        secondaryTopInline: -7 * scale,
        secondaryZhFontSize: SECONDARY_ZH_FONT_SIZE * scale,
        secondaryEnFontSize: SECONDARY_EN_FONT_SIZE * scale,
        secondaryZhLineHeight: SECONDARY_ZH_LINE_HEIGHT * scale,
        secondaryEnLineHeight: SECONDARY_EN_LINE_HEIGHT * scale,
        secondaryLanguageGap: SECONDARY_LANGUAGE_GAP * scale,
        secondaryTextTopInset: SECONDARY_TEXT_TOP_INSET * scale,
        secondaryNewLineGap: SECONDARY_NEW_LINE_GAP * scale,
    };
};

export interface TaipeiMetroBadgeProps {
    lineCode: string;
    stationCode: string;
    color: Theme;
    filled?: boolean;
}

/** Shared numbered badge used by both basic and interchange stations. */
export const TaipeiMetroBadge = ({
    lineCode,
    stationCode,
    color,
    filled = false,
}: Omit<TaipeiMetroBadgeProps, 'color'> & { color: TaipeiGlyphTheme }) => (
    <g data-taipei-metro-badge={filled ? 'filled' : 'hollow'}>
        <rect
            x={-(TAIPEI_METRO_BADGE_WIDTH - 0.75) / 2}
            y={-(TAIPEI_METRO_BADGE_HEIGHT - 0.75) / 2}
            width={TAIPEI_METRO_BADGE_WIDTH - 0.75}
            height={TAIPEI_METRO_BADGE_HEIGHT - 0.75}
            rx={2}
            stroke={color[2]}
            strokeWidth={0.75}
            fill={filled ? color[2] : 'white'}
        />
        <g {...getLangStyle(TextLanguage.en)} fontWeight="bold" textAnchor="middle" fill={filled ? color[3] : 'black'}>
            <text y={-0.5} fontSize={lineCode.length > 2 ? 4 : 5.5}>
                {lineCode}
            </text>
            <text y={4.7} fontSize={stationCode.length > 2 ? 4.3 : 5.5}>
                {stationCode}
            </text>
        </g>
    </g>
);

export interface TaipeiStationNameAttributes extends StationAttributes {
    names: [string, string];
    secondaryNames: [string, string];
    secondaryNameOnNewLine?: boolean;
    secondaryNameSameSize?: boolean;
    nameOffsetX: NameOffsetX;
    nameOffsetY: NameOffsetY;
}

interface TaipeiStationNameProps {
    id: StationComponentProps['id'];
    type: StationType;
    attrs: TaipeiStationNameAttributes;
    width: number;
    height: number;
}

/** Static/video exports render without effects, so they also need an initial width. */
const measureTaipeiNameWidth = (
    names: [string, string],
    fontSizes: readonly [number, number] = [8, TAIPEI_NAME_EN_FONT_SIZE]
) => {
    const context =
        typeof CanvasRenderingContext2D !== 'undefined' ? document.createElement('canvas').getContext('2d') : null;
    return Math.max(
        ...names.flatMap((name, index) => {
            const fontSize = fontSizes[index];
            if (context) {
                const font = getLangStyle(index === 0 ? TextLanguage.taipei : TextLanguage.en);
                context.font = `${fontSize}px ${font.fontFamily}`;
            }
            return name
                .split('\n')
                .map(
                    line =>
                        context?.measureText(line).width ??
                        Array.from(line).reduce(
                            (width, character) => width + fontSize * (character.codePointAt(0)! > 0x7f ? 1 : 0.55),
                            0
                        )
                );
        })
    );
};

/** Keep the main and secondary names in one draggable group. */
export const TaipeiStationName = ({ id, type, attrs, width, height }: TaipeiStationNameProps) => {
    const {
        names,
        secondaryNames,
        secondaryNameOnNewLine = false,
        secondaryNameSameSize = false,
        nameOffsetX,
        nameOffsetY,
        preciseNameOffsets,
    } = attrs;
    const typography = getTaipeiNameTypography(type);
    const hasSecondaryName = secondaryNames.some(Boolean);
    const secondaryZhLines = secondaryNames[0] ? secondaryNames[0].split('\n') : [];
    const secondaryEnLines = secondaryNames[1] ? secondaryNames[1].split('\n') : [];
    const mainEnLineCount = (names[1] ?? '').split('\n').length;
    const mainNameBottom = names[1]
        ? typography.enBaseOffset + (mainEnLineCount - 1) * typography.enLineHeight + typography.enFontSize
        : typography.secondaryTopInline + typography.zhFontSize;

    // Small secondary name metrics (compact two-row block aligned to one main Chinese row).
    const secondaryZhHeight = secondaryZhLines.length
        ? typography.secondaryZhFontSize + (secondaryZhLines.length - 1) * typography.secondaryZhLineHeight
        : 0;
    const secondaryEnY =
        secondaryZhHeight + (secondaryZhLines.length && secondaryEnLines.length ? typography.secondaryLanguageGap : 0);
    const secondaryBaseHeight = secondaryEnLines.length
        ? secondaryZhLines.length
            ? typography.zhFontSize
            : typography.secondaryEnLineHeight
        : secondaryZhLines.length
          ? typography.secondaryZhFontSize
          : 0;
    const smallSecondaryHeight =
        secondaryBaseHeight +
        Math.max(0, secondaryZhLines.length - 1) * typography.secondaryZhLineHeight +
        Math.max(0, secondaryEnLines.length - 1) * typography.secondaryEnLineHeight;
    const smallSecondaryTop = secondaryNameOnNewLine
        ? mainNameBottom + typography.secondaryNewLineGap
        : typography.secondaryTopInline;

    // Same-size secondary name metrics (matches main zh/en font sizes and baselines).
    const sameSizeTopOffset =
        typography.secondaryTopInline - Math.max(0, secondaryZhLines.length - 1) * typography.zhLineHeight;
    const sameSizeBottomOffset = secondaryEnLines.length
        ? typography.enBaseOffset + (secondaryEnLines.length - 1) * typography.enLineHeight + typography.enFontSize
        : typography.secondaryTopInline + typography.zhFontSize;
    const sameSizeOriginY = secondaryNameOnNewLine
        ? mainNameBottom + typography.secondaryNewLineGap - sameSizeTopOffset
        : 0;

    const dividerY1 = secondaryNameSameSize ? sameSizeOriginY + sameSizeTopOffset : smallSecondaryTop;
    const dividerY2 = secondaryNameSameSize
        ? sameSizeOriginY + sameSizeBottomOffset
        : smallSecondaryTop + smallSecondaryHeight;

    const nameBottom = Math.max(
        Math.max(1, mainEnLineCount) * typography.enLineHeight,
        hasSecondaryName ? dividerY2 : 0
    );
    // Reference corner labels start inside the interchange frame's horizontal bounds.
    const isInterchangeCorner =
        type === StationType.TaipeiMetroInt && nameOffsetX !== 'middle' && nameOffsetY !== 'middle';
    const isMetroSideName =
        nameOffsetX !== 'middle' && (type === StationType.TaipeiMetroBasic || type === StationType.TaipeiMetroInt);
    const horizontalOffset = width / 2 + (isInterchangeCorner ? -4 : 2.5);
    const fallbackLayout: NameLayout = {
        x: nameOffsetX === 'left' ? -horizontalOffset : nameOffsetX === 'right' ? horizontalOffset : 0,
        y:
            nameOffsetY === 'top'
                ? -height / 2 - 2.5 - nameBottom
                : nameOffsetY === 'bottom'
                  ? height / 2 + 2.5 + Math.max(1, names[0].split('\n').length) * typography.zhLineHeight
                  : isMetroSideName
                    ? 0.5
                    : -0.5,
        anchor: nameOffsetX === 'left' ? 'end' : nameOffsetX === 'right' ? 'start' : 'middle',
    };
    const { canDrag, dragHandlers, previewPreciseNameOffsets } = useDraggableStationName(id, type, fallbackLayout);
    const layout = previewPreciseNameOffsets ?? preciseNameOffsets ?? fallbackLayout;
    const mainNameRef = React.useRef<SVGGElement>(null);
    const mainZhRef = React.useRef<SVGGElement>(null);
    const secondaryNameRef = React.useRef<SVGGElement>(null);
    const namesKey = JSON.stringify([names, typography.zhFontSize, typography.enFontSize]);
    const mainZhKey = JSON.stringify([names[0], typography.zhFontSize]);
    const secondaryNamesKey = JSON.stringify([
        secondaryNames,
        secondaryNameSameSize,
        typography.zhFontSize,
        typography.enFontSize,
    ]);
    const initialWidth = React.useMemo(
        () => measureTaipeiNameWidth(names, [typography.zhFontSize, typography.enFontSize]),
        [names[0], names[1], typography.zhFontSize, typography.enFontSize]
    );
    const initialZhWidth = React.useMemo(
        () => measureTaipeiNameWidth([names[0], ''], [typography.zhFontSize, typography.enFontSize]),
        [names[0], typography.zhFontSize, typography.enFontSize]
    );
    const initialSecondaryWidth = React.useMemo(
        () =>
            measureTaipeiNameWidth(
                secondaryNames,
                secondaryNameSameSize
                    ? [typography.zhFontSize, typography.enFontSize]
                    : [typography.secondaryZhFontSize, typography.secondaryEnFontSize]
            ),
        [
            secondaryNames[0],
            secondaryNames[1],
            secondaryNameSameSize,
            typography.zhFontSize,
            typography.enFontSize,
            typography.secondaryZhFontSize,
            typography.secondaryEnFontSize,
        ]
    );
    const [measuredName, setMeasuredName] = React.useState<{ key: string; width: number }>();
    const [measuredMainZh, setMeasuredMainZh] = React.useState<{ key: string; width: number }>();
    const [measuredSecondaryName, setMeasuredSecondaryName] = React.useState<{ key: string; width: number }>();
    const mainNameWidth = measuredName?.key === namesKey ? measuredName.width : initialWidth;
    const mainZhWidth = measuredMainZh?.key === mainZhKey ? measuredMainZh.width : initialZhWidth;
    const secondaryNameWidth =
        measuredSecondaryName?.key === secondaryNamesKey ? measuredSecondaryName.width : initialSecondaryWidth;
    useSvgLayoutEffect(
        ({ measureBBox }) => {
            const fullWidth = mainNameRef.current?.getBBox ? measureBBox(mainNameRef.current).width : undefined;
            if (fullWidth !== undefined) setMeasuredName({ key: namesKey, width: fullWidth });
            const zhWidth = mainZhRef.current?.getBBox ? measureBBox(mainZhRef.current).width : undefined;
            if (zhWidth !== undefined) setMeasuredMainZh({ key: mainZhKey, width: zhWidth });
            const secondaryWidth = secondaryNameRef.current?.getBBox
                ? measureBBox(secondaryNameRef.current).width
                : undefined;
            if (secondaryWidth !== undefined)
                setMeasuredSecondaryName({ key: secondaryNamesKey, width: secondaryWidth });
        },
        [namesKey, mainZhKey, secondaryNamesKey]
    );
    const direction = layout.anchor === 'end' ? -1 : 1;
    // Small inline secondary names sit directly after the Chinese main name (above longer English rows).
    // Same-size inline secondary names occupy both rows, so they sit after the full main name width.
    const inlineReferenceWidth = secondaryNameSameSize || !names[0] ? mainNameWidth : mainZhWidth;
    const dividerX = secondaryNameOnNewLine
        ? layout.anchor === 'middle'
            ? -secondaryNameWidth / 2 - 2
            : 0
        : (inlineReferenceWidth * (layout.anchor === 'middle' ? 0.5 : 1) + 2) * direction;
    const secondaryTextX = secondaryNameOnNewLine && layout.anchor === 'middle' ? 0 : dividerX + direction * 2;
    const secondaryAnchor = secondaryNameOnNewLine ? layout.anchor : direction < 0 ? 'end' : 'start';

    return (
        <g
            id={`stn_name_${id}`}
            transform={`translate(${layout.x}, ${layout.y})`}
            textAnchor={layout.anchor}
            style={{ cursor: canDrag ? 'grab' : undefined }}
            {...dragHandlers}
        >
            <g ref={mainNameRef}>
                <g ref={mainZhRef}>
                    <MultilineText
                        text={names[0].split('\n')}
                        fontSize={typography.zhFontSize}
                        lineHeight={typography.zhLineHeight}
                        grow="up"
                        baseOffset={0}
                        {...getLangStyle(TextLanguage.taipei)}
                        fill="black"
                    />
                </g>
                <MultilineText
                    text={(names[1] ?? '').split('\n')}
                    fontSize={typography.enFontSize}
                    lineHeight={typography.enLineHeight}
                    grow="down"
                    baseOffset={typography.enBaseOffset}
                    {...getLangStyle(TextLanguage.en)}
                    fill="black"
                />
            </g>
            {hasSecondaryName && (
                <g data-taipei-secondary-name="" textAnchor={secondaryAnchor}>
                    <line
                        x1={dividerX}
                        x2={dividerX}
                        y1={dividerY1}
                        y2={dividerY2}
                        stroke="#808080"
                        strokeWidth={0.5}
                    />
                    {secondaryNameSameSize ? (
                        <g ref={secondaryNameRef} transform={`translate(${secondaryTextX}, ${sameSizeOriginY})`}>
                            {secondaryZhLines.length > 0 && (
                                <MultilineText
                                    text={secondaryZhLines}
                                    fontSize={typography.zhFontSize}
                                    lineHeight={typography.zhLineHeight}
                                    grow="up"
                                    baseOffset={0}
                                    {...getLangStyle(TextLanguage.taipei)}
                                    fill="#808080"
                                />
                            )}
                            {secondaryEnLines.length > 0 && (
                                <MultilineText
                                    text={secondaryEnLines}
                                    fontSize={typography.enFontSize}
                                    lineHeight={typography.enLineHeight}
                                    grow="down"
                                    baseOffset={typography.enBaseOffset}
                                    {...getLangStyle(TextLanguage.en)}
                                    fill="#808080"
                                />
                            )}
                        </g>
                    ) : (
                        <g
                            ref={secondaryNameRef}
                            transform={`translate(${secondaryTextX}, ${smallSecondaryTop + typography.secondaryTextTopInset})`}
                        >
                            {secondaryZhLines.length > 0 && (
                                <MultilineText
                                    text={secondaryZhLines}
                                    fontSize={typography.secondaryZhFontSize}
                                    lineHeight={typography.secondaryZhLineHeight}
                                    grow="down"
                                    baseOffset={0}
                                    {...getLangStyle(TextLanguage.taipei)}
                                    fill="#808080"
                                />
                            )}
                            {secondaryEnLines.length > 0 && (
                                <MultilineText
                                    text={secondaryEnLines}
                                    fontSize={typography.secondaryEnFontSize}
                                    lineHeight={typography.secondaryEnLineHeight}
                                    grow="down"
                                    baseOffset={secondaryEnY}
                                    {...getLangStyle(TextLanguage.en)}
                                    fill="#808080"
                                />
                            )}
                        </g>
                    )}
                </g>
            )}
        </g>
    );
};

interface TaipeiStationHitTargetProps extends StationComponentProps {
    width: number;
    height: number;
}

export const TaipeiStationHitTarget = (props: TaipeiStationHitTargetProps) => {
    const { id, width, height, handlePointerDown, handlePointerMove, handlePointerUp } = props;
    return (
        <rect
            id={`stn_core_${id}`}
            x={-width / 2 - 0.5}
            y={-height / 2 - 0.5}
            width={width + 1}
            height={height + 1}
            rx={2}
            fill="white"
            fillOpacity={0}
            className="removeMe"
            onPointerDown={event => handlePointerDown(id, event)}
            onPointerMove={event => handlePointerMove(id, event)}
            onPointerUp={event => handlePointerUp(id, event)}
            style={{ cursor: 'move' }}
        />
    );
};

export const getTaipeiStationNameFields = <T extends TaipeiStationNameAttributes>(
    { id, attrs, handleAttrsUpdate }: AttrsProps<T>,
    t: TFunction
): RmgFieldsField[] => {
    const customLabel = t('panel.details.stations.common.custom');
    const offsetXSelect = getPreciseNameOffsetsSelectState({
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
    const offsetYSelect = getPreciseNameOffsetsSelectState({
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
            onChange: value => {
                attrs.names[0] = value.toString();
                handleAttrsUpdate(id, attrs);
            },
            minW: 'full',
        },
        {
            type: 'textarea',
            label: t('panel.details.stations.common.nameEn'),
            value: attrs.names[1],
            onChange: value => {
                attrs.names[1] = value.toString();
                handleAttrsUpdate(id, attrs);
            },
            minW: 'full',
        },
        {
            type: 'custom',
            label: '',
            component: <StationNameTranslateButton id={id} attrs={attrs} handleAttrsUpdate={handleAttrsUpdate} />,
        },
        ...([0, 1] as const).map(
            (index): RmgFieldsField => ({
                type: 'textarea',
                label: t(`panel.details.stations.taipeiCommon.${index === 0 ? 'secondaryNameZh' : 'secondaryNameEn'}`),
                value: attrs.secondaryNames[index],
                onChange: value => {
                    attrs.secondaryNames[index] = value.toString();
                    handleAttrsUpdate(id, attrs);
                },
                minW: 'full',
            })
        ),
        {
            type: 'switch',
            label: t('panel.details.stations.taipeiCommon.secondaryNameOnNewLine'),
            isChecked: attrs.secondaryNameOnNewLine ?? false,
            onChange: value => {
                attrs.secondaryNameOnNewLine = value;
                handleAttrsUpdate(id, attrs);
            },
            oneLine: true,
            minW: 'full',
        },
        {
            type: 'switch',
            label: t('panel.details.stations.taipeiCommon.secondaryNameSameSize'),
            isChecked: attrs.secondaryNameSameSize ?? false,
            onChange: value => {
                attrs.secondaryNameSameSize = value;
                handleAttrsUpdate(id, attrs);
            },
            oneLine: true,
            minW: 'full',
        },
        {
            type: 'select',
            label: t('panel.details.stations.common.nameOffsetX'),
            value: offsetXSelect.value,
            options: offsetXSelect.options,
            disabledOptions: offsetXSelect.disabledOptions,
            onChange: value => {
                attrs.nameOffsetX = value as NameOffsetX;
                delete attrs.preciseNameOffsets;
                handleAttrsUpdate(id, attrs);
            },
            minW: 'full',
        },
        {
            type: 'select',
            label: t('panel.details.stations.common.nameOffsetY'),
            value: offsetYSelect.value,
            options: offsetYSelect.options,
            disabledOptions: offsetYSelect.disabledOptions,
            onChange: value => {
                attrs.nameOffsetY = value as NameOffsetY;
                delete attrs.preciseNameOffsets;
                handleAttrsUpdate(id, attrs);
            },
            minW: 'full',
        },
    ];
};

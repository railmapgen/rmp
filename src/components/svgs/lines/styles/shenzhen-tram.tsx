import { RmgFields, RmgFieldsField } from '@railmapgen/rmg-components';
import { MonoColour } from '@railmapgen/rmg-palette-resources';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { AttrsProps, CityCode } from '../../../../constants/constants';
import {
    LinePathAttributes,
    LinePathType,
    LineStyle,
    LineStyleComponentProps,
    LineStyleType,
} from '../../../../constants/lines';
import { ColorAttribute, ColorField } from '../../../panels/details/color-field';

export const SHENZHEN_TRAM_LINE_WIDTH = 3.5;

const ShenzhenTram = (props: LineStyleComponentProps<ShenzhenTramAttributes>) => {
    const { id, path, styleAttrs, newLine, handlePointerDown } = props;
    const { color = defaultShenzhenTramAttributes.color } = styleAttrs ?? defaultShenzhenTramAttributes;

    const onPointerDown = React.useCallback(
        (e: React.PointerEvent<SVGElement>) => handlePointerDown(id, e),
        [id, handlePointerDown]
    );

    return (
        <path
            d={path.d}
            fill="none"
            stroke={color[2]}
            strokeWidth={SHENZHEN_TRAM_LINE_WIDTH}
            strokeLinecap="round"
            cursor="pointer"
            onPointerDown={newLine ? undefined : onPointerDown}
            pointerEvents={newLine ? 'none' : undefined}
        />
    );
};

/**
 * ShenzhenTram specific props.
 */
export interface ShenzhenTramAttributes extends LinePathAttributes, ColorAttribute {}

const defaultShenzhenTramAttributes: ShenzhenTramAttributes = {
    color: [CityCode.Other, 'other', '#B4B4B5', MonoColour.white],
};

const shenzhenTramAttrsComponent = (_props: AttrsProps<ShenzhenTramAttributes>) => {
    const { t } = useTranslation();

    const fields: RmgFieldsField[] = [
        {
            type: 'custom',
            label: t('color'),
            component: (
                <ColorField type={LineStyleType.ShenzhenTram} defaultTheme={defaultShenzhenTramAttributes.color} />
            ),
        },
    ];

    return <RmgFields fields={fields} />;
};

const shenzhenTram: LineStyle<ShenzhenTramAttributes> = {
    component: ShenzhenTram,
    defaultAttrs: defaultShenzhenTramAttributes,
    attrsComponent: shenzhenTramAttrsComponent,
    metadata: {
        displayName: 'panel.details.lines.shenzhenTram.displayName',
        supportLinePathType: [
            LinePathType.Freeform,
            LinePathType.Simple,
            LinePathType.Diagonal,
            LinePathType.Perpendicular,
            LinePathType.RotatePerpendicular,
            LinePathType.RayGuided,
            LinePathType.Bezier,
        ],
        supportsReconcile: true,
    },
};

export default shenzhenTram;

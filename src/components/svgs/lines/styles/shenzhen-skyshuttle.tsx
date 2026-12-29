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

export const SHENZHEN_SKYSHUTTLE_LINE_WIDTH = 3.5;

const ShenzhenSkyshuttle = (props: LineStyleComponentProps<ShenzhenSkyshuttleAttributes>) => {
    const { id, path, styleAttrs, newLine, handlePointerDown } = props;
    const { color = defaultShenzhenSkyshuttleAttributes.color } = styleAttrs ?? defaultShenzhenSkyshuttleAttributes;

    const onPointerDown = React.useCallback(
        (e: React.PointerEvent<SVGElement>) => handlePointerDown(id, e),
        [id, handlePointerDown]
    );

    return (
        <path
            d={path.d}
            fill="none"
            stroke={color[2]}
            strokeWidth={SHENZHEN_SKYSHUTTLE_LINE_WIDTH}
            strokeLinecap="round"
            cursor="pointer"
            onPointerDown={newLine ? undefined : onPointerDown}
            pointerEvents={newLine ? 'none' : undefined}
        />
    );
};

/**
 * ShenzhenSkyshuttle specific props.
 */
export interface ShenzhenSkyshuttleAttributes extends LinePathAttributes, ColorAttribute {}

const defaultShenzhenSkyshuttleAttributes: ShenzhenSkyshuttleAttributes = {
    color: [CityCode.Other, 'other', '#B4B4B5', MonoColour.white],
};

const shenzhenSkyshuttleAttrsComponent = (_props: AttrsProps<ShenzhenSkyshuttleAttributes>) => {
    const { t } = useTranslation();

    const fields: RmgFieldsField[] = [
        {
            type: 'custom',
            label: t('color'),
            component: (
                <ColorField
                    type={LineStyleType.ShenzhenSkyshuttle}
                    defaultTheme={defaultShenzhenSkyshuttleAttributes.color}
                />
            ),
        },
    ];

    return <RmgFields fields={fields} />;
};

const shenzhenSkyshuttle: LineStyle<ShenzhenSkyshuttleAttributes> = {
    component: ShenzhenSkyshuttle,
    defaultAttrs: defaultShenzhenSkyshuttleAttributes,
    attrsComponent: shenzhenSkyshuttleAttrsComponent,
    metadata: {
        displayName: 'panel.details.lines.shenzhenSkyshuttle.displayName',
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

export default shenzhenSkyshuttle;

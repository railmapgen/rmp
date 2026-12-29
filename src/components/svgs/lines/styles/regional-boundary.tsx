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

export const REGIONAL_BOUNDARY_STROKE_WIDTH = 1.9;
export const REGIONAL_BOUNDARY_DASHARRAY = '10.15 4.55 10.15 4.55 2.75 4.55';

const RegionalBoundary = (props: LineStyleComponentProps<RegionalBoundaryAttributes>) => {
    const { id, path, styleAttrs, newLine, handlePointerDown } = props;
    const { color = defaultRegionalBoundaryAttributes.color } = styleAttrs ?? defaultRegionalBoundaryAttributes;

    const onPointerDown = React.useCallback(
        (e: React.PointerEvent<SVGElement>) => handlePointerDown(id, e),
        [id, handlePointerDown]
    );

    return (
        <path
            d={path.d}
            fill="none"
            stroke={color[2]}
            strokeWidth={REGIONAL_BOUNDARY_STROKE_WIDTH}
            strokeDasharray={REGIONAL_BOUNDARY_DASHARRAY}
            strokeLinecap="butt"
            cursor="pointer"
            onPointerDown={newLine ? undefined : onPointerDown}
            pointerEvents={newLine ? 'none' : undefined}
        />
    );
};

/**
 * RegionalBoundary specific props.
 */
export interface RegionalBoundaryAttributes extends LinePathAttributes, ColorAttribute {}

const defaultRegionalBoundaryAttributes: RegionalBoundaryAttributes = {
    color: [CityCode.Other, 'other', '#C8C8C8', MonoColour.black],
};

const regionalBoundaryAttrsComponent = (_props: AttrsProps<RegionalBoundaryAttributes>) => {
    const { t } = useTranslation();

    const fields: RmgFieldsField[] = [
        {
            type: 'custom',
            label: t('color'),
            component: (
                <ColorField
                    type={LineStyleType.RegionalBoundary}
                    defaultTheme={defaultRegionalBoundaryAttributes.color}
                />
            ),
        },
    ];

    return <RmgFields fields={fields} />;
};

const regionalBoundary: LineStyle<RegionalBoundaryAttributes> = {
    component: RegionalBoundary,
    defaultAttrs: defaultRegionalBoundaryAttributes,
    attrsComponent: regionalBoundaryAttrsComponent,
    metadata: {
        displayName: 'panel.details.lines.regionalBoundary.displayName',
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

export default regionalBoundary;

import React from 'react';
import { LinePathAttributes, LinePathType, LineStyle, LineStyleComponentProps } from '../../../../constants/lines';

export const SHENZHEN_REGIONAL_BOUNDARY_STROKE = '#C8C8C8';
export const SHENZHEN_REGIONAL_BOUNDARY_STROKE_WIDTH = 1.9;
export const SHENZHEN_REGIONAL_BOUNDARY_DASHARRAY = '10.15 4.55 10.15 4.55 2.75 4.55';

const ShenzhenRegionalBoundary = (props: LineStyleComponentProps<ShenzhenRegionalBoundaryAttributes>) => {
    const { id, path, newLine, handlePointerDown } = props;

    const onPointerDown = React.useCallback(
        (e: React.PointerEvent<SVGElement>) => handlePointerDown(id, e),
        [id, handlePointerDown]
    );

    return (
        <path
            d={path.d}
            fill="none"
            stroke={SHENZHEN_REGIONAL_BOUNDARY_STROKE}
            strokeWidth={SHENZHEN_REGIONAL_BOUNDARY_STROKE_WIDTH}
            strokeDasharray={SHENZHEN_REGIONAL_BOUNDARY_DASHARRAY}
            strokeLinecap="butt"
            cursor="pointer"
            onPointerDown={newLine ? undefined : onPointerDown}
            pointerEvents={newLine ? 'none' : undefined}
        />
    );
};

/**
 * ShenzhenRegionalBoundary specific props.
 */
export interface ShenzhenRegionalBoundaryAttributes extends LinePathAttributes {}

const defaultShenzhenRegionalBoundaryAttributes: ShenzhenRegionalBoundaryAttributes = {};

const shenzhenRegionalBoundaryAttrsComponent = () => <></>;

const shenzhenRegionalBoundary: LineStyle<ShenzhenRegionalBoundaryAttributes> = {
    component: ShenzhenRegionalBoundary,
    defaultAttrs: defaultShenzhenRegionalBoundaryAttributes,
    attrsComponent: shenzhenRegionalBoundaryAttrsComponent,
    metadata: {
        displayName: 'panel.details.lines.shenzhenRegionalBoundary.displayName',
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

export default shenzhenRegionalBoundary;

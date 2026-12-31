import React from 'react';
import { LinePathAttributes, LinePathType, LineStyle, LineStyleComponentProps } from '../../../../constants/lines';

export const SHENZHEN_TRAM_STROKE = '#B4B4B5';
export const SHENZHEN_TRAM_LINE_WIDTH = 3.5;

const ShenzhenTram = (props: LineStyleComponentProps<ShenzhenTramAttributes>) => {
    const { id, path, newLine, handlePointerDown } = props;

    const onPointerDown = React.useCallback(
        (e: React.PointerEvent<SVGElement>) => handlePointerDown(id, e),
        [id, handlePointerDown]
    );

    return (
        <path
            d={path.d}
            fill="none"
            stroke={SHENZHEN_TRAM_STROKE}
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
export interface ShenzhenTramAttributes extends LinePathAttributes {}

const defaultShenzhenTramAttributes: ShenzhenTramAttributes = {};

const shenzhenTramAttrsComponent = () => <></>;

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

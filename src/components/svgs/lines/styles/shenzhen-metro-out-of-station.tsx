import React from 'react';
import { LinePathAttributes, LinePathType, LineStyle, LineStyleComponentProps } from '../../../../constants/lines';

export const SHENZHEN_OUT_OF_STATION_STROKE = '#898989';
export const SHENZHEN_OUT_OF_STATION_STROKE_WIDTH = 3;
export const SHENZHEN_OUT_OF_STATION_DASHARRAY = '3.4 2.2';

const ShenzhenMetroOutOfStation = (props: LineStyleComponentProps<ShenzhenMetroOutOfStationAttributes>) => {
    const { id, path, newLine, handlePointerDown } = props;

    const onPointerDown = React.useCallback(
        (e: React.PointerEvent<SVGElement>) => handlePointerDown(id, e),
        [id, handlePointerDown]
    );

    return (
        <path
            d={path.d}
            fill="none"
            stroke={SHENZHEN_OUT_OF_STATION_STROKE}
            strokeWidth={SHENZHEN_OUT_OF_STATION_STROKE_WIDTH}
            strokeDasharray={SHENZHEN_OUT_OF_STATION_DASHARRAY}
            strokeLinecap="butt"
            cursor="pointer"
            onPointerDown={newLine ? undefined : onPointerDown}
            pointerEvents={newLine ? 'none' : undefined}
        />
    );
};

/**
 * ShenzhenMetroOutOfStation has no specific props.
 */
export interface ShenzhenMetroOutOfStationAttributes extends LinePathAttributes {}

const defaultShenzhenMetroOutOfStationAttributes: ShenzhenMetroOutOfStationAttributes = {};

const attrsComponent = () => undefined;

const shenzhenMetroOutOfStation: LineStyle<ShenzhenMetroOutOfStationAttributes> = {
    component: ShenzhenMetroOutOfStation,
    defaultAttrs: defaultShenzhenMetroOutOfStationAttributes,
    attrsComponent,
    metadata: {
        displayName: 'panel.details.lines.shenzhenMetroOutOfStation.displayName',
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

export default shenzhenMetroOutOfStation;

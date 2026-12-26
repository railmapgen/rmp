import { RmgFields } from '@railmapgen/rmg-components';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { AttrsProps } from '../../../../constants/constants';
import { LinePathType, LineStyle, LineStyleAttributes, LineStyleComponentProps } from '../../../../constants/lines';
import { PathPoint } from '../../../../constants/path';
import { getPrimitiveListLength } from '../../../../util/open-path-length';
import { getOpenPathPrimitives, OpenPathPrimitive, primitiveLength } from '../../../../util/open-path-primitives';
import { slicePrimitivesByArcLength } from '../../../../util/open-path-slice';
import { isOpenPath } from '../../../../util/path';

const STROKE_COLOR = '#767475';
const STROKE_WIDTH = 1.5;
const DASH_ARRAY = '1.35 0.6';
const ARROW_LENGTH = 3.7;
const ARROW_HALF_WIDTH = 2.85;
const EPSILON = 1e-6;

const normalizeVector = (dx: number, dy: number): PathPoint | undefined => {
    const length = Math.hypot(dx, dy);
    if (length <= EPSILON) return undefined;
    return { x: dx / length, y: dy / length };
};

const getStartOutwardDirection = (primitive: OpenPathPrimitive): PathPoint | undefined => {
    if (primitive.kind === 'line') {
        return normalizeVector(primitive.start.x - primitive.end.x, primitive.start.y - primitive.end.y);
    }
    return (
        normalizeVector(primitive.start.x - primitive.c1.x, primitive.start.y - primitive.c1.y) ??
        normalizeVector(primitive.start.x - primitive.c2.x, primitive.start.y - primitive.c2.y) ??
        normalizeVector(primitive.start.x - primitive.end.x, primitive.start.y - primitive.end.y)
    );
};

const getEndOutwardDirection = (primitive: OpenPathPrimitive): PathPoint | undefined => {
    if (primitive.kind === 'line') {
        return normalizeVector(primitive.end.x - primitive.start.x, primitive.end.y - primitive.start.y);
    }
    return (
        normalizeVector(primitive.end.x - primitive.c2.x, primitive.end.y - primitive.c2.y) ??
        normalizeVector(primitive.end.x - primitive.c1.x, primitive.end.y - primitive.c1.y) ??
        normalizeVector(primitive.end.x - primitive.start.x, primitive.end.y - primitive.start.y)
    );
};

const buildArrowPathD = (tip: PathPoint, outDir: PathPoint, scale = 1): string => {
    const arrowLength = ARROW_LENGTH * scale;
    const arrowHalfWidth = ARROW_HALF_WIDTH * scale;
    const baseX = tip.x - outDir.x * arrowLength;
    const baseY = tip.y - outDir.y * arrowLength;
    const perpX = -outDir.y * arrowHalfWidth;
    const perpY = outDir.x * arrowHalfWidth;
    return `M ${tip.x} ${tip.y} L ${baseX + perpX} ${baseY + perpY} L ${baseX - perpX} ${baseY - perpY} Z`;
};

const primitivesToPathD = (primitives: readonly OpenPathPrimitive[]): string => {
    if (!primitives.length) return '';
    const segments = [`M ${primitives[0].start.x} ${primitives[0].start.y}`];
    for (const primitive of primitives) {
        if (primitive.kind === 'line') {
            segments.push(`L ${primitive.end.x} ${primitive.end.y}`);
        } else {
            segments.push(
                `C ${primitive.c1.x} ${primitive.c1.y} ${primitive.c2.x} ${primitive.c2.y} ${primitive.end.x} ${primitive.end.y}`
            );
        }
    }
    return segments.join(' ');
};

const TaipeiMaokongGondolaTransfer = (props: LineStyleComponentProps<TaipeiMaokongGondolaTransferAttributes>) => {
    const { id, path, styleAttrs, newLine, handlePointerDown } = props;
    const showArrows = styleAttrs?.showArrows ?? defaultAttrs.showArrows ?? true;

    const geometry = React.useMemo(() => {
        if (!isOpenPath(path)) return { shaftD: '', startArrowD: '', endArrowD: '' };
        const primitives = getOpenPathPrimitives(path);
        const totalLength = getPrimitiveListLength(primitives);
        if (totalLength <= EPSILON) return { shaftD: '', startArrowD: '', endArrowD: '' };

        if (!showArrows) {
            return { shaftD: path.d, startArrowD: '', endArrowD: '' };
        }

        const nonEmptyPrimitives = primitives.filter(primitive => primitiveLength(primitive) > EPSILON);
        if (!nonEmptyPrimitives.length) return { shaftD: '', startArrowD: '', endArrowD: '' };

        const first = nonEmptyPrimitives[0];
        const last = nonEmptyPrimitives[nonEmptyPrimitives.length - 1];
        const startDir = getStartOutwardDirection(first);
        const endDir = getEndOutwardDirection(last);
        const arrowScale = Math.min(1, totalLength / (2 * ARROW_LENGTH));
        const startArrowD = startDir ? buildArrowPathD(first.start, startDir, arrowScale) : '';
        const endArrowD = endDir ? buildArrowPathD(last.end, endDir, arrowScale) : '';

        const shaftPrimitives =
            totalLength > 2 * ARROW_LENGTH + EPSILON
                ? slicePrimitivesByArcLength(primitives, ARROW_LENGTH, totalLength - ARROW_LENGTH)
                : [];

        return {
            shaftD: primitivesToPathD(shaftPrimitives),
            startArrowD,
            endArrowD,
        };
    }, [path.kind, path.d, showArrows]);

    const onPointerDown = React.useCallback(
        (event: React.PointerEvent<SVGElement>) => handlePointerDown(id, event),
        [id, handlePointerDown]
    );

    return (
        <g
            onPointerDown={newLine ? undefined : onPointerDown}
            cursor="pointer"
            pointerEvents={newLine ? 'none' : undefined}
        >
            <path
                data-taipei-walking-shaft=""
                d={geometry.shaftD}
                stroke={STROKE_COLOR}
                strokeWidth={STROKE_WIDTH}
                strokeDasharray={DASH_ARRAY}
                fill="none"
            />
            {geometry.startArrowD && (
                <path data-taipei-walking-arrow="start" d={geometry.startArrowD} fill={STROKE_COLOR} />
            )}
            {geometry.endArrowD && <path data-taipei-walking-arrow="end" d={geometry.endArrowD} fill={STROKE_COLOR} />}
        </g>
    );
};

export interface TaipeiMaokongGondolaTransferAttributes extends LineStyleAttributes {
    showArrows?: boolean;
}

const defaultAttrs: TaipeiMaokongGondolaTransferAttributes = {
    showArrows: true,
};

const AttrsComponent = ({ id, attrs, handleAttrsUpdate }: AttrsProps<TaipeiMaokongGondolaTransferAttributes>) => {
    const { t } = useTranslation();
    return (
        <RmgFields
            fields={[
                {
                    type: 'switch',
                    label: t('panel.details.lines.taipeiMaokongGondolaTransfer.showArrows'),
                    isChecked: attrs.showArrows ?? true,
                    onChange: value => handleAttrsUpdate(id, { ...attrs, showArrows: value }),
                    oneLine: true,
                    minW: 'full',
                },
            ]}
        />
    );
};

const taipeiMaokongGondolaTransfer: LineStyle<TaipeiMaokongGondolaTransferAttributes> = {
    component: TaipeiMaokongGondolaTransfer,
    defaultAttrs,
    attrsComponent: AttrsComponent,
    metadata: {
        displayName: 'panel.details.lines.taipeiMaokongGondolaTransfer.displayName',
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

export default taipeiMaokongGondolaTransfer;

import {
    Alert,
    AlertDescription,
    AlertIcon,
    Box,
    Button,
    HStack,
    Input,
    InputGroup,
    InputRightAddon,
    Text,
    VStack,
    useColorModeValue,
} from '@chakra-ui/react';
import { useEffect, useState } from 'react';
import { RmgCircularSlider, RmgFields, RmgFieldsField } from '@railmapgen/rmg-components';
import { useTranslation } from 'react-i18next';
import { MdSwapVert } from 'react-icons/md';
import { LineId } from '../../../../constants/constants';
import { LinePath, LinePathAttributes, LinePathAttrsProps, PathGenerator } from '../../../../constants/lines';
import { degToRad, getRayIntersection, sanitizeCoordinate } from '../../../../util/geometry';
import { PathPoint, makeLinearPath, makePoint, makeSharpTurnPath } from '../../../../constants/path';
import { parseRoundedTurnPath } from '../../../../util/path';
import { roundPathCorners } from '../../../../util/pathRounding';
import { isInReconcileChain } from '../../../../util/reconcile';

const EPSILON = 1e-6;
const ANGLE_PRECISION_SCALE = 100;
const DEFAULT_START_ANGLE = 0;
const DEFAULT_END_ANGLE = 90;
const MIN_RAY_GUIDED_ANGLE_GAP = 5;

const roundRayGuidedAngle = (angle: number): number => {
    const rounded = Math.round(angle * ANGLE_PRECISION_SCALE) / ANGLE_PRECISION_SCALE;
    return Object.is(rounded, -0) ? 0 : rounded;
};

/**
 * Normalize an angle into the persisted [0, 360) range rounded to 2 decimal places.
 */
export const normalizeRayGuidedAngle = (angle: number, fallback = DEFAULT_START_ANGLE): number => {
    if (!Number.isFinite(angle)) return fallback;

    const wrapped = ((angle % 360) + 360) % 360;
    const rounded = roundRayGuidedAngle(wrapped);
    return rounded >= 360 ? 0 : rounded;
};

/**
 * Fold a stored angle into its undirected [0, 180) equivalent used by geometry and conflict checks.
 */
export const toUndirectedRayGuidedAngle = (angle: number, fallback = DEFAULT_START_ANGLE): number => {
    const stored = normalizeRayGuidedAngle(angle, fallback);
    const folded = stored >= 180 ? stored - 180 : stored;
    const rounded = roundRayGuidedAngle(folded);
    return rounded >= 180 ? 0 : rounded;
};

const getRayGuidedAngleDistance = (angleA: number, angleB: number): number => {
    const diff = Math.abs(toUndirectedRayGuidedAngle(angleA) - toUndirectedRayGuidedAngle(angleB));
    return roundRayGuidedAngle(Math.min(diff, 180 - diff));
};

/**
 * Guard the minimum angle gap with EPSILON so floating-point remainder noise cannot bypass it.
 */
export const isRayGuidedAngleConflict = (angleA: number, angleB: number, gap = MIN_RAY_GUIDED_ANGLE_GAP): boolean =>
    getRayGuidedAngleDistance(angleA, angleB) <= gap + EPSILON;

export const makeDisabledRayGuidedSliderValues = (blockedAngle: number, gap = MIN_RAY_GUIDED_ANGLE_GAP) =>
    Array.from({ length: 360 }, (_, value) => value).filter(value =>
        isRayGuidedAngleConflict(value, blockedAngle, gap)
    );

export type RayGuidedAngleParseResult = { ok: true; value: number } | { ok: false; reason: 'invalid' | 'conflict' };

export const parseRayGuidedAngleInput = (raw: string, otherAngle: number): RayGuidedAngleParseResult => {
    const trimmed = raw.trim().replace(/°$/, '').trim();
    if (trimmed === '') {
        return { ok: false, reason: 'invalid' };
    }

    const numeric = Number(trimmed);
    if (!Number.isFinite(numeric)) {
        return { ok: false, reason: 'invalid' };
    }

    const normalized = normalizeRayGuidedAngle(numeric);
    if (isRayGuidedAngleConflict(normalized, otherAngle)) {
        return { ok: false, reason: 'conflict' };
    }

    return { ok: true, value: normalized };
};

export const stepRayGuidedAngle = (current: number, delta: number, otherAngle: number): number => {
    if (delta === 0) return normalizeRayGuidedAngle(current);

    const maxSteps = Math.ceil(360 / Math.abs(delta));
    let candidate = normalizeRayGuidedAngle(current);
    for (let step = 0; step < maxSteps; step++) {
        candidate = normalizeRayGuidedAngle(candidate + delta);
        if (!isRayGuidedAngleConflict(candidate, otherAngle)) {
            return candidate;
        }
    }

    return normalizeRayGuidedAngle(current);
};

const makeDirectionVector = (angle: number): PathPoint => {
    const rad = degToRad(toUndirectedRayGuidedAngle(angle));
    return { x: Math.sin(rad), y: -Math.cos(rad) };
};

const makeClockwiseNormalVector = (angle: number): PathPoint => {
    const direction = makeDirectionVector(angle);
    return { x: -direction.y, y: direction.x };
};

const makeNormalOffsetPoint = (x: number, y: number, angle: number, offset: number): PathPoint => {
    // Positive offsets follow the guide ray's clockwise normal in SVG coordinates.
    const normal = makeClockwiseNormalVector(angle);
    return {
        x: sanitizeCoordinate(x + normal.x * offset),
        y: sanitizeCoordinate(y + normal.y * offset),
    };
};

export const generateRayGuidedPath: PathGenerator<RayGuidedPathAttributes> = (
    x1: number,
    x2: number,
    y1: number,
    y2: number,
    attrs: RayGuidedPathAttributes = defaultRayGuidedPathAttributes
) => {
    const startAngle = toUndirectedRayGuidedAngle(attrs.startAngle, DEFAULT_START_ANGLE);
    const endAngle = toUndirectedRayGuidedAngle(attrs.endAngle, DEFAULT_END_ANGLE);
    const offsetFrom = attrs.offsetFrom ?? defaultRayGuidedPathAttributes.offsetFrom;
    const offsetTo = attrs.offsetTo ?? defaultRayGuidedPathAttributes.offsetTo;
    const roundCornerFactor = attrs.roundCornerFactor ?? defaultRayGuidedPathAttributes.roundCornerFactor;

    const start = makeNormalOffsetPoint(x1, y1, startAngle, offsetFrom);
    const end = makeNormalOffsetPoint(x2, y2, endAngle, offsetTo);
    const middle = getRayIntersection(start, makeDirectionVector(startAngle), end, makeDirectionVector(endAngle));

    if (!middle) {
        return makeLinearPath(makePoint(start.x, start.y), makePoint(end.x, end.y));
    }

    const isDegenerateCorner =
        Math.hypot(start.x - middle.x, start.y - middle.y) < EPSILON ||
        Math.hypot(end.x - middle.x, end.y - middle.y) < EPSILON;
    if (isDegenerateCorner) {
        return makeLinearPath(makePoint(start.x, start.y), makePoint(end.x, end.y));
    }

    const path = makeSharpTurnPath(makePoint(start.x, start.y), makePoint(middle.x, middle.y), makePoint(end.x, end.y));

    return roundCornerFactor === 0 ? path : parseRoundedTurnPath(roundPathCorners(path.d, roundCornerFactor, false));
};

export interface RayGuidedPathAttributes extends LinePathAttributes {
    startAngle: number;
    endAngle: number;
    offsetFrom: number;
    offsetTo: number;
    roundCornerFactor: number;
}

export const defaultRayGuidedPathAttributes: RayGuidedPathAttributes = {
    startAngle: DEFAULT_START_ANGLE,
    endAngle: DEFAULT_END_ANGLE,
    offsetFrom: 0,
    offsetTo: 0,
    roundCornerFactor: 10,
};

export const makeRayGuidedPathAttributes = (): RayGuidedPathAttributes => ({ ...defaultRayGuidedPathAttributes });

interface RayGuidedAngleFieldProps {
    edgeId: string;
    value: number;
    otherAngle: number;
    inputAriaLabel: string;
    onCommit: (nextAngle: number) => void;
}

const RayGuidedAngleField = ({ edgeId, value, otherAngle, inputAriaLabel, onCommit }: RayGuidedAngleFieldProps) => {
    const { t } = useTranslation();
    const [draft, setDraft] = useState(value.toString());
    const [errorReason, setErrorReason] = useState<'invalid' | 'conflict' | null>(null);
    const hintColor = useColorModeValue('gray.600', 'gray.400');
    const errorColor = useColorModeValue('red.500', 'red.300');

    useEffect(() => {
        setDraft(value.toString());
        setErrorReason(null);
    }, [edgeId, value]);

    const commitDraft = (revertOnError: boolean) => {
        const result = parseRayGuidedAngleInput(draft, otherAngle);
        if (result.ok) {
            setErrorReason(null);
            setDraft(result.value.toString());
            if (result.value !== value) {
                onCommit(result.value);
            }
            return;
        }

        if (revertOnError) {
            setDraft(value.toString());
            setErrorReason(result.reason === 'conflict' ? 'conflict' : null);
        } else {
            setErrorReason(result.reason);
        }
    };

    const helperText =
        errorReason === 'conflict'
            ? t('panel.details.lines.rayGuided.angleGapError')
            : errorReason === 'invalid'
              ? t('panel.details.lines.rayGuided.invalidAngleError')
              : t('panel.details.lines.rayGuided.angleRangeHint');

    return (
        <HStack width="100%" spacing={3} align="center">
            <Box flexShrink={0}>
                <RmgCircularSlider
                    defaultValue={value}
                    min={0}
                    max={359}
                    step={1}
                    snapStep={45}
                    disabledValues={makeDisabledRayGuidedSliderValues(otherAngle)}
                    onChange={nextValue => {
                        const normalized = normalizeRayGuidedAngle(nextValue);
                        setDraft(normalized.toString());
                        setErrorReason(null);
                        if (normalized !== value) {
                            onCommit(normalized);
                        }
                    }}
                    size={120}
                />
            </Box>
            <VStack flex={1} minW={0} spacing={1} align="stretch">
                <InputGroup size="sm">
                    <Input
                        aria-label={inputAriaLabel}
                        type="text"
                        inputMode="decimal"
                        value={draft}
                        isInvalid={errorReason !== null && draft !== value.toString()}
                        onChange={e => {
                            setDraft(e.target.value);
                            if (errorReason !== null) {
                                setErrorReason(null);
                            }
                        }}
                        onBlur={() => commitDraft(true)}
                        onKeyDown={e => {
                            if (e.key === 'Enter') {
                                e.preventDefault();
                                commitDraft(false);
                                return;
                            }
                            if (e.key === 'Escape') {
                                e.preventDefault();
                                setDraft(value.toString());
                                setErrorReason(null);
                                return;
                            }
                            if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                                e.preventDefault();
                                const trimmedDraft = draft.trim().replace(/°$/, '').trim();
                                const parsedDraft = trimmedDraft !== '' ? Number(trimmedDraft) : Number.NaN;
                                const base = Number.isFinite(parsedDraft) ? parsedDraft : value;
                                const delta = (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 15 : 1);
                                const next = stepRayGuidedAngle(base, delta, otherAngle);
                                setDraft(next.toString());
                                setErrorReason(null);
                                if (next !== value) {
                                    onCommit(next);
                                }
                            }
                        }}
                    />
                    <InputRightAddon px={2}>°</InputRightAddon>
                </InputGroup>
                <Text fontSize="xs" lineHeight="short" whiteSpace="normal" color={errorReason ? errorColor : hintColor}>
                    {helperText}
                </Text>
            </VStack>
        </HStack>
    );
};

const attrsComponent = (props: LinePathAttrsProps<RayGuidedPathAttributes>) => {
    const { id, attrs, handleAttrsUpdate } = props;
    const { t } = useTranslation();
    const startAngle = normalizeRayGuidedAngle(attrs.startAngle, DEFAULT_START_ANGLE);
    const endAngle = normalizeRayGuidedAngle(attrs.endAngle, DEFAULT_END_ANGLE);

    const inReconcileChain = isInReconcileChain(window.graph, id as LineId);
    const isOffsetFromDisabled = inReconcileChain;
    const isOffsetToDisabled = inReconcileChain;

    const handleSwapAngles = () => {
        if (startAngle === endAngle) return;
        handleAttrsUpdate(id, { ...attrs, startAngle: endAngle, endAngle: startAngle });
    };

    const fields: RmgFieldsField[] = [
        {
            type: 'custom',
            label: t('panel.details.lines.common.startAngle'),
            component: (
                <RayGuidedAngleField
                    edgeId={id}
                    value={startAngle}
                    otherAngle={endAngle}
                    inputAriaLabel={t('panel.details.lines.common.startAngle')}
                    onCommit={nextAngle => handleAttrsUpdate(id, { ...attrs, startAngle: nextAngle })}
                />
            ),
            minW: 'full',
        },
        {
            type: 'custom',
            label: '',
            component: (
                <Button size="xs" variant="outline" leftIcon={<MdSwapVert />} width="100%" onClick={handleSwapAngles}>
                    {t('panel.details.lines.rayGuided.swapAngles')}
                </Button>
            ),
            minW: 'full',
        },
        {
            type: 'custom',
            label: t('panel.details.lines.common.endAngle'),
            component: (
                <RayGuidedAngleField
                    edgeId={id}
                    value={endAngle}
                    otherAngle={startAngle}
                    inputAriaLabel={t('panel.details.lines.common.endAngle')}
                    onCommit={nextAngle => handleAttrsUpdate(id, { ...attrs, endAngle: nextAngle })}
                />
            ),
            minW: 'full',
        },
        {
            type: 'input',
            label: t('panel.details.lines.common.offsetFrom'),
            value: (attrs.offsetFrom ?? defaultRayGuidedPathAttributes.offsetFrom).toString(),
            variant: 'number',
            onChange: val => {
                if (Number.isNaN(val)) val = '0';
                handleAttrsUpdate(id, { ...attrs, offsetFrom: Number(val) });
            },
            isDisabled: isOffsetFromDisabled,
            minW: 'full',
        },
        {
            type: 'input',
            label: t('panel.details.lines.common.offsetTo'),
            value: (attrs.offsetTo ?? defaultRayGuidedPathAttributes.offsetTo).toString(),
            variant: 'number',
            onChange: val => {
                if (Number.isNaN(val)) val = '0';
                handleAttrsUpdate(id, { ...attrs, offsetTo: Number(val) });
            },
            isDisabled: isOffsetToDisabled,
            minW: 'full',
        },
        {
            type: 'input',
            label: t('panel.details.lines.common.roundCornerFactor'),
            value: (attrs.roundCornerFactor ?? defaultRayGuidedPathAttributes.roundCornerFactor).toString(),
            variant: 'number',
            onChange: val => {
                if (Number.isNaN(val) || Number(val) < 0) val = '0';
                handleAttrsUpdate(id, { ...attrs, roundCornerFactor: Number(val) });
            },
            minW: 'full',
        },
    ];

    if (inReconcileChain) {
        fields.unshift({
            type: 'custom',
            label: '',
            component: (
                <Alert status="info" fontSize="xs" borderRadius="md" py={1.5} px={2}>
                    <AlertIcon boxSize={4} />
                    <AlertDescription whiteSpace="normal" lineHeight="short">
                        {t('panel.details.lines.common.reconcileDisabled')}
                    </AlertDescription>
                </Alert>
            ),
            minW: 'full',
        });
    }

    return <RmgFields fields={fields} />;
};

const rayGuidedIcon = (
    <svg viewBox="0 0 24 24" height={40} width={40} focusable={false}>
        <path d="M6,18L12,6L18,18" stroke="currentColor" fill="none" />
    </svg>
);

const rayGuidedPath: LinePath<RayGuidedPathAttributes> = {
    generatePath: generateRayGuidedPath,
    icon: rayGuidedIcon,
    defaultAttrs: defaultRayGuidedPathAttributes,
    attrsComponent,
    metadata: {
        displayName: 'panel.details.lines.rayGuided.displayName',
        supportsReconcile: true,
    },
    isPro: true,
};

export default rayGuidedPath;

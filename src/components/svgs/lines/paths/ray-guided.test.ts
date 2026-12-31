import { describe, expect, it } from 'vitest';
import {
    generateRayGuidedPath,
    isRayGuidedAngleConflict,
    makeDisabledRayGuidedSliderValues,
    makeRayGuidedPathAttributes,
    normalizeRayGuidedAngle,
    parseRayGuidedAngleInput,
    stepRayGuidedAngle,
    toUndirectedRayGuidedAngle,
} from './ray-guided';

describe('ray-guided path', () => {
    it('should generate a corner from the two guide lines', () => {
        const path = generateRayGuidedPath(0, 100, 0, 100, {
            startAngle: 90,
            endAngle: 0,
            offsetFrom: 0,
            offsetTo: 0,
            roundCornerFactor: 0,
        });

        expect(path.kind).toBe('mll');
        expect(path.d).toBe('M 0 0 L 100 0 L 100 100');
    });

    it('should fall back to a direct line when the guide lines are parallel', () => {
        const path = generateRayGuidedPath(0, 100, 0, 100, {
            startAngle: 0,
            endAngle: 0,
            offsetFrom: 0,
            offsetTo: 0,
            roundCornerFactor: 10,
        });

        expect(path.kind).toBe('ml');
        expect(path.d).toBe('M 0 0 L 100 100');
    });

    it('should apply offsets along each guide ray clockwise normal', () => {
        const path = generateRayGuidedPath(0, 100, 0, 100, {
            startAngle: 0,
            endAngle: 90,
            offsetFrom: 10,
            offsetTo: 20,
            roundCornerFactor: 0,
        });

        expect(path.kind).toBe('mll');
        expect(path.d).toBe('M 10 0 L 10 120 L 100 120');
    });

    it('should produce identical paths and normal offsets for θ and θ + 180°', () => {
        const basePath = generateRayGuidedPath(0, 100, 20, 80, {
            startAngle: 45,
            endAngle: 135,
            offsetFrom: 12,
            offsetTo: -8,
            roundCornerFactor: 0,
        });
        const oppositePath = generateRayGuidedPath(0, 100, 20, 80, {
            startAngle: 225,
            endAngle: 315,
            offsetFrom: 12,
            offsetTo: -8,
            roundCornerFactor: 0,
        });

        expect(oppositePath).toEqual(basePath);
    });

    it('should generate accurate geometry with decimal angles', () => {
        const path = generateRayGuidedPath(0, 100, 0, 100, {
            startAngle: 22.5,
            endAngle: 112.5,
            offsetFrom: 0,
            offsetTo: 0,
            roundCornerFactor: 0,
        });

        expect(path.kind).toBe('mll');
        if (path.kind !== 'mll') return;
        const middle = path.commands[1].to;
        const dx1 = middle.x - 0;
        const dy1 = middle.y - 0;
        const dx2 = 100 - middle.x;
        const dy2 = 100 - middle.y;
        // Start and end directions are orthogonal (112.5 - 22.5 = 90°).
        expect(dx1 * dx2 + dy1 * dy2).toBeCloseTo(0, 6);
        const rawAngle = (Math.atan2(dx1, -dy1) * 180) / Math.PI;
        const startLineAngle = ((rawAngle % 180) + 180) % 180;
        expect(startLineAngle).toBeCloseTo(22.5, 6);
    });

    it('should use fixed orthogonal default attributes', () => {
        const attrs = makeRayGuidedPathAttributes();

        expect(attrs).toMatchObject({
            startAngle: 0,
            endAngle: 90,
            offsetFrom: 0,
            offsetTo: 0,
            roundCornerFactor: 10,
        });
    });

    it('should normalize stored angles into [0, 360) with up to 2 decimal places', () => {
        expect(normalizeRayGuidedAngle(180)).toBe(180);
        expect(normalizeRayGuidedAngle(-90)).toBe(270);
        expect(normalizeRayGuidedAngle(360)).toBe(0);
        expect(normalizeRayGuidedAngle(359.995)).toBe(0);
        expect(normalizeRayGuidedAngle(22.567)).toBe(22.57);
        expect(Object.is(normalizeRayGuidedAngle(-0), 0)).toBe(true);
    });

    it('should fold stored angles into [0, 180) for undirected calculations', () => {
        expect(toUndirectedRayGuidedAngle(225.3)).toBe(45.3);
        expect(toUndirectedRayGuidedAngle(180)).toBe(0);
        expect(toUndirectedRayGuidedAngle(-90)).toBe(90);
        expect(toUndirectedRayGuidedAngle(359.99)).toBe(179.99);
    });

    it('should catch floating-point boundary conflicts in minimum angle gap checks', () => {
        expect(isRayGuidedAngleConflict(40.3, 225.3)).toBe(true);
        expect(isRayGuidedAngleConflict(40.3, 225.31)).toBe(false);
        expect(isRayGuidedAngleConflict(0.01, 175.01)).toBe(true);
    });

    it('should disable +/- 5 degrees on both halves of the undirected angle model', () => {
        const disabledValues = makeDisabledRayGuidedSliderValues(0);

        expect(disabledValues).toEqual(expect.arrayContaining([0, 1, 5, 175, 179, 180, 181, 185, 355, 359]));
        expect(disabledValues).not.toEqual(expect.arrayContaining([6, 174, 186, 354]));
    });

    it('should handle decimal blocked angles when computing disabled slider values', () => {
        const disabledValues = makeDisabledRayGuidedSliderValues(22.5);

        expect(disabledValues).toEqual(expect.arrayContaining([18, 22, 27, 198, 202, 207]));
        expect(disabledValues).not.toEqual(expect.arrayContaining([17, 28, 197, 208]));
    });

    it('should parse manual angle input with decimals, degree symbol, wrapping, and validation', () => {
        expect(parseRayGuidedAngleInput('22.55', 90)).toEqual({ ok: true, value: 22.55 });
        expect(parseRayGuidedAngleInput(' -45° ', 90)).toEqual({ ok: true, value: 315 });
        expect(parseRayGuidedAngleInput('359.995', 90)).toEqual({ ok: true, value: 0 });
        expect(parseRayGuidedAngleInput('   ', 90)).toEqual({ ok: false, reason: 'invalid' });
        expect(parseRayGuidedAngleInput('abc', 90)).toEqual({ ok: false, reason: 'invalid' });
        expect(parseRayGuidedAngleInput('Infinity', 90)).toEqual({ ok: false, reason: 'invalid' });
        expect(parseRayGuidedAngleInput('225.3', 40.3)).toEqual({ ok: false, reason: 'conflict' });
    });

    it('should step angles while wrapping around 360 and skipping forbidden zones', () => {
        expect(stepRayGuidedAngle(84, 1, 90)).toBe(96);
        expect(stepRayGuidedAngle(359, 1, 90)).toBe(0);
        expect(stepRayGuidedAngle(0, -1, 90)).toBe(359);
        expect(stepRayGuidedAngle(80, 15, 90)).toBe(110);
        expect(stepRayGuidedAngle(174, 1, 0)).toBe(186);
    });
});

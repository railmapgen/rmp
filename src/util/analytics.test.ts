import rmgRuntime from '@railmapgen/rmg-runtime';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getSubscriptionTier } from '../redux/account/account-slice';
import { resolveViewportMapRegion, syncRmpAnalyticsUser } from './analytics';

describe('analytics', () => {
    afterEach(() => {
        vi.restoreAllMocks();
        delete (rmgRuntime as unknown as Record<string, unknown>).setUserId;
        delete (rmgRuntime as unknown as Record<string, unknown>).setUserProperties;
    });

    it('derives subscription tier from activeSubscriptions', () => {
        expect(getSubscriptionTier({ RMP_CLOUD: false, RMP_EXPORT: false })).toBe('none');
        expect(getSubscriptionTier({ RMP_CLOUD: true, RMP_EXPORT: false })).toBe('cloud');
        expect(getSubscriptionTier({ RMP_CLOUD: false, RMP_EXPORT: true })).toBe('export');
        expect(getSubscriptionTier({ RMP_CLOUD: true, RMP_EXPORT: true })).toBe('ultimate');
    });

    it('syncs user_id and user_properties when analytics is allowed', () => {
        const setUserId = vi.fn();
        const setUserProperties = vi.fn();
        vi.spyOn(rmgRuntime, 'isAllowAnalytics').mockReturnValue(true);
        (rmgRuntime as unknown as Record<string, unknown>).setUserId = setUserId;
        (rmgRuntime as unknown as Record<string, unknown>).setUserProperties = setUserProperties;

        syncRmpAnalyticsUser({
            state: 'subscriber',
            analyticsId: 'hashed-rmp-user',
            activeSubscriptions: { RMP_CLOUD: true, RMP_EXPORT: true },
        });
        expect(setUserId).toHaveBeenLastCalledWith('hashed-rmp-user');
        expect(setUserProperties).toHaveBeenLastCalledWith({
            account_state: 'subscriber',
            subscription_tier: 'ultimate',
        });

        syncRmpAnalyticsUser({
            state: 'logged-out',
            analyticsId: 'stale-id',
            activeSubscriptions: { RMP_CLOUD: false, RMP_EXPORT: false },
        });
        expect(setUserId).toHaveBeenLastCalledWith(null);
        expect(setUserProperties).toHaveBeenLastCalledWith({
            account_state: 'logged-out',
            subscription_tier: 'none',
        });
    });

    it('does not sync when analytics is disallowed', () => {
        const setUserId = vi.fn();
        const setUserProperties = vi.fn();
        vi.spyOn(rmgRuntime, 'isAllowAnalytics').mockReturnValue(false);
        (rmgRuntime as unknown as Record<string, unknown>).setUserId = setUserId;
        (rmgRuntime as unknown as Record<string, unknown>).setUserProperties = setUserProperties;

        syncRmpAnalyticsUser({
            state: 'free',
            analyticsId: 'hashed-rmp-user',
            activeSubscriptions: { RMP_CLOUD: false, RMP_EXPORT: false },
        });
        expect(setUserId).not.toHaveBeenCalled();
        expect(setUserProperties).not.toHaveBeenCalled();
    });

    it('resolves viewport center to a configured tile region or uncovered without emitting coordinates', () => {
        // Default origin (0, 0) in graph space is near Shanghai/China.
        expect(resolveViewportMapRegion({ x: -500, y: -500 }, 100, 1000, 1000)).toBe('china');
        // Far out-of-range coordinates resolve to uncovered.
        expect(resolveViewportMapRegion({ x: -10_000_000, y: -10_000_000 }, 100, 1000, 1000)).toBe('uncovered');
    });
});

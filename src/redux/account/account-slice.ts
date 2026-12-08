import { createSlice, PayloadAction } from '@reduxjs/toolkit';

export interface ActiveSubscriptions {
    RMP_CLOUD: boolean;
    RMP_EXPORT: boolean;
}

export const defaultActiveSubscriptions: ActiveSubscriptions = {
    RMP_CLOUD: false,
    RMP_EXPORT: false,
};

export type SubscriptionTier = 'none' | 'cloud' | 'export' | 'ultimate';

export const getSubscriptionTier = (activeSubscriptions: ActiveSubscriptions): SubscriptionTier => {
    if (activeSubscriptions.RMP_CLOUD && activeSubscriptions.RMP_EXPORT) return 'ultimate';
    if (activeSubscriptions.RMP_CLOUD) return 'cloud';
    if (activeSubscriptions.RMP_EXPORT) return 'export';
    return 'none';
};

/**
 * AccountState contains information of the current user.
 * Note login and management part should leave to rmg-home and only authenticate here.
 */
export interface AccountState {
    state: 'logged-out' | 'free' | 'subscriber' | 'expired';
    activeSubscriptions: ActiveSubscriptions;
    analyticsId?: string;
    /**
     * Use this token to communicate with server.
     * Must be up to date as it is updated on storage event in onLocalStorageChangeRMT.
     * Undefined means not logged in.
     *
     * (Optional) If the subsequent request returns 401, call requestToken to refresh
     * it on RMT side, and then retry the request.
     */
    token: string | undefined;
}

export const initialState: AccountState = {
    state: 'logged-out',
    activeSubscriptions: defaultActiveSubscriptions,
    analyticsId: undefined,
    token: undefined,
};

const accountSlice = createSlice({
    name: 'account',
    initialState,
    reducers: {
        setState: (state, action: PayloadAction<AccountState['state']>) => {
            state.state = action.payload;
        },
        setActiveSubscriptions: (state, action: PayloadAction<ActiveSubscriptions>) => {
            state.activeSubscriptions = action.payload;
        },
        setToken: (state, action: PayloadAction<string | undefined>) => {
            state.token = action.payload;
        },
        setAnalyticsId: (state, action: PayloadAction<string | undefined>) => {
            state.analyticsId = action.payload;
        },
    },
});

export const { setState, setActiveSubscriptions, setToken, setAnalyticsId } = accountSlice.actions;
export default accountSlice.reducer;

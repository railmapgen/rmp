import rmgRuntime, { logger } from '@railmapgen/rmg-runtime';
import type { Dispatch } from '@reduxjs/toolkit';
import { LocalStorageKey } from '../constants/constants';
import { subscription_endpoint } from '../constants/server';
import { SUBSCRIPTION_REDEEMED } from '../constants/subscription';
import {
    type ActiveSubscriptions,
    defaultActiveSubscriptions,
    setActiveSubscriptions,
    setAnalyticsId,
    setState,
    setToken,
} from '../redux/account/account-slice';
import { syncRmpAnalyticsUser } from './analytics';

export interface APISubscription {
    type: 'RMP' | 'RMP_CLOUD' | 'RMP_EXPORT';
    expires: string;
}

interface AccountSyncOptions {
    onCloudSubscription?: () => void;
    analyticsId?: string;
}

const updateToken = async (store: { dispatch: Dispatch }, token: string) => {
    logger.debug(`Updating token to: ${token}`);
    store.dispatch(setToken(token));
};

export const fetchLoginStateAndSubscriptions = async (
    dispatch: Dispatch,
    token: string,
    { onCloudSubscription, analyticsId }: AccountSyncOptions = {}
) => {
    const rep = await fetch(subscription_endpoint, {
        headers: {
            accept: 'application/json',
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
        },
    });
    if (rep.status !== 200) {
        logger.debug('Token is invalid, expiring the login state');
        dispatch(setState('expired'));
        dispatch(setActiveSubscriptions(defaultActiveSubscriptions));
        syncRmpAnalyticsUser({
            state: 'expired',
            activeSubscriptions: defaultActiveSubscriptions,
            analyticsId,
        });
        return;
    }

    let nextState: 'free' | 'subscriber' = 'free';
    dispatch(setState('free'));
    const subscriptions = (await rep.json()).subscriptions as APISubscription[];

    const activeSubscriptions = structuredClone(defaultActiveSubscriptions);
    for (const subscription of subscriptions) {
        const type = subscription.type;
        if (type in activeSubscriptions) {
            nextState = 'subscriber';
            dispatch(setState('subscriber'));
            activeSubscriptions[type as keyof ActiveSubscriptions] = true;
        }
    }
    dispatch(setActiveSubscriptions(activeSubscriptions));
    syncRmpAnalyticsUser({
        state: nextState,
        activeSubscriptions,
        analyticsId,
    });
    if (activeSubscriptions.RMP_CLOUD) {
        onCloudSubscription?.();
    }
    logger.debug(`Token is valid, setting active subscriptions: ${JSON.stringify(activeSubscriptions)}`);
};

/**
 * Account state managed and persisted to localStorage by RMT.
 * Read Only.
 */
interface AccountState {
    id: number;
    name: string;
    email: string;
    analyticsId?: string;
    token: string;
    expires: string;
    refreshToken: string;
    refreshExpires: string;
}

/**
 * Watch the localStorage change and update the login state and token.
 */
export const onLocalStorageChangeRMT = (store: { dispatch: Dispatch }, options: AccountSyncOptions = {}) => {
    const handleAccountChange = (accountString?: string) => {
        if (!accountString) {
            logger.debug('Account string is empty, logging out');
            store.dispatch(setToken(undefined));
            store.dispatch(setAnalyticsId(undefined));
            store.dispatch(setState('logged-out'));
            store.dispatch(setActiveSubscriptions(defaultActiveSubscriptions));
            syncRmpAnalyticsUser({
                state: 'logged-out',
                activeSubscriptions: defaultActiveSubscriptions,
                analyticsId: undefined,
            });
            return;
        }

        const accountState = JSON.parse(accountString) as AccountState;
        const { token, analyticsId } = accountState;
        store.dispatch(setAnalyticsId(analyticsId));
        updateToken(store, token);
        // Ignore an in-flight response if the account changed while it was being fetched.
        const dispatch: Dispatch = action => {
            if (localStorage.getItem(LocalStorageKey.ACCOUNT) === accountString) store.dispatch(action);
            return action;
        };
        void fetchLoginStateAndSubscriptions(dispatch, token, {
            analyticsId,
            onCloudSubscription: () => {
                if (localStorage.getItem(LocalStorageKey.ACCOUNT) === accountString) options.onCloudSubscription?.();
            },
        }).catch(error => logger.warn('Unable to refresh subscriptions', error));
    };

    // Record the previous account string and only handle the change.
    let previousAccountString = localStorage.getItem(LocalStorageKey.ACCOUNT);
    handleAccountChange(previousAccountString ?? undefined);

    window.onstorage = () => {
        const accountString = localStorage.getItem(LocalStorageKey.ACCOUNT);
        if (previousAccountString === accountString) {
            return;
        }
        previousAccountString = accountString;

        logger.debug(`Account string changed to: ${accountString}`);
        handleAccountChange(accountString ?? undefined);
    };

    rmgRuntime.onMessage(SUBSCRIPTION_REDEEMED, () => {
        // Redemption need not change the stored token, so storage events alone are insufficient.
        const accountString = localStorage.getItem(LocalStorageKey.ACCOUNT);
        if (accountString) handleAccountChange(accountString);
    });
};

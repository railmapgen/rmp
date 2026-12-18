import { combineReducers, configureStore, createListenerMiddleware, TypedStartListening } from '@reduxjs/toolkit';
import { enableMapSet } from 'immer';
import { TypedUseSelectorHook, useDispatch, useSelector, useStore } from 'react-redux';
import accountReducer from './account/account-slice';
import appReducer from './app/app-slice';
import fontsReducer from './fonts/fonts-slice';
import paramReducer from './param/param-slice';
import runtimeReducer from './runtime/runtime-slice';
import viewportReducer from './viewport/viewport-slice';
import { lineDefinitionMiddleware } from './line-definition-middleware';

enableMapSet();

const rootReducer = combineReducers({
    account: accountReducer,
    app: appReducer,
    param: paramReducer,
    runtime: runtimeReducer,
    fonts: fontsReducer,
    viewport: viewportReducer,
});
export type RootState = ReturnType<typeof rootReducer>;

const listenerMiddleware = createListenerMiddleware();

export const createStore = (
    preloadedState: Partial<RootState> = {},
    { withListeners = true }: { withListeners?: boolean } = {}
) =>
    configureStore({
        reducer: rootReducer,
        // Runtime state deliberately contains transient Sets, so it is excluded
        // from persistence and the serializable state check is disabled.
        // https://stackoverflow.com/questions/61704805/getting-an-error-a-non-serializable-value-was-detected-in-the-state-when-using
        // Keep two concrete middleware tuples so the thunk dispatch type is preserved.
        // A conditional spread (`...(cond ? [mw] : [])`) widens the tuple to a plain
        // array and erases the thunk middleware from `RootDispatch`, breaking every
        // `dispatch(thunk())` call site. Branching on the whole tuple avoids that.
        middleware: getDefaultMiddleware => {
            const base = getDefaultMiddleware({ serializableCheck: false });
            return withListeners
                ? base.prepend(listenerMiddleware.middleware, lineDefinitionMiddleware)
                : base.prepend(lineDefinitionMiddleware);
        },
        preloadedState,
    });
export type RootStore = ReturnType<typeof createStore>;

export type RootDispatch = RootStore['dispatch'];
export const useRootDispatch = () => useDispatch<RootDispatch>();
export const useRootSelector: TypedUseSelectorHook<RootState> = useSelector;
export const useRootStore = () => useStore() as RootStore;

type RootStartListening = TypedStartListening<RootState, RootDispatch>;
export const startRootListening = listenerMiddleware.startListening as RootStartListening;

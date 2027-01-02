import rmgRuntime from '@railmapgen/rmg-runtime';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { Provider } from 'react-redux';
import i18n from './i18n/config';
import { isTimelineHash } from './util/routes';
// eslint-disable-next-line import/no-unassigned-import
import './index.css';

const renderTimelineApp = async () => {
    const [{ default: TimelineAppRoot }, { initTimelineStore, timelineStore }] = await Promise.all([
        import('./components/timeline-app-root'),
        import('./timeline/timeline-store'),
    ]);
    await initTimelineStore();
    const root = createRoot(document.getElementById('root') as HTMLDivElement);
    root.render(
        <React.StrictMode>
            <Provider store={timelineStore}>
                <I18nextProvider i18n={i18n}>
                    <TimelineAppRoot />
                </I18nextProvider>
            </Provider>
        </React.StrictMode>
    );
};

const renderRmpApp = async () => {
    const [{ default: AppRoot }, { default: store }, { initStore }] = await Promise.all([
        import('./components/app-root'),
        import('./redux/store'),
        import('./redux/init'),
    ]);
    await initStore(store);
    const root = createRoot(document.getElementById('root') as HTMLDivElement);
    root.render(
        <React.StrictMode>
            <Provider store={store}>
                <I18nextProvider i18n={i18n}>
                    <AppRoot />
                </I18nextProvider>
            </Provider>
        </React.StrictMode>
    );
};

const clearHostBottomSafeArea = () => {
    try {
        const frame = window.frameElement;
        if (frame?.id.startsWith('rmg-home:frame-') && frame.parentElement) {
            frame.parentElement.style.paddingBottom = '0px';
        }
    } catch {
        // Ignore cross-origin host restrictions.
    }
};

// Clear RMT's bottom safe-area inset on RMP's tab container before mounting so the
// canvas extends behind the iOS Home Indicator while keeping RMT's top safe-area inset.
if (!isTimelineHash(window.location.hash)) {
    clearHostBottomSafeArea();
}

// top-level await is not possible here
// also wait for the rmgRuntime to be ready for info.json
rmgRuntime.ready().then(async () => {
    if (isTimelineHash(window.location.hash)) await renderTimelineApp();
    else await renderRmpApp();
    rmgRuntime.injectUITools();
});

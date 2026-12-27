import { RmgThemeProvider } from '@railmapgen/rmg-components';
import rmgRuntime from '@railmapgen/rmg-runtime';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { MultiDirectedGraph } from 'graphology';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { shared_work_endpoint } from '../../constants/server';
import { DEFAULT_MAP_STYLE } from '../../map/map-style';
import { createStore } from '../../redux';
import { setMapEnabled, setMapStyle, setSvgViewport } from '../../redux/param/param-slice';
import { render } from '../../test-utils';
import { stringifyParam } from '../../util/save';
import RmpGalleryAppClip from './rmp-gallery-app-clip';

class MockBroadcastChannel {
    static instances = new Set<MockBroadcastChannel>();

    name: string;
    onmessage: ((event: MessageEvent) => void) | null = null;
    closed = false;

    constructor(name: string) {
        this.name = name;
        MockBroadcastChannel.instances.add(this);
    }

    postMessage(data: unknown) {
        if (this.closed) return;
        for (const instance of MockBroadcastChannel.instances) {
            if (instance !== this && !instance.closed && instance.name === this.name) {
                instance.onmessage?.({ data } as MessageEvent);
            }
        }
    }

    close() {
        this.closed = true;
        MockBroadcastChannel.instances.delete(this);
    }
}

const createSampleSave = () => {
    const sourceStore = createStore();
    const mapStyle = structuredClone(DEFAULT_MAP_STYLE);
    mapStyle.roads.arterial.color = '#abcdef';
    sourceStore.dispatch(setMapEnabled(true));
    sourceStore.dispatch(setMapStyle(mapStyle));
    sourceStore.dispatch(setSvgViewport({ zoom: 45, min: { x: 67, y: 89 } }));
    return {
        mapStyle,
        save: JSON.parse(stringifyParam(sourceStore.getState().param)),
    };
};

const mockFetchOk = (save: unknown) => {
    const fetchMock = vi.fn().mockResolvedValue({
        status: 200,
        json: async () => save,
    } as Response);
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
};

vi.mock('@railmapgen/rmg-components', async importOriginal => {
    const actual = await importOriginal<typeof import('@railmapgen/rmg-components')>();
    return {
        ...actual,
        RmgAppClip: ({ children }: { children: ReactNode }) => <>{children}</>,
    };
});

vi.mock('./confirm-overwrite-dialog', () => ({
    default: ({ isOpen, onConfirm }: { isOpen: boolean; onConfirm: () => void }) =>
        isOpen ? <button onClick={onConfirm}>Confirm gallery replacement</button> : null,
}));

describe('RmpGalleryAppClip', () => {
    beforeEach(() => {
        window.graph = new MultiDirectedGraph();
        window.history.replaceState({}, '', '/?gallery-project');
        vi.spyOn(rmgRuntime, 'isAllowAnalytics').mockReturnValue(false);
        vi.spyOn(rmgRuntime, 'sendNotification').mockImplementation(vi.fn());
        vi.spyOn(rmgRuntime, 'updateAppMetadata').mockImplementation(vi.fn());
        vi.stubGlobal('BroadcastChannel', MockBroadcastChannel);
        vi.stubGlobal(
            'matchMedia',
            vi.fn().mockReturnValue({
                matches: false,
                media: '',
                onchange: null,
                addListener: vi.fn(),
                removeListener: vi.fn(),
                addEventListener: vi.fn(),
                removeEventListener: vi.fn(),
                dispatchEvent: vi.fn(),
            })
        );
    });

    afterEach(() => {
        MockBroadcastChannel.instances.clear();
        window.history.replaceState({}, '', '/');
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    it('restores map settings and viewport from a gallery project', async () => {
        const { mapStyle, save } = createSampleSave();
        mockFetchOk(save);
        const store = createStore();

        render(
            <RmgThemeProvider>
                <RmpGalleryAppClip isOpen={true} onClose={vi.fn()} />
            </RmgThemeProvider>,
            { store }
        );
        fireEvent.click(await screen.findByRole('button', { name: 'Confirm gallery replacement' }));

        await waitFor(() => expect(store.getState().param.present.mapEnabled).toBe(true));
        expect(store.getState().param.present.mapStyle).toEqual(mapStyle);
        expect(store.getState().param.present.svgViewBoxZoom).toBe(45);
        expect(store.getState().param.present.svgViewBoxMin).toEqual({ x: 67, y: 89 });
    });

    it.each([
        ['/?shanghai', '/rmp-gallery/resources/real_world/shanghai.json'],
        ['/?shanghai.example.com', 'https://example.com/rmp-gallery/resources/real_world/shanghai.json'],
    ])('fetches only real_world static json for URL param %s', async (url, expectedFetchUrl) => {
        window.history.replaceState({}, '', url);
        const { save } = createSampleSave();
        const fetchMock = mockFetchOk(save);

        render(
            <RmgThemeProvider>
                <RmpGalleryAppClip isOpen={true} onClose={vi.fn()} />
            </RmgThemeProvider>
        );

        await screen.findByRole('button', { name: 'Confirm gallery replacement' });
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(fetchMock).toHaveBeenCalledWith(expectedFetchUrl);
        expect(fetchMock.mock.calls.some(([reqUrl]) => String(reqUrl).includes('/resources/fantasy/'))).toBe(false);
    });

    it('fetches shared work from /v1/share for .org URL param', async () => {
        window.history.replaceState({}, '', '/?1aabcde.org');
        const { save } = createSampleSave();
        const fetchMock = mockFetchOk(save);

        render(
            <RmgThemeProvider>
                <RmpGalleryAppClip isOpen={true} onClose={vi.fn()} />
            </RmgThemeProvider>
        );

        await screen.findByRole('button', { name: 'Confirm gallery replacement' });
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(fetchMock).toHaveBeenCalledWith(`${shared_work_endpoint}/1aabcde`);
        expect(rmgRuntime.updateAppMetadata).toHaveBeenCalledWith({ search: '' });
    });

    it('loads real_world static json and closes clip on BroadcastChannel OPEN_TEMPLATE', async () => {
        window.history.replaceState({}, '', '/');
        const { save } = createSampleSave();
        const fetchMock = mockFetchOk(save);
        const onClose = vi.fn();

        const { unmount } = render(
            <RmgThemeProvider>
                <RmpGalleryAppClip isOpen={true} onClose={onClose} />
            </RmgThemeProvider>
        );

        const sender = new MockBroadcastChannel('RMP_GALLERY_CHANNEL');
        const acks: unknown[] = [];
        sender.onmessage = e => acks.push(e.data);

        sender.postMessage({ event: 'OPEN_TEMPLATE', data: 'shanghai' });

        await screen.findByRole('button', { name: 'Confirm gallery replacement' });
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(fetchMock).toHaveBeenCalledWith('/rmp-gallery/resources/real_world/shanghai.json');
        expect(onClose).toHaveBeenCalledTimes(1);
        expect(acks).toEqual([]);

        unmount();
        sender.postMessage({ event: 'OPEN_TEMPLATE', data: 'shanghai' });
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('sends OPEN_TEMPLATE_ACK, loads /v1/share work, and closes clip for .org BroadcastChannel message', async () => {
        window.history.replaceState({}, '', '/');
        const { save } = createSampleSave();
        const fetchMock = mockFetchOk(save);
        const onClose = vi.fn();

        render(
            <RmgThemeProvider>
                <RmpGalleryAppClip isOpen={true} onClose={onClose} />
            </RmgThemeProvider>
        );

        const sender = new MockBroadcastChannel('RMP_GALLERY_CHANNEL');
        const acks: unknown[] = [];
        sender.onmessage = e => acks.push(e.data);

        sender.postMessage({ event: 'OPEN_TEMPLATE', data: '1aabcde.org', requestId: 'req-123' });

        await screen.findByRole('button', { name: 'Confirm gallery replacement' });
        expect(acks).toEqual([{ event: 'OPEN_TEMPLATE_ACK', requestId: 'req-123' }]);
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(fetchMock).toHaveBeenCalledWith(`${shared_work_endpoint}/1aabcde`);
        expect(onClose).toHaveBeenCalledTimes(1);
    });
});

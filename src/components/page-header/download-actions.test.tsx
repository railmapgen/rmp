import { RmgThemeProvider } from '@railmapgen/rmg-components';
import rmgRuntime from '@railmapgen/rmg-runtime';
import { MultiDirectedGraph } from 'graphology';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createStore } from '../../redux';
import { render } from '../../test-utils';
import { downloadAs, downloadBlobAs, makeRenderReadySVGElement } from '../../util/download';
import { testExportCanvasSize } from '../../util/export-canvas';
import DownloadActions from './download-actions';

vi.mock('../../util/download', async importOriginal => {
    const actual = await importOriginal<typeof import('../../util/download')>();
    return {
        ...actual,
        downloadAs: vi.fn(),
        downloadBlobAs: vi.fn(),
        makeRenderReadySVGElement: vi.fn(),
    };
});

vi.mock('../../util/export-canvas', async importOriginal => {
    const actual = await importOriginal<typeof import('../../util/export-canvas')>();
    return {
        ...actual,
        testExportCanvasSize: vi.fn(),
    };
});

describe('DownloadActions', () => {
    beforeEach(() => {
        window.graph = new MultiDirectedGraph();
        HTMLElement.prototype.scrollTo = vi.fn();
        vi.mocked(testExportCanvasSize).mockResolvedValue(true);
        vi.mocked(downloadAs).mockReset();
        vi.mocked(downloadBlobAs).mockReset();
        vi.mocked(makeRenderReadySVGElement).mockReset();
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
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    it.each([
        [false, '200'],
        [true, '400'],
    ])('uses the mapEnabled=%s image scale default of %s%%', async (mapEnabled, expectedScale) => {
        const initialParam = createStore().getState().param;
        const testStore = createStore({
            param: {
                ...initialParam,
                present: { ...initialParam.present, mapEnabled },
            },
        });

        render(
            <RmgThemeProvider>
                <MemoryRouter>
                    <DownloadActions />
                </MemoryRouter>
            </RmgThemeProvider>,
            { store: testStore }
        );

        fireEvent.click(document.querySelector<HTMLButtonElement>('#menu-button-download')!);
        fireEvent.click(await screen.findByText('Export image'));
        await waitFor(() => expect(testExportCanvasSize).toHaveBeenCalledOnce());

        const scaleField = screen.getByRole('group', { name: 'Scale' });
        expect(within(scaleField).getByRole('combobox')).toHaveValue(expectedScale);
    });

    it('clears the running state when preparing the SVG fails', async () => {
        const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        vi.mocked(makeRenderReadySVGElement).mockRejectedValue(new Error('Map export failed'));

        render(
            <RmgThemeProvider>
                <MemoryRouter>
                    <DownloadActions />
                </MemoryRouter>
            </RmgThemeProvider>,
            { store: createStore() }
        );

        fireEvent.click(document.querySelector<HTMLButtonElement>('#menu-button-download')!);
        fireEvent.click(await screen.findByText('Export image'));
        await waitFor(() => expect(testExportCanvasSize).toHaveBeenCalledOnce());

        const agreeTerms = document.querySelector<HTMLInputElement>('#agree_terms');
        expect(agreeTerms).not.toBeNull();
        fireEvent.click(agreeTerms!);

        const downloadButton = document.querySelector<HTMLButtonElement>('#download_button');
        expect(downloadButton).not.toBeNull();
        await waitFor(() => expect(downloadButton).toBeEnabled());

        fireEvent.click(downloadButton!);

        await waitFor(() => expect(makeRenderReadySVGElement).toHaveBeenCalledOnce());
        await waitFor(() => expect(downloadButton).toBeEnabled());
        expect(consoleError).toHaveBeenCalledWith('Failed to export image', expect.any(Error));
    }, 10_000);

    it('hides the font option for PNG export and manages SVG font modes across versions', async () => {
        const makeSvgElem = () => {
            const elem = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
            return { elem, width: 100, height: 100 };
        };
        vi.mocked(makeRenderReadySVGElement).mockImplementation(async () => makeSvgElem());

        render(
            <RmgThemeProvider>
                <MemoryRouter>
                    <DownloadActions />
                </MemoryRouter>
            </RmgThemeProvider>,
            { store: createStore() }
        );

        fireEvent.click(document.querySelector<HTMLButtonElement>('#menu-button-download')!);
        fireEvent.click(await screen.findByText('Export image'));
        await waitFor(() => expect(testExportCanvasSize).toHaveBeenCalledOnce());

        // PNG mode hides the SVG-only font dropdown and legacy system-font checkbox.
        expect(screen.queryByRole('group', { name: 'Fonts' })).toBeNull();
        expect(screen.queryByText(/Use system font only/i)).toBeNull();
        expect(screen.getByRole('group', { name: 'Scale' })).toHaveClass('mw-full');
        const transparencyGroup = screen.getByRole('group', { name: 'Transparency' });
        expect(transparencyGroup).toHaveClass('mw-full');
        expect(transparencyGroup).toHaveClass('rmg-label__one-line');

        fireEvent.click(document.querySelector<HTMLInputElement>('#agree_terms')!);

        // Switch to SVG mode: Version and Fonts render on separate full-width rows.
        const formatSelect = within(screen.getByRole('group', { name: 'Format' })).getByRole('combobox');
        fireEvent.change(formatSelect, { target: { value: 'svg' } });

        const versionGroup = screen.getByRole('group', { name: 'Version' });
        const fontsGroup = screen.getByRole('group', { name: 'Fonts' });
        expect(versionGroup).toHaveClass('mw-full');
        expect(fontsGroup).toHaveClass('mw-full');

        const versionSelect = within(versionGroup).getByRole('combobox');
        const fontsSelect = within(fontsGroup).getByRole('combobox');
        expect(fontsSelect).toHaveValue('embed');
        expect(
            screen.getByText(
                'Packages font data into the SVG for consistent display in modern browsers, with a larger file size.'
            )
        ).toBeInTheDocument();

        const downloadButton = document.querySelector<HTMLButtonElement>('#download_button')!;
        fireEvent.click(downloadButton);
        await waitFor(() => expect(downloadAs).toHaveBeenCalledTimes(1));
        expect(vi.mocked(makeRenderReadySVGElement).mock.calls[0][3]).toBe('embed');
        expect(vi.mocked(makeRenderReadySVGElement).mock.calls[0][6]).toBe(2);

        // Selecting "none" in SVG 2 updates helper text and passes 'none' to SVG preparation.
        fireEvent.change(fontsSelect, { target: { value: 'none' } });
        expect(fontsSelect).toHaveValue('none');
        expect(
            screen.getByText(
                'Omits font data for a smaller file. Devices without these fonts installed will fall back to system fonts, so display may vary.'
            )
        ).toBeInTheDocument();

        fireEvent.click(downloadButton);
        await waitFor(() => expect(downloadAs).toHaveBeenCalledTimes(2));
        expect(vi.mocked(makeRenderReadySVGElement).mock.calls[1][3]).toBe('none');
        expect(vi.mocked(makeRenderReadySVGElement).mock.calls[1][6]).toBe(2);

        // Switch back to 'embed', then switch to SVG 1.1: 'embed' becomes disabled and value becomes 'none'.
        fireEvent.change(fontsSelect, { target: { value: 'embed' } });
        expect(fontsSelect).toHaveValue('embed');

        fireEvent.change(versionSelect, { target: { value: '1.1' } });
        await waitFor(() => expect(fontsSelect).toHaveValue('none'));
        const embedOption = within(fontsSelect).getByRole('option', { name: 'Embed fonts' }) as HTMLOptionElement;
        expect(embedOption.disabled).toBe(true);
        expect(
            screen.getByText('SVG 1.1 (Adobe Illustrator) does not support embedded fonts, so font data is omitted.')
        ).toBeInTheDocument();

        fireEvent.click(downloadButton);
        await waitFor(() => expect(downloadAs).toHaveBeenCalledTimes(3));
        expect(vi.mocked(makeRenderReadySVGElement).mock.calls[2][3]).toBe('none');
        expect(vi.mocked(makeRenderReadySVGElement).mock.calls[2][6]).toBe(1.1);

        // Switching back from SVG 1.1 to SVG 2 restores the user's SVG 2 preference ('embed').
        fireEvent.change(versionSelect, { target: { value: '2' } });
        await waitFor(() => expect(fontsSelect).toHaveValue('embed'));
        expect(embedOption.disabled).toBe(false);
    });

    it('always exports PNG with embedded fonts and SVG 2 after visiting SVG 1.1, including Tauri compatibility', async () => {
        const invoke = vi.fn().mockResolvedValue(undefined);
        vi.spyOn(rmgRuntime, 'isTauri').mockReturnValue(true);
        Object.defineProperty(window.parent, '__TAURI__', {
            configurable: true,
            value: { core: { invoke } },
        });
        vi.mocked(makeRenderReadySVGElement).mockResolvedValue({
            elem: document.createElementNS('http://www.w3.org/2000/svg', 'svg'),
            width: 100,
            height: 100,
        });

        try {
            render(
                <RmgThemeProvider>
                    <MemoryRouter>
                        <DownloadActions />
                    </MemoryRouter>
                </RmgThemeProvider>,
                { store: createStore() }
            );

            fireEvent.click(document.querySelector<HTMLButtonElement>('#menu-button-download')!);
            fireEvent.click(await screen.findByText('Export image'));
            await waitFor(() => expect(testExportCanvasSize).toHaveBeenCalledOnce());

            const formatSelect = within(screen.getByRole('group', { name: 'Format' })).getByRole('combobox');
            fireEvent.change(formatSelect, { target: { value: 'svg' } });
            const versionSelect = within(screen.getByRole('group', { name: 'Version' })).getByRole('combobox');
            fireEvent.change(versionSelect, { target: { value: '1.1' } });

            // Switch back to PNG: Fonts disappears and PNG still exports with 'embed', version 2, and isSystemFontsOnly: false.
            fireEvent.change(formatSelect, { target: { value: 'png' } });
            await waitFor(() => expect(testExportCanvasSize).toHaveBeenCalledTimes(2));
            expect(screen.queryByRole('group', { name: 'Fonts' })).toBeNull();

            fireEvent.click(document.querySelector<HTMLInputElement>('#agree_terms')!);
            const downloadButton = document.querySelector<HTMLButtonElement>('#download_button')!;
            await waitFor(() => expect(downloadButton).toBeEnabled());
            fireEvent.click(downloadButton);

            await waitFor(() => expect(invoke).toHaveBeenCalledOnce());
            expect(vi.mocked(makeRenderReadySVGElement).mock.calls[0][3]).toBe('embed');
            expect(vi.mocked(makeRenderReadySVGElement).mock.calls[0][6]).toBe(2);
            expect(invoke).toHaveBeenCalledWith(
                'render_image',
                expect.objectContaining({
                    isSystemFontsOnly: false,
                })
            );
        } finally {
            Reflect.deleteProperty(window.parent, '__TAURI__');
        }
    });
});

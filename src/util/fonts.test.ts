import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TextFont } from './fonts';

const runtime = vi.hoisted(() => ({
    loadFont: vi.fn(),
    getLoadedFonts: vi.fn(),
    getFontCSS: vi.fn(),
}));

vi.mock('@railmapgen/rmg-runtime', () => ({ default: runtime }));

const deferred = <T = void>() => {
    let resolve!: (value: T | PromiseLike<T>) => void;
    let reject!: (reason: unknown) => void;
    const promise = new Promise<T>((resolvePromise, rejectPromise) => {
        resolve = resolvePromise;
        reject = rejectPromise;
    });
    return { promise, resolve, reject };
};

const makeFont = () => ({
    configs: [
        { source: 'url("font.ttf")', font: { load: vi.fn().mockResolvedValue(undefined) } as unknown as FontFace },
    ],
});

describe('font preparation', () => {
    let fonts: typeof import('./fonts');
    let loadedFonts: Record<string, ReturnType<typeof makeFont>>;
    const originalFonts = Object.getOwnPropertyDescriptor(document, 'fonts');

    beforeEach(async () => {
        vi.resetModules();
        vi.clearAllMocks();
        loadedFonts = {};
        runtime.getLoadedFonts.mockReturnValue(loadedFonts);
        runtime.loadFont.mockImplementation(async (name: string) => (loadedFonts[name] ??= makeFont()));
        runtime.getFontCSS.mockImplementation(async (name: string) => `@font-face { font-family: '${name}'; }`);
        Object.defineProperty(document, 'fonts', {
            configurable: true,
            value: { ready: Promise.resolve(), delete: vi.fn() },
        });
        fonts = await import('./fonts');
    });

    afterEach(() => {
        if (originalFonts) Object.defineProperty(document, 'fonts', originalFonts);
        else Reflect.deleteProperty(document, 'fonts');
    });

    it('resolves bundled font files from the application base instead of the current route', async () => {
        await fonts.loadFont(TextFont.mrt);
        await fonts.loadFont(TextFont.tube);

        expect(runtime.loadFont).toHaveBeenNthCalledWith(1, 'LTAIdentity', {
            configs: [
                {
                    source: 'url("/rmp/fonts/LTAIdentity-Medium.ttf")',
                    descriptors: { display: 'swap' },
                },
            ],
        });
        expect(runtime.loadFont).toHaveBeenNthCalledWith(2, 'Railway', {
            configs: [
                {
                    source: 'url("/rmp/fonts/Railway-PlyE.otf")',
                    descriptors: { display: 'swap' },
                },
            ],
        });
    });

    it('delegates registration to runtime without calling font.load or mutating runtime records', async () => {
        const font = makeFont();
        loadedFonts.LTAIdentity = font;
        runtime.loadFont
            .mockRejectedValueOnce(new Error('Font service unavailable'))
            .mockResolvedValueOnce({ configs: [] })
            .mockResolvedValueOnce(font);

        await expect(fonts.loadFont(TextFont.mrt)).rejects.toThrow('Font service unavailable');
        await expect(fonts.loadFont(TextFont.mrt)).rejects.toThrow('Unable to load font LTAIdentity');
        await expect(fonts.loadFont(TextFont.mrt)).resolves.toBeUndefined();
        expect(runtime.loadFont).toHaveBeenCalledTimes(3);
        expect(runtime.getLoadedFonts).not.toHaveBeenCalled();
        expect(document.fonts.delete).not.toHaveBeenCalled();
        expect(font.configs[0].font.load).not.toHaveBeenCalled();
    });

    it('waits for browser font layout after registration', async () => {
        const browserReady = deferred();
        const getReady = vi.fn(() => browserReady.promise);
        Object.defineProperty(document.fonts, 'ready', { configurable: true, get: getReady });
        const complete = vi.fn();
        const preparation = fonts.waitForFonts([TextFont.mrt, TextFont.mrt]).then(complete);

        await vi.waitFor(() => expect(getReady).toHaveBeenCalledOnce());
        expect(loadedFonts.LTAIdentity.configs[0].font.load).not.toHaveBeenCalled();
        expect(complete).not.toHaveBeenCalled();
        browserReady.resolve();
        await preparation;
        expect(complete).toHaveBeenCalledOnce();
        expect(runtime.loadFont).toHaveBeenCalledOnce();
    });

    it('propagates font registration and browser layout failures', async () => {
        runtime.loadFont.mockRejectedValueOnce(new Error('Font service unavailable'));
        await expect(fonts.waitForFonts([TextFont.mrt])).rejects.toThrow('Font service unavailable');

        const browserReady = deferred();
        Object.defineProperty(document.fonts, 'ready', { configurable: true, value: browserReady.promise });
        const preparation = fonts.waitForFonts([]);
        browserReady.reject(new Error('Browser font layout failed'));
        await expect(preparation).rejects.toThrow('Browser font layout failed');
    });

    it('cancels only the caller waiting for shared registration', async () => {
        const registration = deferred<ReturnType<typeof makeFont>>();
        runtime.loadFont.mockReturnValue(registration.promise);
        const controller = new AbortController();
        const cancelled = fonts.waitForFonts([TextFont.mrt], controller.signal);
        const waiting = fonts.waitForFonts([TextFont.mrt]);
        const rejection = expect(cancelled).rejects.toMatchObject({ name: 'AbortError' });

        controller.abort();
        await rejection;
        registration.resolve(makeFont());
        await expect(waiting).resolves.toBeUndefined();
    });

    it('does not start loading fonts for an already cancelled caller', async () => {
        const controller = new AbortController();
        controller.abort();

        await expect(fonts.waitForFonts([TextFont.mrt], controller.signal)).rejects.toMatchObject({
            name: 'AbortError',
        });
        expect(runtime.loadFont).not.toHaveBeenCalled();
    });

    it('registers shared families from the manifest without downloading their subsets', async () => {
        for (const language of [TextFont.zh, TextFont.en, TextFont.jreast_en, TextFont.taipei]) {
            await fonts.loadFont(language);
        }

        expect(runtime.loadFont.mock.calls).toEqual([
            ['Noto Sans CJK SC', undefined],
            ['RMG Sans', undefined],
            ['RMG Sans', undefined],
            ['Taipei Sans TC Beta', undefined],
        ]);
        for (const font of Object.values(loadedFonts)) expect(font.configs[0].font.load).not.toHaveBeenCalled();
    });

    it('embeds each family once without calling loadFont or rewriting runtime CSS', async () => {
        const css =
            '@font-face { src: url("data:font/woff2;base64,Zm9udA=="); unicode-range: U+0-FF; font-weight: 400; }';
        runtime.getFontCSS.mockResolvedValue(css);

        const style = await fonts.makeBase64EncodedFontsStyle([
            TextFont.jreast_ja,
            TextFont.tokyo_ja,
            TextFont.en,
            TextFont.jreast_en,
        ]);
        expect(style.textContent).toBe(`${css}\n${css}`);
        expect(runtime.loadFont).not.toHaveBeenCalled();
        expect(runtime.getFontCSS.mock.calls).toEqual([['M PLUS 2'], ['RMG Sans']]);
    });

    it('merges fontFamily fallback stacks in priority order with generic fallbacks last', () => {
        expect(fonts.getFontStyle(TextFont.en, TextFont.zh)).toEqual({
            fontFamily: "'RMG Sans', 'Noto Sans CJK SC', sans-serif",
            style: { fontSynthesis: 'none' },
        });
        expect(fonts.getFontStyle(TextFont.en, TextFont.en)).toEqual({
            fontFamily: "'RMG Sans', sans-serif",
        });
        expect(fonts.getFontStyle(TextFont.en, TextFont.mtr_zh)).toEqual({
            fontFamily: "'RMG Sans', GenYoMinTW-SB, Vegur-Bold, sans-serif, serif",
            style: { fontSynthesis: 'none' },
        });
    });

    it('reports whether font synthesis is disabled from FONT_PRESETS', () => {
        for (const font of [TextFont.zh, TextFont.mtr_zh, TextFont.jreast_ja, TextFont.tokyo_ja, TextFont.taipei]) {
            expect(fonts.isFontSynthesisDisabled(font)).toBe(true);
        }
        for (const font of [
            TextFont.en,
            TextFont.mtr_en,
            TextFont.berlin,
            TextFont.mrt,
            TextFont.jreast_en,
            TextFont.tokyo_en,
            TextFont.tube,
        ]) {
            expect(fonts.isFontSynthesisDisabled(font)).toBe(false);
        }
    });

    it('deduplicates shared font resources in waitForFonts', async () => {
        await fonts.waitForFonts([TextFont.en, TextFont.zh, TextFont.jreast_en]);
        expect(runtime.loadFont.mock.calls).toEqual([
            ['RMG Sans', undefined],
            ['Noto Sans CJK SC', undefined],
        ]);
    });
});

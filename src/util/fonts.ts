import rmgRuntime from '@railmapgen/rmg-runtime';
import { NodeType } from '../constants/constants';
import { MiscNodeType } from '../constants/nodes';
import { StationType } from '../constants/stations';

export const isSafari = () => {
    return navigator.userAgent.includes('Safari') && !navigator.userAgent.includes('Chrome');
};

/**
 * Text font presets used across SVG nodes, stations, and exports.
 */
export enum TextFont {
    zh = 'zh',
    en = 'en',
    mtr_zh = 'mtr_zh',
    mtr_en = 'mtr_en',
    berlin = 'berlin',
    mrt = 'mrt',
    jreast_ja = 'jreast_ja',
    jreast_en = 'jreast_en',
    tokyo_ja = 'tokyo_ja',
    tokyo_en = 'tokyo_en',
    tube = 'tube',
    taipei = 'taipei',
}

// Default shared Chinese and English web fonts registered across editor, timeline, and video export.
export const DEFAULT_FONTS: TextFont[] = [TextFont.zh, TextFont.en];

export const Node2Font: {
    [k in NodeType]?: TextFont[];
} = {
    [StationType.MTR]: [TextFont.mtr_zh, TextFont.mtr_en],
    [StationType.MRTBasic]: [TextFont.mrt],
    [StationType.MRTInt]: [TextFont.mrt],
    [StationType.JREastBasic]: [TextFont.jreast_ja, TextFont.jreast_en],
    [StationType.JREastImportant]: [TextFont.jreast_ja, TextFont.jreast_en],
    [StationType.TokyoMetroBasic]: [TextFont.tokyo_ja, TextFont.tokyo_en],
    [StationType.TokyoMetroInt]: [TextFont.tokyo_ja, TextFont.tokyo_en],
    [StationType.TaipeiMetroBasic]: [TextFont.taipei],
    [StationType.TaipeiMetroInt]: [TextFont.taipei],
    [StationType.TaipeiLightRail]: [TextFont.taipei],
    [StationType.TaipeiMaokongGondola]: [TextFont.taipei],
    [StationType.TaipeiTaiwanRailway]: [TextFont.taipei],
    [StationType.OsakaMetro]: [TextFont.tokyo_ja, TextFont.berlin],
    [StationType.LondonTubeBasic]: [TextFont.tube],
    [StationType.LondonTubeInt]: [TextFont.tube],
    [StationType.LondonRiverServicesInt]: [TextFont.tube],
    [MiscNodeType.BerlinSBahnLineBadge]: [TextFont.berlin],
    [MiscNodeType.BerlinUBahnLineBadge]: [TextFont.berlin],
    [MiscNodeType.JREastLineBadge]: [TextFont.jreast_ja, TextFont.jreast_en],
    [MiscNodeType.MRTDestinationNumbers]: [TextFont.mrt],
    [MiscNodeType.MRTLineBadge]: [TextFont.mrt],
    [MiscNodeType.TaiPeiMetroLineBadege]: [TextFont.taipei],
    [MiscNodeType.TaipeiLightRailLineBadge]: [TextFont.taipei],
    [MiscNodeType.TaipeiMaokongGondolaBadge]: [TextFont.taipei],
    [MiscNodeType.LondonTubeLineBadge]: [TextFont.tube],
};

/**
 * Selected font styles that are a subset of CSS properties.
 */
type FontStyle = Pick<
    React.CSSProperties,
    | 'fontFamily'
    | 'fontSize'
    | 'fontStyle'
    | 'fontWeight'
    | 'fontVariant'
    | 'letterSpacing'
    | 'wordSpacing'
    | 'fontStretch'
    | 'fontSynthesis'
>;
/**
 * Font props that are used to set the font style of text elements in SVG.
 *
 * Note: `fontSynthesis` is not a valid SVG presentation attribute, so it is wrapped in a `style` object.
 */
type FontProps = Omit<FontStyle, 'fontSynthesis'> & { style?: Pick<React.CSSProperties, 'fontSynthesis'> };

/**
 * Layer 1: Concrete font resources that can be loaded via rmg-runtime or bundled locally.
 */
type FontFaceConfig = {
    source: string;
    descriptors?: FontFaceDescriptors;
};

type FontResource =
    | 'Noto Sans CJK SC'
    | 'RMG Sans'
    | 'GenYoMinTW-SB'
    | 'Vegur-Bold'
    | 'LTAIdentity'
    | 'M PLUS 2'
    | 'MontaguSlab'
    | 'Roboto'
    | 'Railway'
    | 'Taipei Sans TC Beta';

const getBundledFontSource = (fileName: string) => `url("${import.meta.env.BASE_URL}fonts/${fileName}")`;

const LTAIdentity: FontFaceConfig = {
    source: getBundledFontSource('LTAIdentity-Medium.ttf'),
    descriptors: { display: 'swap' },
};
const MPLUS2: FontFaceConfig = {
    source: getBundledFontSource('Mplus2-Medium.otf'),
    descriptors: { display: 'swap' },
};
const Roboto: FontFaceConfig = { source: getBundledFontSource('Roboto-Bold.ttf'), descriptors: { display: 'swap' } };
const MontaguSlab: FontFaceConfig = {
    source: getBundledFontSource('MontaguSlab.ttf'),
    descriptors: { display: 'swap' },
};
const Railway: FontFaceConfig = { source: getBundledFontSource('Railway-PlyE.otf'), descriptors: { display: 'swap' } };

// undefined means the font faces are hosted by railmapgen.github.io and resolved by rmg-runtime via /fonts/config.json;
// defined configs load bundled font files from public/fonts/.
const FONT_RESOURCES: Record<FontResource, FontFaceConfig | undefined> = {
    'Noto Sans CJK SC': undefined,
    'RMG Sans': undefined,
    'GenYoMinTW-SB': undefined,
    'Vegur-Bold': undefined,
    LTAIdentity,
    'M PLUS 2': MPLUS2,
    MontaguSlab,
    Roboto,
    Railway,
    'Taipei Sans TC Beta': undefined,
};

/**
 * Layer 2: Text font presets combining SVG style rules with their loadable font resources.
 */
const FONT_PRESETS: Record<TextFont, { style: FontStyle; resources: FontResource[] }> = {
    zh: {
        style: {
            fontFamily: "'Noto Sans CJK SC', sans-serif",
            fontSynthesis: 'none',
        },
        resources: ['Noto Sans CJK SC'],
    },
    en: {
        style: {
            fontFamily: "'RMG Sans', sans-serif",
        },
        resources: ['RMG Sans'],
    },
    berlin: {
        style: {
            fontFamily: 'Roboto, sans-serif',
        },
        resources: ['Roboto'],
    },
    /*
     * Special thanks to these blogs for recommending M+ as an alternative to 新ゴ.
     * https://google-sensei.com/it/font-shinmgo/
     * https://mocotan-e.hatenablog.com/entry/2023/01/10/003337
     * Although there are some discussion on the difference, it is still the closest and free.
     * http://fumomit.blogstation.jp/archives/4112965.html
     *
     * https://github.com/coz-m/MPLUS_FONTS
     * This is a free font with SIL OPEN FONT LICENSE.
     */
    jreast_ja: {
        style: {
            fontFamily: "a-otf-ud-shin-go-pr6n, 'M PLUS 2', sans-serif",
            fontSynthesis: 'none',
        },
        resources: ['M PLUS 2'],
    },
    jreast_en: {
        style: {
            fontFamily: "'RMG Sans', sans-serif",
        },
        resources: ['RMG Sans'],
    },
    /*
     * IdentityFont comes from https://github.com/jglim/IdentityFont
     * Special thanks to @jglim :)
     * For licensing, see discussion at https://github.com/jglim/IdentityFont/pull/2
     * We believe an open Internet but if the project changes its license or there
     * is a direct request from LTA, we need to pull this down from out site.
     */
    mrt: {
        style: {
            fontFamily: 'LTAIdentity, sans-serif',
        },
        resources: ['LTAIdentity'],
    },
    mtr_zh: {
        style: {
            fontFamily: 'GenYoMinTW-SB, Vegur-Bold, serif',
            fontSynthesis: 'none',
        },
        resources: ['GenYoMinTW-SB'],
    },
    mtr_en: {
        style: {
            fontFamily: 'MyriadPro-Semibold, Vegur-Bold, sans-serif',
        },
        resources: ['Vegur-Bold'],
    },
    /*
     * Taipei Sans TC Beta
     * from 翰字鑄造 JT Foundry
     * https://sites.google.com/view/jtfoundry/zh-tw/downloads
     */
    taipei: {
        style: {
            fontFamily: "'Taipei Sans TC Beta', sans-serif",
            fontSynthesis: 'none',
        },
        resources: ['Taipei Sans TC Beta'],
    },
    tokyo_ja: {
        // same as jreast_ja
        style: {
            fontFamily: "a-otf-ud-shin-go-pr6n, 'M PLUS 2', sans-serif",
            fontSynthesis: 'none',
        },
        resources: ['M PLUS 2'],
    },
    tokyo_en: {
        style: {
            fontFamily: 'MontaguSlab, sans-serif',
        },
        resources: ['MontaguSlab'],
    },
    /*
     * Railway comes from https://www.fontspace.com/railway-font-f20426
     * Special thanks to @Greg Fleming for bringing this amazing font to the public :)
     * This font is licensed under SIL Open Font License (OFL). https://openfontlicense.org/
     */
    tube: {
        style: {
            fontFamily: 'Johnston, Railway, sans-serif',
        },
        resources: ['Railway'],
    },
};

const GENERIC_FONT_FAMILIES = new Set(['sans-serif', 'serif', 'monospace', 'cursive', 'fantasy', 'system-ui']);

const toFontProps = (style: FontStyle): FontProps => {
    const { fontSynthesis, ...rest } = structuredClone(style);
    const props: FontProps = { ...rest };
    if (fontSynthesis !== undefined) {
        // fontSynthesis is not a valid SVG presentation attribute, so we need to wrap it in a style tag.
        props.style = { fontSynthesis };
    }
    return props;
};

export const isFontSynthesisDisabled = (font: TextFont): boolean => FONT_PRESETS[font]?.style.fontSynthesis === 'none';

/**
 * Matches one or more TextFont presets to SVG font style attributes.
 * Multiple presets merge their fontFamily chains in priority order with generic fallbacks at the end,
 * preserving fontSynthesis: 'none' if any preset disables synthesis.
 */
export const getFontStyle = (...fonts: [TextFont, ...TextFont[]]): FontProps => {
    if (fonts.length === 1) {
        return toFontProps(FONT_PRESETS[fonts[0]].style);
    }

    const concreteFamilies: string[] = [];
    const genericFamilies: string[] = [];
    const merged: FontStyle = {};

    for (const font of [...fonts].reverse()) {
        Object.assign(merged, FONT_PRESETS[font].style);
    }
    delete merged.fontFamily;
    delete merged.fontSynthesis;

    for (const font of fonts) {
        const style = FONT_PRESETS[font].style;
        if (style.fontFamily) {
            for (const rawFamily of style.fontFamily.split(',')) {
                const family = rawFamily.trim();
                if (!family) continue;
                const bucket = GENERIC_FONT_FAMILIES.has(family) ? genericFamilies : concreteFamilies;
                if (!bucket.includes(family)) bucket.push(family);
            }
        }
        if (style.fontSynthesis === 'none') {
            merged.fontSynthesis = 'none';
        }
    }

    const allFamilies = [...concreteFamilies, ...genericFamilies];
    if (allFamilies.length > 0) {
        merged.fontFamily = allFamilies.join(', ');
    }

    return toFontProps(merged);
};

const resolveFontResources = (fonts: TextFont[]): FontResource[] => [
    ...new Set(fonts.flatMap(font => FONT_PRESETS[font]?.resources ?? [])),
];

// Register font faces with rmg-runtime without eagerly calling font.load() so browsers
// download Unicode-range shards on demand. Concurrent load deduplication lives in rmg-runtime.
const loadFontResource = async (resource: FontResource): Promise<void> => {
    const config = FONT_RESOURCES[resource];
    const loadedFont = await rmgRuntime.loadFont(resource, config && { configs: [config] });
    if (!loadedFont?.configs.length) throw new Error(`Unable to load font ${resource}`);
};

export const loadFont = async (font: TextFont): Promise<void> => {
    const preset = FONT_PRESETS[font];
    if (!preset) return;

    await Promise.all(preset.resources.map(loadFontResource));
};

/** Wait for font registration and browser layout without cancelling shared work. */
export const waitForFonts = async (fonts: TextFont[], signal?: AbortSignal): Promise<void> => {
    signal?.throwIfAborted();
    const preparation = Promise.all(resolveFontResources(fonts).map(loadFontResource)).then(async () => {
        await document.fonts?.ready;
    });
    if (!signal) return preparation;

    return new Promise<void>((resolve, reject) => {
        const abort = () => {
            signal.removeEventListener('abort', abort);
            reject(signal.reason);
        };
        signal.addEventListener('abort', abort, { once: true });
        preparation.then(
            () => {
                signal.removeEventListener('abort', abort);
                resolve();
            },
            error => {
                signal.removeEventListener('abort', abort);
                reject(error);
            }
        );
    });
};

export const makeBase64EncodedFontsStyle = async (fonts: TextFont[]) => {
    const s = document.createElement('style');

    const resources = resolveFontResources(fonts);
    const cssPromises = await Promise.allSettled(resources.map(resource => rmgRuntime.getFontCSS(resource)));
    const cssTexts = cssPromises
        .filter((promise): promise is PromiseFulfilledResult<string> => promise.status === 'fulfilled')
        .map(promise => promise.value);
    s.textContent += cssTexts.join('\n');

    return s;
};

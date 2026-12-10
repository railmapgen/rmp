import rmgRuntime from '@railmapgen/rmg-runtime';
import { NodeType } from '../constants/constants';
import { MiscNodeType } from '../constants/nodes';
import { StationType } from '../constants/stations';

export const isSafari = () => {
    return navigator.userAgent.includes('Safari') && !navigator.userAgent.includes('Chrome');
};

export enum TextLanguage {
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
export const DEFAULT_LANGUAGES: TextLanguage[] = [TextLanguage.zh, TextLanguage.en];

export const Node2Font: {
    [k in NodeType]?: TextLanguage[];
} = {
    [StationType.MTR]: [TextLanguage.mtr_zh, TextLanguage.mtr_en],
    [StationType.MRTBasic]: [TextLanguage.mrt],
    [StationType.MRTInt]: [TextLanguage.mrt],
    [StationType.JREastBasic]: [TextLanguage.jreast_ja, TextLanguage.jreast_en],
    [StationType.JREastImportant]: [TextLanguage.jreast_ja, TextLanguage.jreast_en],
    [StationType.TokyoMetroBasic]: [TextLanguage.tokyo_ja, TextLanguage.tokyo_en],
    [StationType.TokyoMetroInt]: [TextLanguage.tokyo_ja, TextLanguage.tokyo_en],
    [StationType.TaipeiMetroBasic]: [TextLanguage.taipei],
    [StationType.TaipeiMetroInt]: [TextLanguage.taipei],
    [StationType.TaipeiLightRail]: [TextLanguage.taipei],
    [StationType.TaipeiMaokongGondola]: [TextLanguage.taipei],
    [StationType.TaipeiTaiwanRailway]: [TextLanguage.taipei],
    [StationType.OsakaMetro]: [TextLanguage.tokyo_ja, TextLanguage.berlin],
    [StationType.LondonTubeBasic]: [TextLanguage.tube],
    [StationType.LondonTubeInt]: [TextLanguage.tube],
    [StationType.LondonRiverServicesInt]: [TextLanguage.tube],
    [MiscNodeType.BerlinSBahnLineBadge]: [TextLanguage.berlin],
    [MiscNodeType.BerlinUBahnLineBadge]: [TextLanguage.berlin],
    [MiscNodeType.JREastLineBadge]: [TextLanguage.jreast_ja],
    [MiscNodeType.MRTDestinationNumbers]: [TextLanguage.mrt],
    [MiscNodeType.MRTLineBadge]: [TextLanguage.mrt],
    [MiscNodeType.TaiPeiMetroLineBadege]: [TextLanguage.taipei],
    [MiscNodeType.TaipeiLightRailLineBadge]: [TextLanguage.taipei],
    [MiscNodeType.TaipeiMaokongGondolaBadge]: [TextLanguage.taipei],
    [MiscNodeType.LondonTubeLineBadge]: [TextLanguage.tube],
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
type FontProps = Exclude<FontStyle, 'fontSynthesis'> & { style?: Pick<React.CSSProperties, 'fontSynthesis'> };

/**
 * Matches the TextLanguage to a specific font style.
 * Text elements may use this to set the font style based on the language.
 */
export const getLangStyle = (lang: TextLanguage) => {
    const props = structuredClone(LANG_STYLE[lang]) as FontProps;
    for (const key in props) {
        if (key === 'fontSynthesis') {
            // fontSynthesis is not a valid SVG presentation attribute, so we need to wrap it in a style tag.
            props.style = { fontSynthesis: props[key] };
            delete props[key];
        }
    }
    return props;
};
const LANG_STYLE: Record<TextLanguage, FontStyle> = {
    zh: {
        fontFamily: "'Noto Sans CJK SC', sans-serif",
        fontSynthesis: 'none',
    },
    en: {
        fontFamily: 'Arimo, sans-serif',
    },
    berlin: {
        fontFamily: 'Roboto, sans-serif',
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
        fontFamily: "a-otf-ud-shin-go-pr6n, 'M PLUS 2', sans-serif",
        fontSynthesis: 'none',
    },
    jreast_en: {
        fontFamily: 'helvetica, Arial, sans-serif',
    },
    /*
     * IdentityFont comes from https://github.com/jglim/IdentityFont
     * Special thanks to @jglim :)
     * For licensing, see discussion at https://github.com/jglim/IdentityFont/pull/2
     * We believe an open Internet but if the project changes its license or there
     * is a direct request from LTA, we need to pull this down from out site.
     */
    mrt: {
        fontFamily: 'LTAIdentity, sans-serif',
    },
    mtr_zh: {
        fontFamily: 'GenYoMinTW-SB, Vegur-Bold, serif',
        fontSynthesis: 'none',
    },
    mtr_en: {
        fontFamily: 'MyriadPro-Semibold, Vegur-Bold, sans-serif',
    },
    /*
     * Taipei Sans TC Beta
     * from 翰字鑄造 JT Foundry
     * https://sites.google.com/view/jtfoundry/zh-tw/downloads
     */
    taipei: {
        fontFamily: "'Taipei Sans TC Beta', sans-serif",
        fontSynthesis: 'none',
    },
    tokyo_ja: {
        // same as jreast_ja
        fontFamily: "a-otf-ud-shin-go-pr6n, 'M PLUS 2', sans-serif",
        fontSynthesis: 'none',
    },
    tokyo_en: {
        fontFamily: 'MontaguSlab, sans-serif',
    },
    /*
     * Railway comes from https://www.fontspace.com/railway-font-f20426
     * Special thanks to @Greg Fleming for bringing this amazing font to the public :)
     * This font is licensed under SIL Open Font License (OFL). https://openfontlicense.org/
     */
    tube: {
        fontFamily: 'Johnston, Railway, sans-serif',
    },
};

/**
 * Below are the additional font data needs to be loaded separately.
 */

type FontFaceConfig = {
    source: string;
    descriptors?: FontFaceDescriptors;
};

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

const FONTS: Partial<Record<TextLanguage, { config: FontFaceConfig | undefined; name: string }>> = {
    zh: { config: undefined, name: 'Noto Sans CJK SC' },
    en: { config: undefined, name: 'Arimo' },
    mtr_zh: { config: undefined, name: 'GenYoMinTW-SB' },
    mtr_en: { config: undefined, name: 'Vegur-Bold' },
    mrt: { config: LTAIdentity, name: 'LTAIdentity' },
    jreast_ja: { config: MPLUS2, name: 'M PLUS 2' },
    tokyo_ja: { config: MPLUS2, name: 'M PLUS 2' },
    tokyo_en: { config: MontaguSlab, name: 'MontaguSlab' },
    berlin: { config: Roboto, name: 'Roboto' },
    tube: { config: Railway, name: 'Railway' },
    taipei: { config: undefined, name: 'Taipei Sans TC Beta' },
};

/**
 * Fonts whose face config lives in the bundled config.json (workspace fonts like Noto Sans CJK SC).
 */
interface RemoteFontDefinition {
    displayName?: string;
    url?: string;
    configs: (
        | { source: string; descriptors?: FontFaceDescriptors }
        | { source: string; descriptors?: FontFaceDescriptors }[]
    )[];
}

// rmg-runtime fetches missing definitions from /fonts/config.json at the DOMAIN ROOT, which only
// exists in the shared railmapgen workspace. Standalone deployments live under BASE_URL, so load
// the bundled public/fonts/config.json ourselves and hand definitions to rmg-runtime explicitly.
let fontsConfigPromise: Promise<Record<string, RemoteFontDefinition>> | undefined;
const getFontsConfig = () => {
    fontsConfigPromise ??= fetch(`${import.meta.env.BASE_URL}fonts/config.json`).then(async res => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return (await res.json()) as Record<string, RemoteFontDefinition>;
    });
    return fontsConfigPromise;
};

// Register font faces with rmg-runtime without eagerly calling font.load() so browsers
// download Unicode-range shards on demand. Concurrent load deduplication lives in rmg-runtime.
export const loadFont = async (lang: TextLanguage): Promise<void> => {
    const fontObj = FONTS[lang];
    if (!fontObj) return;

    const { config, name } = fontObj;
    const definition = config ? { configs: [config] } : (await getFontsConfig())[name];
    if (!definition) throw new Error(`Unable to load font ${name}: missing entry in fonts/config.json`);
    const loadedFont = await rmgRuntime.loadFont(name, definition);
    if (!loadedFont?.configs.length) throw new Error(`Unable to load font ${name}`);
};

/** Wait for font registration and browser layout without cancelling shared work. */
export const waitForFonts = async (languages: TextLanguage[], signal?: AbortSignal): Promise<void> => {
    signal?.throwIfAborted();
    const preparation = Promise.all([...new Set(languages)].map(loadFont)).then(async () => {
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

export const makeBase64EncodedFontsStyle = async (languages: TextLanguage[]) => {
    const s = document.createElement('style');

    // Deduplicate by resolved family name (e.g. jreast_ja and tokyo_ja share M PLUS 2).
    const families = new Set(languages.filter(lang => lang in FONTS).map(lang => FONTS[lang]!.name));
    const cssPromises = await Promise.allSettled([...families].map(family => rmgRuntime.getFontCSS(family)));
    const cssTexts = cssPromises
        .filter((promise): promise is PromiseFulfilledResult<string> => promise.status === 'fulfilled')
        .map(promise => promise.value);
    s.textContent += cssTexts.join('\n');

    return s;
};

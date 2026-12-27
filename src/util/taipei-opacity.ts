import type { TFunction } from 'i18next';

export type TaipeiOpacityMode = 'preset' | 'opaque';
/** Accept earlier numeric saves, but expose only the two supported appearance modes. */
export type TaipeiOpacitySetting = TaipeiOpacityMode | number;

export const getTaipeiOpacityMode = (value?: TaipeiOpacitySetting): TaipeiOpacityMode =>
    value === 'opaque' || value === 1 ? 'opaque' : 'preset';

export const resolveTaipeiOpacity = (value: TaipeiOpacitySetting | undefined, preset: number): number =>
    getTaipeiOpacityMode(value) === 'opaque' ? 1 : preset;

export const getTaipeiOpacityOptions = (t: TFunction): Record<TaipeiOpacityMode, string> => ({
    preset: t('panel.details.taipeiOpacity.preset'),
    opaque: t('panel.details.taipeiOpacity.opaque'),
});

export type TaipeiArrowOpacityMode = 'lightRail' | 'railway' | 'opaque';

export const TAIPEI_ARROW_OPACITY_VALUES: Record<TaipeiArrowOpacityMode, number> = {
    lightRail: 0.45,
    railway: 0.25,
    opaque: 1,
};

export const isTaipeiArrowOpacityMode = (value: unknown): value is TaipeiArrowOpacityMode =>
    value === 'lightRail' || value === 'railway' || value === 'opaque';

export const resolveTaipeiArrowOpacity = (value?: TaipeiArrowOpacityMode): number =>
    TAIPEI_ARROW_OPACITY_VALUES[isTaipeiArrowOpacityMode(value) ? value : 'railway'];

export const getTaipeiArrowOpacityOptions = (t: TFunction): Record<TaipeiArrowOpacityMode, string> => ({
    lightRail: t('panel.details.taipeiOpacity.lightRail'),
    railway: t('panel.details.taipeiOpacity.railway'),
    opaque: t('panel.details.taipeiOpacity.opaque'),
});

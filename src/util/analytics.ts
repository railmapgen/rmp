import rmgRuntime from '@railmapgen/rmg-runtime';
import { graphToWorldPixel, MAP_COMMON_ZOOM, MAP_TILE_SIZE } from '../map/map-config';
import { MAP_ROUTING, sourceForTile } from '../map/map-routing';
import { type AccountState, getSubscriptionTier } from '../redux/account/account-slice';
import { pointerPosToSVGCoord } from './helpers';

export type PaywallGate =
    | 'line_path_policy'
    | 'line_style'
    | 'parallel_lines'
    | 'master_node'
    | 'generic_style_layers'
    | 'random_station_names'
    | 'semantic_translation'
    | 'batch_edit'
    | 'map_style'
    | 'cloud_images'
    | 'export_watermark'
    | 'export_large_png'
    | 'timeline_overlay'
    | 'timeline_unavailable_lines'
    | 'timeline_video_fps'
    | 'timeline_video_resolution'
    | 'timeline_video_watermark';

type UserPropertyValue = string | number | boolean | null;
type RuntimeWithUserAnalytics = typeof rmgRuntime & {
    setUserId?: (userId: string | null) => void;
    setUserProperties?: (properties: Record<string, UserPropertyValue>) => void;
};

export const syncRmpAnalyticsUser = (account: Pick<AccountState, 'state' | 'activeSubscriptions' | 'analyticsId'>) => {
    if (typeof rmgRuntime.isAllowAnalytics !== 'function' || !rmgRuntime.isAllowAnalytics()) return;

    const runtime = rmgRuntime as RuntimeWithUserAnalytics;
    const subscriptionTier = getSubscriptionTier(account.activeSubscriptions);
    runtime.setUserId?.(account.state === 'logged-out' ? null : (account.analyticsId ?? null));
    runtime.setUserProperties?.({
        account_state: account.state,
        subscription_tier: subscriptionTier,
    });
};

/**
 * Resolves the current viewport center to a coarse configured tile region ID
 * (or `'uncovered'`). Never returns or emits geographic coordinates.
 */
export const resolveViewportMapRegion = (
    svgViewBoxMin: { x: number; y: number },
    svgViewBoxZoom: number,
    canvasWidth: number,
    canvasHeight: number
): string => {
    const centerGraph = pointerPosToSVGCoord(canvasWidth / 2, canvasHeight / 2, svgViewBoxZoom, svgViewBoxMin);
    const worldPixel = graphToWorldPixel(centerGraph);
    const tileX = Math.floor(worldPixel.x / MAP_TILE_SIZE);
    const tileY = Math.floor(worldPixel.y / MAP_TILE_SIZE);
    return sourceForTile(MAP_ROUTING, MAP_COMMON_ZOOM, tileX, tileY)?.id ?? 'uncovered';
};

import type { LiveViewport } from '../redux/viewport/viewport-slice';
import { getViewpointSize } from '../util/helpers';
import { ByteLru } from './byte-lru';
import {
    graphToWorldPixel,
    isMapZoomed,
    MAP_BUNDLE_CACHE_MAX_BYTES,
    MAP_BUNDLE_SIDES,
    MAP_COMMON_ZOOM,
    MAP_MAX_FETCHES,
    MAP_RASTER_IDLE_DELAY_MS,
    MAP_RASTER_TILE_SIZE,
    MAP_SOURCE_TTL_MS,
    MAP_TILE_BUFFER,
    MAP_TILE_CACHE_MAX_BYTES,
    MAP_TILE_CACHE_MAX_ENTRIES,
    MAP_TILE_SIZE,
    MAP_WORLD_PIXELS_PER_GRAPH_UNIT,
    worldPixelToGraph,
} from './map-config';
import {
    createMapAttribution,
    normalizeMapAttribution,
    positionMapAttribution,
    setMapAttributionText,
} from './map-attribution';
import { getMapStyleCacheKey, mapRasterCache, MapRasterCacheApi, MapSourceSession } from './map-raster-cache';
import { createMapRasterizer, MapRasterizer } from './map-rasterizer';
import { MapRegionSource, MapRouting, ownersForTile } from './map-routing';
import { mergeSvgTileTemplates } from './merge-svg-tiles';
import {
    AvailabilityIndex,
    BundleAddress,
    BundleFormat,
    hasAvailableTile,
    ParsedBundle,
    parseAvailability,
    parseBundle,
} from './tile-format';

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';

export type MapLevelName = 'overview' | 'zoomed';

/**
 * A level is described by separate availability and bundle indexes so the
 * client can rule out empty tiles without downloading their binary bundles.
 */
interface MapLevelManifest {
    name: MapLevelName;
    zoom: number;
    bundleFormat: BundleFormat;
    bundleIndex: string;
    bundleTemplate: string;
    availability: string;
    tileBounds: { minX: number; minY: number; maxX: number; maxY: number };
}

/**
 * Models only the manifest fields that affect placement and loading. Version 3's
 * `defaultStyle` is deliberately not consumed because RMP owns the stylesheet
 * embedded in both its live canvas and exported SVG.
 */
interface MapManifest {
    formatVersion: number;
    projection: { name: string; tileSize: number };
    levels: MapLevelManifest[];
    attribution: string;
}

/** The bundle index lists only files actually published for a sparse level. */
interface BundleIndexEntry {
    side: number;
    x: number;
    y: number;
}

interface MapLevel extends MapLevelManifest {
    // Parsed lookup structures are kept with the manifest to prevent cross-level coordinate mistakes.
    availabilityIndex: AvailabilityIndex;
    bundles: Map<string, BundleIndexEntry>;
}

interface LoadedMapSource extends MapRegionSource {
    attribution: string;
    manifestUrl: URL;
    levels: Record<MapLevelName, MapLevel>;
    session: MapSourceSession;
}

interface TileSourceRequest {
    source: LoadedMapSource;
    level: MapLevel;
    address: BundleAddress;
    url: string;
}

interface TileRequest {
    key: string;
    levelName: MapLevelName;
    zoom: number;
    x: number;
    y: number;
    /** Canonical ordered list of ready, available sources for this tile (primary first, then overlays). */
    sources: readonly TileSourceRequest[];
    /** Stable signature of participating sources (e.g. "1" or "1+6") used to detect in-place upgrades. */
    signature: string;
}

/** Queued promises retain their own resolvers because some tasks wait before fetch even starts. */
interface FetchQueueEntry<T> {
    task: () => Promise<T>;
    resolve: (value: T) => void;
    reject: (reason: unknown) => void;
}

interface MountedTile {
    request: TileRequest;
    svg: SVGSVGElement;
    partialFailure?: boolean;
    rasterCacheRevision?: number;
    rasterUnavailable?: boolean;
    raster?: SVGImageElement;
    rasterUrl?: string;
    rasterReady?: boolean;
}

interface MountQueueEntry {
    generation: number;
    request: TileRequest;
    tile: SVGSVGElement;
    partialFailure: boolean;
}

export interface MapTileControllerOptions {
    /**
     * This root is owned imperatively for the controller's entire lifetime.
     * React must not mount children inside it because level switches and dispose
     * intentionally replace all of its children.
     */
    root: SVGGElement;
    routing: MapRouting;
    getViewportSize: () => { width: number; height: number };
    onLoadingChange?: (loading: boolean, progress?: MapLoadingProgress) => void;
    onSourceError?: (source: MapRegionSource, error: unknown) => void;
    fetch?: typeof globalThis.fetch;
    styleCss?: string;
    rasterCache?: MapRasterCacheApi | null;
    rasterizer?: MapRasterizer | null;
    rasterEnabled?: boolean;
    /** Retain detailed geometry at every viewport scale, as required by Timeline. */
    forceDetailed?: boolean;
    rasterIdleDelayMs?: number;
    now?: () => number;
}

/**
 * Counts visible tile outcomes instead of bundle downloads. A bundle can serve
 * several tiles or come from cache, so network request counts do not describe
 * how much of the current viewport is ready to display.
 */
export interface MapLoadingProgress {
    completed: number;
    total: number;
}

export interface MapOptimizationProgress {
    optimized: number;
    total: number;
}

/** Graph-coordinate bounds used when the export viewport is larger than the live editor viewport. */
export interface MapRenderBounds {
    xMin: number;
    yMin: number;
    xMax: number;
    yMax: number;
}

/**
 * Bundle maps are already scoped to one level, so zoom is intentionally omitted
 * from this key. Using the same encoding for index creation and lookup prevents
 * subtle disagreement over bundle coordinates.
 */
const bundleAddressKey = (address: Pick<BundleAddress, 'side' | 'x' | 'y'>) =>
    `${address.side}/${address.x}/${address.y}`;

/**
 * Requires exactly one level instead of accepting the first match. Duplicate or
 * incomplete manifests would otherwise produce order-dependent rendering.
 */
const requireLevel = (manifest: MapManifest, name: MapLevelName): MapLevelManifest => {
    const matches = manifest.levels.filter(level => level.name === name);
    if (matches.length !== 1) throw new Error(`Expected exactly one ${name} level`);
    const level = matches[0];
    if (
        !Number.isInteger(level.zoom) ||
        (level.bundleFormat !== 'RMPB1' && level.bundleFormat !== 'RMPB2') ||
        typeof level.bundleIndex !== 'string' ||
        typeof level.bundleTemplate !== 'string' ||
        typeof level.availability !== 'string'
    ) {
        throw new Error(`Invalid ${name} level`);
    }
    const bounds = level.tileBounds;
    if (!bounds || ![bounds.minX, bounds.minY, bounds.maxX, bounds.maxY].every(Number.isInteger)) {
        throw new Error(`Invalid ${name} tile bounds`);
    }
    return level;
};

/**
 * Connects an exported clone back to the controller that owns its live source
 * layer. DOM cloning cannot copy controller state, while rebuilding a second
 * controller would discard warmed indexes, in-flight requests, and parsed tile
 * caches precisely when a potentially large export needs them most.
 */
const controllersByRoot = new WeakMap<SVGGElement, MapTileController>();

/**
 * Replaces the map content in an export clone with tiles covering its full bounds.
 *
 * The source identifies the live controller; the target remains detached from
 * that controller's normal reconciliation, so preparing an export cannot pan the
 * editor or retain off-screen tiles in the interactive canvas.
 */
export const renderMapLayerForExport = (
    source: SVGGElement,
    target: SVGGElement,
    bounds: MapRenderBounds
): Promise<void> => {
    const controller = controllersByRoot.get(source);
    if (!controller) throw new Error('Map tile controller is not available for export');
    return controller.renderForExport(target, bounds);
};

/** Returns a snapshot of rasterized tiles in the current live viewport. */
export const getMapOptimizationProgress = (root: SVGGElement | null): MapOptimizationProgress => {
    const controller = root ? controllersByRoot.get(root) : undefined;
    return controller?.getOptimizationProgress() ?? { optimized: 0, total: 0 };
};

/**
 * Imperatively streams sparse map tiles into an SVG layer.
 *
 * React owns the stable layer boundary and style element; this controller owns
 * high-frequency visibility calculation, bounded network/cache work, and tile
 * DOM beneath that boundary. Keeping those lifecycles separate avoids rerendering
 * the editor tree on every viewport frame.
 */
export class MapTileController {
    private readonly fetcher: typeof globalThis.fetch;
    private readonly abortController = new AbortController();
    private readonly tileRoot: SVGGElement;
    private readonly attribution: SVGGElement;

    /**
     * Bundles avoid repeated network/parse work; tile templates avoid repeated
     * UTF-8 and SVG parsing. Templates are never mounted directly because one
     * DOM node cannot represent the same cached tile in multiple mount cycles.
     */
    private readonly bundleCache = new ByteLru<ParsedBundle>(MAP_BUNDLE_CACHE_MAX_BYTES);
    private readonly tileCache = new ByteLru<SVGSVGElement>(MAP_TILE_CACHE_MAX_BYTES, MAP_TILE_CACHE_MAX_ENTRIES);
    private rasterCache: MapRasterCacheApi | undefined;
    private rasterizer: MapRasterizer | undefined;
    private shouldCreateRasterizer: boolean;
    private readonly rasterIdleDelayMs: number;
    private readonly now: () => number;

    // A cache only helps completed work; these maps also deduplicate concurrent requests for the same resource.
    private readonly bundleRequests = new Map<string, Promise<ParsedBundle>>();
    private readonly tileRequests = new Map<string, Promise<SVGSVGElement>>();
    private readonly rasterRequests = new Map<string, Promise<Blob | null | undefined>>();

    // Fetches are queued globally across indexes and tile bundles to cap bursts caused by fast pans.
    private readonly fetchQueue: FetchQueueEntry<unknown>[] = [];

    /**
     * `desired` is recalculated from the latest viewport. The other collections
     * track which desired tiles are mounted, still loading, or definitively
     * finished (including failures), allowing a level switch to terminate even
     * when an individual tile cannot be loaded.
     */
    private readonly nodes = new Map<string, MountedTile>();
    private readonly pending = new Map<string, string>();
    private readonly settled = new Map<string, string>();
    private desired = new Map<string, TileRequest>();
    private readonly sources = new Map<number, LoadedMapSource>();
    private readonly sourceRequests = new Map<number, Promise<LoadedMapSource>>();
    private readonly sourceFailures = new Map<number, unknown>();
    private readonly sourceAttributions = new Set<string>();
    private visibleOwnerIds = new Set<number>();
    private viewport: LiveViewport | undefined;
    private activeLevel: MapLevelName | undefined;
    private activeFetches = 0;

    /**
     * Network promises may outlive a viewport or level. Capturing this generation
     * at request time prevents stale completions from mounting into the new level.
     */
    private generation = 0;

    // Rendering and DOM insertion are independently batched to one write per animation frame.
    private renderFrame: number | undefined;
    private mountFrame: number | undefined;
    private mountQueue: MountQueueEntry[] = [];
    private rasterTimer: ReturnType<typeof setTimeout> | undefined;
    private styleCss: string;
    private styleKey: string;
    private rasterEnabled: boolean;
    private rasterRevision = 0;
    private rasterWorkActive = false;
    private rasterRescheduleRequested = false;
    private interactionActive = false;
    private lastActivityAt = 0;
    private disposed = false;
    private switching = false;
    private initialized = false;
    private initialization: Promise<void> | undefined;

    constructor(private readonly options: MapTileControllerOptions) {
        this.fetcher = options.fetch ?? globalThis.fetch.bind(globalThis);
        this.rasterCache = options.rasterCache === undefined ? mapRasterCache : (options.rasterCache ?? undefined);
        this.rasterizer = options.rasterizer ?? undefined;
        this.shouldCreateRasterizer = options.rasterizer === undefined;
        this.rasterIdleDelayMs = options.rasterIdleDelayMs ?? MAP_RASTER_IDLE_DELAY_MS;
        this.now = options.now ?? Date.now;
        this.styleCss = options.styleCss ?? '';
        this.styleKey = getMapStyleCacheKey(this.styleCss);
        this.rasterEnabled = options.rasterEnabled ?? true;
        this.tileRoot = document.createElementNS(SVG_NAMESPACE, 'g');
        this.tileRoot.dataset.mapTiles = '';
        this.attribution = createMapAttribution();

        // The basemap is visual context; editor gestures must continue to target the SVG interaction layer above it.
        options.root.style.pointerEvents = 'none';
        options.root.append(this.tileRoot, this.attribution);
        controllersByRoot.set(options.root, this);
    }

    /** Starts the regional source loader at the latest viewport and shares that work with export. */
    initialize() {
        this.initialization ??= this.initializeOnce();
        return this.initialization;
    }

    /** Loads only sources owned by the initial viewport; later pans discover additional regions lazily. */
    private async initializeOnce() {
        this.initialized = true;
        this.setLoading(true);
        if (!this.viewport) {
            this.setLoading(false);
            return;
        }
        this.switchLevel(this.getLevel());
        const requests = this.reconcileVisibleTiles();
        await Promise.allSettled(requests);
        if (!this.disposed) this.reconcileVisibleTiles();
    }

    private getLevel(): MapLevelName {
        return this.options.forceDetailed || (this.viewport && isMapZoomed(this.viewport.zoom)) ? 'zoomed' : 'overview';
    }

    /**
     * Accepts every transient viewport frame because Redux only receives settled
     * pan/zoom state. The latest frame controls both level choice and tile range.
     */
    updateViewport(viewport: LiveViewport) {
        if (this.disposed) return;
        this.markRasterActivity();
        this.viewport = viewport;

        // Attribution must follow even before tile metadata is ready, because viewport updates are independent of loading.
        this.positionAttribution(viewport);
        if (this.initialized) {
            const target = this.getLevel();
            if (target !== this.activeLevel) this.switchLevel(target);
        }
        this.scheduleRender();
    }

    updateStyle(styleCss: string) {
        if (this.disposed || styleCss === this.styleCss) return;
        this.styleCss = styleCss;
        this.styleKey = getMapStyleCacheKey(styleCss);
        this.rasterRevision += 1;
        this.rasterRequests.clear();
        // A failed raster is scoped by the style cache key, so a new style may try again.
        this.showAllSvgTiles(true);
        this.markRasterActivity();
    }

    setInteractionActive(active: boolean) {
        if (this.disposed || active === this.interactionActive) return;
        this.interactionActive = active;
        this.markRasterActivity();
    }

    setRasterEnabled(enabled: boolean) {
        if (this.disposed || enabled === this.rasterEnabled) return;
        this.rasterEnabled = enabled;
        this.rasterRevision += 1;
        this.rasterRequests.clear();
        if (this.rasterTimer !== undefined) clearTimeout(this.rasterTimer);
        this.rasterTimer = undefined;

        if (!enabled) {
            // Disabling is expected to restore editable SVG immediately, even
            // when a raster render or cache lookup is still finishing.
            this.rasterRescheduleRequested = false;
            this.showAllSvgTiles();
            return;
        }
        this.markRasterActivity();
    }

    getOptimizationProgress(): MapOptimizationProgress {
        let optimized = 0;
        for (const key of this.desired.keys()) {
            if (this.nodes.get(key)?.rasterReady) optimized += 1;
        }
        return { optimized, total: this.desired.size };
    }

    /**
     * Populates a detached export layer without changing the live desired set.
     *
     * Export expands the cloned SVG to graph bounds that are commonly much
     * larger than the editor viewport. Loading those tiles through the normal
     * viewport path would visibly pan the editor and then require another load
     * to restore it. A detached target can instead reuse the same metadata and
     * caches while keeping its DOM lifecycle independent.
     */
    async renderForExport(target: SVGGElement, bounds: MapRenderBounds) {
        if (![bounds.xMin, bounds.yMin, bounds.xMax, bounds.yMax].every(Number.isFinite)) {
            throw new Error('Invalid map export bounds');
        }
        if (bounds.xMax <= bounds.xMin || bounds.yMax <= bounds.yMin) {
            throw new Error('Map export bounds must have positive dimensions');
        }

        await this.initialize();
        if (this.disposed) return;

        /**
         * A single export must not mix overview and detailed geometry. The
         * freshest viewport chooses the same level the live renderer is about
         * to show, even if its coalesced animation frame has not run yet.
         */
        const levelName = this.getLevel();
        const sourceConfigs = this.getSourcesForBounds(levelName, bounds, 0);
        await Promise.allSettled(sourceConfigs.map(source => this.ensureSource(source)));
        if (this.disposed) return;
        const requests = this.getTilesForSources(levelName, bounds, 0, sourceConfigs);
        const tiles = await Promise.all(
            [...requests.values()].map(async request => {
                try {
                    const { tile } = await this.loadCompositeTile(request);
                    this.positionTile(tile, request);
                    return tile;
                } catch (error) {
                    // One unavailable/corrupt tile should match live rendering semantics rather than cancel the whole export.
                    console.error(`Map export tile failed: ${request.key}`, error);
                    return undefined;
                }
            })
        );
        if (this.disposed) return;

        const tileRoot = document.createElementNS(SVG_NAMESPACE, 'g');
        tileRoot.dataset.mapTiles = '';
        tileRoot.append(...tiles.filter((tile): tile is SVGSVGElement => tile !== undefined));

        // Clone attribution only after initialization has supplied the manifest text.
        const attribution = this.attribution.cloneNode(true) as SVGGElement;
        target.replaceChildren(tileRoot, attribution);
    }

    /**
     * Makes teardown terminal for active fetches, queued fetches, animation
     * frames, and owned DOM. This matters when the map is disabled while
     * initialization or tile decoding is still in flight.
     */
    dispose() {
        this.disposed = true;
        this.generation += 1;
        this.abortController.abort();
        const abortError = new DOMException('Map tile controller disposed', 'AbortError');

        // AbortController only rejects requests that already started; queued tasks need an explicit terminal result.
        for (const entry of this.fetchQueue.splice(0)) entry.reject(abortError);
        if (this.renderFrame !== undefined) cancelAnimationFrame(this.renderFrame);
        if (this.mountFrame !== undefined) cancelAnimationFrame(this.mountFrame);
        if (this.rasterTimer !== undefined) clearTimeout(this.rasterTimer);
        this.renderFrame = undefined;
        this.mountFrame = undefined;
        this.rasterTimer = undefined;
        this.mountQueue = [];
        this.clearMountedTiles();
        this.pending.clear();
        this.desired.clear();
        this.sources.clear();
        this.sourceRequests.clear();
        this.sourceFailures.clear();
        this.visibleOwnerIds.clear();
        this.bundleCache.clear();
        this.tileCache.clear();
        this.rasterRequests.clear();
        this.rasterizer?.dispose();
        this.rasterizer = undefined;
        this.shouldCreateRasterizer = false;
        this.rasterRescheduleRequested = false;
        this.options.root.replaceChildren();
        if (controllersByRoot.get(this.options.root) === this) controllersByRoot.delete(this.options.root);
    }

    /** Memoizes one regional metadata load and reports its failure without probing another owner. */
    private ensureSource(source: MapRegionSource): Promise<LoadedMapSource> {
        const loaded = this.sources.get(source.ownerId);
        if (loaded) return Promise.resolve(loaded);
        const existing = this.sourceRequests.get(source.ownerId);
        if (existing) return existing;
        if (this.sourceFailures.has(source.ownerId)) {
            return Promise.reject(this.sourceFailures.get(source.ownerId));
        }

        const request = this.loadSource(source)
            .then(result => {
                if (this.disposed) return result;
                this.sources.set(source.ownerId, result);
                this.sourceAttributions.add(normalizeMapAttribution(result.attribution));
                setMapAttributionText(this.attribution, [...this.sourceAttributions].sort().join(' · '));
                return result;
            })
            .catch(error => {
                if (!this.disposed) {
                    this.sourceFailures.set(source.ownerId, error);
                    this.options.onSourceError?.(source, error);
                }
                throw error;
            })
            .finally(() => {
                if (!this.disposed) this.scheduleRender();
            });
        this.sourceRequests.set(source.ownerId, request);
        return request;
    }

    /** Loads and validates both fixed levels from one regional origin under its own source epoch. */
    private async loadSource(source: MapRegionSource): Promise<LoadedMapSource> {
        const manifestUrl = new URL('manifest.json', `${source.origin}/`);
        let session = await this.loadSourceSession(manifestUrl.href);
        const manifest = await this.enqueueFetch(() => this.fetchJson<MapManifest>(manifestUrl, session));
        if (manifest.formatVersion !== 3 || !Array.isArray(manifest.levels)) {
            throw new Error(`Map manifest format version must be 3 for ${source.id}`);
        }
        if (manifest.projection?.name !== 'WebMercatorQuad' || manifest.projection.tileSize !== MAP_TILE_SIZE) {
            throw new Error(`Unsupported map projection or tile size for ${source.id}`);
        }
        const overviewManifest = requireLevel(manifest, 'overview');
        const zoomedManifest = requireLevel(manifest, 'zoomed');
        if (overviewManifest.zoom !== this.options.routing.ownerZoom || zoomedManifest.zoom !== MAP_COMMON_ZOOM) {
            throw new Error(`Unsupported map level zoom for ${source.id}`);
        }
        const [overview, zoomed] = await Promise.all([
            this.loadLevel(overviewManifest, manifestUrl, session),
            this.loadLevel(zoomedManifest, manifestUrl, session),
        ]);
        session = await this.confirmSourceSession(session);
        return { ...source, manifestUrl, levels: { overview, zoomed }, session, attribution: manifest.attribution };
    }

    /**
     * Cross-checks separately published indexes before combining them. A level
     * must never use availability or bundle coordinates generated for another
     * name or zoom, even if each file is valid by itself.
     */
    private async loadLevel(level: MapLevelManifest, manifestUrl: URL, session: MapSourceSession): Promise<MapLevel> {
        const [availabilityIndex, bundleIndex] = await Promise.all([
            this.enqueueFetch(() => this.fetchArrayBuffer(new URL(level.availability, manifestUrl), session)).then(
                parseAvailability
            ),
            this.enqueueFetch(() =>
                this.fetchJson<{ formatVersion: number; level: string; zoom: number; bundles: BundleIndexEntry[] }>(
                    new URL(level.bundleIndex, manifestUrl),
                    session
                )
            ),
        ]);
        if (availabilityIndex.zoom !== level.zoom) {
            throw new Error(`Availability zoom ${availabilityIndex.zoom} does not match level ${level.zoom}`);
        }
        if (
            bundleIndex.formatVersion !== 1 ||
            bundleIndex.level !== level.name ||
            bundleIndex.zoom !== level.zoom ||
            !Array.isArray(bundleIndex.bundles)
        ) {
            throw new Error(`Invalid bundle index for ${level.name}`);
        }
        const bundles = new Map<string, BundleIndexEntry>();
        for (const entry of bundleIndex.bundles) {
            // Accept only bundle shapes the resolver knows how to address; silently accepting another size loses tiles.
            if (
                !(MAP_BUNDLE_SIDES as readonly number[]).includes(entry.side) ||
                (level.bundleFormat === 'RMPB1' && entry.side > 8) ||
                !Number.isInteger(entry.x) ||
                !Number.isInteger(entry.y)
            ) {
                throw new Error(`Invalid bundle index entry for ${level.name}`);
            }
            const key = bundleAddressKey(entry);
            if (bundles.has(key)) throw new Error(`Duplicate bundle index entry for ${level.name}`);
            bundles.set(key, entry);
        }
        return { ...level, availabilityIndex, bundles };
    }

    /** Coalesces high-frequency viewport changes before doing visibility math. */
    private scheduleRender() {
        if (!this.initialized || !this.viewport || this.renderFrame !== undefined || this.disposed) return;

        // Pan events can outpace paint; coalescing them avoids calculating visibility for viewports never shown.
        this.renderFrame = requestAnimationFrame(() => {
            this.renderFrame = undefined;
            this.render();
        });
    }

    /**
     * Re-evaluates the level inside the scheduled frame because the viewport may
     * have crossed the threshold after that frame was requested.
     */
    private render() {
        if (!this.initialized || !this.viewport || this.disposed) return;
        const target = this.getLevel();
        if (target !== this.activeLevel) this.switchLevel(target);
        void Promise.allSettled(this.reconcileVisibleTiles());
    }

    /** Invalidates all level-specific async and DOM state before accepting tiles from a new source level. */
    private switchLevel(level: MapLevelName) {
        // Overlapping coordinates still refer to different source geometry, so nodes cannot be reused across levels.
        this.generation += 1;
        this.rasterRevision += 1;
        this.activeLevel = level;
        this.clearMountedTiles();
        this.pending.clear();
        this.settled.clear();
        this.desired.clear();
        this.mountQueue = [];
        this.tileRoot.replaceChildren();
        this.switching = true;
        this.setLoading(true);
    }

    /** Starts metadata for visible owners, then reconciles every source that is already ready. */
    private reconcileVisibleTiles(): Promise<LoadedMapSource>[] {
        if (!this.viewport || !this.activeLevel || this.disposed) return [];
        const size = this.options.getViewportSize();
        const graphBounds = getViewpointSize(this.viewport, this.viewport.zoom, size.width, size.height);
        const sourceConfigs = this.getSourcesForBounds(this.activeLevel, graphBounds, MAP_TILE_BUFFER);
        this.visibleOwnerIds = new Set(sourceConfigs.map(source => source.ownerId));
        const sourceLoads: Promise<LoadedMapSource>[] = [];
        for (const source of sourceConfigs) {
            if (!this.sources.has(source.ownerId) && !this.sourceFailures.has(source.ownerId)) {
                sourceLoads.push(this.ensureSource(source));
            }
        }
        const nextDesired = this.getTilesForSources(this.activeLevel, graphBounds, MAP_TILE_BUFFER, sourceConfigs);
        this.syncVisibleTiles(nextDesired);
        return sourceLoads;
    }

    /**
     * Reconciles against existing nodes rather than rebuilding every visible
     * tile on a pan. Retaining overlap reduces DOM churn and prevents avoidable
     * flashes while only the newly exposed edge is loading.
     */
    private syncVisibleTiles(nextDesired: Map<string, TileRequest>) {
        this.desired = nextDesired;
        for (const [key, node] of this.nodes) {
            if (!nextDesired.has(key)) {
                this.removeMountedTile(node);
                this.nodes.delete(key);
            }
        }
        for (const key of [...this.settled.keys()]) {
            if (!nextDesired.has(key)) this.settled.delete(key);
        }
        for (const key of [...this.pending.keys()]) {
            if (!nextDesired.has(key)) this.pending.delete(key);
        }
        for (const request of nextDesired.values()) {
            const mounted = this.nodes.get(request.key);
            if (mounted && mounted.request.signature === request.signature) {
                this.settled.set(request.key, request.signature);
                continue;
            }
            if (this.settled.get(request.key) === request.signature) continue;
            this.settled.delete(request.key);
            if (this.pending.get(request.key) !== request.signature) {
                this.requestTile(request);
            }
        }
        this.maybeFinishSwitch();
    }

    /** Returns the global logical tile range intersecting graph bounds at one fixed source level. */
    private getTileRangeForBounds(zoom: number, graphBounds: MapRenderBounds, buffer: number) {
        const worldMin = graphToWorldPixel({ x: graphBounds.xMin, y: graphBounds.yMin });
        const worldMax = graphToWorldPixel({ x: graphBounds.xMax, y: graphBounds.yMax });
        const factor = 2 ** (MAP_COMMON_ZOOM - zoom);
        const commonTileSize = MAP_TILE_SIZE * factor;
        const maximum = 2 ** zoom - 1;
        const range = {
            minX: Math.max(0, Math.floor(worldMin.x / commonTileSize) - buffer),
            maxX: Math.min(maximum, Math.floor(worldMax.x / commonTileSize) + buffer),
            minY: Math.max(0, Math.floor(worldMin.y / commonTileSize) - buffer),
            maxY: Math.min(maximum, Math.floor(worldMax.y / commonTileSize) + buffer),
        };
        return range.minX <= range.maxX && range.minY <= range.maxY ? range : undefined;
    }

    /** Scans the compact z8 routing grid before any per-region metadata or bundle request is made. */
    private getSourcesForBounds(levelName: MapLevelName, graphBounds: MapRenderBounds, buffer: number) {
        const zoom = levelName === 'overview' ? this.options.routing.ownerZoom : MAP_COMMON_ZOOM;
        const range = this.getTileRangeForBounds(zoom, graphBounds, buffer);
        if (!range) return [];
        const divisor = 2 ** (zoom - this.options.routing.ownerZoom);
        const ownerWidth = 2 ** this.options.routing.ownerZoom;
        const ownerIds = new Set<number>();
        const minOwnerX = Math.floor(range.minX / divisor);
        const maxOwnerX = Math.floor(range.maxX / divisor);
        const minOwnerY = Math.floor(range.minY / divisor);
        const maxOwnerY = Math.floor(range.maxY / divisor);
        for (let ownerY = minOwnerY; ownerY <= maxOwnerY; ownerY += 1) {
            for (let ownerX = minOwnerX; ownerX <= maxOwnerX; ownerX += 1) {
                const cellIndex = ownerY * ownerWidth + ownerX;
                const primaryOwnerId = this.options.routing.owners[cellIndex] ?? 0;
                if (primaryOwnerId === 0) continue;
                ownerIds.add(primaryOwnerId);
                const overlayOwnerIds = this.options.routing.overlays.get(cellIndex);
                if (overlayOwnerIds) {
                    for (const overlayOwnerId of overlayOwnerIds) ownerIds.add(overlayOwnerId);
                }
            }
        }
        return [...ownerIds]
            .sort((left, right) => left - right)
            .map(ownerId => {
                const source = this.options.routing.regions.get(ownerId);
                if (!source) throw new Error(`Unknown regional map owner ${ownerId}`);
                return source;
            });
    }

    /** Combines owner-selected, successfully initialized sources into one logical desired set. */
    private getTilesForSources(
        levelName: MapLevelName,
        graphBounds: MapRenderBounds,
        buffer: number,
        sourceConfigs: readonly MapRegionSource[]
    ) {
        const zoom = levelName === 'overview' ? this.options.routing.ownerZoom : MAP_COMMON_ZOOM;
        const range = this.getTileRangeForBounds(zoom, graphBounds, buffer);
        if (!range) return new Map<string, TileRequest>();

        const loadedByOwnerId = new Map<number, { source: LoadedMapSource; level: MapLevel }>();
        let minX = Number.POSITIVE_INFINITY;
        let maxX = Number.NEGATIVE_INFINITY;
        let minY = Number.POSITIVE_INFINITY;
        let maxY = Number.NEGATIVE_INFINITY;

        for (const sourceConfig of sourceConfigs) {
            const source = this.sources.get(sourceConfig.ownerId);
            if (!source) continue;
            const level = source.levels[levelName];
            loadedByOwnerId.set(source.ownerId, { source, level });
            const bounds = level.tileBounds;
            minX = Math.min(minX, Math.max(bounds.minX, range.minX));
            maxX = Math.max(maxX, Math.min(bounds.maxX, range.maxX));
            minY = Math.min(minY, Math.max(bounds.minY, range.minY));
            maxY = Math.max(maxY, Math.min(bounds.maxY, range.maxY));
        }
        if (loadedByOwnerId.size === 0 || minX > maxX || minY > maxY) {
            return new Map<string, TileRequest>();
        }

        const desired = new Map<string, TileRequest>();
        for (let y = minY; y <= maxY; y += 1) {
            for (let x = minX; x <= maxX; x += 1) {
                const ownerIds = ownersForTile(this.options.routing, zoom, x, y);
                if (ownerIds.length === 0) continue;
                const tileSources: TileSourceRequest[] = [];
                for (const ownerId of ownerIds) {
                    const loaded = loadedByOwnerId.get(ownerId);
                    if (!loaded) continue;
                    const { source, level } = loaded;
                    const bounds = level.tileBounds;
                    if (x < bounds.minX || x > bounds.maxX || y < bounds.minY || y > bounds.maxY) continue;
                    if (!hasAvailableTile(level.availabilityIndex, x, y)) continue;
                    const bundle = this.resolveBundle(source, level, x, y);
                    if (!bundle) {
                        console.error(`Available tile has no bundle: ${zoom}/${x}/${y}`);
                        continue;
                    }
                    tileSources.push({ source, level, ...bundle });
                }
                if (tileSources.length === 0) continue;
                const key = `${zoom}/${x}/${y}`;
                const signature = tileSources.map(item => item.source.ownerId).join('+');
                desired.set(key, { key, levelName, zoom, x, y, sources: tileSources, signature });
            }
        }
        return desired;
    }

    /**
     * Resolves only bundles declared by the index; deriving a plausible URL is
     * not enough at sparse dataset boundaries where that file may not exist.
     */
    private resolveBundle(source: LoadedMapSource, level: MapLevel, x: number, y: number) {
        // `MAP_BUNDLE_SIDES` is largest-first so dense areas are served with fewer requests.
        for (const side of MAP_BUNDLE_SIDES) {
            const address = { zoom: level.zoom, side, x: Math.floor(x / side), y: Math.floor(y / side) };
            if (!level.bundles.has(bundleAddressKey(address))) continue;
            const relative = level.bundleTemplate
                .replace('{side}', String(side))
                .replace('{x}', String(address.x))
                .replace('{y}', String(address.y));
            return { address, url: new URL(relative, source.manifestUrl).href };
        }
        return undefined;
    }

    /**
     * Mounts the authoritative SVG independently from optional raster-cache work,
     * while capturing the generation and source signature so stale completions
     * cannot overwrite newer geometry or upgraded composite tiles.
     */
    private requestTile(request: TileRequest) {
        const generation = this.generation;
        const signature = request.signature;
        this.pending.set(request.key, signature);
        this.loadCompositeTile(request)
            .then(({ tile, partialFailure }) => {
                if (this.disposed || generation !== this.generation) return;
                if (this.desired.get(request.key)?.signature !== signature) {
                    if (this.pending.get(request.key) === signature) this.pending.delete(request.key);
                    return;
                }

                this.positionTile(tile, request);
                this.mountQueue.push({ generation, request, tile, partialFailure });
                this.scheduleMount();
            })
            .catch(error => {
                if (this.disposed || generation !== this.generation) return;
                if (this.desired.get(request.key)?.signature !== signature) {
                    if (this.pending.get(request.key) === signature) this.pending.delete(request.key);
                    return;
                }
                console.error(`Map tile failed: ${request.key}`, error);
                if (this.pending.get(request.key) === signature) this.pending.delete(request.key);

                // A failed desired tile is terminal for this switch; otherwise the loading state could remain forever.
                this.settled.set(request.key, signature);
                this.maybeFinishSwitch();
            });
    }

    /** Batches decoded tiles into a single live-DOM mutation and rechecks relevance at the last possible moment. */
    private scheduleMount() {
        if (this.mountFrame !== undefined) return;
        this.mountFrame = requestAnimationFrame(() => {
            this.mountFrame = undefined;

            // A fragment turns a burst of completed requests into one mutation of the live SVG tree.
            const fragment = document.createDocumentFragment();
            for (const item of this.mountQueue.splice(0)) {
                const { generation, request, tile, partialFailure } = item;
                if (generation !== this.generation) continue;
                if (this.desired.get(request.key)?.signature !== request.signature) {
                    if (this.pending.get(request.key) === request.signature) this.pending.delete(request.key);
                    continue;
                }
                const existing = this.nodes.get(request.key);
                if (!existing) {
                    fragment.append(tile);
                    this.nodes.set(request.key, { request, svg: tile, partialFailure });
                } else if (existing.request.signature !== request.signature) {
                    this.clearRaster(existing);
                    existing.svg.replaceWith(tile);
                    this.nodes.set(request.key, { request, svg: tile, partialFailure });
                }
                if (this.pending.get(request.key) === request.signature) this.pending.delete(request.key);
                this.settled.set(request.key, request.signature);
            }
            this.tileRoot.append(fragment);
            this.maybeFinishSwitch();
            this.scheduleRasterWork();
        });
    }

    /**
     * Ends level-switch loading only after the current viewport has a terminal
     * result for every desired tile. The desired set may change during a pan, so
     * this cannot rely on a fixed request counter.
     */
    private maybeFinishSwitch() {
        if (!this.switching) return;
        for (const ownerId of this.visibleOwnerIds) {
            if (!this.sources.has(ownerId) && !this.sourceFailures.has(ownerId)) {
                this.setLoading(true);
                return;
            }
        }

        // "Finished" means every currently visible tile either mounted or failed, not that every request succeeded.
        let completed = 0;
        for (const [key, request] of this.desired) {
            if (this.settled.get(key) === request.signature) completed += 1;
        }
        if (completed < this.desired.size) {
            // The desired range may change while panning, so progress always describes the latest viewport.
            this.setLoading(true, { completed, total: this.desired.size });
            return;
        }
        this.switching = false;
        this.setLoading(false);
        this.scheduleRasterWork();
    }

    /**
     * Loads and merges all participating sources for one logical tile.
     * Partial bundle failure on a multi-source border tile degrades to the
     * healthy source(s) and marks `partialFailure` so it is not persisted to
     * `MapRasterCache`.
     */
    private async loadCompositeTile(request: TileRequest): Promise<{ tile: SVGSVGElement; partialFailure: boolean }> {
        if (request.sources.length === 1) {
            const template = await this.loadSourceTileTemplate(request.key, request.sources[0]);
            return { tile: template.cloneNode(true) as SVGSVGElement, partialFailure: false };
        }
        const results = await Promise.allSettled(
            request.sources.map(sourceRequest => this.loadSourceTileTemplate(request.key, sourceRequest))
        );
        const fulfilled: SVGSVGElement[] = [];
        let firstError: unknown;
        let rejectedCount = 0;
        results.forEach((result, index) => {
            if (result.status === 'fulfilled') {
                fulfilled.push(result.value);
            } else {
                rejectedCount += 1;
                if (firstError === undefined) firstError = result.reason;
                console.error(
                    `Map tile source failed: ${request.key} (${request.sources[index].source.id})`,
                    result.reason
                );
            }
        });
        if (fulfilled.length === 0) throw firstError ?? new Error(`All tile sources failed for ${request.key}`);
        return {
            tile: mergeSvgTileTemplates(fulfilled),
            partialFailure: rejectedCount > 0,
        };
    }

    /**
     * Caches parsed, unmounted SVG templates per regional source and deduplicates
     * concurrent requests. Keeping templates detached makes later cloning and
     * multi-source merging safe.
     */
    private loadSourceTileTemplate(tileKey: string, sourceRequest: TileSourceRequest): Promise<SVGSVGElement> {
        const cacheKey = `${sourceRequest.source.ownerId}:${tileKey}`;
        const cached = this.tileCache.get(cacheKey);
        if (cached) return Promise.resolve(cached);
        const inFlight = this.tileRequests.get(cacheKey);
        if (inFlight) return inFlight;
        const promise = this.loadBundle(
            sourceRequest.url,
            sourceRequest.address,
            sourceRequest.level.bundleFormat,
            sourceRequest.source.session
        )
            .then(bundle => {
                const entry = bundle.entries.get(tileKey);
                if (!entry) throw new Error(`RMPB tile is missing ${tileKey}`);
                const payload = bundle.bytes.subarray(entry.start, entry.start + entry.length);
                const source = new TextDecoder('utf-8', { fatal: true }).decode(payload);
                const template = this.parseTileTemplate(source, tileKey, sourceRequest.url);
                this.tileCache.set(cacheKey, template, entry.length);
                return template;
            })
            .finally(() => {
                if (this.tileRequests.get(cacheKey) === promise) this.tileRequests.delete(cacheKey);
            });
        this.tileRequests.set(cacheKey, promise);
        return promise;
    }

    private loadCachedRaster(
        session: MapSourceSession,
        styleKey: string,
        styleCss: string,
        tileKey: string
    ): Promise<Blob | null | undefined> {
        const rasterCache = this.rasterCache;
        if (!rasterCache || session.expiresAt <= this.now()) return Promise.resolve(undefined);
        const requestKey = JSON.stringify([session.sourceKey, session.epoch, styleKey, styleCss, tileKey]);
        const inFlight = this.rasterRequests.get(requestKey);
        if (inFlight) return inFlight;
        const promise = rasterCache
            .getRaster(session, styleKey, styleCss, tileKey, this.now())
            .catch(error => {
                console.warn(`Failed to read cached map raster ${tileKey}`, error);
                if (this.rasterCache === rasterCache) this.rasterCache = undefined;
                return undefined;
            })
            .finally(() => {
                if (this.rasterRequests.get(requestKey) === promise) this.rasterRequests.delete(requestKey);
            });
        this.rasterRequests.set(requestKey, promise);
        return promise;
    }

    /**
     * Shares a bundle download among all contained tile requests. Address and format
     * validation still runs for cache hits and joined promises because URL
     * identity alone cannot prove the server published the expected content.
     */
    private loadBundle(
        url: string,
        expectedAddress: BundleAddress,
        expectedFormat: BundleFormat,
        session: MapSourceSession
    ): Promise<ParsedBundle> {
        const cached = this.bundleCache.get(url);
        if (cached) {
            this.assertBundleMetadata(cached, expectedAddress, expectedFormat, url);
            return Promise.resolve(cached);
        }
        let inFlight = this.bundleRequests.get(url);
        if (!inFlight) {
            inFlight = this.enqueueFetch(() => this.fetchArrayBuffer(new URL(url), session).then(parseBundle));
            this.bundleRequests.set(url, inFlight);
            const clearRequest = () => {
                if (this.bundleRequests.get(url) === inFlight) this.bundleRequests.delete(url);
            };
            inFlight.then(clearRequest, clearRequest);
        }
        return inFlight.then(bundle => {
            // URLs are cache keys, but embedded coordinates remain the authority for detecting a mispublished bundle.
            this.assertBundleMetadata(bundle, expectedAddress, expectedFormat, url);
            this.bundleCache.set(url, bundle, bundle.bytes.byteLength);
            return bundle;
        });
    }

    /** Evicts mismatched cached data so a bad response cannot remain a reusable success. */
    private assertBundleMetadata(
        bundle: ParsedBundle,
        expected: BundleAddress,
        expectedFormat: BundleFormat,
        url: string
    ) {
        if (bundle.format !== expectedFormat) {
            this.bundleCache.delete(url);
            throw new Error(`RMPB format mismatch for ${url}: expected ${expectedFormat}, received ${bundle.format}`);
        }
        const actual = bundle.address;
        if (
            actual.zoom !== expected.zoom ||
            actual.side !== expected.side ||
            actual.x !== expected.x ||
            actual.y !== expected.y
        ) {
            this.bundleCache.delete(url);
            throw new Error(`RMPB address mismatch for ${url}`);
        }
    }

    /**
     * Verifies embedded tile coordinates before importing the SVG into this
     * document. Correct metadata is required because placement uses the requested
     * key, not coordinates inferred from arbitrary SVG content.
     */
    private parseTileTemplate(source: string, tileKey: string, url: string) {
        const parsed = new DOMParser().parseFromString(source, 'image/svg+xml');
        if (parsed.querySelector('parsererror')) throw new Error(`Invalid SVG in ${url}`);
        const root = parsed.documentElement;
        const [zoom, x, y] = tileKey.split('/');

        // Reject coordinate mismatches before positioning; displaying a valid SVG in the wrong tile is harder to diagnose.
        if (
            root.namespaceURI !== SVG_NAMESPACE ||
            root.localName !== 'svg' ||
            root.getAttribute('data-z') !== zoom ||
            root.getAttribute('data-x') !== x ||
            root.getAttribute('data-y') !== y
        ) {
            throw new Error(`SVG coordinate metadata mismatch in ${url}`);
        }
        return document.importNode(root, true) as unknown as SVGSVGElement;
    }

    /** Converts source-level tile coordinates to graph geometry through the shared reference zoom. */
    private positionTile(tile: SVGSVGElement, request: TileRequest) {
        this.positionTileElement(tile, request);
        tile.setAttribute('overflow', 'hidden');
        tile.classList.add('rmp-map-tile');
    }

    /** Keeps SVG source tiles and their raster replacements on exactly the same graph bounds. */
    private positionTileElement(element: SVGSVGElement | SVGImageElement, request: TileRequest) {
        // Normalize every source level through the common zoom so switching detail never shifts geographic features.
        const factor = 2 ** (MAP_COMMON_ZOOM - request.zoom);
        const commonTileSize = MAP_TILE_SIZE * factor;
        const graphPosition = worldPixelToGraph({ x: request.x * commonTileSize, y: request.y * commonTileSize });
        const graphSize = commonTileSize / MAP_WORLD_PIXELS_PER_GRAPH_UNIT;
        element.setAttribute('x', String(graphPosition.x));
        element.setAttribute('y', String(graphPosition.y));
        element.setAttribute('width', String(graphSize));
        element.setAttribute('height', String(graphSize));
        element.dataset.level = request.levelName;
        element.dataset.tileKey = request.key;
    }

    /**
     * Returns the single regional session for ordinary tiles, or a composite
     * session for multi-source border tiles so cached rasters auto-miss older
     * single-source entries and invalidate when any participating region refreshes.
     */
    private getRasterSession(request: TileRequest): MapSourceSession {
        if (request.sources.length === 1) return request.sources[0].source.session;
        const sessions = request.sources.map(item => item.source.session);
        return {
            sourceKey: `composite:${sessions.map(session => session.sourceKey).join('+')}`,
            epoch: sessions.map(session => `${session.sourceKey}@${session.epoch}`).join('|'),
            expiresAt: Math.min(...sessions.map(session => session.expiresAt)),
            refreshSource: false,
        };
    }

    private async loadSourceSession(sourceKey: string): Promise<MapSourceSession> {
        const now = this.now();
        try {
            const session = await this.rasterCache?.getSourceSession(sourceKey, now);
            if (session) return session;
        } catch (error) {
            console.warn('Failed to initialize the map raster cache', error);
            this.rasterCache = undefined;
        }
        return {
            sourceKey,
            epoch: `memory-${now}`,
            expiresAt: now + MAP_SOURCE_TTL_MS,
            refreshSource: true,
        };
    }

    private async confirmSourceSession(session: MapSourceSession) {
        try {
            return (await this.rasterCache?.confirmSourceSession(session)) ?? { ...session, refreshSource: false };
        } catch (error) {
            console.warn('Failed to persist the map source cache epoch', error);
            this.rasterCache = undefined;
            return { ...session, refreshSource: false };
        }
    }

    private markRasterActivity() {
        this.lastActivityAt = this.now();
        // Panning, editing, or a style change invalidates the visible batch.
        this.scheduleRasterWork();
    }

    private scheduleRasterWork() {
        if (this.rasterTimer !== undefined) clearTimeout(this.rasterTimer);
        this.rasterTimer = undefined;
        if (this.rasterWorkActive) {
            this.rasterRescheduleRequested = true;
            return;
        }
        if (this.disposed || !this.rasterEnabled || this.desired.size === 0) return;
        if (!this.rasterCache && !this.rasterizer && !this.shouldCreateRasterizer) return;
        if (this.switching || this.interactionActive) return;
        for (const ownerId of this.visibleOwnerIds) {
            if (!this.sources.has(ownerId) && !this.sourceFailures.has(ownerId)) return;
        }
        for (const [key, request] of this.desired) {
            const mounted = this.nodes.get(key);
            if (!mounted || mounted.request.signature !== request.signature) return;
        }
        const remainingDelay = Math.max(0, this.rasterIdleDelayMs - (this.now() - this.lastActivityAt));
        this.rasterTimer = setTimeout(() => {
            this.rasterTimer = undefined;
            void this.processRasterWork();
        }, remainingDelay);
    }

    private async processRasterWork() {
        if (!this.canContinueRasterWork(this.rasterRevision)) return;
        this.rasterWorkActive = true;
        const revision = this.rasterRevision;
        const styleKey = this.styleKey;
        const styleCss = this.styleCss;
        const missing: MountedTile[] = [];
        try {
            for (const request of this.desired.values()) {
                if (!this.canContinueRasterWork(revision)) return;
                const mounted = this.nodes.get(request.key);
                if (!mounted || mounted.partialFailure || mounted.raster || mounted.rasterUnavailable) continue;
                const session = this.getRasterSession(request);
                let cached: Blob | null | undefined;
                if (mounted.rasterCacheRevision !== revision) {
                    cached = await this.loadCachedRaster(session, styleKey, styleCss, request.key);
                    if (!this.canUseRasterResult(mounted, revision)) return;
                    mounted.rasterCacheRevision = revision;
                }
                if (cached === null) {
                    mounted.rasterUnavailable = true;
                } else if (cached) {
                    this.applyRaster(mounted, cached);
                } else {
                    missing.push(mounted);
                }
            }

            if (missing.length === 0 || !this.getRasterizer()) return;
            let completed = 0;
            this.logRasterProgress(completed, missing.length);
            for (const mounted of missing) {
                const rasterizer = this.getRasterizer();
                if (!rasterizer || !this.canContinueRasterWork(revision)) return;
                let blob: Blob;
                try {
                    blob = await rasterizer.render(
                        this.serializeTileForRaster(mounted.svg, MAP_RASTER_TILE_SIZE),
                        MAP_RASTER_TILE_SIZE
                    );
                } catch (error) {
                    if (!this.disposed) console.warn('Map rasterization failed; keeping SVG tiles', error);
                    rasterizer.dispose();
                    if (this.rasterizer === rasterizer) this.rasterizer = undefined;
                    return;
                }
                if (!this.canUseRasterResult(mounted, revision)) return;
                try {
                    await this.rasterCache?.putRaster(
                        this.getRasterSession(mounted.request),
                        styleKey,
                        styleCss,
                        mounted.request.key,
                        blob,
                        this.now()
                    );
                } catch (error) {
                    console.warn(`Failed to cache map raster ${mounted.request.key}`, error);
                    this.rasterCache = undefined;
                }
                if (!this.canUseRasterResult(mounted, revision)) return;
                this.applyRaster(mounted, blob);
                completed += 1;
                this.logRasterProgress(completed, missing.length);
            }
        } finally {
            this.rasterWorkActive = false;
            if (this.rasterRescheduleRequested) {
                this.rasterRescheduleRequested = false;
                this.scheduleRasterWork();
            }
        }
    }

    private getRasterizer() {
        if (!this.rasterizer && this.shouldCreateRasterizer) {
            this.shouldCreateRasterizer = false;
            this.rasterizer = createMapRasterizer();
        }
        return this.rasterizer;
    }

    private canContinueRasterWork(revision: number) {
        if (
            this.disposed ||
            !this.rasterEnabled ||
            revision !== this.rasterRevision ||
            this.switching ||
            this.interactionActive
        ) {
            return false;
        }
        for (const ownerId of this.visibleOwnerIds) {
            if (!this.sources.has(ownerId) && !this.sourceFailures.has(ownerId)) return false;
        }
        return this.now() - this.lastActivityAt >= this.rasterIdleDelayMs;
    }

    private canUseRasterResult(mounted: MountedTile, revision: number) {
        return (
            this.canContinueRasterWork(revision) &&
            this.nodes.get(mounted.request.key) === mounted &&
            this.desired.get(mounted.request.key)?.signature === mounted.request.signature
        );
    }

    private serializeTileForRaster(tile: SVGSVGElement, size: number) {
        const rasterRoot = document.createElementNS(SVG_NAMESPACE, 'svg');
        rasterRoot.setAttribute('data-map-layer', '');
        rasterRoot.setAttribute('width', String(size));
        rasterRoot.setAttribute('height', String(size));

        const clone = tile.cloneNode(true) as SVGSVGElement;
        clone.removeAttribute('x');
        clone.removeAttribute('y');
        clone.removeAttribute('overflow');
        clone.setAttribute('width', String(size));
        clone.setAttribute('height', String(size));
        clone.style.removeProperty('display');

        const style = document.createElementNS(SVG_NAMESPACE, 'style');
        style.textContent = this.styleCss;
        rasterRoot.append(style, clone);
        return new XMLSerializer().serializeToString(rasterRoot);
    }

    private applyRaster(mounted: MountedTile, blob: Blob) {
        if (!this.rasterEnabled || mounted.raster || typeof URL.createObjectURL !== 'function') return;
        const session = this.getRasterSession(mounted.request);
        const styleKey = this.styleKey;
        const styleCss = this.styleCss;
        const image = document.createElementNS(SVG_NAMESPACE, 'image');
        const objectUrl = URL.createObjectURL(blob);
        this.positionRasterImage(image, mounted.request);
        image.dataset.mapRaster = '';
        image.style.visibility = 'hidden';
        image.setAttribute('decoding', 'async');
        image.setAttribute('href', objectUrl);
        image.addEventListener(
            'load',
            () => {
                if (mounted.raster !== image || this.nodes.get(mounted.request.key) !== mounted) return;
                image.style.removeProperty('visibility');
                mounted.svg.style.display = 'none';
                mounted.rasterReady = true;
            },
            { once: true }
        );
        image.addEventListener(
            'error',
            () => {
                if (mounted.raster !== image) return;
                this.clearRaster(mounted);
                mounted.rasterUnavailable = true;
                console.warn(`Failed to decode map raster ${mounted.request.key}; keeping SVG tile`);
                const rasterCache = this.rasterCache;
                if (!rasterCache || !session) return;
                void rasterCache
                    .putRaster(session, styleKey, styleCss, mounted.request.key, null, this.now())
                    .catch(error => {
                        console.warn(`Failed to cache map raster failure ${mounted.request.key}`, error);
                        if (this.rasterCache === rasterCache) this.rasterCache = undefined;
                    });
            },
            { once: true }
        );
        mounted.raster = image;
        mounted.rasterUrl = objectUrl;
        mounted.svg.after(image);
    }

    private positionRasterImage(image: SVGImageElement, request: TileRequest) {
        this.positionTileElement(image, request);
        image.setAttribute('preserveAspectRatio', 'none');
    }

    private showAllSvgTiles(resetRasterAvailability = false) {
        for (const mounted of this.nodes.values()) {
            this.clearRaster(mounted);
            if (resetRasterAvailability) mounted.rasterUnavailable = false;
        }
    }

    private clearMountedTiles() {
        for (const mounted of this.nodes.values()) this.removeMountedTile(mounted);
        this.nodes.clear();
    }

    private removeMountedTile(mounted: MountedTile) {
        this.clearRaster(mounted);
        mounted.svg.remove();
    }

    private clearRaster(mounted: MountedTile) {
        mounted.raster?.remove();
        if (mounted.rasterUrl) URL.revokeObjectURL(mounted.rasterUrl);
        mounted.raster = undefined;
        mounted.rasterUrl = undefined;
        mounted.rasterReady = false;
        mounted.svg.style.removeProperty('display');
    }

    /** Cache hits stay silent; only newly rendered tiles produce diagnostic progress. */
    private logRasterProgress(completed: number, total: number) {
        console.info(`Background map rasterization: ${completed} / ${total}`);
    }

    /** Keeps attribution at a constant visual inset and size in the interactive viewport. */
    private positionAttribution(viewport: LiveViewport) {
        const { width, height } = this.options.getViewportSize();

        /**
         * SVG text uses graph units inside the transformed viewport. Scaling the
         * inset and font by the inverse screen transform keeps both visually
         * constant while panning and zooming.
         */
        const unit = viewport.zoom / 100;
        positionMapAttribution(this.attribution, viewport.x + 8 * unit, viewport.y + height * unit - 8 * unit, unit);
    }

    /** Keeps loading presentation optional so tile lifecycle does not depend on a particular React alert component. */
    private setLoading(loading: boolean, progress?: MapLoadingProgress) {
        this.options.onLoadingChange?.(loading, progress);
    }

    /** Routes every deferred fetch through one concurrency budget, regardless of which tile requested it. */
    private enqueueFetch<T>(task: () => Promise<T>): Promise<T> {
        return new Promise<T>((resolve, reject) => {
            this.fetchQueue.push({ task, resolve: resolve as (value: unknown) => void, reject });
            this.drainFetchQueue();
        });
    }

    /** Starts queued work until the shared network cap is reached. */
    private drainFetchQueue() {
        // Starting the next queued task in `finally` preserves the cap for successes, failures, and aborts alike.
        while (this.activeFetches < MAP_MAX_FETCHES && this.fetchQueue.length > 0) {
            const entry = this.fetchQueue.shift()!;
            this.activeFetches += 1;
            Promise.resolve()
                .then(entry.task)
                .then(entry.resolve, entry.reject)
                .finally(() => {
                    this.activeFetches -= 1;
                    this.drainFetchQueue();
                });
        }
    }

    /** Applies the controller-wide abort signal so project changes terminate manifest and index requests too. */
    private async fetchJson<T>(url: URL, session: MapSourceSession): Promise<T> {
        const requestUrl = this.getSourceRequestUrl(url, session);
        const response = await this.fetcher(requestUrl, {
            signal: this.abortController.signal,
            cache: session.refreshSource ? 'reload' : 'default',
        });
        if (!response.ok) throw new Error(`HTTP ${response.status} for ${requestUrl.href}`);
        return response.json() as Promise<T>;
    }

    /** Binary fetches share the same lifetime and HTTP failure semantics as manifest requests. */
    private async fetchArrayBuffer(url: URL, session: MapSourceSession) {
        const requestUrl = this.getSourceRequestUrl(url, session);
        const response = await this.fetcher(requestUrl, {
            signal: this.abortController.signal,
            cache: session.refreshSource ? 'reload' : 'default',
        });
        if (!response.ok) throw new Error(`HTTP ${response.status} for ${requestUrl.href}`);
        return response.arrayBuffer();
    }

    private getSourceRequestUrl(url: URL, session: MapSourceSession) {
        const requestUrl = new URL(url);
        requestUrl.searchParams.set('rmp-source-epoch', session.epoch);
        return requestUrl;
    }
}

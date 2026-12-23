import rmgRuntime, { logger } from '@railmapgen/rmg-runtime';
import { MultiDirectedGraph } from 'graphology';
import { FacilitiesType } from '../components/svgs/nodes/facilities';
import { EdgeAttributes, GraphAttributes, NodeAttributes, NodeType } from '../constants/constants';
import { MiscNodeType } from '../constants/nodes';
import i18n from '../i18n/config';
import { MAP_ATTRIBUTION_EXPORT_URL, positionMapAttribution, setMapAttributionText } from '../map/map-attribution';
import { renderMapLayerForExport } from '../map/map-tile-controller';
import { makeBase64EncodedFontsStyle, TextLanguage } from './fonts';
import { findNodesExist } from './graph';
import { calculateCanvasSize, transformedBoundingBox } from './helpers';

/**
 * Font packaging strategy for SVG exports.
 * Modeled as a union instead of a boolean so future modes (such as converting text to outlines)
 * can be added without changing the export function signature.
 */
export type SvgFontMode = 'embed' | 'none';

export const downloadAs = (filename: string, type: string, data: any) => rmgRuntime.downloadAs(filename, type, data);

export const downloadBlobAs = (filename: string, blob: Blob) => rmgRuntime.downloadBlobAs(filename, blob);

/**
 * Clone the svg element and add fonts & missing external svg to it.
 * The returned svg should be opened and displayed correctly in any svg viewer.
 * @param graph The graph.
 * @param mapEnabled Whether the geographic map layer is included.
 * @param isShareInfoAttached Whether the user confirmed they will attach RMP info when sharing the image.
 * @param fontMode Whether to embed loaded fonts into the SVG or omit font data.
 * @param forceRMPInfo Whether RMP info must be embedded regardless of the user's confirmation.
 * @param renderGraph Optionally render a frame's graph into the detached clone before export cleanup.
 * @param sourceCanvas Optional export source when the editor canvas is not mounted.
 * @returns The all in one SVGSVGElement and the size of canvas.
 */
export const makeRenderReadySVGElement = async (
    graph: MultiDirectedGraph<NodeAttributes, EdgeAttributes, GraphAttributes>,
    mapEnabled: boolean,
    isShareInfoAttached: boolean,
    fontMode: SvgFontMode,
    languages: TextLanguage[],
    forceRMPInfo: boolean,
    svgVersion: 1.1 | 2,
    renderGraph?: (clone: SVGSVGElement) => void,
    sourceCanvas?: SVGSVGElement
) => {
    // get the minimum and maximum of the graph
    const { xMin, yMin, xMax, yMax } = calculateCanvasSize(graph);
    const [width, height] = [xMax - xMin, yMax - yMin];

    const canvas = sourceCanvas ?? document.getElementById('canvas');
    if (!canvas) throw new Error('SVG canvas is not available for export');
    const elem = canvas.cloneNode(true) as SVGSVGElement;
    renderGraph?.(elem);
    // reset svg viewBox to display all the nodes in the graph
    // otherwise the later drawImage won't be able to show all of them
    elem.setAttribute('viewBox', `${xMin} ${yMin} ${width} ${height}`);
    // Chrome will stretch the image if the following width and height are not set
    elem.setAttribute('width', width.toString());
    elem.setAttribute('height', height.toString());
    // Safari 26 on mobile needs the following namespaces todisplay the image correctly
    elem.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    elem.setAttribute('xmlns:xlink', 'http://www.w3.org/1999/xlink');
    elem.removeAttribute('style');
    elem.removeAttribute('tabindex');
    restoreMapSvgTilesForExport(elem);
    // copy attributes from css to each elem in the newly cloned svg
    // this is necessary as styles stated in css will be missing in the cloned svg dom
    // only styles other than fonts need to be stated here, fonts are handled below
    Object.entries({
        '.rmp-name-outline': ['paint-order', 'stroke', 'stroke-linejoin'],
    }).forEach(([className, styleSet]) => {
        const e = document.querySelector(className);
        if (e === null) return; // no element in the canvas uses this class
        const style = window.getComputedStyle(e);
        elem.querySelectorAll(className).forEach(el => {
            // Polyfill paint-order used in .rmp-name-outline for Adobe Illustrator.
            // This is an SVG 2 specification and SVG 2 is not finalized or released yet.
            // https://www.w3.org/TR/SVG2/painting.html#PaintOrder
            if (className === '.rmp-name-outline' && svgVersion === 1.1) {
                const upperEl = el.insertAdjacentElement('afterend', el.cloneNode(true) as SVGElement);
                if (upperEl) {
                    upperEl.classList.remove(className.slice(1));
                    if (upperEl.classList.length === 0) el.removeAttribute('class');
                    upperEl.removeAttribute('stroke-width');
                }
            }
            styleSet.forEach(styleName => {
                el.setAttribute(styleName, style.getPropertyValue(styleName));
            });
            el.classList.remove(className.slice(1));
            if (el.classList.length === 0) el.removeAttribute('class');
        });
    });
    // remove masks that only help users find and click the elements, but should not be shown on final export
    elem.querySelectorAll('[fill="url(#opaque)"]').forEach(el => {
        el.remove();
    });
    // remove selection glow effect on final export
    elem.querySelectorAll<SVGElement>('.rmp-selected-glow').forEach(el => {
        el.classList.remove('rmp-selected-glow');
        if (el.classList.length === 0) el.removeAttribute('class');
    });
    // remove virtual nodes and text hinting rect
    // remove the overlay elements that are used for event handling or id info
    elem.querySelectorAll('.removeMe').forEach(el => {
        el.remove();
    });
    // remove transform set by updateViewportTransform for dragging performance
    elem.querySelector('g')?.removeAttribute('transform');

    if (mapEnabled) {
        const sourceMapLayer = canvas.querySelector<SVGGElement>('[data-map-layer]');
        const exportMapLayer = elem.querySelector<SVGGElement>('[data-map-layer]');
        if (!sourceMapLayer || !exportMapLayer) {
            /**
             * MapCanvas always owns this layer, and a deep clone must preserve
             * it. Continuing would turn a broken render lifecycle into a
             * seemingly successful image with a silently missing basemap.
             */
            throw new Error('Map layer is missing during export');
        }

        /**
         * The live map intentionally retains only viewport tiles. Cloning that
         * optimization into a graph-bounds export would leave every off-screen
         * part blank, so populate the detached clone before it is serialized.
         */
        await renderMapLayerForExport(sourceMapLayer, exportMapLayer, { xMin, yMin, xMax, yMax });
        positionMapAttributionForExport(elem, { xMin, yMax });
    }

    if (fontMode === 'embed') {
        // add additional fonts data to the final svg in encoded base64 format
        try {
            elem.prepend(await makeBase64EncodedFontsStyle(languages));
        } catch (err) {
            alert(i18n.t('Failed to load fonts. Fonts in the exported PNG will be missing.'));
            logger.warn(err);
        }
    }

    await loadFacilitiesSvg(elem, graph);

    // append RMP info unless the user confirms external attribution and no node forces embedded attribution.
    if (!isShareInfoAttached || forceRMPInfo) {
        // intelligent placement to avoid overlapping existing elements.
        const [infoX, infoY] = findRmpInfoPosition(graph, { xMin, yMin, xMax, yMax }, { width: 350, height: 50 });
        elem.appendChild(await generateRmpInfo(infoX, infoY));
    }

    return { elem, width, height };
};

export const restoreMapSvgTilesForExport = (svg: SVGSVGElement) => {
    svg.querySelectorAll('[data-map-raster]').forEach(raster => raster.remove());
    svg.querySelectorAll<SVGSVGElement>('.rmp-map-tile').forEach(tile => {
        tile.style.removeProperty('display');
        if (tile.getAttribute('style') === '') tile.removeAttribute('style');
    });
};

/**
 * Reanchors map attribution after export changes the cloned SVG's viewBox.
 *
 * The live map keeps this control in the current viewport's graph coordinates
 * and counter-scales it to a stable screen size. Those values are no longer
 * meaningful once export replaces the viewport with graph bounds: reusing them
 * could put the attribution outside the file or give it an unexpected size.
 * This only mutates the export clone; the interactive canvas keeps its own
 * viewport-relative placement.
 */
export const positionMapAttributionForExport = (svg: SVGSVGElement, bounds: { xMin: number; yMax: number }) => {
    const mapAttribution = svg.querySelector<SVGGElement>('[data-map-attribution]');
    if (!mapAttribution) return;
    const text = mapAttribution.querySelector<SVGTextElement>('[data-map-attribution-text]')?.textContent ?? '';
    if (!text.includes(MAP_ATTRIBUTION_EXPORT_URL)) {
        setMapAttributionText(mapAttribution, `${text} · ${MAP_ATTRIBUTION_EXPORT_URL}`);
    }
    positionMapAttribution(mapAttribution, bounds.xMin + 8, bounds.yMax - 8);
};

const loadFacilitiesSvg = async (
    elem: SVGSVGElement,
    graph: MultiDirectedGraph<NodeAttributes, EdgeAttributes, GraphAttributes>
) => {
    const nodesExist = findNodesExist(graph);
    if (nodesExist[MiscNodeType.Facilities]) {
        const facilitiesTypesToNodesMapping = Object.fromEntries(
            Object.values(FacilitiesType).map(k => [k, []])
        ) as unknown as {
            [key in FacilitiesType]: string[];
        };
        graph.forEachNode((node, attr) => {
            if (attr.type !== MiscNodeType.Facilities) return;
            const facilityType = attr[MiscNodeType.Facilities]?.type;
            if (facilityType) facilitiesTypesToNodesMapping[facilityType].push(node);
        });
        const facilitiesTypesExists = Object.entries(facilitiesTypesToNodesMapping)
            .filter(([_, v]) => v.length > 0)
            .map(([k, _]) => k as FacilitiesType);
        const svgs = await Promise.all(
            (await Promise.all(facilitiesTypesExists.map(async t => await fetch(`images/facilities/${t}.svg`)))).map(
                rep => rep.text()
            )
        );
        // extract the svg element from the svg file and append it as symbol to elem
        facilitiesTypesExists.forEach((t, i) => {
            const temp = document.createElement('div');
            temp.innerHTML = svgs[i];
            const svg = temp.querySelector('svg')!;

            const symbol = document.createElementNS('http://www.w3.org/2000/svg', 'symbol');
            for (const attr of svg.attributes) symbol.setAttribute(attr.name, attr.value);
            while (svg.firstChild) symbol.appendChild(svg.firstChild);
            svg.replaceWith(symbol);

            symbol.id = t;
            elem.appendChild(symbol);

            facilitiesTypesToNodesMapping[t].forEach(node => {
                const facilitiesNodeInThisType = elem.querySelector(`#${node}`);
                const imageElem = facilitiesNodeInThisType?.querySelector('image');
                if (imageElem) {
                    const useElem = document.createElementNS('http://www.w3.org/2000/svg', 'use');
                    useElem.setAttribute('href', `#${t}`);
                    // Safari needs width and height to be specified on the use element,
                    // or the element will use 100% for width and height.
                    // See issue #432 and https://stackoverflow.com/a/63671360
                    useElem.setAttribute('height', symbol.getAttribute('height')!);
                    useElem.setAttribute('width', symbol.getAttribute('width')!);
                    imageElem.replaceWith(useElem);
                }
            });

            temp.remove();
            // symbol and useElem will get garbage collected after elem.remove() in handleDownload
        });
    }
};

export const rmpInfoSpecificNodeExists = (existsNodeTypes: Set<NodeType>) => {
    if (existsNodeTypes.has(MiscNodeType.Image)) {
        return true;
    } else if (existsNodeTypes.has(MiscNodeType.Fill)) {
        return true;
    }
    return false;
};

export const shouldForceRmpInfo = (existsNodeTypes: Set<NodeType>, hasRmpExportSubscription: boolean) => {
    return rmpInfoSpecificNodeExists(existsNodeTypes) && !hasRmpExportSubscription;
};

// Intelligent placement using candidate positions; overlap detection via graph traversal.
const findRmpInfoPosition = (
    graph: MultiDirectedGraph<NodeAttributes, EdgeAttributes, GraphAttributes>,
    canvasBounds: { xMin: number; yMin: number; xMax: number; yMax: number },
    infoSize: { width: number; height: number },
    padding = 20
): [number, number] => {
    const { xMin, yMin, xMax, yMax } = canvasBounds;
    const { width, height } = infoSize;

    const centerX = xMin + (xMax - xMin - width) / 2;
    const candidates: [number, number][] = [
        [xMax - width - padding - 50, yMax - height - padding - 50], // bottom-right
        [xMin + padding, yMax - height - padding - 50], // bottom-left
        [xMax - width - padding - 50, yMin + padding], // top-right
        [xMin + padding, yMin + padding], // top-left
        [centerX, yMin + padding], // top-center
        [centerX, yMax - height - padding - 50], // bottom-center
    ];
    const possible = Array.from({ length: candidates.length }, () => true);

    [...graph.nodes(), ...graph.edges()].forEach(id => {
        const elem = document.getElementById(id) as SVGSVGElement | null;
        if (elem) {
            const rect = transformedBoundingBox(elem);
            for (let i = 0; i < candidates.length; i++) {
                const [cx, cy] = candidates[i];
                const isOverlapping =
                    cx < rect.x + rect.width &&
                    rect.x < cx + width &&
                    cy < rect.y + rect.height &&
                    rect.y < cy + height;
                if (isOverlapping) {
                    possible[i] = false;
                }
            }
        }
    });

    for (let i = 0; i < candidates.length; i++) {
        if (possible[i]) return candidates[i];
    }
    return candidates[0];
};

export const getRmpWatermarkUrl = (): string => {
    const origin = typeof window !== 'undefined' ? (window.location?.origin ?? '') : '';
    let url = 'https://railmapgen.org/';
    if (origin.includes('github')) url = 'https://railmapgen.github.io/';
    else if (origin.includes('gitlab')) url = 'https://railmapgen.gitlab.io/';
    url += '?app=rmp';
    return url;
};

const generateRmpInfo = async (x: number, y: number) => {
    const info = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    info.setAttribute('transform', `translate(${x}, ${y})`);
    info.setAttribute('id', 'rmp_info');
    info.setAttribute('opacity', '0.5');

    const logoSVGRep = await fetch('logo.svg');
    const logoSVG = await logoSVGRep.text();
    const temp = document.createElement('div');
    temp.innerHTML = logoSVG;
    const svg = temp.querySelector('svg')!;
    const logo = document.createElement('g');
    logo.setAttribute('transform', `scale(0.1)`);
    logo.setAttribute('font-family', "'RMG Sans', sans-serif");
    logo.innerHTML = svg.innerHTML;
    // Keep public/logo.svg standalone with Arial, but render the inlined export watermark in RMG Sans.
    logo.querySelectorAll('text').forEach(text => text.setAttribute('font-family', "'RMG Sans', sans-serif"));

    const rmp = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    rmp.setAttribute('font-family', "'RMG Sans', 'Noto Sans CJK SC', sans-serif");
    rmp.setAttribute('font-size', '32');
    rmp.setAttribute('x', '60');
    rmp.setAttribute('y', '25');
    const appName = i18n.t('Rail Map Painter');
    rmp.appendChild(document.createTextNode(appName));

    const link = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    link.setAttribute('font-family', "'RMG Sans', sans-serif");
    link.setAttribute('font-size', '20');
    link.setAttribute('x', '60');
    link.setAttribute('y', '50');
    const url = getRmpWatermarkUrl();
    link.appendChild(document.createTextNode(url));

    info.appendChild(logo);
    info.appendChild(rmp);
    info.appendChild(link);

    return info;
};

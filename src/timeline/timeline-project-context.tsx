import React from 'react';
import { MultiDirectedGraph } from 'graphology';
import { EdgeAttributes, GraphAttributes, NodeAttributes } from '../constants/constants';
import { MiscNodeType } from '../constants/nodes';
import { blobToBase64 } from '../util/binary';
import { DEFAULT_FONTS, loadFont, Node2Font, TextFont } from '../util/fonts';
import { SvgRenderProvider } from '../components/svg-render-context';
import { timelineProjectDB } from './timeline-project-db';

export type TimelineGraph = MultiDirectedGraph<NodeAttributes, EdgeAttributes, GraphAttributes>;

interface TimelineProjectContextValue {
    projectId: string;
    graph: TimelineGraph;
    fonts: TextFont[];
    getAudio: (id: string) => Promise<Blob | undefined>;
    saveAudio: (id: string, blob: Blob, name?: string) => Promise<void>;
}

const TimelineProjectContext = React.createContext<TimelineProjectContextValue | undefined>(undefined);

export const useTimelineProjectContext = () => {
    const value = React.useContext(TimelineProjectContext);
    if (!value) throw new Error('TimelineProjectProvider is missing');
    return value;
};

export const useOptionalTimelineProjectContext = () => React.useContext(TimelineProjectContext);

const getGraphFonts = (graph: TimelineGraph) => {
    // Always include default shared fonts alongside node-specific font presets.
    const fonts = new Set(DEFAULT_FONTS);

    graph.forEachNode((_id, attributes) => {
        for (const font of Node2Font[attributes.type] ?? []) fonts.add(font);

        if (attributes.type === MiscNodeType.Text || attributes.type === MiscNodeType.I18nText) {
            const font = attributes[attributes.type]?.language;
            if (font) fonts.add(font);
        }
    });

    return [...fonts];
};

export function TimelineProjectProvider({
    projectId,
    graph,
    revision,
    children,
}: React.PropsWithChildren<{ projectId: string; graph: TimelineGraph; revision: unknown }>) {
    const imageCache = React.useRef(new Map<string, string>());
    const graphFonts = React.useMemo(() => getGraphFonts(graph), [graph]);
    const [requestedFonts, setRequestedFonts] = React.useState<TextFont[]>([]);
    const fonts = React.useMemo(() => [...new Set([...graphFonts, ...requestedFonts])], [graphFonts, requestedFonts]);
    const [fontRevision, setFontRevision] = React.useState(0);
    const getImage = React.useCallback(
        async (id: string) => {
            const cached = imageCache.current.get(id);
            if (cached) return cached;
            const asset = await timelineProjectDB.getAsset(projectId, 'image', id);
            if (!asset) return undefined;
            const source = await blobToBase64(asset.blob);
            imageCache.current.set(id, source);
            return source;
        },
        [projectId]
    );
    const ensureFont = React.useCallback((font: TextFont) => {
        setRequestedFonts(current => (current.includes(font) ? current : [...current, font]));
    }, []);
    React.useEffect(() => {
        let cancelled = false;
        const refreshFonts = () => {
            if (!cancelled) setFontRevision(current => current + 1);
        };
        // Lazy Unicode-range shards may finish downloading after mount; bump fontRevision so stations re-measure.
        document.fonts?.addEventListener?.('loadingdone', refreshFonts);

        void Promise.allSettled(fonts.map(font => loadFont(font)))
            .then(() => document.fonts?.ready)
            .then(refreshFonts);

        return () => {
            cancelled = true;
            document.fonts?.removeEventListener?.('loadingdone', refreshFonts);
        };
    }, [fonts]);
    const getAudio = React.useCallback(
        async (id: string) => (await timelineProjectDB.getAsset(projectId, 'audio', id))?.blob,
        [projectId]
    );
    const saveAudio = React.useCallback(
        (id: string, blob: Blob, name?: string) => timelineProjectDB.putAsset(projectId, 'audio', id, blob, name),
        [projectId]
    );

    const projectValue = React.useMemo(
        () => ({ projectId, graph, fonts, getAudio, saveAudio }),
        [projectId, graph, fonts, getAudio, saveAudio]
    );
    const renderValue = React.useMemo(
        () => ({ graph, graphRefresh: revision, imageRefresh: revision, getImage, ensureFont, fontRevision }),
        [graph, revision, getImage, ensureFont, fontRevision]
    );

    return (
        <TimelineProjectContext.Provider value={projectValue}>
            <SvgRenderProvider value={renderValue}>{children}</SvgRenderProvider>
        </TimelineProjectContext.Provider>
    );
}

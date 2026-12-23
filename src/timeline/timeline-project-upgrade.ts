import type { MapStyle } from '../map/map-style';
import { normalizeTimelineDocument, type TimelineDocumentLike } from '../util/timeline';
import { TIMELINE_PROJECT_VERSION } from './timeline-project';

type RawTimelineProject = Record<string, unknown> & { version: number; revision: Record<string, unknown> };

/** The same envelope migrations apply to local records and portable project files. */
export const TIMELINE_PROJECT_UPGRADE_COLLECTION: Record<number, (project: RawTimelineProject) => RawTimelineProject> =
    {
        1: project => ({
            ...project,
            version: 2,
            revision: {
                ...project.revision,
                timeline: normalizeTimelineDocument(project.revision.timeline as TimelineDocumentLike | undefined),
            },
        }),
        2: project => {
            // Add trunk and motorway road styles introduced in #1671.
            // Sets explicit v3 literal defaults instead of calling a generic normalizer
            // so each version bump records its exact schema delta.
            const mapStyle = project.revision.mapStyle as MapStyle | undefined;
            if (!mapStyle) {
                return { ...project, version: 3 };
            }
            return {
                ...project,
                version: 3,
                revision: {
                    ...project.revision,
                    mapStyle: {
                        ...mapStyle,
                        roads: {
                            ...mapStyle.roads,
                            trunk: { enabled: true, casingColor: '#d97c60', color: '#f9b29c', widthScale: 1 },
                            motorway: { enabled: true, casingColor: '#c25c70', color: '#e892a2', widthScale: 1 },
                        },
                    },
                },
            };
        },
        3: project => ({
            // Support optional local map source references in revision.mapStyle and embedded map packages in portable files.
            ...project,
            version: 4,
        }),
    };

export const upgradeTimelineProject = (source: unknown): RawTimelineProject => {
    if (!source || typeof source !== 'object') throw new Error('Invalid Timeline project');
    let project = structuredClone(source) as RawTimelineProject;
    let version = project.version;
    if (!Number.isInteger(version) || version < 1 || version > TIMELINE_PROJECT_VERSION) {
        throw new Error(`Unsupported Timeline project version: ${version}`);
    }
    if (!project.revision || typeof project.revision !== 'object') throw new Error('Invalid Timeline project');
    while (version < TIMELINE_PROJECT_VERSION) {
        const upgrade = TIMELINE_PROJECT_UPGRADE_COLLECTION[version];
        if (!upgrade) throw new Error(`Unsupported Timeline project version: ${version}`);
        project = upgrade(project);
        if (project.version <= version) throw new Error('Invalid Timeline project upgrade');
        version = project.version;
    }
    project.revision.timeline = normalizeTimelineDocument(
        project.revision.timeline as TimelineDocumentLike | undefined
    );
    return project;
};

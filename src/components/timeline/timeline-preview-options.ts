import { TimelineSettings } from '../../constants/timeline';
import { VideoExportOptions, videoPreviewDefaultOptions } from '../../util/video-export/video-export';

export const TIMELINE_PREVIEW_PROFILE = { resolution: '720p', fps: 15 } as const;

/** Preview quality is independent of the export dialog; authored appearance and drawing speed stay shared. */
export const createTimelinePreviewOptions = (settings: TimelineSettings): VideoExportOptions => ({
    ...videoPreviewDefaultOptions,
    ...TIMELINE_PREVIEW_PROFILE,
    ...settings,
    // The live preview is rendered in the browser with its available fonts.
    // Web fonts (especially the ~40 CJK shards on gitlab.io) are only needed
    // for exported frames; waiting for them here stalls the preview.
    isSystemFontsOnly: true,
    hideWatermark: true,
});

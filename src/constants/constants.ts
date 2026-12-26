import { ColourHex, MonoColour } from '@railmapgen/rmg-palette-resources';
import { ExternalLinePathAttributes, ExternalLineStyleAttributes, LinePathType, LineStyleType } from './lines';
import type { LineDefinition } from './line-definitions';
import { MiscNodeAttributes, MiscNodeType } from './nodes';
import { PathPoint } from './path';
import { ExternalStationAttributes, StationType } from './stations';

/**
 * Attributes shared both in nodes and edges.
 */
interface BaseAttributes {
    visible: boolean;
    zIndex: number;
}

export type NodeType = StationType | MiscNodeType;
export type NodeAttributes = BaseAttributes & {
    x: number;
    y: number;
    type: NodeType;
} & Partial<ExternalStationAttributes> &
    Partial<MiscNodeAttributes>;

export type EdgeType = LinePathType;
export type EdgeAttributes = BaseAttributes & {
    type: EdgeType;
    style: LineStyleType;
    /**
     * Unique ID to reconcile lines.
     */
    reconcileId: string;
    /**
     * Index for the line position in a parallel group. Leave it -1 for deactivation of parallel.
     */
    parallelIndex: number;
} & Partial<ExternalLinePathAttributes> &
    Partial<ExternalLineStyleAttributes>;

/**
 * A props interface for all specific attributes components
 * that give users an input (UI) to change attributes.
 */
export interface AttrsProps<T> {
    /**
     * Type should be StnId | LineId | MiscNodeId, need another generic parameter.
     */
    id: string;
    attrs: T;
    /**
     * Update the modified attrs with this helper method.
     * It will take care of all the update and refresh things.
     */
    handleAttrsUpdate: (id: string, attrs: T) => void;
}

/**
 * Colour theme of line, derived from `LineEntry`.
 * @property 0 - city id
 * @property 1 - line id
 * @property 2 - background colour
 * @property 3 - foreground colour
 */
export type Theme = [CityCode, string, ColourHex, MonoColour];

export type StnId = `stn_${string}`;
export type LineId = `line_${string}`;
export type MiscNodeId = `misc_node_${string}`;
export type NodeId = StnId | MiscNodeId;
export type Id = NodeId | LineId;

export type GraphAttributes = {
    name?: string;
    lineDefinitions?: LineDefinition[];
    /** Explicitly removed memberships stay outside automatic line discovery until reassigned. */
    unassignedLineEdgeIds?: string[];
};

/** Viewport context supplied to an editor overlay. */
export interface OverlayProps<T extends Id> {
    /** The single selected graph element whose direct-manipulation UI is being shown. */
    id: T;
    /** Used to keep handles visually usable instead of shrinking or growing with the canvas. */
    svgViewBoxZoom: number;
    /** Used to convert screen pointer positions into SVG coordinates. */
    svgViewBoxMin: PathPoint;
}

/**
 * Indicate which station/line/node/edge is currently in mouse control. (Runtime only)
 */
export type ActiveType = Id | 'background';

/**
 * Indicate which element will be placed by next click. (Runtime only)
 */
export type RuntimeMode =
    | 'free'
    | 'select'
    | `line-${LinePathType}/${LineStyleType}`
    | `station-${StationType}`
    | `misc-node-${MiscNodeType}`
    | `reconcile-${string}`;

/**
 * Helper function to extract path and style from mode
 * @param mode The current runtime mode.
 * @returns The line path and style extracted from the mode.
 */
export const getLinePathAndStyle = (
    mode: RuntimeMode
): { path: LinePathType | undefined; style: LineStyleType | undefined } => {
    if (mode.startsWith('line-')) {
        const parts = mode.slice(5).split('/');
        return {
            path: parts[0] as LinePathType,
            style: parts[1] as LineStyleType,
        };
    }
    return { path: undefined, style: undefined };
};

/**
 * Stations and lines may be in different displaying format.
 * E.g. Station's icon of Rail map and platform are different in Shanghai metro.
 */
export enum CanvasType {
    RailMap = 'railmap',
    Platform = 'platform',
}

/**
 * Categories of different railway class.
 */
export enum CategoriesType {
    Metro = 'metro',
    NationalRail = 'nationalrail',
    LightRail = 'lightrail',
    Footpath = 'footpath',
}

/**
 * RmgRuntime statistics event.
 */
export enum Events {
    APP_LOAD = 'APP_LOAD',
    ADD_STATION = 'ADD_STATION',
    ADD_LINE = 'ADD_LINE',
    IMPORT_RMG_PARAM = 'IMPORT_RMG_PARAM',
    IMPORT_WORK_FROM_GALLERY = 'IMPORT_WORK_FROM_GALLERY',
    IMPORT_WORK_FROM_SHARE = 'IMPORT_WORK_FROM_SHARE',
    DOWNLOAD_PARAM = 'DOWNLOAD_PARAM',
    DOWNLOAD_IMAGES = 'DOWNLOAD_IMAGES',
    LOAD_TUTORIAL = 'LOAD_TUTORIAL',
    NEW_PROJECT = 'NEW_PROJECT',
    IMPORT_LOCAL_JSON = 'IMPORT_LOCAL_JSON',
    IMPORT_AARC = 'IMPORT_AARC',
    TOGGLE_MAP = 'TOGGLE_MAP',
    USE_FEATURE = 'USE_FEATURE',
    PAYWALL_CLICK = 'PAYWALL_CLICK',
    EXPORT_BLOCKED = 'EXPORT_BLOCKED',
    CLICK_DOWNLOAD_DESKTOP = 'CLICK_DOWNLOAD_DESKTOP',
}

export enum LocalStorageKey {
    LOGIN_STATE = 'login_state',
    APP = 'app',
    PARAM = 'rmp__param',
    PARAM_BACKUP = 'rmp__param__backup',
    DO_NOT_SHOW_RMT_MSG = 'rmp__doNotShowRMTMsg',
    TIMELINE_ONBOARDING_DISMISSED = 'rmp__timelineOnboardingDismissed_v1',
    ACCOUNT = 'rmg-home__account',
}

export enum CityCode {
    Other = 'other',
    Beijing = 'beijing',
    Berlin = 'berlin',
    Chongqing = 'chongqing',
    Chengdu = 'chengdu',
    Foshan = 'foshan',
    Guangzhou = 'guangzhou',
    Hongkong = 'hongkong',
    Kunming = 'kunming',
    London = 'london',
    Osaka = 'osaka',
    Qingdao = 'qingdao',
    Shanghai = 'shanghai',
    Shenzhen = 'shenzhen',
    Singapore = 'singapore',
    Suzhou = 'suzhou',
    Taipei = 'taipei',
    Tokyo = 'tokyo',
    Wuhan = 'wuhan',
    Changsha = 'changsha',
    Hangzhou = 'hangzhou',
}

export enum StationCity {
    Shmetro = 'shmetro',
    Bjsubway = 'bjsubway',
}

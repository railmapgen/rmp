/* eslint-disable import/order */
import React from 'react';
import { AttrsProps, MiscNodeId, OverlayProps } from './constants';
import type { VirtualAttributes } from '../components/svgs/nodes/virtual';
import type { FacilitiesAttributes } from '../components/svgs/nodes/facilities';
import type { TextAttributes } from '../components/svgs/nodes/text';
import type { I18nTextAttributes } from '../components/svgs/nodes/i18n-text';
import type { MasterAttributes } from '../components/svgs/nodes/master';
import type { ImageAttributes } from '../components/svgs/nodes/image';
import type { ShmetroNumLineBadgeAttributes } from '../components/svgs/nodes/shmetro-num-line-badge';
import type { ShmetroTextLineBadgeAttributes } from '../components/svgs/nodes/shmetro-text-line-badge';
import type { GzmtrLineBadgeAttributes } from '../components/svgs/nodes/gzmtr-line-badge';
import type { BjsubwayNumLineBadgeAttributes } from '../components/svgs/nodes/bjsubway-num-line-badge';
import type { BjsubwayTextLineBadgeAttributes } from '../components/svgs/nodes/bjsubway-text-line-badge';
import type { SuzhouRTNumLineBadgeAttributes } from '../components/svgs/nodes/suzhourt-num-line-badge';
import type { BerlinUBahnLineBadgeAttributes } from '../components/svgs/nodes/berlin-u-bahn-line-badge';
import type { BerlinSBahnLineBadgeAttributes } from '../components/svgs/nodes/berlin-s-bahn-line-badge';
import type { ChongqingRTNumLineBadgeAttributes } from '../components/svgs/nodes/chongqingrt-num-line-badge';
import type { ChongqingRTTextLineBadgeAttributes } from '../components/svgs/nodes/chongqingrt-text-line-badge';
import type { ChongqingRTNumLineBadge2021Attributes } from '../components/svgs/nodes/chongqingrt-num-line-badge-2021';
import type { ChongqingRTTextLineBadge2021Attributes } from '../components/svgs/nodes/chongqingrt-text-line-badge-2021';
import type { ShenzhenMetroNumLineBadgeAttributes } from '../components/svgs/nodes/shenzhenmetro-num-line-badge';
import type { ShenzhenMetroLineBadgeAttributes } from '../components/svgs/nodes/shenzhen-metro-line-badge';
import type { MRTDestinationNumbersAttributes } from '../components/svgs/nodes/mrt-dest-num';
import type { MRTLineBadgeAttributes } from '../components/svgs/nodes/mrt-line-badge';
import type { JREastLineBadgeAttributes } from '../components/svgs/nodes/jr-east-line-badge';
import type { QingdaoMetroNumLineBadgeAttributes } from '../components/svgs/nodes/qingdao-metro-num-line-badge';
import type { GuangdongIntercityRailwayLineBadgeAttributes } from '../components/svgs/nodes/guangdong-intercity-railway-line-badge';
import type { LondonArrowAttributes } from '../components/svgs/nodes/london-arrow';
import type { LondonTubeLineBadgeAttributes } from '../components/svgs/nodes/london-tube-line-badge/london-tube-line-badge';
import type { ChengduRTLineBadgeAttributes } from '../components/svgs/nodes/chengdurt-line-badge';
import type { TaipeiMetroLineBadgeAttributes } from '../components/svgs/nodes/taipei-metro-line-badge';
import type { TaipeiLightRailLineBadgeAttributes } from '../components/svgs/nodes/taipei-light-rail-line-badge';
import type { TaipeiMaokongGondolaBadgeAttributes } from '../components/svgs/nodes/taipei-maokong-gondola-badge';
import type { TaiwanRailwayArrowAttributes } from '../components/svgs/nodes/taiwan-railway-arrow';
import type { WuhanRTLineBadgeAttributes } from '../components/svgs/nodes/wuhanrt-line-badge';
import type { FillAttributes } from '../components/svgs/nodes/fill';

export enum MiscNodeType {
    Virtual = 'virtual',
    Facilities = 'facilities',
    Text = 'text',
    I18nText = 'i18n-text',
    Master = 'master',
    Image = 'image',
    Fill = 'fill',
    ShmetroNumLineBadge = 'shmetro-num-line-badge',
    ShmetroTextLineBadge = 'shmetro-text-line-badge',
    GzmtrLineBadge = 'gzmtr-line-badge',
    BjsubwayNumLineBadge = 'bjsubway-num-line-badge',
    BjsubwayTextLineBadge = 'bjsubway-text-line-badge',
    SuzhouRTNumLineBadge = 'suzhourt-num-line-badge',
    BerlinSBahnLineBadge = 'berlin-s-bahn-line-badge',
    BerlinUBahnLineBadge = 'berlin-u-bahn-line-badge',
    ChongqingRTNumLineBadge = 'chongqingrt-num-line-badge',
    ChongqingRTTextLineBadge = 'chongqingrt-text-line-badge',
    ChongqingRTNumLineBadge2021 = 'chongqingrt-num-line-badge-2021',
    ChongqingRTTextLineBadge2021 = 'chongqingrt-text-line-badge-2021',
    ShenzhenMetroNumLineBadge = 'shenzhen-metro-num-line-badge',
    ShenzhenMetroLineBadge = 'shenzhen-metro-line-badge',
    MRTDestinationNumbers = 'mrt-num-line-badge',
    MRTLineBadge = 'mrt-line-badge',
    JREastLineBadge = 'jr-east-line-badge',
    QingdaoMetroNumLineBadge = 'qingdao-metro-num-line-badge',
    GuangdongIntercityRailwayLineBadge = 'gd-intercity-rwy-line-badge',
    LondonArrow = 'london-arrow',
    LondonTubeLineBadge = 'london-tube-line-badge',
    ChengduRTLineBadge = 'chengdurt-line-badge',
    TaiPeiMetroLineBadege = 'taipei-metro-line-badge',
    TaipeiLightRailLineBadge = 'taipei-light-rail-line-badge',
    TaipeiMaokongGondolaBadge = 'taipei-maokong-gondola-badge',
    TaiwanRailwayArrow = 'taiwan-railway-arrow',
    WuhanRTLineBadge = 'wuhanrt-line-badge',
}

export interface MiscNodeAttributes {
    [MiscNodeType.Virtual]?: VirtualAttributes;
    [MiscNodeType.Facilities]?: FacilitiesAttributes;
    [MiscNodeType.Text]?: TextAttributes;
    [MiscNodeType.I18nText]?: I18nTextAttributes;
    [MiscNodeType.Master]?: MasterAttributes;
    [MiscNodeType.Image]?: ImageAttributes;
    [MiscNodeType.Fill]?: FillAttributes;
    [MiscNodeType.ShmetroNumLineBadge]?: ShmetroNumLineBadgeAttributes;
    [MiscNodeType.ShmetroTextLineBadge]?: ShmetroTextLineBadgeAttributes;
    [MiscNodeType.GzmtrLineBadge]?: GzmtrLineBadgeAttributes;
    [MiscNodeType.BjsubwayNumLineBadge]?: BjsubwayNumLineBadgeAttributes;
    [MiscNodeType.BjsubwayTextLineBadge]?: BjsubwayTextLineBadgeAttributes;
    [MiscNodeType.SuzhouRTNumLineBadge]?: SuzhouRTNumLineBadgeAttributes;
    [MiscNodeType.BerlinSBahnLineBadge]?: BerlinSBahnLineBadgeAttributes;
    [MiscNodeType.BerlinUBahnLineBadge]?: BerlinUBahnLineBadgeAttributes;
    [MiscNodeType.ChongqingRTNumLineBadge]?: ChongqingRTNumLineBadgeAttributes;
    [MiscNodeType.ChongqingRTTextLineBadge]?: ChongqingRTTextLineBadgeAttributes;
    [MiscNodeType.ChongqingRTNumLineBadge2021]?: ChongqingRTNumLineBadge2021Attributes;
    [MiscNodeType.ChongqingRTTextLineBadge2021]?: ChongqingRTTextLineBadge2021Attributes;
    [MiscNodeType.ShenzhenMetroNumLineBadge]?: ShenzhenMetroNumLineBadgeAttributes;
    [MiscNodeType.ShenzhenMetroLineBadge]?: ShenzhenMetroLineBadgeAttributes;
    [MiscNodeType.MRTDestinationNumbers]?: MRTDestinationNumbersAttributes;
    [MiscNodeType.MRTLineBadge]?: MRTLineBadgeAttributes;
    [MiscNodeType.JREastLineBadge]?: JREastLineBadgeAttributes;
    [MiscNodeType.QingdaoMetroNumLineBadge]?: QingdaoMetroNumLineBadgeAttributes;
    [MiscNodeType.GuangdongIntercityRailwayLineBadge]?: GuangdongIntercityRailwayLineBadgeAttributes;
    [MiscNodeType.LondonArrow]?: LondonArrowAttributes;
    [MiscNodeType.LondonTubeLineBadge]?: LondonTubeLineBadgeAttributes;
    [MiscNodeType.ChengduRTLineBadge]?: ChengduRTLineBadgeAttributes;
    [MiscNodeType.TaiPeiMetroLineBadege]?: TaipeiMetroLineBadgeAttributes;
    [MiscNodeType.TaipeiLightRailLineBadge]?: TaipeiLightRailLineBadgeAttributes;
    [MiscNodeType.TaipeiMaokongGondolaBadge]?: TaipeiMaokongGondolaBadgeAttributes;
    [MiscNodeType.TaiwanRailwayArrow]?: TaiwanRailwayArrowAttributes;
    [MiscNodeType.WuhanRTLineBadge]?: WuhanRTLineBadgeAttributes;
}

/* ----- Below are core types for all miscellaneous nodes, DO NOT TOUCH. ----- */

export interface NodeComponentProps<T> {
    id: MiscNodeId;
    attrs: T;
    x: number;
    y: number;
    handlePointerDown: (node: MiscNodeId, e: React.PointerEvent<SVGElement>) => void;
    handlePointerMove: (node: MiscNodeId, e: React.PointerEvent<SVGElement>) => void;
    handlePointerUp: (node: MiscNodeId, e: React.PointerEvent<SVGElement>) => void;
}

export interface Node<T> {
    /**
     * The core node component.
     */
    component: React.FC<NodeComponentProps<T>>;
    /**
     * This pre component will always be under the main component and other
     * elements with the same zIndex.
     * This is not mandatory but helpful if some of the elements need to be
     * put before other stations/misc-nodes/lines.
     * Note it will be above other elements that have a smaller zIndex.
     */
    preComponent?: React.FC<NodeComponentProps<T>>;
    /**
     * This post component will always be above the main component and other
     * elements with the same zIndex.
     * This is not mandatory but helpful if some of the elements need to be
     * put after other stations/misc-nodes/lines.
     * Note it will be under other elements that have a bigger zIndex.
     */
    postComponent?: React.FC<NodeComponentProps<T>>;
    /**
     * Optional direct-manipulation UI shown above the normal graph layers while this node is singly selected.
     *
     * Node implementations may register a shared overlay or provide node-specific controls. Overlays are editor UI
     * only and must explicitly save and refresh graph mutations.
     */
    overlayComponent?: React.FC<OverlayProps<MiscNodeId>>;
    /**
     * The icon displayed in the tools panel.
     */
    icon: React.JSX.Element;
    /**
     * Default attributes for this component.
     */
    defaultAttrs: T;
    /**
     * A React component that allows user to change the attributes.
     * Will be displayed in the details panel.
     */
    attrsComponent: React.FC<AttrsProps<T>>;
    /**
     * Metadata for this node.
     */
    metadata: {
        /**
         * The name displayed in the tools panel. In react-i18next index format.
         */
        displayName: string;
        /**
         * Tags of this station.
         */
        tags: string[];
    };
}

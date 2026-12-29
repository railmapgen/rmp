/* eslint-disable import/order */
import React from 'react';
import { AttrsProps, CanvasType, CategoriesType, CityCode, OverlayProps, StnId } from './constants';
import type { ShmetroBasicStationAttributes } from '../components/svgs/stations/shmetro-basic';
import type { ShmetroBasic2020StationAttributes } from '../components/svgs/stations/shmetro-basic-2020';
import type { ShmetroIntStationAttributes } from '../components/svgs/stations/shmetro-int';
import type { ShmetroOsysiStationAttributes } from '../components/svgs/stations/shmetro-osysi';
import type { ShanghaiSuburbanRailwayStationAttributes } from '../components/svgs/stations/shanghai-suburban-railway';
import type { GzmtrBasicStationAttributes } from '../components/svgs/stations/gzmtr-basic';
import type { GzmtrIntStationAttributes } from '../components/svgs/stations/gzmtr-int';
import type { GzmtrInt2024StationAttributes } from '../components/svgs/stations/gzmtr-int-2024';
import type { BjsubwayBasicStationAttributes } from '../components/svgs/stations/bjsubway-basic';
import type { BjsubwayIntStationAttributes } from '../components/svgs/stations/bjsubway-int';
import type { MTRStationAttributes } from '../components/svgs/stations/mtr';
import type { SuzhouRTBasicStationAttributes } from '../components/svgs/stations/suzhourt-basic';
import type { SuzhouRTIntStationAttributes } from '../components/svgs/stations/suzhourt-int';
import type { KunmingRTBasicStationAttributes } from '../components/svgs/stations/kunmingrt-basic';
import type { KunmingRTIntStationAttributes } from '../components/svgs/stations/kunmingrt-int';
import type { MRTBasicStationAttributes } from '../components/svgs/stations/mrt-basic';
import type { MRTIntStationAttributes } from '../components/svgs/stations/mrt-int';
import type { JREastBasicStationAttributes } from '../components/svgs/stations/jr-east-basic';
import type { JREastImportantStationAttributes } from '../components/svgs/stations/jr-east-important';
import type { FoshanMetroBasicStationAttributes } from '../components/svgs/stations/foshan-metro-basic';
import type { QingdaoMetroStationAttributes } from '../components/svgs/stations/qingdao-metro-station';
import type { TokyoMetroBasicStationAttributes } from '../components/svgs/stations/tokyo-metro-basic';
import type { TokyoMetroIntStationAttributes } from '../components/svgs/stations/tokyo-metro-int';
import type { LondonTubeBasicStationAttributes } from '../components/svgs/stations/london-tube-basic';
import type { LondonTubeIntStationAttributes } from '../components/svgs/stations/london-tube-int';
import type { LondonRiverServicesIntStationAttributes } from '../components/svgs/stations/london-river-services-interchange';
import type { GuangdongIntercityRailwayStationAttributes } from '../components/svgs/stations/guangdong-intercity-railway';
import type { ChongqingRTBasicStationAttributes } from '../components/svgs/stations/chongqingrt-basic';
import type { ChongqingRTIntStationAttributes } from '../components/svgs/stations/chongqingrt-int';
import type { ChongqingRTBasicStation2021Attributes } from '../components/svgs/stations/chongqingrt-basic-2021';
import type { ChongqingRTIntStation2021Attributes } from '../components/svgs/stations/chongqingrt-int-2021';
import type { ChengduRTBasicStationAttributes } from '../components/svgs/stations/chengdurt-basic';
import type { ChengduRTIntStationAttributes } from '../components/svgs/stations/chengdurt-int';
import type { OsakaMetroStationAttributes } from '../components/svgs/stations/osaka-metro';
import type { WuhanRTBasicStationAttributes } from '../components/svgs/stations/wuhanrt-basic';
import type { WuhanRTIntStationAttributes } from '../components/svgs/stations/wuhanrt-int';
import type { CsmetroBasicStationAttributes } from '../components/svgs/stations/csmetro-basic';
import type { CsmetroIntStationAttributes } from '../components/svgs/stations/csmetro-int';
import type { HzmetroBasicStationAttributes } from '../components/svgs/stations/hzmetro-basic';
import type { HzmetroIntStationAttributes } from '../components/svgs/stations/hzmetro-int';
import type { TaipeiMetroBasicStationAttributes } from '../components/svgs/stations/taipei-metro-basic';
import type { TaipeiMetroIntStationAttributes } from '../components/svgs/stations/taipei-metro-int';
import type { TaipeiLightRailStationAttributes } from '../components/svgs/stations/taipei-light-rail';
import type { TaipeiMaokongGondolaStationAttributes } from '../components/svgs/stations/taipei-maokong-gondola';
import type { TaipeiTaiwanRailwayStationAttributes } from '../components/svgs/stations/taipei-taiwan-railway';
import type { ShenzhenMetroBasicStationAttributes } from '../components/svgs/stations/shenzhen-metro-basic';
import type { ShenzhenMetroIntStationAttributes } from '../components/svgs/stations/shenzhen-metro-int';
import type { ShenzhenTramBasicStationAttributes } from '../components/svgs/stations/shenzhen-tram-basic';
import type { ShenzhenTramIntStationAttributes } from '../components/svgs/stations/shenzhen-tram-int';
import type { ShenzhenSkyshuttleStationAttributes } from '../components/svgs/stations/shenzhen-skyshuttle';

export enum StationType {
    ShmetroBasic = 'shmetro-basic',
    ShmetroBasic2020 = 'shmetro-basic-2020',
    ShmetroInt = 'shmetro-int',
    ShmetroOutOfSystemInt = 'shmetro-osysi',
    ShanghaiSuburbanRailway = 'shanghai-sub-rwy',
    GzmtrBasic = 'gzmtr-basic',
    GzmtrInt = 'gzmtr-int',
    GzmtrInt2024 = 'gzmtr-int-2024',
    BjsubwayBasic = 'bjsubway-basic',
    BjsubwayInt = 'bjsubway-int',
    MTR = 'mtr',
    SuzhouRTBasic = 'suzhourt-basic',
    SuzhouRTInt = 'suzhourt-int',
    KunmingRTBasic = 'kunmingrt-basic',
    KunmingRTInt = 'kunmingrt-int',
    MRTBasic = 'mrt-basic',
    MRTInt = 'mrt-int',
    JREastBasic = 'jr-east-basic',
    JREastImportant = 'jr-east-imp',
    FoshanMetroBasic = 'foshan-metro-basic',
    QingdaoMetroStation = 'qingdao-metro-basic',
    TokyoMetroBasic = 'tokyo-metro-basic',
    TokyoMetroInt = 'tokyo-metro-int',
    LondonTubeBasic = 'london-tube-basic',
    LondonTubeInt = 'london-tube-int',
    LondonRiverServicesInt = 'london-river-int',
    GuangdongIntercityRailway = 'guangdong-intercity-rwy',
    ChongqingRTBasic = 'chongqingrt-basic',
    ChongqingRTInt = 'chongqingrt-int',
    ChongqingRTBasic2021 = 'chongqingrt-basic-2021',
    ChongqingRTInt2021 = 'chongqingrt-int-2021',
    ChengduRTBasic = 'chengdurt-basic',
    ChengduRTInt = 'chengdurt-int',
    OsakaMetro = 'osaka-metro',
    WuhanRTBasic = 'wuhanrt-basic',
    WuhanRTInt = 'wuhanrt-int',
    CsmetroBasic = 'csmetro-basic',
    CsmetroInt = 'csmetro-int',
    HzmetroBasic = 'hzmetro-basic',
    HzmetroInt = 'hzmetro-int',
    TaipeiMetroBasic = 'taipei-metro-basic',
    TaipeiMetroInt = 'taipei-metro-int',
    TaipeiLightRail = 'taipei-light-rail',
    TaipeiMaokongGondola = 'taipei-maokong-gondola',
    TaipeiTaiwanRailway = 'taipei-taiwan-railway',
    ShenzhenMetroBasic = 'shenzhen-metro-basic',
    ShenzhenMetroInt = 'shenzhen-metro-int',
    ShenzhenTramBasic = 'shenzhen-tram-basic',
    ShenzhenTramInt = 'shenzhen-tram-int',
    ShenzhenSkyshuttle = 'shenzhen-skyshuttle',
}

export interface ExternalStationAttributes {
    [StationType.ShmetroBasic]?: ShmetroBasicStationAttributes;
    [StationType.ShmetroBasic2020]?: ShmetroBasic2020StationAttributes;
    [StationType.ShmetroInt]?: ShmetroIntStationAttributes;
    [StationType.ShmetroOutOfSystemInt]?: ShmetroOsysiStationAttributes;
    [StationType.ShanghaiSuburbanRailway]?: ShanghaiSuburbanRailwayStationAttributes;
    [StationType.GzmtrBasic]?: GzmtrBasicStationAttributes;
    [StationType.GzmtrInt]?: GzmtrIntStationAttributes;
    [StationType.GzmtrInt2024]?: GzmtrInt2024StationAttributes;
    [StationType.BjsubwayBasic]?: BjsubwayBasicStationAttributes;
    [StationType.BjsubwayInt]?: BjsubwayIntStationAttributes;
    [StationType.MTR]?: MTRStationAttributes;
    [StationType.SuzhouRTBasic]?: SuzhouRTBasicStationAttributes;
    [StationType.SuzhouRTInt]?: SuzhouRTIntStationAttributes;
    [StationType.KunmingRTBasic]?: KunmingRTBasicStationAttributes;
    [StationType.KunmingRTInt]?: KunmingRTIntStationAttributes;
    [StationType.MRTBasic]?: MRTBasicStationAttributes;
    [StationType.MRTInt]?: MRTIntStationAttributes;
    [StationType.JREastBasic]?: JREastBasicStationAttributes;
    [StationType.JREastImportant]?: JREastImportantStationAttributes;
    [StationType.FoshanMetroBasic]?: FoshanMetroBasicStationAttributes;
    [StationType.QingdaoMetroStation]?: QingdaoMetroStationAttributes;
    [StationType.TokyoMetroBasic]?: TokyoMetroBasicStationAttributes;
    [StationType.TokyoMetroInt]?: TokyoMetroIntStationAttributes;
    [StationType.LondonTubeBasic]?: LondonTubeBasicStationAttributes;
    [StationType.LondonTubeInt]?: LondonTubeIntStationAttributes;
    [StationType.LondonRiverServicesInt]?: LondonRiverServicesIntStationAttributes;
    [StationType.GuangdongIntercityRailway]?: GuangdongIntercityRailwayStationAttributes;
    [StationType.ChongqingRTBasic]?: ChongqingRTBasicStationAttributes;
    [StationType.ChongqingRTInt]?: ChongqingRTIntStationAttributes;
    [StationType.ChongqingRTBasic2021]?: ChongqingRTBasicStation2021Attributes;
    [StationType.ChongqingRTInt2021]?: ChongqingRTIntStation2021Attributes;
    [StationType.ChengduRTBasic]?: ChengduRTBasicStationAttributes;
    [StationType.ChengduRTInt]?: ChengduRTIntStationAttributes;
    [StationType.OsakaMetro]?: OsakaMetroStationAttributes;
    [StationType.WuhanRTBasic]?: WuhanRTBasicStationAttributes;
    [StationType.WuhanRTInt]?: WuhanRTIntStationAttributes;
    [StationType.CsmetroBasic]?: CsmetroBasicStationAttributes;
    [StationType.CsmetroInt]?: CsmetroIntStationAttributes;
    [StationType.HzmetroBasic]?: HzmetroBasicStationAttributes;
    [StationType.HzmetroInt]?: HzmetroIntStationAttributes;
    [StationType.TaipeiMetroBasic]?: TaipeiMetroBasicStationAttributes;
    [StationType.TaipeiMetroInt]?: TaipeiMetroIntStationAttributes;
    [StationType.TaipeiLightRail]?: TaipeiLightRailStationAttributes;
    [StationType.TaipeiMaokongGondola]?: TaipeiMaokongGondolaStationAttributes;
    [StationType.TaipeiTaiwanRailway]?: TaipeiTaiwanRailwayStationAttributes;
    [StationType.ShenzhenMetroBasic]?: ShenzhenMetroBasicStationAttributes;
    [StationType.ShenzhenMetroInt]?: ShenzhenMetroIntStationAttributes;
    [StationType.ShenzhenTramBasic]?: ShenzhenTramBasicStationAttributes;
    [StationType.ShenzhenTramInt]?: ShenzhenTramIntStationAttributes;
    [StationType.ShenzhenSkyshuttle]?: ShenzhenSkyshuttleStationAttributes;
}

/* ----- Below are core types for all stations, DO NOT TOUCH. ----- */

export const STATION_TYPE_VALUES = new Set(Object.values(StationType));

export interface StationComponentProps {
    id: StnId;
    attrs: ExternalStationAttributes;
    x: number;
    y: number;
    handlePointerDown: (node: StnId, e: React.PointerEvent<SVGElement>) => void;
    handlePointerMove: (node: StnId, e: React.PointerEvent<SVGElement>) => void;
    handlePointerUp: (node: StnId, e: React.PointerEvent<SVGElement>) => void;
}

export interface StationAttributes {
    /**
     * The names (in different languages) of this station.
     * If you need to break the line, use `\n` and display it with component MultilineText.
     */
    names: [string, ...string[]];
    preciseNameOffsets?: {
        x: number;
        y: number;
        anchor: 'start' | 'middle' | 'end';
    };
}
// handy types for nameOffset
export type NameOffsetX = 'left' | 'middle' | 'right';
export type NameOffsetY = 'top' | 'middle' | 'bottom';
// Rotation angle in degrees (0–359).
export type Rotate = number;
/**
 * The interface a customized Station should export.
 */
export interface Station<T extends StationAttributes> {
    /**
     * The core station component.
     */
    component: React.FC<StationComponentProps>;
    /**
     * This pre component will always be under the main component and other
     * elements with the same zIndex.
     * This is not mandatory but helpful if some of the elements need to be
     * put before other stations/misc-nodes/lines.
     * Note it will be above other elements that have a smaller zIndex.
     */
    preComponent?: React.FC<StationComponentProps>;
    /**
     * This post component will always be above the main component and other
     * elements with the same zIndex.
     * This is not mandatory but helpful if some of the elements need to be
     * put after other stations/misc-nodes/lines.
     * Note it will be under other elements that have a bigger zIndex.
     */
    postComponent?: React.FC<StationComponentProps>;
    /**
     * Optional direct-manipulation UI shown above the normal graph layers while this station is singly selected.
     *
     * Station implementations may register a shared overlay or provide station-specific controls. Overlays are editor
     * UI only and must explicitly save and refresh graph mutations.
     */
    overlayComponent?: React.FC<OverlayProps<StnId>>;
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
     * Metadata for this station.
     */
    metadata: {
        /**
         * The name displayed in the tools panel. In react-i18next index format.
         */
        displayName: string;
        /**
         * Cities that can use this station implementation.
         */
        cities: CityCode[];
        /**
         * This station is suitable to which canvas.
         */
        canvas: CanvasType[];
        /**
         * The categories which this line suits for.
         */
        categories: CategoriesType[];
        /**
         * Tags of this station.
         */
        tags: string[];
    };
}

export const defaultStationAttributes: StationAttributes = { names: ['车站', 'Stn'] };

export interface OperatorFareTable {
  shortName: string;
  color: string;
  baseFare: number;
  brackets: [number, number][]; // [maxKm, fareYen]
}

export interface Station {
  id: string;
  name: string;
  operator: string;
  lat: number;
  lng: number;
  lines: string[];
}

export interface RailLine {
  id: string;
  name: string;
  operator: string;
  color: string;
  stations: string[];
  isLoop: boolean;
}

export interface RailEdge {
  from: string;
  to: string;
  lineId: string;
  operator: string;
  distKm: number;
  timeMin: number;
}

export interface TransferLink {
  from: string;
  to: string;
  walkMin: number;
  sameOperator: boolean;
}

export interface RailNetworkData {
  metadata: {
    region: string;
    stationCount: number;
    lineCount: number;
    edgeCount: number;
    transferCount: number;
  };
  operators: Record<string, OperatorFareTable>;
  stations: Station[];
  lines: RailLine[];
  edges: RailEdge[];
  transfers: TransferLink[];
}

export interface GeoPoint {
  lat: number;
  lng: number;
  label: string;
  stationId?: string;
}

export type TripMode = 'oneway' | 'roundtrip';
export type SortMode = 'cheapest' | 'balanced' | 'fastest';
export type TimeQueryMode = 'now' | 'departure' | 'arrival';
export type DayType = 'weekday' | 'holiday';

export interface CustomStationTimetable {
  stationId: string;
  // 毎時の発車分（例: [5, 17, 29, 41, 53]）または特定時刻 "07:12" 形式の文字列配列
  weekdayPattern: string; // カンマ区切り（例: "05, 15, 25, 35, 45, 55" や "07:12, 07:24, 07:36"）
  holidayPattern: string;
}

export interface CommuterPass {
  id: string;
  operator: string;
  fromStationId: string;
  toStationId: string;
  enabled: boolean;
}

export interface SavedPlace {
  id: string;
  name: string;
  point: GeoPoint;
  isHome?: boolean;
}

export interface SearchSettings {
  tripMode: TripMode;
  sortMode: SortMode;
  hourlyWageYen: number; // 自分の1時間の価値（0〜5000円、0円なら現金コストのみ評価）
  maxBikeMinutes: number; // 10 - 60
  bikeSpeedKmh: number; // 12 - 16
  includeParking: boolean;
  defaultParkingFee: number; // yen/day
  customParkingFees: Record<string, number>; // stationId -> yen/day
  allowTicketSplit: boolean; // JR特定区間・分割乗車券（改札出入り/2枚買い）を許可
  commuterPasses: CommuterPass[];
  savedPlaces: SavedPlace[];
  timeQueryMode: TimeQueryMode;
  targetTimeHHMM: string; // "HH:MM"
  dayType: DayType;
  customTimetables: Record<string, CustomStationTimetable>;
}

export interface RailSegmentStep {
  lineId: string;
  lineName: string;
  lineColor: string;
  operator: string;
  fromStation: Station;
  toStation: Station;
  stations: Station[];
  distKm: number;
  timeMin: number;
  trainType?: string; // 例: "新快速・快速" / "特急・準特急" / "普通"
  departTimeStr?: string; // "HH:MM"
  arriveTimeStr?: string; // "HH:MM"
  waitMinBefore?: number;
  usedCustomTimetable?: boolean;
}

export interface SplitTicketInfo {
  splitStationNames: string[];
  normalFareYen: number;
  savingsOneWayYen: number;
  subTickets: { fromName: string; toName: string; fareYen: number }[];
}

export interface OperatorLeg {
  operator: string;
  operatorShortName: string;
  operatorColor: string;
  fareYen: number;
  distKm: number;
  timeMin: number;
  steps: RailSegmentStep[];
  transferWalkMinAfter?: number;
  splitInfo?: SplitTicketInfo;
  passDiscountOneWayYen?: number;
  passCoveredFully?: boolean;
}

export interface RouteCandidate {
  id: string;
  isDirectBike?: boolean; // 電車を使わず目的地まで自転車直行する候補
  originStation: Station;
  destStation: Station;
  isNearestStation: boolean;
  isWalkableOrigin: boolean;
  // Bicycle / access info
  bikeStraightKm: number;
  bikeEstDistKm: number;
  bikeEstTimeMin: number;
  // Rail info
  operatorLegs: OperatorLeg[];
  railOneWayFare: number;
  railTotalFare: number; // x1 or x2 depending on tripMode
  railTimeMin: number;
  destWalkMin: number;
  destWalkKm: number;
  transferCount: number;
  // Parking & totals
  parkingFeeApplied: number;
  configuredParkingFee: number;
  hasCustomParkingFee: boolean;
  totalEffectiveCost: number; // 現金コスト（鉄道運賃 + 駐輪場代）
  totalOneWayTimeMin: number;
  totalTripTimeMin: number; // 片道なら1x、往復なら2x
  timeCostYen: number; // 総移動時間 × 設定時給
  totalTaipaCost: number; // 総合コスト（現金コスト + 時間コスト）
  savingsVsNearest: number; // positive means cheaper than nearest station
  // Cost-performance (タイパ) metrics vs nearest station
  extraTotalMinutesVsNearest: number; // roundtrip-adjusted extra minutes
  hourlySavingsYen: number | null; // null if not saving or faster & cheaper
  isFasterAndCheaper: boolean;
  taipaVerdict: 'best' | 'worth' | 'time_priority' | 'neutral';
  passSavingsTotalYen: number;
  // 時刻表シミュレーション結果（HH:MM）
  leaveOriginTimeStr: string;
  arriveOriginStationTimeStr: string;
  arriveDestTimeStr: string;
  totalWaitMin: number;
  usedCustomTimetable: boolean;
}

export interface TimeBandSummary {
  bandId: '0-10' | '10-20' | '20-40' | '40-60';
  label: string;
  shortLabel: string;
  minMin: number;
  maxMin: number;
  stationCount: number;
  bestCheapest: RouteCandidate | null;
  bestTaipa: RouteCandidate | null;
}

export interface FullZoneComparison {
  totalStationsIn60Min: number;
  bands: TimeBandSummary[];
  overallBestTaipa: RouteCandidate | null;
  overallBestCheapest: RouteCandidate | null;
  // Compare going all the way to overallBestCheapest vs stopping at overallBestTaipa
  extraMinForCheapest: number;
  extraSavingsForCheapest: number;
  incrementalHourlyRate: number | null;
}

export interface BikeRouteGeometry {
  coordinates: [number, number][]; // [lat, lng][]
  distanceKm: number;
  durationMin: number;
  source: 'osrm' | 'estimate';
}

export interface OsmBicycleParking {
  id: number;
  lat: number;
  lng: number;
  name?: string;
  fee?: string;
  charge?: string;
  capacity?: string;
  covered?: string;
  access?: string;
}

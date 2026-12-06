import networkRaw from '../data/osakaRailNetwork.json';
import { computeRouteSchedule } from './timetableEngine';
import type {
  CommuterPass,
  FullZoneComparison,
  GeoPoint,
  OperatorLeg,
  RailEdge,
  RailLine,
  RailNetworkData,
  RailSegmentStep,
  RouteCandidate,
  SearchSettings,
  SplitTicketInfo,
  Station,
  TimeBandSummary,
  TransferLink,
} from '../types/rail';

export const networkData = networkRaw as unknown as RailNetworkData;

// Fast lookup maps
export const stationById = new Map<string, Station>();
export const lineById = new Map<string, RailLine>();
const stationsByOperator = new Map<string, Station[]>();

interface IntraAdj {
  to: string;
  lineId: string | null; // null = same-operator free transfer (e.g. Umeda <-> Higashi-Umeda)
  distKm: number;
  timeMin: number;
}

const intraAdj = new Map<string, IntraAdj[]>();
const interTransfers = new Map<string, { to: string; walkMin: number }[]>();

function initGraph() {
  for (const s of networkData.stations) {
    stationById.set(s.id, s);
    if (!stationsByOperator.has(s.operator)) {
      stationsByOperator.set(s.operator, []);
    }
    stationsByOperator.get(s.operator)!.push(s);
    intraAdj.set(s.id, []);
    interTransfers.set(s.id, []);
  }

  for (const l of networkData.lines) {
    lineById.set(l.id, l);
  }

  for (const e of networkData.edges as RailEdge[]) {
    intraAdj.get(e.from)?.push({
      to: e.to,
      lineId: e.lineId,
      distKm: e.distKm,
      timeMin: e.timeMin,
    });
    intraAdj.get(e.to)?.push({
      to: e.from,
      lineId: e.lineId,
      distKm: e.distKm,
      timeMin: e.timeMin,
    });
  }

  for (const t of networkData.transfers as TransferLink[]) {
    if (t.sameOperator) {
      intraAdj.get(t.from)?.push({
        to: t.to,
        lineId: null,
        distKm: 0,
        timeMin: t.walkMin,
      });
      intraAdj.get(t.to)?.push({
        to: t.from,
        lineId: null,
        distKm: 0,
        timeMin: t.walkMin,
      });
    } else {
      interTransfers.get(t.from)?.push({ to: t.to, walkMin: t.walkMin });
      interTransfers.get(t.to)?.push({ to: t.from, walkMin: t.walkMin });
    }
  }
}

initGraph();

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

export function calcOperatorFare(operator: string, distKm: number): number {
  if (distKm <= 0.001) return 0;
  const table = networkData.operators[operator];
  if (!table) return 200;
  for (const [maxKm, fare] of table.brackets) {
    if (distKm <= maxKm) return fare;
  }
  return table.brackets[table.brackets.length - 1][1];
}

// =====================================================================
// JR西日本 特定区間運賃（私鉄対抗割引・バリアフリー料金込の目安）
// =====================================================================
const JR_SPECIAL_FARES = new Map<string, number>();
function addJrSpecialFare(a: string, b: string, fare: number) {
  JR_SPECIAL_FARES.set(`${a}|${b}`, fare);
  JR_SPECIAL_FARES.set(`${b}|${a}`, fare);
}
addJrSpecialFare('jr:osaka', 'jr:kyoto', 580);
addJrSpecialFare('jr:shin_osaka', 'jr:kyoto', 580);
addJrSpecialFare('jr:osaka', 'jr:sannomiya', 420);
addJrSpecialFare('jr:osaka', 'jr:motomachi', 420);
addJrSpecialFare('jr:osaka', 'jr:kobe', 420);
addJrSpecialFare('jr:osaka', 'jr:takarazuka', 340);
addJrSpecialFare('jr:shin_osaka', 'jr:sannomiya', 510);
addJrSpecialFare('jr:shin_osaka', 'jr:kobe', 510);
addJrSpecialFare('jr:kyoto', 'jr:sannomiya', 1110);
addJrSpecialFare('jr:kyoto', 'jr:kobe', 1110);

// 分割乗車券（改札出入り／きっぷ2枚買い）の主要境界ハブ
const JR_SPLIT_HUBS = [
  'jr:kyoto',
  'jr:osaka',
  'jr:shin_osaka',
  'jr:sannomiya',
  'jr:kobe',
  'jr:amagasaki',
  'jr:takatsuki',
  'jr:tennoji',
];

function calcDirectOperatorFare(
  operator: string,
  startId: string,
  endId: string,
  distKm: number
): number {
  if (operator === 'JR西日本') {
    const sp = JR_SPECIAL_FARES.get(`${startId}|${endId}`);
    if (sp != null) return sp;
  }
  return calcOperatorFare(operator, distKm);
}

interface ResolvedPass {
  operator: string;
  coveredStations: Set<string>;
  coveredList: string[];
  endpoints: [string, string];
}

function resolveCommuterPasses(passes: CommuterPass[]): Map<string, ResolvedPass[]> {
  const map = new Map<string, ResolvedPass[]>();
  for (const pass of passes) {
    if (!pass.enabled) continue;
    const stA = stationById.get(pass.fromStationId);
    const stB = stationById.get(pass.toStationId);
    if (!stA || !stB || stA.operator !== stB.operator) continue;

    // Trace all stations on the shortest intra-operator path between A and B
    const paths = getIntraPathsFrom(stA.id);
    if (!paths.has(stB.id)) continue;

    const covered = new Set<string>();
    let cur: string | null = stB.id;
    while (cur) {
      covered.add(cur);
      if (cur === stA.id) break;
      const node: IntraPathNode | undefined = paths.get(cur);
      cur = node?.prev ?? null;
    }

    const resolved: ResolvedPass = {
      operator: stA.operator,
      coveredStations: covered,
      coveredList: Array.from(covered),
      endpoints: [stA.id, stB.id],
    };
    if (!map.has(stA.operator)) map.set(stA.operator, []);
    map.get(stA.operator)!.push(resolved);
  }
  return map;
}

/**
 * JR西日本の特定区間運賃・分割乗車券（最大2分割）および定期券区間（0円計算）を考慮した最安運賃を計算する。
 */
function calcBestOperatorLegFare(
  operator: string,
  startId: string,
  endId: string,
  directDistKm: number,
  allowTicketSplit: boolean,
  passesByOperator?: Map<string, ResolvedPass[]>
): {
  fareYen: number;
  splitInfo?: SplitTicketInfo;
  passDiscountOneWayYen?: number;
  passCoveredFully?: boolean;
} {
  // まず定期券なしでの最安運賃（JR特定区間・分割込み）を算出
  const base = calcBestWithoutPass(operator, startId, endId, directDistKm, allowTicketSplit);
  const opPasses = passesByOperator?.get(operator);
  if (!opPasses || opPasses.length === 0) {
    return base;
  }

  let bestFare = base.fareYen;
  let bestSplit = base.splitInfo;
  let coveredFully = false;

  const getDist = (a: string, b: string): number | null => {
    const p = getIntraPathsFrom(a).get(b);
    return p ? p.distKm : null;
  };

  for (const pass of opPasses) {
    const startIn = pass.coveredStations.has(startId);
    const endIn = pass.coveredStations.has(endId);

    // 1. 両駅とも定期区間内 -> 0円！
    if (startIn && endIn) {
      return {
        fareYen: 0,
        passDiscountOneWayYen: base.fareYen,
        passCoveredFully: true,
      };
    }

    // 2. 片方だけ定期区間内（乗り越し／手前乗車）-> 定期区間外の最小運賃のみ支払う
    if (startIn !== endIn) {
      const outsideId = startIn ? endId : startId;
      for (const pId of pass.coveredList) {
        const d = getDist(outsideId, pId);
        if (d == null) continue;
        const sub = calcBestWithoutPass(operator, outsideId, pId, d, allowTicketSplit);
        if (sub.fareYen < bestFare) {
          bestFare = sub.fareYen;
          bestSplit = sub.splitInfo;
          coveredFully = false;
        }
      }
    } else {
      // 3. 両駅とも定期外だが定期区間を跨いで利用 -> 両端の定期外区間のみ合算
      const [ep1, ep2] = pass.endpoints;
      const combos: [string, string][] = [
        [ep1, ep2],
        [ep2, ep1],
      ];
      for (const [entry, exit] of combos) {
        const d1 = getDist(startId, entry);
        const d2 = getDist(exit, endId);
        if (d1 == null || d2 == null) continue;
        const f1 = calcBestWithoutPass(operator, startId, entry, d1, allowTicketSplit).fareYen;
        const f2 = calcBestWithoutPass(operator, exit, endId, d2, allowTicketSplit).fareYen;
        if (f1 + f2 < bestFare) {
          bestFare = f1 + f2;
          bestSplit = undefined;
          coveredFully = false;
        }
      }
    }
  }

  if (bestFare < base.fareYen) {
    return {
      fareYen: bestFare,
      splitInfo: bestSplit,
      passDiscountOneWayYen: base.fareYen - bestFare,
      passCoveredFully: coveredFully,
    };
  }

  return base;
}

function calcBestWithoutPass(
  operator: string,
  startId: string,
  endId: string,
  directDistKm: number,
  allowTicketSplit: boolean
): { fareYen: number; splitInfo?: SplitTicketInfo } {
  const normalFare = calcDirectOperatorFare(operator, startId, endId, directDistKm);
  if (!allowTicketSplit || operator !== 'JR西日本' || directDistKm < 12) {
    return { fareYen: normalFare };
  }

  let bestFare = normalFare;
  let bestHubs: string[] = [];
  let bestSubFares: number[] = [];

  const getDist = (a: string, b: string): number | null => {
    const p = getIntraPathsFrom(a).get(b);
    return p ? p.distKm : null;
  };

  // 1分割チェック（例：大阪 → 京都 → 山科 / 宇治 / 嵯峨嵐山、大阪 → 神戸 → 明石、京都 → 大阪 → 三ノ宮）
  for (const h of JR_SPLIT_HUBS) {
    if (h === startId || h === endId) continue;
    const d1 = getDist(startId, h);
    const d2 = getDist(h, endId);
    if (d1 == null || d2 == null) continue;
    // 大幅な迂回（+3.5km超）は除外
    if (d1 + d2 > directDistKm + 3.5) continue;

    const f1 = calcDirectOperatorFare(operator, startId, h, d1);
    const f2 = calcDirectOperatorFare(operator, h, endId, d2);
    if (f1 + f2 < bestFare) {
      bestFare = f1 + f2;
      bestHubs = [h];
      bestSubFares = [f1, f2];
    }
  }

  // 2分割チェック（例：三ノ宮 → 大阪 → 京都 → 山科 / 宇治、明石 → 神戸 → 大阪 → 京都）
  if (directDistKm >= 35) {
    for (const h1 of JR_SPLIT_HUBS) {
      if (h1 === startId || h1 === endId) continue;
      const d1 = getDist(startId, h1);
      if (d1 == null || d1 >= directDistKm) continue;
      const f1 = calcDirectOperatorFare(operator, startId, h1, d1);
      if (f1 >= bestFare) continue;

      for (const h2 of JR_SPLIT_HUBS) {
        if (h2 === startId || h2 === endId || h2 === h1) continue;
        const d2 = getDist(h1, h2);
        const d3 = getDist(h2, endId);
        if (d2 == null || d3 == null) continue;
        if (d1 + d2 + d3 > directDistKm + 4.5) continue;

        const f2 = calcDirectOperatorFare(operator, h1, h2, d2);
        const f3 = calcDirectOperatorFare(operator, h2, endId, d3);
        if (f1 + f2 + f3 < bestFare) {
          bestFare = f1 + f2 + f3;
          bestHubs = [h1, h2];
          bestSubFares = [f1, f2, f3];
        }
      }
    }
  }

  if (bestHubs.length > 0 && bestFare < normalFare) {
    const chain = [startId, ...bestHubs, endId];
    const subTickets = bestSubFares.map((fareYen, i) => ({
      fromName: stationById.get(chain[i])?.name ?? chain[i],
      toName: stationById.get(chain[i + 1])?.name ?? chain[i + 1],
      fareYen,
    }));
    return {
      fareYen: bestFare,
      splitInfo: {
        splitStationNames: bestHubs.map((h) => stationById.get(h)?.name ?? h),
        normalFareYen: normalFare,
        savingsOneWayYen: normalFare - bestFare,
        subTickets,
      },
    };
  }

  return { fareYen: normalFare };
}

// Intra-operator shortest path from a single target station (undirected, so forward == backward)
interface IntraPathNode {
  distKm: number;
  timeMin: number;
  prev: string | null;
  prevLineId: string | null;
}

const intraCache = new Map<string, Map<string, IntraPathNode>>();

function getIntraPathsFrom(sourceId: string): Map<string, IntraPathNode> {
  const cached = intraCache.get(sourceId);
  if (cached) return cached;

  const result = new Map<string, IntraPathNode>();
  const visited = new Set<string>();
  result.set(sourceId, { distKm: 0, timeMin: 0, prev: null, prevLineId: null });

  // Simple binary-heap-free Dijkstra (max ~110 nodes per operator, runs in <0.08ms)
  const queue: { id: string; score: number }[] = [{ id: sourceId, score: 0 }];

  while (queue.length > 0) {
    let minIdx = 0;
    for (let i = 1; i < queue.length; i++) {
      if (queue[i].score < queue[minIdx].score) minIdx = i;
    }
    const current = queue[minIdx];
    queue[minIdx] = queue[queue.length - 1];
    queue.pop();

    if (visited.has(current.id)) continue;
    visited.add(current.id);

    const curNode = result.get(current.id)!;
    const neighbors = intraAdj.get(current.id) || [];

    for (const edge of neighbors) {
      if (visited.has(edge.to)) continue;
      // Add small 2.5 min penalty when switching lines within the same operator
      const lineSwitchPenalty =
        curNode.prevLineId && edge.lineId && curNode.prevLineId !== edge.lineId ? 2.5 : 0;
      const newDist = curNode.distKm + edge.distKm;
      const newTime = curNode.timeMin + edge.timeMin + lineSwitchPenalty;
      // Optimize primarily by distance (which determines fare) and secondarily by time
      const newScore = newDist * 10 + newTime * 0.15;

      const existing = result.get(edge.to);
      const existingScore = existing ? existing.distKm * 10 + existing.timeMin * 0.15 : Infinity;
      if (newScore < existingScore) {
        result.set(edge.to, {
          distKm: newDist,
          timeMin: newTime,
          prev: current.id,
          prevLineId: edge.lineId ?? curNode.prevLineId,
        });
        queue.push({ id: edge.to, score: newScore });
      }
    }
  }

  intraCache.set(sourceId, result);
  return result;
}

function reconstructIntraSteps(startId: string, endId: string): RailSegmentStep[] {
  if (startId === endId) return [];
  // Run intra paths from startId to get parent pointers toward startId
  const paths = getIntraPathsFrom(startId);
  if (!paths.has(endId)) return [];

  // Reconstruct station sequence from startId -> endId
  const rawHops: { from: string; to: string; lineId: string | null; distKm: number; timeMin: number }[] = [];
  let cur: string | null = endId;
  while (cur && cur !== startId) {
    const info: IntraPathNode | undefined = paths.get(cur);
    const prev: string | null = info?.prev ?? null;
    if (!info || !prev) break;
    // Find matching edge between prev and cur
    const edges = (intraAdj.get(prev) || []).filter((e) => e.to === cur);
    const matched =
      edges.find((e) => e.lineId === info.prevLineId) || edges[0];
    rawHops.push({
      from: prev,
      to: cur,
      lineId: matched?.lineId ?? null,
      distKm: matched?.distKm ?? 0,
      timeMin: matched?.timeMin ?? 2,
    });
    cur = prev;
  }
  rawHops.reverse();

  // Merge consecutive hops on the same lineId
  const steps: RailSegmentStep[] = [];
  for (const hop of rawHops) {
    if (!hop.lineId) {
      // Same-operator walk transfer (e.g. Umeda <-> Higashi-Umeda)
      continue;
    }
    const line = lineById.get(hop.lineId);
    const fromSt = stationById.get(hop.from)!;
    const toSt = stationById.get(hop.to)!;
    const last = steps[steps.length - 1];
    if (last && last.lineId === hop.lineId) {
      last.toStation = toSt;
      last.stations.push(toSt);
      last.distKm = Number((last.distKm + hop.distKm).toFixed(2));
      last.timeMin = Number((last.timeMin + hop.timeMin).toFixed(1));
    } else {
      steps.push({
        lineId: hop.lineId,
        lineName: line?.name ?? hop.lineId,
        lineColor: line?.color ?? '#334155',
        operator: fromSt.operator,
        fromStation: fromSt,
        toStation: toSt,
        stations: [fromSt, toSt],
        distKm: Number(hop.distKm.toFixed(2)),
        timeMin: Number(hop.timeMin.toFixed(1)),
      });
    }
  }
  return steps;
}

interface ReverseLegResult {
  fareYen: number;
  timeMin: number;
  destStationId: string;
  destWalkMin: number;
  destWalkKm: number;
  // Chain of operator legs from originStation -> destStation
  legs: {
    startId: string;
    endId: string;
    operator: string;
    fareYen: number;
    distKm: number;
    timeMin: number;
    transferWalkAfter?: number;
    splitInfo?: SplitTicketInfo;
    passDiscountOneWayYen?: number;
    passCoveredFully?: boolean;
  }[];
}

/**
 * Reverse Multi-Operator Cheapest-Fare Dijkstra from destination stations.
 * Computes the globally exact cheapest rail route from EVERY station in Kansai to the destination.
 */
function solveReverseCheapestRail(
  destTargets: { stationId: string; walkMin: number; walkKm: number }[],
  allowTicketSplit: boolean,
  passesByOperator: Map<string, ResolvedPass[]>
): Map<string, ReverseLegResult> {
  // rideEndBest: best cost when arriving at station `u` (ready to finish or transfer from another operator)
  const rideEndBest = new Map<string, ReverseLegResult>();
  // rideStartBest: best cost when boarding `v.operator` at station `v`
  const rideStartBest = new Map<string, ReverseLegResult>();

  const pq: { stationId: string; score: number }[] = [];
  const poppedEnd = new Set<string>();

  const scoreOf = (fare: number, time: number, legsCount: number) =>
    fare * 1000 + time * 10 + legsCount * 5;

  for (const target of destTargets) {
    const res: ReverseLegResult = {
      fareYen: 0,
      timeMin: target.walkMin,
      destStationId: target.stationId,
      destWalkMin: target.walkMin,
      destWalkKm: target.walkKm,
      legs: [],
    };
    rideEndBest.set(target.stationId, res);
    // Also allow 0-yen arrival if origin station == destination station
    rideStartBest.set(target.stationId, res);
    pq.push({ stationId: target.stationId, score: scoreOf(0, target.walkMin, 0) });
  }

  while (pq.length > 0) {
    let minIdx = 0;
    for (let i = 1; i < pq.length; i++) {
      if (pq[i].score < pq[minIdx].score) minIdx = i;
    }
    const { stationId: uId } = pq[minIdx];
    pq[minIdx] = pq[pq.length - 1];
    pq.pop();

    if (poppedEnd.has(uId)) continue;
    poppedEnd.add(uId);

    const endRes = rideEndBest.get(uId)!;
    // Cap at 3 operator legs max (more than 2 operator transfers is never practical in Osaka)
    if (endRes.legs.length >= 3) continue;

    const uStation = stationById.get(uId)!;
    const intraPaths = getIntraPathsFrom(uId);

    // Relax every station `v` in the same operator by riding v -> u
    for (const [vId, intra] of intraPaths.entries()) {
      if (vId === uId) continue;
      const {
        fareYen: legFare,
        splitInfo,
        passDiscountOneWayYen,
        passCoveredFully,
      } = calcBestOperatorLegFare(
        uStation.operator,
        vId,
        uId,
        intra.distKm,
        allowTicketSplit,
        passesByOperator
      );
      const newFare = endRes.fareYen + legFare;
      const newTime = endRes.timeMin + intra.timeMin;
      const newLegsCount = endRes.legs.length + 1;
      const newScore = scoreOf(newFare, newTime, newLegsCount);

      const prevBest = rideStartBest.get(vId);
      const prevScore = prevBest
        ? scoreOf(prevBest.fareYen, prevBest.timeMin, prevBest.legs.length)
        : Infinity;

      if (newScore < prevScore) {
        const candidate: ReverseLegResult = {
          fareYen: newFare,
          timeMin: newTime,
          destStationId: endRes.destStationId,
          destWalkMin: endRes.destWalkMin,
          destWalkKm: endRes.destWalkKm,
          legs: [
            {
              startId: vId,
              endId: uId,
              operator: uStation.operator,
              fareYen: legFare,
              distKm: Number(intra.distKm.toFixed(2)),
              timeMin: Math.round(intra.timeMin),
              splitInfo,
              passDiscountOneWayYen,
              passCoveredFully,
            },
            ...endRes.legs,
          ],
        };
        rideStartBest.set(vId, candidate);

        // Now propagate inter-operator transfers from vId -> wId (so someone arriving at wId can transfer to vId)
        const transfers = interTransfers.get(vId) || [];
        for (const tr of transfers) {
          const wId = tr.to;
          const trTime = candidate.timeMin + tr.walkMin;
          const trScore = scoreOf(candidate.fareYen, trTime, candidate.legs.length);
          const prevEnd = rideEndBest.get(wId);
          const prevEndScore = prevEnd
            ? scoreOf(prevEnd.fareYen, prevEnd.timeMin, prevEnd.legs.length)
            : Infinity;

          if (trScore < prevEndScore) {
            const legsWithTransfer = candidate.legs.map((l, idx) =>
              idx === 0 ? { ...l } : l
            );
            // Note: transfer happens BEFORE leg[0] (i.e. after the preceding operator leg that ends at wId)
            // We'll attach transferWalkAfter when prepending the preceding leg, or store via endRes
            rideEndBest.set(wId, {
              ...candidate,
              timeMin: trTime,
              legs: legsWithTransfer,
            });
            pq.push({ stationId: wId, score: trScore });
          }
        }
      }
    }
  }

  return rideStartBest;
}

export const BIKE_DETOUR_FACTOR = 1.25;
export const WALKABLE_THRESHOLD_KM = 0.55; // Within ~7 min walk, no bike parking needed

export function findNearestStations(lat: number, lng: number, limit = 3): { station: Station; distKm: number }[] {
  return networkData.stations
    .map((station) => ({
      station,
      distKm: haversineKm(lat, lng, station.lat, station.lng),
    }))
    .sort((a, b) => a.distKm - b.distKm)
    .slice(0, limit);
}

export function searchCheapestRoutes(
  origin: GeoPoint,
  destination: GeoPoint,
  settings: SearchSettings
): {
  candidates: RouteCandidate[];
  all60Candidates: RouteCandidate[];
  nearestBaseline: RouteCandidate | null;
  bikeReachRadiusKm: number;
  directBikeDistKm: number;
  directBikeTimeMin: number;
  fullZoneComparison: FullZoneComparison;
} {
  // 1. Determine destination target stations
  let destTargets: { stationId: string; walkMin: number; walkKm: number }[] = [];
  if (destination.stationId && stationById.has(destination.stationId)) {
    destTargets = [{ stationId: destination.stationId, walkMin: 0, walkKm: 0 }];
    // Also include tightly co-located stations at the same hub (within 250m)
    const exactSt = stationById.get(destination.stationId)!;
    for (const s of networkData.stations) {
      if (s.id === exactSt.id) continue;
      const d = haversineKm(exactSt.lat, exactSt.lng, s.lat, s.lng);
      if (d <= 0.25) {
        destTargets.push({
          stationId: s.id,
          walkMin: Math.max(2, Math.round((d / 4.5) * 60)),
          walkKm: Number(d.toFixed(2)),
        });
      }
    }
  } else {
    const nearestDest = findNearestStations(destination.lat, destination.lng, 5);
    const withinWalk = nearestDest.filter((n) => n.distKm <= 1.2);
    const chosen = withinWalk.length > 0 ? withinWalk.slice(0, 4) : [nearestDest[0]];
    destTargets = chosen.map((n) => ({
      stationId: n.station.id,
      walkMin: Math.round(((n.distKm * 1.2) / 4.5) * 60),
      walkKm: Number((n.distKm * 1.2).toFixed(2)),
    }));
  }

  // 2. Resolve commuter passes & run reverse cheapest rail solver for ALL stations in Kansai
  const passesByOperator = resolveCommuterPasses(settings.commuterPasses || []);
  const bestRailByOrigin = solveReverseCheapestRail(
    destTargets,
    settings.allowTicketSplit,
    passesByOperator
  );

  // 3. Determine bicycle reachable stations (always evaluate full 60-min zone for band comparison!)
  const maxRoadKm = (settings.bikeSpeedKmh * settings.maxBikeMinutes) / 60;
  const bikeReachRadiusKm = maxRoadKm / BIKE_DETOUR_FACTOR;
  const radius60Km = (settings.bikeSpeedKmh * 1.0) / BIKE_DETOUR_FACTOR;

  const directStraightKm = haversineKm(origin.lat, origin.lng, destination.lat, destination.lng);
  const directBikeDistKm = Number((directStraightKm * BIKE_DETOUR_FACTOR).toFixed(2));
  const directBikeTimeMin = Math.max(1, Math.round((directBikeDistKm / settings.bikeSpeedKmh) * 60));

  const allWithDist = networkData.stations
    .map((station) => ({
      station,
      straightKm: haversineKm(origin.lat, origin.lng, station.lat, station.lng),
    }))
    .sort((a, b) => a.straightKm - b.straightKm);

  const nearestStationId = origin.stationId || allWithDist[0]?.station.id;

  // Evaluate ALL stations within 60 min + always include nearest station as baseline
  const reachable60 = allWithDist.filter(
    (item) => item.straightKm <= Math.max(radius60Km, bikeReachRadiusKm) || item.station.id === nearestStationId
  );

  const fareMultiplier = settings.tripMode === 'roundtrip' ? 2 : 1;

  const buildCandidate = (
    station: Station,
    straightKm: number
  ): RouteCandidate | null => {
    const rail = bestRailByOrigin.get(station.id);
    if (!rail) return null;
    // Skip trivial 0-fare routes where origin station == destination station unless it's the nearest station
    if (rail.legs.length === 0 && station.id !== nearestStationId) return null;

    const isNearest = station.id === nearestStationId;
    const isWalkable = straightKm <= WALKABLE_THRESHOLD_KM;
    const estDistKm = Number((straightKm * BIKE_DETOUR_FACTOR).toFixed(2));
    // 徒歩圏（<= 550m）は徒歩速度(4.5km/h)で計算し、それ以外は自転車速度で計算
    const estTimeMin =
      straightKm < 0.05
        ? 0
        : isWalkable
          ? Math.max(1, Math.round(((straightKm * 1.2) / 4.5) * 60))
          : Math.max(1, Math.round((estDistKm / settings.bikeSpeedKmh) * 60));

    const hasCustom = Object.prototype.hasOwnProperty.call(settings.customParkingFees, station.id);
    const configuredFee = hasCustom
      ? settings.customParkingFees[station.id]
      : settings.defaultParkingFee;

    // Parking fee is applied once (1 day) even for roundtrip.
    // If station is within walkable distance (<= 550m) and user hasn't set a custom override, parking is 0 yen.
    const parkingFeeApplied = !settings.includeParking
      ? 0
      : isWalkable && !hasCustom
        ? 0
        : configuredFee;

    const railOneWayFare = rail.fareYen;
    const railTotalFare = railOneWayFare * fareMultiplier;
    const totalEffectiveCost = railTotalFare + parkingFeeApplied;

    // Build detailed operator legs with line-level steps
    const operatorLegs: OperatorLeg[] = rail.legs.map((leg, idx) => {
      const opInfo = networkData.operators[leg.operator];
      const steps = reconstructIntraSteps(leg.startId, leg.endId);
      let transferWalkMinAfter: number | undefined;
      if (idx < rail.legs.length - 1) {
        const nextLeg = rail.legs[idx + 1];
        const tr = (interTransfers.get(leg.endId) || []).find((t) => t.to === nextLeg.startId);
        transferWalkMinAfter = tr?.walkMin ?? 4;
      }
      return {
        operator: leg.operator,
        operatorShortName: opInfo?.shortName ?? leg.operator,
        operatorColor: opInfo?.color ?? '#475569',
        fareYen: leg.fareYen,
        distKm: leg.distKm,
        timeMin: leg.timeMin,
        steps,
        transferWalkMinAfter,
        splitInfo: leg.splitInfo,
        passDiscountOneWayYen: leg.passDiscountOneWayYen,
        passCoveredFully: leg.passCoveredFully,
      };
    });

    const passSavingsOneWay = operatorLegs.reduce(
      (sum, l) => sum + (l.passDiscountOneWayYen ?? 0),
      0
    );

    // Total transfers = (total line steps across all legs - 1)
    const totalSteps = operatorLegs.reduce((acc, l) => acc + Math.max(1, l.steps.length), 0);
    const transferCount = Math.max(0, totalSteps - 1);

    // 時刻表・優等列車・待ち時間シミュレーションを適用
    const parkingBufferMin = isWalkable ? 0 : 2;
    const schedule = computeRouteSchedule({
      originStationId: station.id,
      bikeEstTimeMin: estTimeMin,
      parkingBufferMin,
      operatorLegs,
      destWalkMin: rail.destWalkMin,
      timeQueryMode: settings.timeQueryMode ?? 'now',
      targetTimeHHMM: settings.targetTimeHHMM ?? '08:30',
      dayType: settings.dayType ?? 'weekday',
      customTimetables: settings.customTimetables ?? {},
    });

    const railTimeMin =
      operatorLegs.length > 0
        ? schedule.railTimeWithExpressMin
        : Math.max(0, Math.round(rail.timeMin - rail.destWalkMin));

    const totalOneWayTimeMin = estTimeMin + parkingBufferMin + railTimeMin + rail.destWalkMin;
    const totalTripTimeMin = totalOneWayTimeMin * fareMultiplier;
    const hourlyWage = Math.max(0, settings.hourlyWageYen ?? 1200);
    const timeCostYen = Math.round((totalTripTimeMin * hourlyWage) / 60);
    const totalTaipaCost = totalEffectiveCost + timeCostYen;

    return {
      id: `${station.id}->${rail.destStationId}`,
      originStation: station,
      destStation: stationById.get(rail.destStationId)!,
      isNearestStation: isNearest,
      isWalkableOrigin: isWalkable,
      bikeStraightKm: Number(straightKm.toFixed(2)),
      bikeEstDistKm: estDistKm,
      bikeEstTimeMin: estTimeMin,
      operatorLegs: schedule.scheduledLegs,
      railOneWayFare,
      railTotalFare,
      railTimeMin,
      destWalkMin: rail.destWalkMin,
      destWalkKm: rail.destWalkKm,
      transferCount,
      parkingFeeApplied,
      configuredParkingFee: configuredFee,
      hasCustomParkingFee: hasCustom,
      totalEffectiveCost,
      totalOneWayTimeMin,
      totalTripTimeMin,
      timeCostYen,
      totalTaipaCost,
      savingsVsNearest: 0, // computed after baseline is found
      extraTotalMinutesVsNearest: 0,
      hourlySavingsYen: null,
      isFasterAndCheaper: false,
      taipaVerdict: 'neutral',
      passSavingsTotalYen: passSavingsOneWay * fareMultiplier,
      leaveOriginTimeStr: schedule.leaveOriginTimeStr,
      arriveOriginStationTimeStr: schedule.arriveOriginStationTimeStr,
      arriveDestTimeStr: schedule.arriveDestTimeStr,
      totalWaitMin: schedule.totalWaitMin,
      usedCustomTimetable: schedule.usedCustomTimetable,
    };
  };

  const all60Candidates: RouteCandidate[] = [];
  let nearestBaseline: RouteCandidate | null = null;
  const hourlyWage = Math.max(0, settings.hourlyWageYen ?? 1200);

  for (const item of reachable60) {
    const cand = buildCandidate(item.station, item.straightKm);
    if (!cand) continue;
    if (cand.isNearestStation) {
      nearestBaseline = cand;
    }
    all60Candidates.push(cand);
  }

  // 目的地自体が60分圏内なら「自転車で直行（電車なし）」も比較候補として追加
  if (directBikeTimeMin <= 60 && directStraightKm > 0.4) {
    const directParking = settings.includeParking ? settings.defaultParkingFee : 0;
    const directTripTime = directBikeTimeMin * fareMultiplier;
    const directTimeCost = Math.round((directTripTime * hourlyWage) / 60);
    const directSchedule = computeRouteSchedule({
      originStationId: 'direct:bike',
      bikeEstTimeMin: directBikeTimeMin,
      parkingBufferMin: 0,
      operatorLegs: [],
      destWalkMin: 0,
      timeQueryMode: settings.timeQueryMode ?? 'now',
      targetTimeHHMM: settings.targetTimeHHMM ?? '08:30',
      dayType: settings.dayType ?? 'weekday',
      customTimetables: {},
    });
    const destLabelClean = destination.label.replace(/駅.*$/, '');
    const virtualStation: Station = {
      id: 'direct:bike',
      name: `${destLabelClean}（自転車直行）`,
      operator: '自転車のみ',
      lat: destination.lat,
      lng: destination.lng,
      lines: [],
    };
    all60Candidates.push({
      id: 'direct:bike',
      isDirectBike: true,
      originStation: virtualStation,
      destStation: virtualStation,
      isNearestStation: false,
      isWalkableOrigin: false,
      bikeStraightKm: Number(directStraightKm.toFixed(2)),
      bikeEstDistKm: directBikeDistKm,
      bikeEstTimeMin: directBikeTimeMin,
      operatorLegs: [],
      railOneWayFare: 0,
      railTotalFare: 0,
      railTimeMin: 0,
      destWalkMin: 0,
      destWalkKm: 0,
      transferCount: 0,
      parkingFeeApplied: directParking,
      configuredParkingFee: settings.defaultParkingFee,
      hasCustomParkingFee: false,
      totalEffectiveCost: directParking,
      totalOneWayTimeMin: directBikeTimeMin,
      totalTripTimeMin: directTripTime,
      timeCostYen: directTimeCost,
      totalTaipaCost: directParking + directTimeCost,
      savingsVsNearest: 0,
      extraTotalMinutesVsNearest: 0,
      hourlySavingsYen: null,
      isFasterAndCheaper: false,
      taipaVerdict: 'neutral',
      passSavingsTotalYen: 0,
      leaveOriginTimeStr: directSchedule.leaveOriginTimeStr,
      arriveOriginStationTimeStr: directSchedule.arriveOriginStationTimeStr,
      arriveDestTimeStr: directSchedule.arriveDestTimeStr,
      totalWaitMin: 0,
      usedCustomTimetable: false,
    });
  }

  // Compute savings & cost-performance (時給換算) vs nearest station baseline
  const baselineCost = nearestBaseline?.totalEffectiveCost ?? 0;
  const baselineTime = nearestBaseline?.totalOneWayTimeMin ?? 0;

  for (const c of all60Candidates) {
    c.savingsVsNearest = nearestBaseline ? baselineCost - c.totalEffectiveCost : 0;
    const extraOneWay = nearestBaseline ? c.totalOneWayTimeMin - baselineTime : 0;
    const extraTotal = extraOneWay * fareMultiplier;
    c.extraTotalMinutesVsNearest = extraTotal;

    if (!c.isNearestStation && c.savingsVsNearest > 0) {
      if (extraTotal <= 0) {
        c.isFasterAndCheaper = true;
        c.hourlySavingsYen = null;
        c.taipaVerdict = 'best';
      } else {
        c.isFasterAndCheaper = false;
        const rate = Math.round((c.savingsVsNearest / extraTotal) * 60);
        c.hourlySavingsYen = rate;
        c.taipaVerdict = hourlyWage === 0 || rate >= hourlyWage ? 'worth' : 'time_priority';
      }
    } else {
      c.taipaVerdict = 'neutral';
    }
  }

  // Build 60-min Full Zone 4-Band Comparison (〜10分 / 10〜20分 / 20〜40分 / 40〜60分)
  const bandDefs: { bandId: TimeBandSummary['bandId']; label: string; shortLabel: string; minMin: number; maxMin: number }[] = [
    { bandId: '0-10', label: '〜10分（最寄り圏）', shortLabel: '〜10分', minMin: 0, maxMin: 10 },
    { bandId: '10-20', label: '10〜20分（ちょい漕ぎ）', shortLabel: '10〜20分', minMin: 11, maxMin: 20 },
    { bandId: '20-40', label: '20〜40分（中距離）', shortLabel: '20〜40分', minMin: 21, maxMin: 40 },
    { bandId: '40-60', label: '40〜60分（1時間フル）', shortLabel: '40〜60分', minMin: 41, maxMin: 60 },
  ];

  const sortCheapest = (a: RouteCandidate, b: RouteCandidate) =>
    a.totalEffectiveCost !== b.totalEffectiveCost
      ? a.totalEffectiveCost - b.totalEffectiveCost
      : a.totalOneWayTimeMin - b.totalOneWayTimeMin;

  const sortTaipa = (a: RouteCandidate, b: RouteCandidate) =>
    a.totalTaipaCost !== b.totalTaipaCost
      ? a.totalTaipaCost - b.totalTaipaCost
      : a.totalEffectiveCost - b.totalEffectiveCost;

  const bands: TimeBandSummary[] = bandDefs.map((def) => {
    const inBand = all60Candidates.filter(
      (c) => c.bikeEstTimeMin >= def.minMin && c.bikeEstTimeMin <= def.maxMin
    );
    const bestCheapest = inBand.length > 0 ? [...inBand].sort(sortCheapest)[0] : null;
    const bestTaipa = inBand.length > 0 ? [...inBand].sort(sortTaipa)[0] : null;
    return {
      ...def,
      stationCount: inBand.length,
      bestCheapest,
      bestTaipa,
    };
  });

  const overallBestTaipa = all60Candidates.length > 0 ? [...all60Candidates].sort(sortTaipa)[0] : null;
  const overallBestCheapest = all60Candidates.length > 0 ? [...all60Candidates].sort(sortCheapest)[0] : null;

  let extraMinForCheapest = 0;
  let extraSavingsForCheapest = 0;
  let incrementalHourlyRate: number | null = null;
  if (overallBestTaipa && overallBestCheapest && overallBestTaipa.id !== overallBestCheapest.id) {
    extraSavingsForCheapest =
      overallBestTaipa.totalEffectiveCost - overallBestCheapest.totalEffectiveCost;
    extraMinForCheapest =
      overallBestCheapest.totalTripTimeMin - overallBestTaipa.totalTripTimeMin;
    if (extraSavingsForCheapest > 0 && extraMinForCheapest > 0) {
      incrementalHourlyRate = Math.round((extraSavingsForCheapest / extraMinForCheapest) * 60);
    }
  }

  const fullZoneComparison: FullZoneComparison = {
    totalStationsIn60Min: all60Candidates.length,
    bands,
    overallBestTaipa,
    overallBestCheapest,
    extraMinForCheapest,
    extraSavingsForCheapest,
    incrementalHourlyRate,
  };

  // Filter main list by user's current slider (maxBikeMinutes)
  const candidates = all60Candidates.filter(
    (c) =>
      c.bikeStraightKm <= bikeReachRadiusKm ||
      c.isNearestStation ||
      (c.isDirectBike && c.bikeEstTimeMin <= settings.maxBikeMinutes)
  );

  // Sort according to settings.sortMode
  candidates.sort((a, b) => {
    if (settings.sortMode === 'balanced') {
      if (a.totalTaipaCost !== b.totalTaipaCost) {
        return a.totalTaipaCost - b.totalTaipaCost;
      }
    } else if (settings.sortMode === 'fastest') {
      if (a.totalOneWayTimeMin !== b.totalOneWayTimeMin) {
        return a.totalOneWayTimeMin - b.totalOneWayTimeMin;
      }
    }
    if (a.totalEffectiveCost !== b.totalEffectiveCost) {
      return a.totalEffectiveCost - b.totalEffectiveCost;
    }
    if (a.totalOneWayTimeMin !== b.totalOneWayTimeMin) {
      return a.totalOneWayTimeMin - b.totalOneWayTimeMin;
    }
    return a.bikeEstTimeMin - b.bikeEstTimeMin;
  });

  // Deduplicate: keep top 40 candidates (always preserving nearestBaseline)
  const top = candidates.slice(0, 40);
  if (nearestBaseline && !top.some((c) => c.id === nearestBaseline!.id)) {
    top.push(nearestBaseline);
  }

  return {
    candidates: top,
    all60Candidates,
    nearestBaseline,
    bikeReachRadiusKm: Number(bikeReachRadiusKm.toFixed(2)),
    directBikeDistKm,
    directBikeTimeMin,
    fullZoneComparison,
  };
}

export function searchStationsByQuery(query: string, limit = 8): Station[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const exact: Station[] = [];
  const starts: Station[] = [];
  const contains: Station[] = [];

  for (const s of networkData.stations) {
    const name = s.name.toLowerCase();
    const op = s.operator.toLowerCase();
    if (name === q) exact.push(s);
    else if (name.startsWith(q)) starts.push(s);
    else if (name.includes(q) || op.includes(q)) contains.push(s);
  }

  return [...exact, ...starts, ...contains].slice(0, limit);
}

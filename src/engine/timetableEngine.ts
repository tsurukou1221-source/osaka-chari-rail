import type {
  CustomStationTimetable,
  DayType,
  OperatorLeg,
  RailSegmentStep,
  TimeQueryMode,
} from '../types/rail';

// =====================================================================
// 1. 優等列車（新快速・特急・急行・快速）の適用ルール
// =====================================================================
const EXPRESS_LINE_CONFIG: Record<
  string,
  { label: string; minStops: number; speedFactor: number }
> = {
  jr_kyoto: { label: '新快速・快速', minStops: 4, speedFactor: 0.72 },
  jr_yamatoji: { label: '大和路快速', minStops: 4, speedFactor: 0.78 },
  jr_hanwa: { label: '関空・紀州路快速', minStops: 4, speedFactor: 0.78 },
  jr_nara: { label: 'みやこ路快速', minStops: 5, speedFactor: 0.78 },
  jr_takarazuka: { label: '丹波路快速', minStops: 4, speedFactor: 0.8 },
  hankyu_kyoto: { label: '特急・準特急', minStops: 5, speedFactor: 0.75 },
  hankyu_kobe: { label: '特急・通勤特急', minStops: 4, speedFactor: 0.75 },
  hankyu_takarazuka: { label: '急行', minStops: 5, speedFactor: 0.82 },
  hanshin_main: { label: '直通特急・急行', minStops: 5, speedFactor: 0.76 },
  hanshin_namba: { label: '快速急行', minStops: 4, speedFactor: 0.82 },
  keihan_main: { label: '特急・急行', minStops: 5, speedFactor: 0.76 },
  nankai_main: { label: '空港急行・サザン', minStops: 5, speedFactor: 0.76 },
  nankai_koya: { label: '急行・区間急行', minStops: 5, speedFactor: 0.8 },
  kintetsu_nara: { label: '快速急行・急行', minStops: 5, speedFactor: 0.78 },
  kintetsu_osaka: { label: '急行・準急', minStops: 5, speedFactor: 0.78 },
  kintetsu_kyoto: { label: '急行', minStops: 5, speedFactor: 0.8 },
  kintetsu_kashihara: { label: '急行', minStops: 5, speedFactor: 0.8 },
  kintetsu_minamiosaka: { label: '急行・準急', minStops: 5, speedFactor: 0.8 },
};

// =====================================================================
// 2. 路線別の運行間隔（分）モデル: [朝ラッシュ, 日中, 夕ラッシュ, 早朝/深夜]
// =====================================================================
function getLineHeadwayMin(
  lineId: string,
  operator: string,
  minuteOfDay: number,
  dayType: DayType
): number {
  const hour = Math.floor((minuteOfDay % 1440) / 60);
  const isRushMorning = dayType === 'weekday' && hour >= 7 && hour < 9;
  const isRushEvening = dayType === 'weekday' && hour >= 17 && hour < 20;
  const isLateOrEarly = hour < 6 || hour >= 22;

  let base: [number, number, number, number];

  if (lineId === 'metro_midosuji') {
    base = [3, 4, 3, 7];
  } else if (operator === 'Osaka Metro') {
    base = [4, 7, 5, 10];
  } else if (lineId === 'jr_loop' || lineId === 'jr_kyoto') {
    base = [4, 6, 4, 10];
  } else if (
    lineId === 'jr_wakayama' ||
    lineId === 'jr_sakurai' ||
    lineId === 'kintetsu_tawaramoto' ||
    lineId === 'kintetsu_gose'
  ) {
    base = [15, 25, 18, 30];
  } else if (operator === '大阪モノレール' || operator === '京都市営地下鉄' || operator === '神戸市営地下鉄') {
    base = [6, 10, 7, 13];
  } else if (
    operator === '阪急電鉄' ||
    operator === '阪神電車' ||
    operator === '京阪電車' ||
    operator === '南海電鉄' ||
    operator === '近鉄' ||
    operator === 'JR西日本'
  ) {
    base = [5, 10, 6, 12];
  } else {
    base = [6, 10, 8, 14];
  }

  const holidayBonus = dayType === 'holiday' ? 1 : 0;
  if (isRushMorning) return base[0];
  if (isRushEvening) return base[2];
  if (isLateOrEarly) return base[3];
  return base[1] + holidayBonus;
}

export function getCurrentHHMM(): string {
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function getDefaultDayType(): DayType {
  const day = new Date().getDay();
  return day === 0 || day === 6 ? 'holiday' : 'weekday';
}

export function parseHHMMToMin(hhmm: string): number {
  const parts = hhmm.split(':');
  const h = Math.max(0, Math.min(23, parseInt(parts[0] || '0', 10) || 0));
  const m = Math.max(0, Math.min(59, parseInt(parts[1] || '0', 10) || 0));
  return h * 60 + m;
}

export function formatMinToHHMM(totalMin: number): string {
  const normalized = ((Math.round(totalMin) % 1440) + 1440) % 1440;
  const h = Math.floor(normalized / 60);
  const m = normalized % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/**
 * マイ時刻表パターン文字列から、指定時刻以降の最も近い発車時刻（分）を探索。
 * 対応書式:
 *  - 毎時パターン: "05, 15, 25, 35, 45, 55"
 *  - 絶対時刻リスト: "07:12, 07:24, 07:36, 08:05"
 */
function findNextCustomDeparture(
  arrivalMin: number,
  pattern: string
): number | null {
  const tokens = pattern
    .split(/[,、\s]+/)
    .map((t) => t.trim())
    .filter(Boolean);
  if (tokens.length === 0) return null;

  const exactMinutes: number[] = [];
  const hourlyMinutes: number[] = [];

  for (const tok of tokens) {
    if (tok.includes(':')) {
      const m = parseHHMMToMin(tok);
      exactMinutes.push(m);
    } else {
      const m = parseInt(tok, 10);
      if (!Number.isNaN(m) && m >= 0 && m <= 59) {
        hourlyMinutes.push(m);
      }
    }
  }

  let best: number | null = null;
  const arrNorm = ((Math.round(arrivalMin) % 1440) + 1440) % 1440;

  if (exactMinutes.length > 0) {
    const sorted = [...exactMinutes].sort((a, b) => a - b);
    for (const m of sorted) {
      if (m >= arrNorm) {
        best = m;
        break;
      }
    }
  }

  if (hourlyMinutes.length > 0) {
    const sortedH = [...new Set(hourlyMinutes)].sort((a, b) => a - b);
    const arrHour = Math.floor(arrNorm / 60);
    const arrM = arrNorm % 60;
    let candidate: number | null = null;
    for (const m of sortedH) {
      if (m >= arrM) {
        candidate = arrHour * 60 + m;
        break;
      }
    }
    if (candidate === null) {
      candidate = (arrHour + 1) * 60 + sortedH[0];
    }
    if (best === null || candidate < best) {
      best = candidate;
    }
  }

  return best;
}

function getNextSimulatedDeparture(
  arrivalMin: number,
  lineId: string,
  operator: string,
  dayType: DayType
): { departMin: number; waitMin: number } {
  const headway = getLineHeadwayMin(lineId, operator, arrivalMin, dayType);
  // 路線ごとの疑似オフセット（毎回同じ駅で一貫したダイヤに見えるようにする）
  let hash = 0;
  for (let i = 0; i < lineId.length; i++) hash = (hash * 31 + lineId.charCodeAt(i)) % 60;
  const phase = hash % headway;

  // 最小乗換/ホーム移動バッファ 1分
  const readyMin = Math.ceil(arrivalMin) + 1;
  const rem = (readyMin - phase) % headway;
  const waitExtra = rem === 0 ? 0 : headway - rem;
  const departMin = readyMin + waitExtra;
  return {
    departMin,
    waitMin: Math.max(1, departMin - Math.round(arrivalMin)),
  };
}

/**
 * 優等列車（新快速・特急・急行）の判定と所要時間調整をステップへ適用
 */
export function applyExpressSpeedToStep(step: RailSegmentStep): RailSegmentStep {
  const stops = Math.max(1, step.stations.length - 1);
  const cfg = EXPRESS_LINE_CONFIG[step.lineId];
  if (cfg && stops >= cfg.minStops && step.distKm >= 6.5) {
    return {
      ...step,
      trainType: cfg.label,
      timeMin: Number(Math.max(4, step.timeMin * cfg.speedFactor).toFixed(1)),
    };
  }
  return {
    ...step,
    trainType: '普通',
  };
}

/**
 * ルート全体の発着時刻（HH:MM）と待ち時間を計算する。
 * timeQueryMode === 'arrival' の場合は到着希望時刻から逆算して自宅出発時刻を決定する。
 */
export function computeRouteSchedule(params: {
  originStationId: string;
  bikeEstTimeMin: number;
  parkingBufferMin: number; // 自転車駐輪〜改札の目安（徒歩圏なら0分、自転車なら2分）
  operatorLegs: OperatorLeg[];
  destWalkMin: number;
  timeQueryMode: TimeQueryMode;
  targetTimeHHMM: string;
  dayType: DayType;
  customTimetables: Record<string, CustomStationTimetable>;
}): {
  scheduledLegs: OperatorLeg[];
  leaveOriginTimeStr: string;
  arriveOriginStationTimeStr: string;
  arriveDestTimeStr: string;
  totalWaitMin: number;
  railTimeWithExpressMin: number;
  usedCustomTimetable: boolean;
} {
  const {
    originStationId,
    bikeEstTimeMin,
    parkingBufferMin,
    operatorLegs,
    destWalkMin,
    timeQueryMode,
    targetTimeHHMM,
    dayType,
    customTimetables,
  } = params;

  const baseTargetMin =
    timeQueryMode === 'now' ? parseHHMMToMin(getCurrentHHMM()) : parseHHMMToMin(targetTimeHHMM);

  // まず優等列車スピードを反映したレグを作成
  const expressLegs: OperatorLeg[] = operatorLegs.map((leg) => {
    const steps = leg.steps.map(applyExpressSpeedToStep);
    const timeMin = Math.round(steps.reduce((s, st) => s + st.timeMin, 0));
    return { ...leg, steps, timeMin };
  });

  // 順方向シミュレーション関数
  const simulateForward = (leaveMin: number) => {
    let curMin = leaveMin + bikeEstTimeMin;
    const arriveStationMin = curMin;
    curMin += parkingBufferMin;

    let totalWait = 0;
    let usedCustom = false;

    const scheduledLegs: OperatorLeg[] = expressLegs.map((leg, legIdx) => {
      const scheduledSteps: RailSegmentStep[] = leg.steps.map((step, stepIdx) => {
        const isFirstStep = legIdx === 0 && stepIdx === 0;
        let departMin: number;
        let waitMin: number;
        let stepUsedCustom = false;

        if (isFirstStep) {
          const custom = customTimetables[originStationId];
          const pat = custom
            ? dayType === 'holiday'
              ? custom.holidayPattern
              : custom.weekdayPattern
            : '';
          const nextCustom = pat ? findNextCustomDeparture(curMin + 1, pat) : null;
          if (nextCustom !== null) {
            departMin = nextCustom;
            waitMin = Math.max(0, departMin - Math.round(curMin));
            stepUsedCustom = true;
            usedCustom = true;
          } else {
            const sim = getNextSimulatedDeparture(curMin, step.lineId, step.operator, dayType);
            departMin = sim.departMin;
            waitMin = sim.waitMin;
          }
        } else {
          const sim = getNextSimulatedDeparture(curMin, step.lineId, step.operator, dayType);
          departMin = sim.departMin;
          waitMin = sim.waitMin;
        }

        const rideMin = Math.max(1, Math.round(step.timeMin));
        const arriveMin = departMin + rideMin;
        totalWait += waitMin;
        curMin = arriveMin;

        return {
          ...step,
          waitMinBefore: waitMin,
          departTimeStr: formatMinToHHMM(departMin),
          arriveTimeStr: formatMinToHHMM(arriveMin),
          usedCustomTimetable: stepUsedCustom,
        };
      });

      if (leg.transferWalkMinAfter) {
        curMin += leg.transferWalkMinAfter;
      }

      return { ...leg, steps: scheduledSteps };
    });

    const arriveDestMin = curMin + destWalkMin;
    const railTimeWithExpressMin = Math.max(
      0,
      Math.round(arriveDestMin - destWalkMin - arriveStationMin - parkingBufferMin)
    );

    return {
      scheduledLegs,
      leaveMin,
      arriveStationMin,
      arriveDestMin,
      totalWait,
      railTimeWithExpressMin,
      usedCustom,
    };
  };

  if (timeQueryMode === 'arrival') {
    // 到着希望時刻に間に合う最も遅い出発時刻を2パスで逆算
    const estRideTotal = expressLegs.reduce(
      (s, l) => s + l.timeMin + (l.transferWalkMinAfter ?? 0) + 4,
      0
    );
    let guessLeave = baseTargetMin - (bikeEstTimeMin + parkingBufferMin + estRideTotal + destWalkMin);
    let sim = simulateForward(guessLeave);
    const diff = sim.arriveDestMin - baseTargetMin;
    if (diff !== 0) {
      guessLeave -= diff;
      sim = simulateForward(guessLeave);
      // まだ遅れる場合は1分ずつ最大15分前倒し
      let guard = 0;
      while (sim.arriveDestMin > baseTargetMin && guard < 15) {
        guessLeave -= 1;
        sim = simulateForward(guessLeave);
        guard++;
      }
    }
    return {
      scheduledLegs: sim.scheduledLegs,
      leaveOriginTimeStr: formatMinToHHMM(sim.leaveMin),
      arriveOriginStationTimeStr: formatMinToHHMM(sim.arriveStationMin),
      arriveDestTimeStr: formatMinToHHMM(sim.arriveDestMin),
      totalWaitMin: sim.totalWait,
      railTimeWithExpressMin: sim.railTimeWithExpressMin,
      usedCustomTimetable: sim.usedCustom,
    };
  }

  const sim = simulateForward(baseTargetMin);
  return {
    scheduledLegs: sim.scheduledLegs,
    leaveOriginTimeStr: formatMinToHHMM(sim.leaveMin),
    arriveOriginStationTimeStr: formatMinToHHMM(sim.arriveStationMin),
    arriveDestTimeStr: formatMinToHHMM(sim.arriveDestMin),
    totalWaitMin: sim.totalWait,
    railTimeWithExpressMin: sim.railTimeWithExpressMin,
    usedCustomTimetable: sim.usedCustom,
  };
}

/**
 * Yahoo!乗換案内の実時刻表検索URLを生成（起点駅・到着駅・自転車到着時刻を自動セット）
 */
export function buildYahooTransitUrl(
  fromStationName: string,
  toStationName: string,
  stationDepartHHMM: string
): string {
  const cleanName = (n: string) => n.replace(/\(.*?\)/g, '').trim();
  const now = new Date();
  const [hh, mm] = stationDepartHHMM.split(':');
  const mStr = (mm || '00').padStart(2, '0');
  const params = new URLSearchParams({
    from: cleanName(fromStationName),
    to: cleanName(toStationName),
    y: String(now.getFullYear()),
    m: String(now.getMonth() + 1).padStart(2, '0'),
    d: String(now.getDate()).padStart(2, '0'),
    hh: (hh || '08').padStart(2, '0'),
    m1: mStr[0],
    m2: mStr[1],
    type: '1', // 出発時刻指定
    ticket: 'ic',
  });
  return `https://transit.yahoo.co.jp/search/result?${params.toString()}`;
}

/**
 * Googleマップ乗換案内の実ダイヤURLを生成
 */
export function buildGoogleMapsTransitUrl(
  fromStationName: string,
  toStationName: string
): string {
  const cleanName = (n: string) => `${n.replace(/\(.*?\)/g, '').trim()}駅`;
  const params = new URLSearchParams({
    api: '1',
    origin: cleanName(fromStationName),
    destination: cleanName(toStationName),
    travelmode: 'transit',
  });
  return `https://www.google.com/maps/dir/?${params.toString()}`;
}

import React, { useState } from 'react';
import {
  Bike,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  Footprints,
  Map as MapIcon,
  ParkingCircle,
  Pencil,
  Scissors,
  Ticket,
  Timer,
  TrainFront,
  Zap,
} from 'lucide-react';
import {
  buildGoogleMapsTransitUrl,
  buildYahooTransitUrl,
} from '../engine/timetableEngine';
import type { RouteCandidate, SortMode, TripMode } from '../types/rail';

interface RouteCardProps {
  candidate: RouteCandidate;
  rank: number;
  sortMode: SortMode;
  tripMode: TripMode;
  includeParking: boolean;
  hourlyWageYen: number;
  isSelected: boolean;
  onSelect: () => void;
  onOpenMapMobile?: () => void;
  onUpdateStationParking: (stationId: string, fee: number | null) => void;
}

export const RouteCard: React.FC<RouteCardProps> = ({
  candidate,
  rank,
  sortMode,
  tripMode,
  includeParking,
  hourlyWageYen,
  isSelected,
  onSelect,
  onOpenMapMobile,
  onUpdateStationParking,
}) => {
  const [editingFee, setEditingFee] = useState(false);
  const [feeInput, setFeeInput] = useState(String(candidate.configuredParkingFee));

  const handleSaveFee = (e: React.FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const parsed = Math.max(0, Math.min(5000, parseInt(feeInput, 10) || 0));
    onUpdateStationParking(candidate.originStation.id, parsed);
    setEditingFee(false);
  };

  const isTopRank = rank === 1;
  const topRankLabel =
    sortMode === 'cheapest'
      ? '1位 現金最安'
      : sortMode === 'fastest'
        ? '1位 最速'
        : '1位 コスパ最強';
  const savings = candidate.savingsVsNearest;
  const splitLegs = candidate.operatorLegs.filter((l) => l.splitInfo);
  const totalSplitSavings =
    splitLegs.reduce((sum, l) => sum + (l.splitInfo?.savingsOneWayYen ?? 0), 0) *
    (tripMode === 'roundtrip' ? 2 : 1);
  const splitStationsLabel = splitLegs
    .flatMap((l) => l.splitInfo?.splitStationNames ?? [])
    .join('・');

  return (
    <div
      onClick={onSelect}
      className={`group cursor-pointer rounded-2xl border p-3.5 transition-all ${
        isSelected
          ? 'border-blue-500 bg-blue-50/40 shadow-md ring-2 ring-blue-100'
          : 'border-slate-200 bg-white hover:border-slate-300 hover:shadow-sm'
      }`}
    >
      {/* Top Row: Rank badges + Total Cost */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span
            className={`inline-flex items-center rounded-lg px-2 py-0.5 text-xs font-bold ${
              isTopRank
                ? 'bg-emerald-600 text-white'
                : rank <= 3
                  ? 'bg-slate-800 text-white'
                  : 'bg-slate-100 text-slate-600'
            }`}
          >
            {isTopRank ? topRankLabel : `${rank}位`}
          </span>

          {candidate.isDirectBike && (
            <span className="inline-flex items-center rounded-lg bg-teal-600 px-2 py-0.5 text-[11px] font-bold text-white">
              🚲 自転車直行
            </span>
          )}

          {candidate.isNearestStation && (
            <span className="inline-flex items-center rounded-lg bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800">
              通常最寄り駅
            </span>
          )}

          {!candidate.isNearestStation && savings > 0 && (
            <span className="inline-flex items-center rounded-lg bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-700">
              -{savings.toLocaleString()}円 おトク
            </span>
          )}
          {!candidate.isNearestStation && savings < 0 && (
            <span className="inline-flex items-center rounded-lg bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-600">
              +{Math.abs(savings).toLocaleString()}円 割高
            </span>
          )}
          {!candidate.isNearestStation && savings === 0 && (
            <span className="inline-flex items-center rounded-lg bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-500">
              最寄り駅と同額
            </span>
          )}

          {totalSplitSavings > 0 && (
            <span
              className="inline-flex items-center gap-0.5 rounded-lg bg-violet-100 px-2 py-0.5 text-[11px] font-bold text-violet-800"
              title="JR特定区間運賃を使った分割乗車券（改札出入り／2枚買い）適用"
            >
              <Scissors className="h-3 w-3" />
              {splitStationsLabel}分割 (-¥{totalSplitSavings})
            </span>
          )}

          {candidate.passSavingsTotalYen > 0 && (
            <span
              className="inline-flex items-center gap-0.5 rounded-lg bg-sky-100 px-2 py-0.5 text-[11px] font-bold text-sky-800"
              title="登録済みの定期券区間を適用して運賃を割引"
            >
              <Ticket className="h-3 w-3" />
              定期 (-¥{candidate.passSavingsTotalYen.toLocaleString()})
            </span>
          )}

          {candidate.taipaVerdict === 'best' && (
            <span
              className="inline-flex items-center gap-0.5 rounded-lg bg-amber-400/25 px-2 py-0.5 text-[11px] font-extrabold text-amber-900"
              title="最寄り駅発よりも安くて速い最強ルート！"
            >
              <Zap className="h-3 w-3 text-amber-600" />
              速くて安い！
            </span>
          )}

          {candidate.taipaVerdict === 'worth' && candidate.hourlySavingsYen !== null && (
            <span
              className="inline-flex items-center gap-0.5 rounded-lg bg-teal-100 px-2 py-0.5 text-[11px] font-bold text-teal-800"
              title={`最寄り駅発より計+${candidate.extraTotalMinutesVsNearest}分で¥${candidate.savingsVsNearest}節約（時給¥${candidate.hourlySavingsYen.toLocaleString()}相当 ≥ 設定時給¥${hourlyWageYen.toLocaleString()}）`}
            >
              <Timer className="h-3 w-3" />
              漕ぐ価値あり（時給¥{candidate.hourlySavingsYen.toLocaleString()}相当）
            </span>
          )}

          {candidate.taipaVerdict === 'time_priority' && candidate.hourlySavingsYen !== null && (
            <span
              className="inline-flex items-center gap-0.5 rounded-lg bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800 ring-1 ring-amber-200/80"
              title={`最寄り駅発より計+${candidate.extraTotalMinutesVsNearest}分で¥${candidate.savingsVsNearest}節約（時給¥${candidate.hourlySavingsYen.toLocaleString()}相当 < 設定時給¥${hourlyWageYen.toLocaleString()}）`}
            >
              <Timer className="h-3 w-3 text-amber-600" />
              時間優先おすすめ（時給¥{candidate.hourlySavingsYen.toLocaleString()}相当）
            </span>
          )}
        </div>

        <div className="shrink-0 text-right">
          <div className="text-xl font-extrabold leading-none tracking-tight text-slate-900">
            ¥{candidate.totalEffectiveCost.toLocaleString()}
          </div>
          <div className="mt-0.5 text-[10px] font-medium text-slate-500">
            {tripMode === 'roundtrip' ? '往復 現金コスト' : '片道 現金コスト'}
          </div>
          {hourlyWageYen > 0 && (
            <div
              className="mt-0.5 text-[10px] font-bold text-indigo-700"
              title={`総合コスト（低いほどお得） = 現金¥${candidate.totalEffectiveCost.toLocaleString()} + 時間コスト¥${candidate.timeCostYen.toLocaleString()}（${candidate.totalTripTimeMin}分 × 時給¥${hourlyWageYen.toLocaleString()}）`}
            >
              総合コスト ¥{candidate.totalTaipaCost.toLocaleString()}
            </div>
          )}
        </div>
      </div>

      {/* Departure -> Arrival Schedule Line (Yahoo!乗換案内風) */}
      <div className="mt-2 flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5 text-xs ring-1 ring-slate-200/70">
        <div className="flex items-center gap-1.5 font-extrabold text-slate-900">
          <Clock className="h-3.5 w-3.5 text-blue-600" />
          <span>
            {candidate.leaveOriginTimeStr}発 → {candidate.arriveDestTimeStr}着
          </span>
          {candidate.usedCustomTimetable && (
            <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
              マイ時刻表
            </span>
          )}
        </div>
        <span className="text-[11px] font-semibold text-slate-500">
          片道 {candidate.totalOneWayTimeMin}分 (乗換{candidate.transferCount}回)
        </span>
      </div>

      {/* Origin Station + Bike Access */}
      <div className="mt-2.5 flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="truncate text-sm font-bold text-slate-900">
            {candidate.isDirectBike
              ? candidate.originStation.name
              : `${candidate.originStation.name}駅`}
          </span>
          <span className="shrink-0 text-xs text-slate-500">
            ({candidate.originStation.operator})
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1 rounded-full bg-teal-50 px-2 py-0.5 text-xs font-semibold text-teal-700">
          {candidate.isWalkableOrigin ? (
            <>
              <Footprints className="h-3.5 w-3.5" />
              <span>徒歩約{candidate.bikeEstTimeMin}分 ({candidate.bikeStraightKm.toFixed(1)}km)</span>
            </>
          ) : (
            <>
              <Bike className="h-3.5 w-3.5" />
              <span>
                {candidate.bikeEstTimeMin}分 ({candidate.bikeEstDistKm.toFixed(1)}km)
              </span>
            </>
          )}
        </div>
      </div>

      {/* Cost Breakdown Pill */}
      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
        <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 font-medium text-slate-700">
          <TrainFront className="h-3 w-3 text-slate-500" />
          電車 ¥{candidate.railTotalFare.toLocaleString()}
          {tripMode === 'roundtrip' && (
            <span className="text-[10px] text-slate-500">
              (¥{candidate.railOneWayFare}×2)
            </span>
          )}
        </span>

        <span className="text-slate-400">+</span>

        {!editingFee ? (
          <span className="inline-flex items-center gap-1 rounded-md bg-indigo-50 px-2 py-0.5 font-medium text-indigo-700">
            <ParkingCircle className="h-3 w-3" />
            {!includeParking ? (
              <span>駐輪場 OFF</span>
            ) : candidate.isWalkableOrigin && !candidate.hasCustomParkingFee ? (
              <span>駐輪場 ¥0 (徒歩圏)</span>
            ) : (
              <span>
                駐輪場 ¥{candidate.parkingFeeApplied.toLocaleString()}
                {candidate.hasCustomParkingFee && (
                  <span className="ml-0.5 text-[10px] text-indigo-500">(個別)</span>
                )}
              </span>
            )}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setFeeInput(String(candidate.configuredParkingFee));
                setEditingFee(true);
              }}
              className="ml-0.5 rounded p-0.5 text-indigo-500 hover:bg-indigo-100 hover:text-indigo-800"
              title="この駅の駐輪場代を編集"
            >
              <Pencil className="h-3 w-3" />
            </button>
          </span>
        ) : (
          <form
            onSubmit={handleSaveFee}
            onClick={(e) => e.stopPropagation()}
            className="inline-flex items-center gap-1 rounded-md border border-indigo-300 bg-white px-1.5 py-0.5"
          >
            <span className="text-[11px] text-slate-500">¥</span>
            <input
              type="number"
              min={0}
              max={5000}
              step={10}
              value={feeInput}
              onChange={(e) => setFeeInput(e.target.value)}
              className="w-14 text-xs font-bold text-slate-800 focus:outline-none"
              autoFocus
            />
            <button
              type="submit"
              className="rounded bg-indigo-600 p-0.5 text-white hover:bg-indigo-700"
              title="保存"
            >
              <Check className="h-3 w-3" />
            </button>
          </form>
        )}
      </div>

      {/* Rail Summary Line */}
      <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-slate-100 pt-2">
        <div className="flex flex-wrap items-center gap-1">
          {candidate.operatorLegs.length === 0 ? (
            <span className="text-xs font-medium text-slate-500">鉄道乗車なし</span>
          ) : (
            candidate.operatorLegs.flatMap((leg, legIdx) =>
              leg.steps.map((step, stepIdx) => (
                <React.Fragment key={`${legIdx}-${stepIdx}`}>
                  {(legIdx > 0 || stepIdx > 0) && (
                    <span className="text-[10px] text-slate-400">→</span>
                  )}
                  <span
                    className="rounded px-1.5 py-0.5 text-[10px] font-bold text-white"
                    style={{ backgroundColor: step.lineColor }}
                  >
                    {step.lineName.replace('Osaka Metro ', '')}
                  </span>
                </React.Fragment>
              ))
            )
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5 text-xs text-slate-500">
          <Clock className="h-3.5 w-3.5" />
          <span className="font-semibold text-slate-700">
            {tripMode === 'roundtrip'
              ? `往復${candidate.totalTripTimeMin}分`
              : `計${candidate.totalOneWayTimeMin}分`}
          </span>
          <span className="text-[10px] text-slate-500">
            (🚲{candidate.bikeEstTimeMin}+🚃{candidate.railTimeMin}分)
          </span>
          {isSelected ? (
            <ChevronUp className="h-4 w-4 text-blue-500" />
          ) : (
            <ChevronDown className="h-4 w-4 text-slate-400" />
          )}
        </div>
      </div>

      {/* Expanded Step-by-step Itinerary when Selected */}
      {isSelected && (
        <div className="mt-3 space-y-2 rounded-xl bg-white p-3 text-xs shadow-inner ring-1 ring-slate-200/80">
          <div className="flex items-center gap-2 text-teal-700">
            {candidate.isWalkableOrigin ? (
              <Footprints className="h-4 w-4 shrink-0" />
            ) : (
              <Bike className="h-4 w-4 shrink-0" />
            )}
            <div className="font-semibold">
              <span className="mr-1.5 font-mono text-[11px] font-bold text-slate-900">
                {candidate.leaveOriginTimeStr}
              </span>
              出発地 → {candidate.originStation.name}駅
              <span className="ml-1.5 font-mono text-[11px] text-slate-500">
                ({candidate.arriveOriginStationTimeStr}着)
              </span>
            </div>
            <div className="ml-auto shrink-0 text-[11px] text-slate-500">
              {candidate.bikeEstTimeMin}分
            </div>
          </div>

          {includeParking && candidate.parkingFeeApplied > 0 && (
            <div className="ml-2 border-l-2 border-dashed border-teal-300 pl-3 text-[11px] text-indigo-700">
              🅿️ 駅前駐輪場に駐輪（1日 ¥{candidate.parkingFeeApplied.toLocaleString()}・改札移動 約2分）
            </div>
          )}

          {candidate.operatorLegs.map((leg, legIdx) => (
            <div key={legIdx} className="space-y-1.5">
              {leg.steps.map((step, stepIdx) => (
                <div
                  key={stepIdx}
                  className="ml-2 border-l-4 py-0.5 pl-3"
                  style={{ borderColor: step.lineColor }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1.5">
                      <span className="font-bold text-slate-800">{step.lineName}</span>
                      {step.trainType && (
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                            step.trainType === '普通'
                              ? 'bg-slate-100 text-slate-600'
                              : 'bg-rose-100 text-rose-700'
                          }`}
                        >
                          {step.trainType}
                        </span>
                      )}
                    </div>
                    {stepIdx === 0 && (
                      <span
                        className={`rounded px-1.5 py-0.5 text-[11px] font-bold ${
                          leg.passCoveredFully
                            ? 'bg-sky-100 text-sky-800'
                            : leg.passDiscountOneWayYen
                              ? 'bg-sky-50 text-sky-700'
                              : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {leg.passCoveredFully
                          ? '🎫 定期内 ¥0'
                          : leg.passDiscountOneWayYen
                            ? `🎫 定期適用 片道 ¥${leg.fareYen}`
                            : `片道 ¥${leg.fareYen}`}
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 flex items-center justify-between text-[11px] text-slate-600">
                    <span>
                      {step.departTimeStr && (
                        <b className="mr-1 font-mono text-slate-900">
                          {step.departTimeStr}発
                        </b>
                      )}
                      {step.fromStation.name} → {step.toStation.name}
                      {step.arriveTimeStr && (
                        <b className="ml-1 font-mono text-slate-900">
                          {step.arriveTimeStr}着
                        </b>
                      )}
                    </span>
                    <span className="shrink-0 text-[10px] text-slate-500">
                      乗車{Math.round(step.timeMin)}分
                      {step.waitMinBefore ? `・待${step.waitMinBefore}分` : ''}
                    </span>
                  </div>
                </div>
              ))}
              {leg.splitInfo && (
                <div className="ml-2 rounded-lg border border-violet-200 bg-violet-50 px-2.5 py-1.5 text-[11px] text-violet-900">
                  <div className="flex items-center gap-1 font-bold">
                    <Scissors className="h-3.5 w-3.5 text-violet-600" />
                    <span>
                      {leg.splitInfo.splitStationNames.join('・')}駅で分割ワザ適用（片道 -¥
                      {leg.splitInfo.savingsOneWayYen} おトク）
                    </span>
                  </div>
                  <div className="mt-0.5 text-[10px] text-violet-800">
                    {leg.splitInfo.subTickets
                      .map((t) => `${t.fromName}→${t.toName} ¥${t.fareYen}`)
                      .join(' ＋ ')}{' '}
                    ＝ <b>¥{leg.fareYen}</b>（通常通し ¥{leg.splitInfo.normalFareYen}）
                  </div>
                  <div className="mt-0.5 text-[10px] text-violet-600">
                    ※ICカードは{leg.splitInfo.splitStationNames.join('・')}駅で改札出入り／紙のきっぷは区間別に購入
                  </div>
                </div>
              )}
              {leg.transferWalkMinAfter != null && (
                <div className="ml-2 border-l-2 border-dotted border-slate-300 pl-3 text-[11px] text-amber-700">
                  🚶 改札乗換（徒歩 約{leg.transferWalkMinAfter}分・別会社乗換）
                </div>
              )}
            </div>
          ))}

          {candidate.destWalkMin > 0 && (
            <div className="flex items-center gap-2 text-slate-600">
              <Footprints className="h-4 w-4 shrink-0 text-rose-500" />
              <span>
                {candidate.destStation.name}駅 → 目的地
                <b className="ml-1.5 font-mono text-[11px] text-slate-900">
                  ({candidate.arriveDestTimeStr}着)
                </b>
              </span>
              <span className="ml-auto text-[11px] text-slate-500">
                徒歩{candidate.destWalkMin}分
              </span>
            </div>
          )}

          {/* 1-Tap Real Timetable External Links & Mobile Map Button */}
          <div
            className="flex flex-wrap gap-1.5 border-t border-slate-100 pt-2"
            onClick={(e) => e.stopPropagation()}
          >
            {onOpenMapMobile && (
              <button
                type="button"
                onClick={onOpenMapMobile}
                className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1.5 text-[11px] font-bold text-white md:hidden"
              >
                <MapIcon className="h-3 w-3" />
                地図でルート確認
              </button>
            )}
            {candidate.operatorLegs.length > 0 && (
              <>
                <a
                  href={buildYahooTransitUrl(
                    candidate.originStation.name,
                    candidate.destStation.name,
                    candidate.arriveOriginStationTimeStr
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg bg-rose-50 px-2.5 py-1.5 text-[11px] font-bold text-rose-700 ring-1 ring-rose-200 transition hover:bg-rose-100"
                >
                  <ExternalLink className="h-3 w-3" />
                  Yahoo!実ダイヤ
                </a>
                <a
                  href={buildGoogleMapsTransitUrl(
                    candidate.originStation.name,
                    candidate.destStation.name
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg bg-blue-50 px-2.5 py-1.5 text-[11px] font-bold text-blue-700 ring-1 ring-blue-200 transition hover:bg-blue-100"
                >
                  <ExternalLink className="h-3 w-3" />
                  Googleマップ
                </a>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

import React, { useState } from 'react';
import { Award, Bike, ChevronDown, ChevronUp, Coins, Sparkles } from 'lucide-react';
import type { FullZoneComparison, SortMode, TripMode } from '../types/rail';

interface TimeBandComparisonProps {
  comparison: FullZoneComparison;
  sortMode: SortMode;
  tripMode: TripMode;
  hourlyWageYen: number;
  selectedCandidateId: string | null;
  onSelectStationCandidate: (candidateId: string, requiredBikeMin: number) => void;
}

export const TimeBandComparison: React.FC<TimeBandComparisonProps> = ({
  comparison,
  sortMode,
  tripMode,
  hourlyWageYen,
  selectedCandidateId,
  onSelectStationCandidate,
}) => {
  const [isExpanded, setIsExpanded] = useState(true);

  if (comparison.totalStationsIn60Min === 0) return null;

  const {
    overallBestTaipa,
    overallBestCheapest,
    extraMinForCheapest,
    extraSavingsForCheapest,
    incrementalHourlyRate,
  } = comparison;

  const sameWinner =
    overallBestTaipa &&
    overallBestCheapest &&
    overallBestTaipa.id === overallBestCheapest.id;

  return (
    <div className="rounded-2xl border border-indigo-200/80 bg-gradient-to-br from-white via-indigo-50/30 to-teal-50/30 shadow-xs">
      {/* Header Toggle */}
      <button
        type="button"
        onClick={() => setIsExpanded((v) => !v)}
        className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left"
      >
        <div className="flex items-center gap-1.5">
          <Sparkles className="h-4 w-4 shrink-0 text-indigo-600" />
          <span className="text-xs font-extrabold text-slate-900">
            60分圏 全{comparison.totalStationsIn60Min}駅 距離別ベスト比較
          </span>
          <span className="rounded-full bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700">
            途中 vs 1時間漕ぎ
          </span>
        </div>
        {isExpanded ? (
          <ChevronUp className="h-4 w-4 text-slate-400" />
        ) : (
          <ChevronDown className="h-4 w-4 text-slate-400" />
        )}
      </button>

      {isExpanded && (
        <div className="space-y-2.5 border-t border-indigo-100/80 px-3.5 pb-3 pt-2.5">
          {/* Smart Verdict Summary */}
          {overallBestTaipa && overallBestCheapest && (
            <div className="rounded-xl bg-white/90 px-3 py-2 text-[11px] leading-relaxed text-slate-700 ring-1 ring-slate-200/70">
              {sameWinner ? (
                <span>
                  🏆 <b className="text-emerald-700">{overallBestTaipa.originStation.name}駅</b>
                  （🚲{overallBestTaipa.bikeEstTimeMin}分）が
                  <b>現金最安もタイパも1位</b>です。さらに遠くまで1時間漕いでもこれ以上安くなりません。
                </span>
              ) : (
                <span>
                  ⭐ タイパ最強は
                  <b className="text-indigo-700">
                    「{overallBestTaipa.originStation.name}駅（🚲{overallBestTaipa.bikeEstTimeMin}分）」
                  </b>
                  。現金最安の
                  <b className="text-emerald-700">
                    「{overallBestCheapest.originStation.name}駅（🚲{overallBestCheapest.bikeEstTimeMin}分）」
                  </b>
                  までさらに漕ぐと、
                  {tripMode === 'roundtrip' ? '往復で' : ''}
                  <b>+{extraMinForCheapest}分</b>かけて
                  <b>¥{extraSavingsForCheapest.toLocaleString()}</b>
                  浮きます
                  {incrementalHourlyRate !== null && (
                    <>
                      （追加分は<b>時給¥{incrementalHourlyRate.toLocaleString()}相当</b>
                      {hourlyWageYen > 0 && incrementalHourlyRate < hourlyWageYen
                        ? ' → 途中駅がタイパ良好'
                        : ' → 遠くまで漕ぐ価値あり'}
                      ）
                    </>
                  )}
                  。
                </span>
              )}
            </div>
          )}

          {/* 4 Time Bands Grid (2x2) */}
          <div className="grid grid-cols-2 gap-2">
            {comparison.bands.map((band) => {
              // Pick which station to headline based on current sortMode
              const pick =
                sortMode === 'cheapest'
                  ? band.bestCheapest
                  : band.bestTaipa ?? band.bestCheapest;

              if (!pick) {
                return (
                  <div
                    key={band.bandId}
                    className="rounded-xl border border-dashed border-slate-200 bg-white/60 p-2.5 text-[11px] text-slate-400"
                  >
                    <div className="font-bold text-slate-500">{band.shortLabel}</div>
                    <div className="mt-1">該当駅なし</div>
                  </div>
                );
              }

              const isSelected = selectedCandidateId === pick.id;
              const isOverallTaipa = overallBestTaipa?.id === pick.id;
              const isOverallCheapest = overallBestCheapest?.id === pick.id;

              return (
                <button
                  key={band.bandId}
                  type="button"
                  onClick={() => onSelectStationCandidate(pick.id, pick.bikeEstTimeMin)}
                  className={`flex flex-col rounded-xl border p-2.5 text-left transition ${
                    isSelected
                      ? 'border-blue-500 bg-blue-50/70 shadow-sm ring-2 ring-blue-100'
                      : isOverallTaipa
                        ? 'border-indigo-300 bg-white hover:border-indigo-400 hover:shadow-xs'
                        : 'border-slate-200 bg-white hover:border-slate-300 hover:shadow-xs'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[10px] font-extrabold text-slate-500">
                      {band.shortLabel}
                    </span>
                    <span className="text-[10px] text-slate-400">
                      {band.stationCount}駅
                    </span>
                  </div>

                  {/* Crown Badges */}
                  {(isOverallTaipa || isOverallCheapest) && (
                    <div className="mt-1 flex flex-wrap gap-1">
                      {isOverallTaipa && (
                        <span className="inline-flex items-center gap-0.5 rounded bg-indigo-600 px-1.5 py-0.5 text-[9px] font-bold text-white">
                          <Award className="h-2.5 w-2.5" />
                          タイパ最強
                        </span>
                      )}
                      {isOverallCheapest && (
                        <span className="inline-flex items-center gap-0.5 rounded bg-emerald-600 px-1.5 py-0.5 text-[9px] font-bold text-white">
                          <Coins className="h-2.5 w-2.5" />
                          現金最安
                        </span>
                      )}
                    </div>
                  )}

                  <div className="mt-1 truncate text-xs font-extrabold text-slate-900">
                    {pick.isDirectBike
                      ? pick.originStation.name
                      : `${pick.originStation.name}駅`}
                  </div>

                  <div className="mt-1 flex items-baseline justify-between gap-1">
                    <span className="text-sm font-extrabold text-slate-900">
                      ¥{pick.totalEffectiveCost.toLocaleString()}
                    </span>
                    <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-teal-700">
                      <Bike className="h-3 w-3" />
                      {pick.bikeEstTimeMin}分
                    </span>
                  </div>

                  {hourlyWageYen > 0 && (
                    <div className="mt-0.5 text-[10px] font-semibold text-indigo-700">
                      総合コスト ¥{pick.totalTaipaCost.toLocaleString()}
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

import React, { useMemo, useState } from 'react';
import { ParkingCircle, RotateCcw, Search, Trash2, X } from 'lucide-react';
import { networkData, stationById } from '../engine/railRouter';

interface ParkingManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultFee: number;
  onChangeDefaultFee: (fee: number) => void;
  customFees: Record<string, number>;
  onUpdateStationFee: (stationId: string, fee: number | null) => void;
  onResetAll: () => void;
}

const PRESET_FEES = [0, 100, 150, 200, 250, 300];

export const ParkingManagerModal: React.FC<ParkingManagerModalProps> = ({
  isOpen,
  onClose,
  defaultFee,
  onChangeDefaultFee,
  customFees,
  onUpdateStationFee,
  onResetAll,
}) => {
  const [search, setSearch] = useState('');

  const filteredStations = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) {
      // Show stations with custom overrides first, then top hubs
      const customized = Object.keys(customFees)
        .map((id) => stationById.get(id))
        .filter(Boolean);
      const others = networkData.stations
        .filter((s) => !Object.prototype.hasOwnProperty.call(customFees, s.id))
        .slice(0, 25);
      return [...customized, ...others] as typeof networkData.stations;
    }
    return networkData.stations
      .filter(
        (s) =>
          s.name.toLowerCase().includes(q) || s.operator.toLowerCase().includes(q)
      )
      .slice(0, 40);
  }, [search, customFees]);

  if (!isOpen) return null;

  const customCount = Object.keys(customFees).length;

  return (
    <div className="fixed inset-0 z-[2000] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
      <div className="flex max-h-[85vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2">
            <ParkingCircle className="h-5 w-5 text-indigo-600" />
            <h2 className="text-base font-bold text-slate-900">
              駅別 駐輪場代カスタマイズ
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Default Fee Section */}
        <div className="border-b border-slate-100 bg-slate-50 px-5 py-3.5">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-xs font-bold text-slate-700">
                全駅のデフォルト駐輪場代（1日あたり）
              </div>
              <div className="text-[11px] text-slate-500">
                個別設定していない駅に自動で適用されます
              </div>
            </div>
            <div className="flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1">
              <span className="text-xs text-slate-500">¥</span>
              <input
                type="number"
                min={0}
                max={2000}
                step={10}
                value={defaultFee}
                onChange={(e) =>
                  onChangeDefaultFee(Math.max(0, parseInt(e.target.value, 10) || 0))
                }
                className="w-16 text-right text-sm font-bold text-slate-900 focus:outline-none"
              />
            </div>
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {PRESET_FEES.map((fee) => (
              <button
                key={fee}
                type="button"
                onClick={() => onChangeDefaultFee(fee)}
                className={`rounded-md px-2 py-0.5 text-xs font-semibold transition ${
                  defaultFee === fee
                    ? 'bg-indigo-600 text-white'
                    : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100'
                }`}
              >
                {fee === 0 ? '無料 (¥0)' : `¥${fee}`}
              </button>
            ))}
          </div>
        </div>

        {/* Search bar */}
        <div className="flex items-center gap-2 border-b border-slate-100 px-5 py-3">
          <div className="flex flex-1 items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5">
            <Search className="h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="駅名・路線会社で検索（例：京都、三宮、奈良、大日...）"
              className="w-full bg-transparent text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none"
            />
          </div>
          {customCount > 0 && (
            <button
              type="button"
              onClick={onResetAll}
              className="flex shrink-0 items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-100"
              title="個別設定をすべて削除"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              全リセット({customCount})
            </button>
          )}
        </div>

        {/* Station List */}
        <div className="custom-scroll flex-1 overflow-y-auto divide-y divide-slate-100 px-5">
          {filteredStations.map((st) => {
            const hasCustom = Object.prototype.hasOwnProperty.call(customFees, st.id);
            const currentVal = hasCustom ? customFees[st.id] : defaultFee;
            const op = networkData.operators[st.operator];

            return (
              <div
                key={st.id}
                className="flex items-center justify-between gap-3 py-2.5"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-sm font-bold text-slate-800">
                      {st.name}駅
                    </span>
                    <span
                      className="rounded px-1.5 py-0.5 text-[10px] font-bold text-white"
                      style={{ backgroundColor: op?.color ?? '#64748b' }}
                    >
                      {op?.shortName ?? st.operator}
                    </span>
                    {hasCustom && (
                      <span className="rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700">
                        個別設定済
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onUpdateStationFee(st.id, 0)}
                    className={`rounded px-2 py-1 text-[11px] font-semibold ${
                      hasCustom && currentVal === 0
                        ? 'bg-emerald-600 text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-emerald-50 hover:text-emerald-700'
                    }`}
                  >
                    無料
                  </button>
                  <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1">
                    <span className="text-xs text-slate-400">¥</span>
                    <input
                      type="number"
                      min={0}
                      max={5000}
                      step={10}
                      value={currentVal}
                      onChange={(e) => {
                        const val = Math.max(0, parseInt(e.target.value, 10) || 0);
                        onUpdateStationFee(st.id, val);
                      }}
                      className="w-14 text-right text-xs font-bold text-slate-800 focus:outline-none"
                    />
                  </div>
                  {hasCustom && (
                    <button
                      type="button"
                      onClick={() => onUpdateStationFee(st.id, null)}
                      className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      title="デフォルトに戻す"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-5 py-3 text-xs text-slate-500">
          <span>設定はブラウザ (localStorage) に自動保存されます</span>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800"
          >
            閉じる
          </button>
        </div>
      </div>
    </div>
  );
};

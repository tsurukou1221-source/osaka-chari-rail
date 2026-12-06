import React, { useEffect, useMemo, useState } from 'react';
import { Clock, Home, MapPin, Plus, Star, Ticket, Trash2, X } from 'lucide-react';
import { networkData, stationById } from '../engine/railRouter';
import type {
  CommuterPass,
  CustomStationTimetable,
  GeoPoint,
  SavedPlace,
} from '../types/rail';

interface MySetupModalProps {
  isOpen: boolean;
  initialTab?: 'pass' | 'places' | 'timetable';
  onClose: () => void;
  commuterPasses: CommuterPass[];
  onChangePasses: (passes: CommuterPass[]) => void;
  savedPlaces: SavedPlace[];
  onChangePlaces: (places: SavedPlace[]) => void;
  customTimetables: Record<string, CustomStationTimetable>;
  onChangeTimetables: (timetables: Record<string, CustomStationTimetable>) => void;
  currentOrigin: GeoPoint;
  currentDestination: GeoPoint;
  onApplyOrigin: (point: GeoPoint) => void;
  onApplyDestination: (point: GeoPoint) => void;
}

const OPERATORS = Object.keys(networkData.operators);

export const MySetupModal: React.FC<MySetupModalProps> = ({
  isOpen,
  initialTab = 'pass',
  onClose,
  commuterPasses,
  onChangePasses,
  savedPlaces,
  onChangePlaces,
  customTimetables,
  onChangeTimetables,
  currentOrigin,
  currentDestination,
  onApplyOrigin,
  onApplyDestination,
}) => {
  const [tab, setTab] = useState<'pass' | 'places' | 'timetable'>(initialTab);

  useEffect(() => {
    if (isOpen) setTab(initialTab);
  }, [initialTab, isOpen]);

  // Commuter Pass Form State
  const [selectedOp, setSelectedOp] = useState<string>(OPERATORS[0]);
  const [fromQuery, setFromQuery] = useState('');
  const [toQuery, setToQuery] = useState('');
  const [fromStationId, setFromStationId] = useState('');
  const [toStationId, setToStationId] = useState('');

  // Saved Places Form State
  const [placeName, setPlaceName] = useState('');

  // Custom Timetable Form State
  const [ttQuery, setTtQuery] = useState('');
  const [ttStationId, setTtStationId] = useState('');
  const [ttWeekday, setTtWeekday] = useState('05, 15, 25, 35, 45, 55');
  const [ttHoliday, setTtHoliday] = useState('08, 23, 38, 53');

  const ttFilteredStations = useMemo(() => {
    const q = ttQuery.trim().toLowerCase();
    return q
      ? networkData.stations
          .filter(
            (s) =>
              s.name.toLowerCase().includes(q) || s.operator.toLowerCase().includes(q)
          )
          .slice(0, 25)
      : networkData.stations.slice(0, 25);
  }, [ttQuery]);

  const opStations = useMemo(
    () => networkData.stations.filter((s) => s.operator === selectedOp),
    [selectedOp]
  );

  const fromFiltered = useMemo(() => {
    const q = fromQuery.trim().toLowerCase();
    return q
      ? opStations.filter((s) => s.name.toLowerCase().includes(q)).slice(0, 20)
      : opStations.slice(0, 20);
  }, [opStations, fromQuery]);

  const toFiltered = useMemo(() => {
    const q = toQuery.trim().toLowerCase();
    return q
      ? opStations.filter((s) => s.name.toLowerCase().includes(q)).slice(0, 20)
      : opStations.slice(0, 20);
  }, [opStations, toQuery]);

  if (!isOpen) return null;

  const handleAddPass = () => {
    if (!fromStationId || !toStationId || fromStationId === toStationId) return;
    const newPass: CommuterPass = {
      id: `pass-${Date.now()}`,
      operator: selectedOp,
      fromStationId,
      toStationId,
      enabled: true,
    };
    onChangePasses([...commuterPasses, newPass]);
    setFromStationId('');
    setToStationId('');
    setFromQuery('');
    setToQuery('');
  };

  const handleSaveCurrentAsHome = () => {
    const others = savedPlaces.filter((p) => !p.isHome);
    const homePlace: SavedPlace = {
      id: 'home',
      name: '自宅',
      point: { ...currentOrigin, label: `自宅 (${currentOrigin.label})` },
      isHome: true,
    };
    onChangePlaces([homePlace, ...others]);
  };

  const handleSaveFavorite = (point: GeoPoint, defaultName: string) => {
    const name = placeName.trim() || defaultName;
    const newPlace: SavedPlace = {
      id: `place-${Date.now()}`,
      name,
      point: { ...point },
      isHome: false,
    };
    onChangePlaces([...savedPlaces, newPlace]);
    setPlaceName('');
  };

  const handleSaveTimetable = () => {
    if (!ttStationId) return;
    onChangeTimetables({
      ...customTimetables,
      [ttStationId]: {
        stationId: ttStationId,
        weekdayPattern: ttWeekday.trim(),
        holidayPattern: ttHoliday.trim(),
      },
    });
    setTtStationId('');
    setTtQuery('');
  };

  return (
    <div className="fixed inset-0 z-[2000] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
      <div className="flex max-h-[86vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2">
            <Ticket className="h-5 w-5 text-sky-600" />
            <h2 className="text-base font-bold text-slate-900">
              定期券・自宅・マイ時刻表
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

        {/* Tabs */}
        <div className="flex border-b border-slate-200 bg-slate-50 px-3 pt-2">
          <button
            type="button"
            onClick={() => setTab('pass')}
            className={`flex items-center gap-1 border-b-2 px-3 py-2 text-xs font-bold transition ${
              tab === 'pass'
                ? 'border-sky-600 text-sky-700'
                : 'border-transparent text-slate-500 hover:text-slate-700'
            }`}
          >
            <Ticket className="h-3.5 w-3.5" />
            定期券 ({commuterPasses.filter((p) => p.enabled).length})
          </button>
          <button
            type="button"
            onClick={() => setTab('places')}
            className={`flex items-center gap-1 border-b-2 px-3 py-2 text-xs font-bold transition ${
              tab === 'places'
                ? 'border-emerald-600 text-emerald-700'
                : 'border-transparent text-slate-500 hover:text-slate-700'
            }`}
          >
            <Home className="h-3.5 w-3.5" />
            自宅・スポット ({savedPlaces.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('timetable')}
            className={`flex items-center gap-1 border-b-2 px-3 py-2 text-xs font-bold transition ${
              tab === 'timetable'
                ? 'border-amber-600 text-amber-700'
                : 'border-transparent text-slate-500 hover:text-slate-700'
            }`}
          >
            <Clock className="h-3.5 w-3.5" />
            マイ時刻表 ({Object.keys(customTimetables).length})
          </button>
        </div>

        {/* Body */}
        <div className="custom-scroll flex-1 overflow-y-auto p-5">
          {tab === 'pass' ? (
            <div className="space-y-4">
              <div className="rounded-xl bg-sky-50 p-3 text-xs text-sky-900">
                登録した定期券の区間内は<b>0円</b>、乗り越し時は<b>定期外区間のみの運賃</b>で自動計算します。「定期の端の駅まで自転車で行く」節約ルートも自動で見つかります。
              </div>

              {/* Add Pass Form */}
              <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                <div className="text-xs font-bold text-slate-700">新しい定期券を追加</div>

                <select
                  value={selectedOp}
                  onChange={(e) => {
                    setSelectedOp(e.target.value);
                    setFromStationId('');
                    setToStationId('');
                    setFromQuery('');
                    setToQuery('');
                  }}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800"
                >
                  {OPERATORS.map((op) => (
                    <option key={op} value={op}>
                      {op}
                    </option>
                  ))}
                </select>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <input
                      type="text"
                      value={fromQuery}
                      onChange={(e) => setFromQuery(e.target.value)}
                      placeholder="区間駅Aを絞込..."
                      className="mb-1 w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs"
                    />
                    <select
                      value={fromStationId}
                      onChange={(e) => setFromStationId(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-medium"
                    >
                      <option value="">駅Aを選択</option>
                      {fromFiltered.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <input
                      type="text"
                      value={toQuery}
                      onChange={(e) => setToQuery(e.target.value)}
                      placeholder="区間駅Bを絞込..."
                      className="mb-1 w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs"
                    />
                    <select
                      value={toStationId}
                      onChange={(e) => setToStationId(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-medium"
                    >
                      <option value="">駅Bを選択</option>
                      {toFiltered.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleAddPass}
                  disabled={!fromStationId || !toStationId || fromStationId === toStationId}
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-sky-600 px-3 py-2 text-xs font-bold text-white transition hover:bg-sky-700 disabled:opacity-40"
                >
                  <Plus className="h-3.5 w-3.5" />
                  定期券区間を登録
                </button>
              </div>

              {/* Registered Passes */}
              <div className="space-y-2">
                <div className="text-xs font-bold text-slate-600">登録済みの定期券</div>
                {commuterPasses.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-200 py-5 text-center text-xs text-slate-400">
                    まだ定期券は登録されていません
                  </div>
                ) : (
                  commuterPasses.map((pass) => {
                    const stA = stationById.get(pass.fromStationId);
                    const stB = stationById.get(pass.toStationId);
                    const op = networkData.operators[pass.operator];
                    return (
                      <div
                        key={pass.id}
                        className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2.5"
                      >
                        <label className="flex cursor-pointer items-center gap-2.5">
                          <input
                            type="checkbox"
                            checked={pass.enabled}
                            onChange={(e) =>
                              onChangePasses(
                                commuterPasses.map((p) =>
                                  p.id === pass.id ? { ...p, enabled: e.target.checked } : p
                                )
                              )
                            }
                            className="h-4 w-4 accent-sky-600"
                          />
                          <div>
                            <div className="flex items-center gap-1.5">
                              <span
                                className="rounded px-1.5 py-0.5 text-[10px] font-bold text-white"
                                style={{ backgroundColor: op?.color ?? '#64748b' }}
                              >
                                {op?.shortName ?? pass.operator}
                              </span>
                              <span className="text-xs font-bold text-slate-800">
                                {stA?.name ?? pass.fromStationId} ⇔ {stB?.name ?? pass.toStationId}
                              </span>
                            </div>
                          </div>
                        </label>

                        <button
                          type="button"
                          onClick={() =>
                            onChangePasses(commuterPasses.filter((p) => p.id !== pass.id))
                          }
                          className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                          title="削除"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          ) : tab === 'places' ? (
            <div className="space-y-4">
              {/* Quick register current origin / destination */}
              <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                <div className="text-xs font-bold text-slate-700">
                  現在指定中の地点を登録
                </div>

                <button
                  type="button"
                  onClick={handleSaveCurrentAsHome}
                  className="flex w-full items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-left text-xs font-bold text-emerald-800 transition hover:bg-emerald-100"
                >
                  <span className="flex items-center gap-1.5">
                    <Home className="h-4 w-4 text-emerald-600" />
                    現在の出発地を「自宅」に設定
                  </span>
                  <span className="max-w-[160px] truncate text-[11px] font-normal text-emerald-700">
                    {currentOrigin.label}
                  </span>
                </button>

                <div className="flex gap-1.5 pt-1">
                  <input
                    type="text"
                    value={placeName}
                    onChange={(e) => setPlaceName(e.target.value)}
                    placeholder="登録名（例：職場、大学、ジム）"
                    className="flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      handleSaveFavorite(currentDestination, currentDestination.label)
                    }
                    className="flex shrink-0 items-center gap-1 rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-bold text-white hover:bg-slate-700"
                  >
                    <Star className="h-3.5 w-3.5" />
                    目的地を保存
                  </button>
                </div>
              </div>

              {/* Saved Places List */}
              <div className="space-y-2">
                <div className="text-xs font-bold text-slate-600">
                  保存済みの地点（検索画面にワンタップ表示）
                </div>
                {savedPlaces.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-200 py-5 text-center text-xs text-slate-400">
                    自宅やよく行く場所を登録すると、1タップで呼び出せます
                  </div>
                ) : (
                  savedPlaces.map((place) => (
                    <div
                      key={place.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2.5"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          {place.isHome ? (
                            <Home className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                          ) : (
                            <MapPin className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                          )}
                          <span className="truncate text-xs font-bold text-slate-800">
                            {place.name}
                          </span>
                        </div>
                        <div className="truncate text-[11px] text-slate-500">
                          {place.point.label}
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            onApplyOrigin(place.point);
                            onClose();
                          }}
                          className="rounded-md bg-emerald-50 px-2 py-1 text-[11px] font-bold text-emerald-700 hover:bg-emerald-100"
                        >
                          出発に
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onApplyDestination(place.point);
                            onClose();
                          }}
                          className="rounded-md bg-rose-50 px-2 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-100"
                        >
                          目的地に
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onChangePlaces(savedPlaces.filter((p) => p.id !== place.id))
                          }
                          className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                          title="削除"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="rounded-xl bg-amber-50 p-3 text-xs text-amber-900">
                自宅周辺でよく使う起点駅の発車時刻を登録すると、<b>1分単位で正確な発車時刻と待ち時間</b>を自動計算します。毎時パターン（例：<code>05, 15, 25, 35, 45, 55</code>）または絶対時刻（例：<code>07:12, 07:24, 07:36</code>）の両方に対応しています。
              </div>

              <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                <div className="text-xs font-bold text-slate-700">駅の発車時刻を登録</div>
                <input
                  type="text"
                  value={ttQuery}
                  onChange={(e) => setTtQuery(e.target.value)}
                  placeholder="駅名で絞り込み（例：門真市、若江岩田、守口...）"
                  className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                />
                <select
                  value={ttStationId}
                  onChange={(e) => setTtStationId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold"
                >
                  <option value="">起点駅を選択...</option>
                  {ttFilteredStations.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}駅 ({s.operator})
                    </option>
                  ))}
                </select>

                <div>
                  <label className="mb-1 block text-[11px] font-bold text-slate-600">
                    平日 発車分 / 時刻
                  </label>
                  <input
                    type="text"
                    value={ttWeekday}
                    onChange={(e) => setTtWeekday(e.target.value)}
                    placeholder="例: 05, 15, 25, 35, 45, 55"
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-bold text-slate-600">
                    土休日 発車分 / 時刻
                  </label>
                  <input
                    type="text"
                    value={ttHoliday}
                    onChange={(e) => setTtHoliday(e.target.value)}
                    placeholder="例: 08, 23, 38, 53"
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                  />
                </div>

                <button
                  type="button"
                  onClick={handleSaveTimetable}
                  disabled={!ttStationId}
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-amber-600 px-3 py-2 text-xs font-bold text-white transition hover:bg-amber-700 disabled:opacity-40"
                >
                  <Plus className="h-3.5 w-3.5" />
                  マイ時刻表に保存
                </button>
              </div>

              <div className="space-y-2">
                <div className="text-xs font-bold text-slate-600">登録済みのマイ時刻表</div>
                {Object.keys(customTimetables).length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-200 py-5 text-center text-xs text-slate-400">
                    未登録の駅は時間帯別の標準ダイヤ間隔で自動推定されます
                  </div>
                ) : (
                  Object.values(customTimetables).map((tt) => {
                    const st = stationById.get(tt.stationId);
                    return (
                      <div
                        key={tt.stationId}
                        className="flex items-start justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2.5"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-slate-800">
                            {st?.name ?? tt.stationId}駅 ({st?.operator})
                          </div>
                          <div className="mt-0.5 truncate text-[11px] text-slate-600">
                            平日: {tt.weekdayPattern || '未設定'}
                          </div>
                          <div className="truncate text-[11px] text-slate-500">
                            土休: {tt.holidayPattern || '未設定'}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            const next = { ...customTimetables };
                            delete next[tt.stationId];
                            onChangeTimetables(next);
                          }}
                          className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                          title="削除"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-5 py-3 text-xs text-slate-500">
          <span>ブラウザ (localStorage) に自動保存されます</span>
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

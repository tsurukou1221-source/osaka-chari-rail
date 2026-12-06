import { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpDown,
  Bike,
  ChevronDown,
  ChevronUp,
  Clock,
  Coins,
  Crosshair,
  Home,
  Info,
  List,
  Map as MapIcon,
  ParkingCircle,
  Scissors,
  SlidersHorizontal,
  Sparkles,
  Star,
  Ticket,
  TrainFront,
} from 'lucide-react';
import { LocationInput } from './components/LocationInput';
import { MySetupModal } from './components/MySetupModal';
import { OsakaMap } from './components/OsakaMap';
import { ParkingManagerModal } from './components/ParkingManagerModal';
import { RouteCard } from './components/RouteCard';
import { TimeBandComparison } from './components/TimeBandComparison';
import { findNearestStations, searchCheapestRoutes } from './engine/railRouter';
import { getCurrentHHMM, getDefaultDayType } from './engine/timetableEngine';
import { fetchBikeRoute } from './services/externalApis';
import type {
  BikeRouteGeometry,
  GeoPoint,
  SearchSettings,
  SortMode,
  TimeQueryMode,
} from './types/rail';

const STORAGE_KEY = 'osaka-chari-rail-settings-v1';

const DEFAULT_SETTINGS: SearchSettings = {
  tripMode: 'roundtrip',
  sortMode: 'balanced',
  hourlyWageYen: 1200,
  maxBikeMinutes: 25,
  bikeSpeedKmh: 14,
  includeParking: true,
  defaultParkingFee: 150,
  customParkingFees: {},
  allowTicketSplit: true,
  commuterPasses: [],
  savedPlaces: [],
  timeQueryMode: 'now',
  targetTimeHHMM: getCurrentHHMM(),
  dayType: getDefaultDayType(),
  customTimetables: {},
};

const QUICK_PRESETS: { name: string; origin: GeoPoint; dest: GeoPoint }[] = [
  {
    name: '守口 → 本町',
    origin: { lat: 34.7362, lng: 135.5685, label: '守口市駅周辺（京阪沿線）' },
    dest: { lat: 34.682167, lng: 135.498944, label: '本町駅 (Metro)', stationId: 'metro:honmachi' },
  },
  {
    name: '梅田 → 山科(分割)',
    origin: { lat: 34.7025, lng: 135.496, label: '大阪駅周辺' },
    dest: { lat: 34.9924, lng: 135.8168, label: '山科駅 (JR)', stationId: 'jr:yamashina' },
  },
  {
    name: '西宮 → 三宮',
    origin: { lat: 34.739, lng: 135.344, label: '西宮市中心部' },
    dest: { lat: 34.6946, lng: 135.195, label: '三ノ宮駅 (JR)', stationId: 'jr:sannomiya' },
  },
  {
    name: '奈良市 → なんば',
    origin: { lat: 34.6825, lng: 135.822, label: '奈良市中心部' },
    dest: { lat: 34.666944, lng: 135.500278, label: 'なんば駅 (Metro)', stationId: 'metro:namba' },
  },
];

function loadSavedSettings(): SearchSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      sortMode: parsed.sortMode ?? 'balanced',
      hourlyWageYen: typeof parsed.hourlyWageYen === 'number' ? parsed.hourlyWageYen : 1200,
      customParkingFees: parsed.customParkingFees ?? {},
      commuterPasses: parsed.commuterPasses ?? [],
      savedPlaces: parsed.savedPlaces ?? [],
      timeQueryMode: parsed.timeQueryMode ?? 'now',
      targetTimeHHMM: parsed.targetTimeHHMM ?? getCurrentHHMM(),
      dayType: parsed.dayType ?? getDefaultDayType(),
      customTimetables: parsed.customTimetables ?? {},
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function App() {
  const [origin, setOrigin] = useState<GeoPoint>(QUICK_PRESETS[0].origin);
  const [destination, setDestination] = useState<GeoPoint>(QUICK_PRESETS[0].dest);
  const [settings, setSettings] = useState<SearchSettings>(loadSavedSettings);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mapPickMode, setMapPickMode] = useState<'origin' | 'destination' | null>(null);
  const [isLocating, setIsLocating] = useState(false);
  const [isParkingModalOpen, setIsParkingModalOpen] = useState(false);
  const [setupModalTab, setSetupModalTab] = useState<'pass' | 'places' | 'timetable' | null>(null);
  const [bikeGeometry, setBikeGeometry] = useState<BikeRouteGeometry | null>(null);
  const [mobileTab, setMobileTab] = useState<'search' | 'map'>('search');
  const [mobileSettingsOpen, setMobileSettingsOpen] = useState(false);
  const [nowTick, setNowTick] = useState(0);

  // Keep 'now' departure schedules fresh every 60 seconds
  useEffect(() => {
    if (settings.timeQueryMode !== 'now') return;
    const id = setInterval(() => setNowTick((t) => t + 1), 60000);
    return () => clearInterval(id);
  }, [settings.timeQueryMode]);

  // Persist settings & custom parking fees to localStorage
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // ignore storage quota errors
    }
  }, [settings]);

  // Run cheapest route calculation whenever origin, destination, or settings change
  const searchResult = useMemo(() => {
    return searchCheapestRoutes(origin, destination, settings);
  }, [origin, destination, settings, nowTick]);

  // Keep selectedId valid (default to #1 route; also check all60Candidates when picked from band card)
  const selectedCandidate = useMemo(() => {
    if (searchResult.candidates.length === 0) return null;
    const found =
      searchResult.candidates.find((c) => c.id === selectedId) ??
      searchResult.all60Candidates.find((c) => c.id === selectedId);
    return found ?? searchResult.candidates[0];
  }, [searchResult.candidates, searchResult.all60Candidates, selectedId]);

  useEffect(() => {
    if (selectedCandidate && selectedCandidate.id !== selectedId) {
      setSelectedId(selectedCandidate.id);
    }
  }, [selectedCandidate, selectedId]);

  // Fetch real OSRM road route for the currently selected candidate
  useEffect(() => {
    if (!selectedCandidate) {
      setBikeGeometry(null);
      return;
    }
    let cancelled = false;
    fetchBikeRoute(
      { lat: origin.lat, lng: origin.lng },
      {
        lat: selectedCandidate.originStation.lat,
        lng: selectedCandidate.originStation.lng,
      },
      settings.bikeSpeedKmh
    ).then((geom) => {
      if (!cancelled) setBikeGeometry(geom);
    });
    return () => {
      cancelled = true;
    };
  }, [
    origin.lat,
    origin.lng,
    selectedCandidate?.originStation.id,
    settings.bikeSpeedKmh,
  ]);

  const handleSwap = () => {
    setOrigin(destination);
    setDestination(origin);
    setSelectedId(null);
  };

  const handleUseCurrentLocation = () => {
    if (!navigator.geolocation) {
      alert('お使いのブラウザは現在地取得に対応していません。');
      return;
    }
    setIsLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        const nearest = findNearestStations(lat, lng, 1)[0];
        const nearLabel =
          nearest && nearest.distKm <= 15
            ? `現在地（${nearest.station.name}駅付近）`
            : '現在地';
        setOrigin({
          lat,
          lng,
          label: nearLabel,
        });
        setSelectedId(null);
        setIsLocating(false);
        setMapPickMode(null);
      },
      () => {
        alert(
          '現在地を取得できませんでした。ブラウザの位置情報許可設定をご確認ください（スマホではGitHub Pages等のHTTPS環境で動作します）。'
        );
        setIsLocating(false);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleMapClick = (lat: number, lng: number) => {
    const label = `地図上の地点 (${lat.toFixed(4)}, ${lng.toFixed(4)})`;
    if (mapPickMode === 'origin') {
      setOrigin({ lat, lng, label });
    } else if (mapPickMode === 'destination') {
      setDestination({ lat, lng, label });
    }
    setMapPickMode(null);
    setMobileTab('search');
  };

  const handleUpdateStationParking = (stationId: string, fee: number | null) => {
    setSettings((prev) => {
      const nextCustom = { ...prev.customParkingFees };
      if (fee === null) {
        delete nextCustom[stationId];
      } else {
        nextCustom[stationId] = fee;
      }
      return { ...prev, customParkingFees: nextCustom };
    });
  };

  const cheapestInList = useMemo(() => {
    if (searchResult.candidates.length === 0) return null;
    return [...searchResult.candidates].sort(
      (a, b) => a.totalEffectiveCost - b.totalEffectiveCost
    )[0];
  }, [searchResult.candidates]);
  const baseline = searchResult.nearestBaseline;
  const maxSavings = cheapestInList ? cheapestInList.savingsVsNearest : 0;

  return (
    <div className="flex h-[100dvh] w-screen flex-col overflow-hidden bg-slate-100 md:flex-row">
      {/* Left Side Panel (Mobile: full screen when mobileTab === 'search') */}
      <aside
        className={`min-h-0 w-full flex-1 flex-col bg-slate-50 shadow-xl md:flex md:h-full md:w-[440px] md:flex-none md:border-r md:border-slate-200 ${
          mobileTab === 'search' ? 'flex' : 'hidden'
        }`}
      >
        {/* App Header */}
        <header className="flex items-center justify-between bg-slate-900 px-4 py-3 text-white">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500 text-white shadow-sm">
              <Bike className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-sm font-extrabold tracking-tight">
                関西チャリ鉄ナビ
              </h1>
              <p className="text-[11px] text-slate-300">
                大阪・京都・神戸・奈良 駐輪場代込み最安検索
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSetupModalTab('pass')}
              className="flex items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-sky-200 ring-1 ring-slate-700 transition hover:bg-slate-700"
              title="定期券区間・自宅・マイスポットを登録"
            >
              <Ticket className="h-3.5 w-3.5" />
              <span>定期・自宅</span>
              {settings.commuterPasses.filter((p) => p.enabled).length > 0 && (
                <span className="rounded-full bg-sky-500 px-1.5 text-[10px] font-bold text-white">
                  {settings.commuterPasses.filter((p) => p.enabled).length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setIsParkingModalOpen(true)}
              className="flex items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-indigo-200 ring-1 ring-slate-700 transition hover:bg-slate-700"
            >
              <ParkingCircle className="h-3.5 w-3.5" />
              <span>駐輪場</span>
            </button>
          </div>
        </header>

        {/* Search Form & Settings */}
        <div className="space-y-3 border-b border-slate-200 bg-white px-4 py-3.5">
          {/* Origin & Destination */}
          <div className="relative space-y-2">
            <LocationInput
              role="origin"
              value={origin}
              onChange={(p) => {
                setOrigin(p);
                setSelectedId(null);
              }}
              isPickingOnMap={mapPickMode === 'origin'}
              onToggleMapPick={() => {
                setMapPickMode((m) => {
                  const next = m === 'origin' ? null : 'origin';
                  if (next) setMobileTab('map');
                  return next;
                });
              }}
              onUseCurrentLocation={handleUseCurrentLocation}
              isLocating={isLocating}
            />

            <LocationInput
              role="destination"
              value={destination}
              onChange={(p) => {
                setDestination(p);
                setSelectedId(null);
              }}
              isPickingOnMap={mapPickMode === 'destination'}
              onToggleMapPick={() => {
                setMapPickMode((m) => {
                  const next = m === 'destination' ? null : 'destination';
                  if (next) setMobileTab('map');
                  return next;
                });
              }}
            />

            <button
              type="button"
              onClick={handleSwap}
              className="absolute -left-2.5 top-1/2 z-10 -translate-y-1/2 rounded-full border border-slate-200 bg-white p-1 text-slate-500 shadow-sm transition hover:bg-slate-100 hover:text-slate-800"
              title="出発地と目的地を入れ替え"
            >
              <ArrowUpDown className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Departure / Arrival Time Picker Bar */}
          <div className="flex flex-wrap items-center justify-between gap-1.5 rounded-xl bg-slate-50 px-2.5 py-1.5 ring-1 ring-slate-200/70">
            <div className="flex items-center gap-1">
              <Clock className="h-3.5 w-3.5 text-blue-600" />
              <div className="inline-flex rounded-lg bg-slate-200/80 p-0.5 text-[11px]">
                {(
                  [
                    { id: 'now', label: '今すぐ' },
                    { id: 'departure', label: '出発' },
                    { id: 'arrival', label: '到着' },
                  ] as { id: TimeQueryMode; label: string }[]
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() =>
                      setSettings((s) => ({
                        ...s,
                        timeQueryMode: m.id,
                        targetTimeHHMM: m.id === 'now' ? getCurrentHHMM() : s.targetTimeHHMM,
                      }))
                    }
                    className={`rounded-md px-2 py-0.5 font-bold transition ${
                      settings.timeQueryMode === m.id
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              {settings.timeQueryMode !== 'now' && (
                <input
                  type="time"
                  value={settings.targetTimeHHMM}
                  onChange={(e) =>
                    setSettings((s) => ({
                      ...s,
                      targetTimeHHMM: e.target.value || getCurrentHHMM(),
                    }))
                  }
                  className="rounded-lg border border-slate-300 bg-white px-1.5 py-0.5 text-xs font-bold text-slate-800"
                />
              )}

              <button
                type="button"
                onClick={() =>
                  setSettings((s) => ({
                    ...s,
                    dayType: s.dayType === 'weekday' ? 'holiday' : 'weekday',
                  }))
                }
                className={`rounded-lg px-2 py-0.5 text-[11px] font-bold transition ${
                  settings.dayType === 'holiday'
                    ? 'bg-rose-100 text-rose-700'
                    : 'bg-white text-slate-600 ring-1 ring-slate-200'
                }`}
                title="平日ダイヤ／土休日ダイヤを切替"
              >
                {settings.dayType === 'weekday' ? '平日' : '土休日'}
              </button>

              <button
                type="button"
                onClick={() => setSetupModalTab('timetable')}
                className="rounded-lg bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-800 ring-1 ring-amber-200 hover:bg-amber-100"
                title="よく使う駅のマイ時刻表を登録"
              >
                時刻表
              </button>
            </div>
          </div>

          {/* My Places (Current Location, Home & Favorites) + Quick Presets */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={handleUseCurrentLocation}
              disabled={isLocating}
              className="inline-flex items-center gap-1 rounded-full bg-blue-100 px-2.5 py-0.5 text-[11px] font-bold text-blue-800 transition hover:bg-blue-200 disabled:opacity-50"
              title="GPSで現在地を取得して出発地にセット"
            >
              <Crosshair className="h-3 w-3" />
              {isLocating ? '測位中...' : '現在地発'}
            </button>

            {(() => {
              const home = settings.savedPlaces.find((p) => p.isHome);
              const favs = settings.savedPlaces.filter((p) => !p.isHome);
              return (
                <>
                  {home ? (
                    <button
                      type="button"
                      onClick={() => {
                        setOrigin(home.point);
                        setSelectedId(null);
                      }}
                      className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800 transition hover:bg-emerald-200"
                      title={`自宅を出発地にセット (${home.point.label})`}
                    >
                      <Home className="h-3 w-3" />
                      自宅発
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setSetupModalTab('places')}
                      className="inline-flex items-center gap-1 rounded-full border border-dashed border-emerald-400 bg-emerald-50/70 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 transition hover:bg-emerald-100"
                    >
                      <Home className="h-3 w-3" />
                      自宅を登録
                    </button>
                  )}

                  {favs.slice(0, 3).map((fav) => (
                    <button
                      key={fav.id}
                      type="button"
                      onClick={() => {
                        setDestination(fav.point);
                        setSelectedId(null);
                      }}
                      className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-900 transition hover:bg-amber-200"
                      title={`${fav.name}を目的地にセット`}
                    >
                      <Star className="h-3 w-3 text-amber-600" />
                      {fav.name}
                    </button>
                  ))}
                </>
              );
            })()}

            {QUICK_PRESETS.map((preset) => (
              <button
                key={preset.name}
                type="button"
                onClick={() => {
                  setOrigin(preset.origin);
                  setDestination(preset.dest);
                  setSelectedId(null);
                }}
                className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 transition hover:bg-slate-200"
              >
                {preset.name}
              </button>
            ))}
          </div>

          {/* Mobile Compact Settings Toggle */}
          <button
            type="button"
            onClick={() => setMobileSettingsOpen((v) => !v)}
            className="flex w-full items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 md:hidden"
          >
            <span className="flex items-center gap-1.5 truncate">
              <SlidersHorizontal className="h-3.5 w-3.5 shrink-0 text-teal-600" />
              <span className="truncate">
                {settings.tripMode === 'roundtrip' ? '往復' : '片道'} ·{' '}
                {settings.includeParking ? `駐輪¥${settings.defaultParkingFee}` : '駐輪OFF'} ·{' '}
                時給¥{settings.hourlyWageYen.toLocaleString()} · {settings.maxBikeMinutes}分以内
              </span>
            </span>
            {mobileSettingsOpen ? (
              <ChevronUp className="h-4 w-4 shrink-0 text-slate-400" />
            ) : (
              <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
            )}
          </button>

          {/* Detailed Settings (Always visible on desktop, collapsible on mobile) */}
          <div className={`space-y-2.5 md:block ${mobileSettingsOpen ? 'block' : 'hidden'}`}>
            {/* Trip Mode (One-way / Round-trip) + Parking & JR Split Toggles */}
            <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-xl bg-slate-100 p-1">
              <button
                type="button"
                onClick={() =>
                  setSettings((s) => ({ ...s, tripMode: 'oneway' }))
                }
                className={`rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                  settings.tripMode === 'oneway'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-500 hover:text-slate-700'
                }`}
              >
                片道
              </button>
              <button
                type="button"
                onClick={() =>
                  setSettings((s) => ({ ...s, tripMode: 'roundtrip' }))
                }
                className={`rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                  settings.tripMode === 'roundtrip'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-slate-500 hover:text-slate-700'
                }`}
              >
                往復 (×2)
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <label className="flex cursor-pointer items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2 py-1.5 text-[11px] font-semibold text-slate-700">
                <input
                  type="checkbox"
                  checked={settings.includeParking}
                  onChange={(e) =>
                    setSettings((s) => ({ ...s, includeParking: e.target.checked }))
                  }
                  className="h-3.5 w-3.5 accent-indigo-600"
                />
                <span>駐輪場</span>
                <span className="text-indigo-600">¥{settings.defaultParkingFee}</span>
              </label>

              <label
                className="flex cursor-pointer items-center gap-1 rounded-xl border border-violet-200 bg-violet-50 px-2 py-1.5 text-[11px] font-semibold text-violet-800"
                title="JR特定区間運賃を活用した分割乗車券（京都・大阪・神戸等での改札出入り／2枚買い）を自動計算"
              >
                <input
                  type="checkbox"
                  checked={settings.allowTicketSplit}
                  onChange={(e) =>
                    setSettings((s) => ({ ...s, allowTicketSplit: e.target.checked }))
                  }
                  className="h-3.5 w-3.5 accent-violet-600"
                />
                <Scissors className="h-3 w-3 text-violet-600" />
                <span>JR分割技</span>
              </label>
            </div>
          </div>

          {/* Bike Time Slider (10 - 60 min) + Speed */}
          <div className="rounded-xl bg-slate-50 px-3 py-2.5 ring-1 ring-slate-200/70">
            <div className="flex items-center justify-between text-xs">
              <div className="flex items-center gap-1.5 font-bold text-slate-700">
                <SlidersHorizontal className="h-3.5 w-3.5 text-teal-600" />
                <span>自転車の移動上限</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="font-extrabold text-teal-700">
                  {settings.maxBikeMinutes}分以内
                </span>
                <span className="text-[11px] text-slate-500">
                  (半径約{searchResult.bikeReachRadiusKm.toFixed(1)}km)
                </span>
              </div>
            </div>

            <input
              type="range"
              min={10}
              max={60}
              step={5}
              value={settings.maxBikeMinutes}
              onChange={(e) =>
                setSettings((s) => ({
                  ...s,
                  maxBikeMinutes: parseInt(e.target.value, 10),
                }))
              }
              className="mt-1.5 h-1.5 w-full cursor-pointer accent-teal-600"
            />

            <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500">
              <span>10分</span>
              <div className="flex items-center gap-1">
                <span>速度:</span>
                {[
                  { label: '12km/h', v: 12 },
                  { label: '14km/h', v: 14 },
                  { label: '16km/h', v: 16 },
                ].map((opt) => (
                  <button
                    key={opt.v}
                    type="button"
                    onClick={() =>
                      setSettings((s) => ({ ...s, bikeSpeedKmh: opt.v }))
                    }
                    className={`rounded px-1.5 py-0.5 font-semibold ${
                      settings.bikeSpeedKmh === opt.v
                        ? 'bg-teal-600 text-white'
                        : 'bg-white text-slate-600 ring-1 ring-slate-200'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <span>60分</span>
            </div>
          </div>

          {/* Hourly Wage (自分の1時間の価値) Slider + Numeric Input */}
          <div className="rounded-xl bg-indigo-50/70 px-3 py-2 ring-1 ring-indigo-200/70">
            <div className="flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-1.5 font-bold text-indigo-900">
                <Coins className="h-3.5 w-3.5 text-indigo-600" />
                <span>自分の時間価値（設定時給）</span>
              </div>
              <div className="flex items-center gap-1 rounded-lg border border-indigo-200 bg-white px-2 py-0.5">
                <span className="text-[11px] text-slate-400">¥</span>
                <input
                  type="number"
                  min={0}
                  max={10000}
                  step={100}
                  value={settings.hourlyWageYen}
                  onChange={(e) =>
                    setSettings((s) => ({
                      ...s,
                      hourlyWageYen: Math.max(0, Math.min(10000, parseInt(e.target.value, 10) || 0)),
                    }))
                  }
                  className="w-14 text-right text-xs font-extrabold text-indigo-900 focus:outline-none"
                />
                <span className="text-[10px] text-slate-500">/時</span>
              </div>
            </div>

            <input
              type="range"
              min={0}
              max={3000}
              step={100}
              value={Math.min(3000, settings.hourlyWageYen)}
              onChange={(e) =>
                setSettings((s) => ({
                  ...s,
                  hourlyWageYen: parseInt(e.target.value, 10),
                }))
              }
              className="mt-1.5 h-1.5 w-full cursor-pointer accent-indigo-600"
            />

            <div className="mt-1 flex items-center justify-between text-[10px] text-slate-500">
              <span>¥0 (現金重視)</span>
              <div className="flex items-center gap-1">
                {[0, 1000, 1200, 1500, 2000].map((w) => (
                  <button
                    key={w}
                    type="button"
                    onClick={() =>
                      setSettings((s) => ({ ...s, hourlyWageYen: w }))
                    }
                    className={`rounded px-1.5 py-0.5 font-semibold ${
                      settings.hourlyWageYen === w
                        ? 'bg-indigo-600 text-white'
                        : 'bg-white text-slate-600 ring-1 ring-indigo-200/70 hover:bg-indigo-50'
                    }`}
                  >
                    {w === 0 ? '¥0' : `¥${w}`}
                  </button>
                ))}
              </div>
            </div>
          </div>
          </div>
        </div>

        {/* Summary Banner */}
        <div className="border-b border-slate-200 bg-gradient-to-r from-emerald-50 to-teal-50 px-4 py-2.5">
          {cheapestInList && baseline ? (
            maxSavings > 0 ? (
              <div className="flex items-center gap-2 text-xs">
                <Sparkles className="h-4 w-4 shrink-0 text-emerald-600" />
                <div className="text-slate-800">
                  <b className="text-emerald-700">
                    {cheapestInList.isDirectBike
                      ? cheapestInList.originStation.name
                      : `${cheapestInList.originStation.name}駅`}
                  </b>
                  まで自転車で行くと、通常最寄り（{baseline.originStation.name}駅）より
                  <span className="mx-1 rounded bg-emerald-600 px-1.5 py-0.5 font-extrabold text-white">
                    {maxSavings.toLocaleString()}円おトク！
                  </span>
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-2 text-xs text-slate-700">
                <Info className="h-4 w-4 shrink-0 text-teal-600" />
                <span>
                  駐輪場代を考慮すると、通常最寄り（<b>{baseline.originStation.name}駅</b>発）が現金最安です。
                  {settings.tripMode === 'oneway' && '（往復計算に切り替えると逆転する場合があります）'}
                </span>
              </div>
            )
          ) : (
            <div className="text-xs text-slate-500">
              出発地と目的地を指定してください
            </div>
          )}
        </div>

        {/* Results List */}
        <div className="custom-scroll flex-1 space-y-2.5 overflow-y-auto p-3.5">
          {/* 60-min Full-Zone Time-Band Comparison (途中駅 vs 1時間漕ぎ) */}
          <TimeBandComparison
            comparison={searchResult.fullZoneComparison}
            sortMode={settings.sortMode}
            tripMode={settings.tripMode}
            hourlyWageYen={settings.hourlyWageYen}
            selectedCandidateId={selectedCandidate?.id ?? null}
            onSelectStationCandidate={(candId, requiredMin) => {
              if (requiredMin > settings.maxBikeMinutes) {
                const expanded = Math.min(60, Math.ceil(requiredMin / 5) * 5);
                setSettings((s) => ({ ...s, maxBikeMinutes: expanded }));
              }
              setSelectedId(candId);
            }}
          />

          <div className="flex items-center justify-between gap-2 px-1 text-xs text-slate-500">
            <span className="flex items-center gap-1 font-semibold">
              <TrainFront className="h-3.5 w-3.5" />
              候補 ({searchResult.candidates.length}駅)
            </span>

            <div className="inline-flex rounded-lg bg-slate-200/80 p-0.5 text-[11px]">
              {(
                [
                  { id: 'cheapest', label: '現金最安順' },
                  { id: 'balanced', label: '総合コスパ順' },
                  { id: 'fastest', label: '最速順' },
                ] as { id: SortMode; label: string }[]
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() =>
                    setSettings((s) => ({ ...s, sortMode: opt.id }))
                  }
                  className={`rounded-md px-2 py-0.5 font-bold transition ${
                    settings.sortMode === opt.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {searchResult.candidates.map((cand, idx) => (
            <RouteCard
              key={cand.id}
              candidate={cand}
              rank={idx + 1}
              sortMode={settings.sortMode}
              tripMode={settings.tripMode}
              includeParking={settings.includeParking}
              hourlyWageYen={settings.hourlyWageYen}
              isSelected={selectedCandidate?.id === cand.id}
              onSelect={() => setSelectedId(cand.id)}
              onOpenMapMobile={() => setMobileTab('map')}
              onUpdateStationParking={handleUpdateStationParking}
            />
          ))}

          {searchResult.candidates.length === 0 && (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-500">
              自転車到達圏内に駅が見つかりませんでした。スライダーの時間を延ばすか、関西圏（大阪・京都・神戸・奈良）の地点を指定してください。
            </div>
          )}
        </div>
      </aside>

      {/* Right Full-Screen Interactive Map (Mobile: full screen when mobileTab === 'map') */}
      <main
        className={`relative min-h-0 flex-1 md:block md:h-full ${
          mobileTab === 'map' ? 'block' : 'hidden'
        }`}
      >
        <OsakaMap
          origin={origin}
          destination={destination}
          bikeReachRadiusKm={searchResult.bikeReachRadiusKm}
          candidates={searchResult.candidates}
          selectedCandidate={selectedCandidate}
          bikeGeometry={bikeGeometry}
          mapPickMode={mapPickMode}
          isVisible={mobileTab === 'map'}
          onMapClick={handleMapClick}
          onSelectCandidate={(id) => setSelectedId(id)}
        />

        {/* Mobile Floating Selected Route Mini-Card on Map Tab */}
        {selectedCandidate && !mapPickMode && (
          <div className="absolute bottom-4 left-3 right-3 z-[1000] md:hidden">
            <div className="flex items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white/95 px-3.5 py-2.5 shadow-xl backdrop-blur-sm">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="truncate text-sm font-extrabold text-slate-900">
                    {selectedCandidate.isDirectBike
                      ? selectedCandidate.originStation.name
                      : `${selectedCandidate.originStation.name}駅 発`}
                  </span>
                  <span className="rounded-full bg-teal-50 px-1.5 py-0.5 text-[10px] font-bold text-teal-700">
                    🚲{selectedCandidate.bikeEstTimeMin}分
                  </span>
                </div>
                <div className="mt-0.5 flex items-center gap-2 text-xs">
                  <span className="font-extrabold text-slate-900">
                    現金 ¥{selectedCandidate.totalEffectiveCost.toLocaleString()}
                  </span>
                  {settings.hourlyWageYen > 0 && (
                    <span className="font-bold text-indigo-700">
                      総合コスト ¥{selectedCandidate.totalTaipaCost.toLocaleString()}
                    </span>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMobileTab('search')}
                className="shrink-0 rounded-xl bg-slate-900 px-3 py-2 text-xs font-bold text-white shadow-xs"
              >
                詳細を見る
              </button>
            </div>
          </div>
        )}
      </main>

      {/* Mobile Bottom Navigation Bar */}
      <nav className="z-[1200] flex shrink-0 items-center border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_16px_rgba(0,0,0,0.06)] md:hidden">
        <button
          type="button"
          onClick={() => setMobileTab('search')}
          className={`flex flex-1 flex-col items-center justify-center gap-0.5 py-2.5 text-[11px] font-bold transition ${
            mobileTab === 'search' ? 'text-emerald-600' : 'text-slate-500'
          }`}
        >
          <div className="relative">
            <List className="h-5 w-5" />
            <span className="absolute -right-3 -top-1 rounded-full bg-emerald-600 px-1 text-[9px] font-bold text-white">
              {searchResult.candidates.length}
            </span>
          </div>
          <span>ルート検索・結果</span>
        </button>

        <button
          type="button"
          onClick={() => setMobileTab('map')}
          className={`flex flex-1 flex-col items-center justify-center gap-0.5 py-2.5 text-[11px] font-bold transition ${
            mobileTab === 'map' ? 'text-blue-600' : 'text-slate-500'
          }`}
        >
          <MapIcon className="h-5 w-5" />
          <span>地図で見る</span>
        </button>
      </nav>

      {/* Station Parking Manager Modal */}
      <ParkingManagerModal
        isOpen={isParkingModalOpen}
        onClose={() => setIsParkingModalOpen(false)}
        defaultFee={settings.defaultParkingFee}
        onChangeDefaultFee={(fee) =>
          setSettings((s) => ({ ...s, defaultParkingFee: fee }))
        }
        customFees={settings.customParkingFees}
        onUpdateStationFee={handleUpdateStationParking}
        onResetAll={() =>
          setSettings((s) => ({ ...s, customParkingFees: {} }))
        }
      />

      {/* Commuter Pass, My Places & My Timetable Modal */}
      <MySetupModal
        isOpen={setupModalTab !== null}
        initialTab={setupModalTab ?? 'pass'}
        onClose={() => setSetupModalTab(null)}
        commuterPasses={settings.commuterPasses}
        onChangePasses={(commuterPasses) =>
          setSettings((s) => ({ ...s, commuterPasses }))
        }
        savedPlaces={settings.savedPlaces}
        onChangePlaces={(savedPlaces) =>
          setSettings((s) => ({ ...s, savedPlaces }))
        }
        customTimetables={settings.customTimetables}
        onChangeTimetables={(customTimetables) =>
          setSettings((s) => ({ ...s, customTimetables }))
        }
        currentOrigin={origin}
        currentDestination={destination}
        onApplyOrigin={(p) => {
          setOrigin(p);
          setSelectedId(null);
        }}
        onApplyDestination={(p) => {
          setDestination(p);
          setSelectedId(null);
        }}
      />
    </div>
  );
}

export default App;

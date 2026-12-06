import React, { useEffect, useRef, useState } from 'react';
import { Crosshair, Loader2, MapPin, Search, TrainFront, X } from 'lucide-react';
import { networkData, searchStationsByQuery } from '../engine/railRouter';
import { searchOsmPlaces } from '../services/externalApis';
import type { GeoPoint, Station } from '../types/rail';

interface LocationInputProps {
  role: 'origin' | 'destination';
  value: GeoPoint | null;
  onChange: (point: GeoPoint) => void;
  isPickingOnMap: boolean;
  onToggleMapPick: () => void;
  onUseCurrentLocation?: () => void;
  isLocating?: boolean;
}

export const LocationInput: React.FC<LocationInputProps> = ({
  role,
  value,
  onChange,
  isPickingOnMap,
  onToggleMapPick,
  onUseCurrentLocation,
  isLocating = false,
}) => {
  const [query, setQuery] = useState(value?.label ?? '');
  const [isOpen, setIsOpen] = useState(false);
  const [stationHits, setStationHits] = useState<Station[]>([]);
  const [osmHits, setOsmHits] = useState<GeoPoint[]>([]);
  const [isSearchingOsm, setIsSearchingOsm] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setQuery(value?.label ?? '');
  }, [value?.label, value?.lat, value?.lng]);

  useEffect(() => {
    const onClickOutside = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', onClickOutside);
    return () => document.removeEventListener('mousedown', onClickOutside);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const trimmed = query.trim();
    if (!trimmed) {
      setStationHits([]);
      setOsmHits([]);
      return;
    }
    setStationHits(searchStationsByQuery(trimmed, 6));

    const timer = setTimeout(async () => {
      if (trimmed.length < 2) return;
      setIsSearchingOsm(true);
      const places = await searchOsmPlaces(trimmed);
      setOsmHits(places);
      setIsSearchingOsm(false);
    }, 400);

    return () => clearTimeout(timer);
  }, [query, isOpen]);

  const selectStation = (st: Station) => {
    onChange({
      lat: st.lat,
      lng: st.lng,
      label: `${st.name}駅 (${networkData.operators[st.operator]?.shortName ?? st.operator})`,
      stationId: st.id,
    });
    setIsOpen(false);
  };

  const selectPlace = (place: GeoPoint) => {
    onChange(place);
    setIsOpen(false);
  };

  const dotColor = role === 'origin' ? 'bg-emerald-500' : 'bg-rose-500';
  const placeholder = role === 'origin' ? '出発地（駅名・住所・施設名）' : '目的地（駅名・住所・施設名）';

  return (
    <div ref={wrapperRef} className="relative">
      <div
        className={`flex items-center gap-2 rounded-xl border bg-white px-3 py-2 shadow-xs transition ${
          isPickingOnMap
            ? 'border-blue-500 ring-2 ring-blue-100'
            : 'border-slate-200 focus-within:border-blue-400 focus-within:ring-2 focus-within:ring-blue-100'
        }`}
      >
        <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${dotColor}`} />
        <input
          type="text"
          value={query}
          onFocus={() => setIsOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setIsOpen(true);
          }}
          placeholder={placeholder}
          className="w-full min-w-0 bg-transparent text-sm font-medium text-slate-800 placeholder:text-slate-400 focus:outline-none"
        />
        {query && (
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setIsOpen(true);
            }}
            className="rounded-full p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            title="クリア"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
        {role === 'origin' && onUseCurrentLocation && (
          <button
            type="button"
            onClick={onUseCurrentLocation}
            disabled={isLocating}
            className="rounded-lg p-1.5 text-slate-500 transition hover:bg-emerald-50 hover:text-emerald-600 disabled:opacity-50"
            title="現在地を取得"
          >
            {isLocating ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Crosshair className="h-4 w-4" />
            )}
          </button>
        )}
        <button
          type="button"
          onClick={onToggleMapPick}
          className={`flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold transition ${
            isPickingOnMap
              ? 'bg-blue-600 text-white shadow-xs'
              : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
          }`}
          title="地図をクリックして指定"
        >
          <MapPin className="h-3.5 w-3.5" />
          <span>{isPickingOnMap ? '選択中' : '地図'}</span>
        </button>
      </div>

      {isOpen && (stationHits.length > 0 || osmHits.length > 0 || isSearchingOsm) && (
        <div className="absolute left-0 right-0 top-full z-50 mt-1.5 max-h-72 overflow-y-auto rounded-xl border border-slate-200 bg-white py-1.5 shadow-xl">
          {stationHits.length > 0 && (
            <div>
              <div className="px-3 py-1 text-[11px] font-semibold text-slate-400">
                関西圏の駅（大阪・京都・神戸・奈良）
              </div>
              {stationHits.map((st) => {
                const op = networkData.operators[st.operator];
                return (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => selectStation(st)}
                    className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm transition hover:bg-slate-50"
                  >
                    <TrainFront
                      className="h-4 w-4 shrink-0"
                      style={{ color: op?.color ?? '#475569' }}
                    />
                    <span className="font-semibold text-slate-800">{st.name}駅</span>
                    <span
                      className="ml-auto rounded-md px-1.5 py-0.5 text-[11px] font-semibold text-white"
                      style={{ backgroundColor: op?.color ?? '#64748b' }}
                    >
                      {op?.shortName ?? st.operator}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {(osmHits.length > 0 || isSearchingOsm) && (
            <div className={stationHits.length > 0 ? 'mt-1 border-t border-slate-100 pt-1' : ''}>
              <div className="flex items-center gap-1.5 px-3 py-1 text-[11px] font-semibold text-slate-400">
                <Search className="h-3 w-3" />
                <span>住所・施設名 (OpenStreetMap)</span>
                {isSearchingOsm && <Loader2 className="ml-auto h-3 w-3 animate-spin" />}
              </div>
              {osmHits.map((place, idx) => (
                <button
                  key={`${place.lat}-${place.lng}-${idx}`}
                  type="button"
                  onClick={() => selectPlace(place)}
                  className="flex w-full items-start gap-2.5 px-3 py-2 text-left text-sm transition hover:bg-slate-50"
                >
                  <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                  <span className="line-clamp-2 text-slate-700">{place.label}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

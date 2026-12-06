import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { Layers, Loader2, MapPin, ParkingCircle } from 'lucide-react';
import { fetchOsmBicycleParking } from '../services/externalApis';
import type {
  BikeRouteGeometry,
  GeoPoint,
  OsmBicycleParking,
  RouteCandidate,
} from '../types/rail';

interface OsakaMapProps {
  origin: GeoPoint | null;
  destination: GeoPoint | null;
  bikeReachRadiusKm: number;
  candidates: RouteCandidate[];
  selectedCandidate: RouteCandidate | null;
  bikeGeometry: BikeRouteGeometry | null;
  mapPickMode: 'origin' | 'destination' | null;
  isVisible?: boolean;
  onMapClick: (lat: number, lng: number) => void;
  onSelectCandidate: (candidateId: string) => void;
}

const OSAKA_CENTER: [number, number] = [34.6937, 135.5023];

const TILE_LAYERS = {
  gsi: {
    name: '淡色地図 (国土地理院)',
    url: 'https://cyberjapandata.gsi.go.jp/xyz/pale/{z}/{x}/{y}.png',
    attribution: '&copy; <a href="https://maps.gsi.go.jp/development/ichiran.html">国土地理院</a>',
  },
  osm: {
    name: 'OpenStreetMap',
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap contributors',
  },
};

function makeBadgeIcon(label: string, bg: string, size = 30) {
  return L.divIcon({
    className: '',
    html: `<div style="
      width:${size}px;height:${size}px;border-radius:9999px;
      background:${bg};color:#fff;font-weight:800;font-size:12px;
      display:flex;align-items:center;justify-content:center;
      border:3px solid #fff;box-shadow:0 3px 10px rgba(0,0,0,0.3);
    ">${label}</div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
}

function makeParkingIcon() {
  return L.divIcon({
    className: '',
    html: `<div style="
      width:22px;height:22px;border-radius:6px;
      background:#4f46e5;color:#fff;font-weight:800;font-size:11px;
      display:flex;align-items:center;justify-content:center;
      border:2px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.28);
    ">P</div>`,
    iconSize: [22, 22],
    iconAnchor: [11, 11],
  });
}

export const OsakaMap: React.FC<OsakaMapProps> = ({
  origin,
  destination,
  bikeReachRadiusKm,
  candidates,
  selectedCandidate,
  bikeGeometry,
  mapPickMode,
  isVisible = true,
  onMapClick,
  onSelectCandidate,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const reachLayerRef = useRef<L.LayerGroup | null>(null);
  const candidatesLayerRef = useRef<L.LayerGroup | null>(null);
  const routeLayerRef = useRef<L.LayerGroup | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const parkingLayerRef = useRef<L.LayerGroup | null>(null);

  const [tileStyle, setTileStyle] = useState<'gsi' | 'osm'>('gsi');
  const [showOsmParking, setShowOsmParking] = useState(false);
  const [isLoadingParking, setIsLoadingParking] = useState(false);
  const [parkingItems, setParkingItems] = useState<OsmBicycleParking[]>([]);

  const mapClickRef = useRef(onMapClick);
  mapClickRef.current = onMapClick;
  const pickModeRef = useRef(mapPickMode);
  pickModeRef.current = mapPickMode;

  // Initialize Leaflet map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: OSAKA_CENTER,
      zoom: 12,
      zoomControl: false,
    });

    L.control.zoom({ position: 'bottomright' }).addTo(map);

    const tile = L.tileLayer(TILE_LAYERS.gsi.url, {
      attribution: TILE_LAYERS.gsi.attribution,
      maxZoom: 18,
    }).addTo(map);
    tileLayerRef.current = tile;

    reachLayerRef.current = L.layerGroup().addTo(map);
    candidatesLayerRef.current = L.layerGroup().addTo(map);
    routeLayerRef.current = L.layerGroup().addTo(map);
    parkingLayerRef.current = L.layerGroup().addTo(map);
    markersLayerRef.current = L.layerGroup().addTo(map);

    map.on('click', (e: L.LeafletMouseEvent) => {
      if (pickModeRef.current) {
        mapClickRef.current(e.latlng.lat, e.latlng.lng);
      }
    });

    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Update basemap tile style
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
    }
    const cfg = TILE_LAYERS[tileStyle];
    tileLayerRef.current = L.tileLayer(cfg.url, {
      attribution: cfg.attribution,
      maxZoom: 19,
    }).addTo(map);
    tileLayerRef.current.bringToBack();
  }, [tileStyle]);

  // Invalidate Leaflet size when mobile map tab becomes visible
  useEffect(() => {
    if (!isVisible || !mapRef.current) return;
    const timer = setTimeout(() => {
      mapRef.current?.invalidateSize();
      if (origin && destination) {
        const bounds = L.latLngBounds(
          [origin.lat, origin.lng],
          [destination.lat, destination.lng]
        );
        mapRef.current?.fitBounds(bounds, { padding: [50, 50], maxZoom: 14 });
      }
    }, 60);
    return () => clearTimeout(timer);
  }, [isVisible]);

  // Update cursor style when picking on map
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    el.style.cursor = mapPickMode ? 'crosshair' : '';
  }, [mapPickMode]);

  // Render Origin, Destination & Bicycle Reachability Circle
  useEffect(() => {
    const markersLayer = markersLayerRef.current;
    const reachLayer = reachLayerRef.current;
    const map = mapRef.current;
    if (!markersLayer || !reachLayer || !map) return;

    markersLayer.clearLayers();
    reachLayer.clearLayers();

    if (origin) {
      L.circle([origin.lat, origin.lng], {
        radius: bikeReachRadiusKm * 1000,
        color: '#0d9488',
        weight: 2,
        dashArray: '6, 6',
        fillColor: '#14b8a6',
        fillOpacity: 0.08,
        interactive: false,
      }).addTo(reachLayer);

      L.marker([origin.lat, origin.lng], {
        icon: makeBadgeIcon('発', '#059669', 32),
        zIndexOffset: 900,
      })
        .bindTooltip(`出発地: ${origin.label}`, {
          direction: 'top',
          offset: [0, -16],
          className: 'station-tooltip',
        })
        .addTo(markersLayer);
    }

    if (destination) {
      L.marker([destination.lat, destination.lng], {
        icon: makeBadgeIcon('着', '#e11d48', 32),
        zIndexOffset: 900,
      })
        .bindTooltip(`目的地: ${destination.label}`, {
          direction: 'top',
          offset: [0, -16],
          className: 'station-tooltip',
        })
        .addTo(markersLayer);
    }
  }, [origin, destination, bikeReachRadiusKm]);

  // Auto-fit bounds when origin & destination change
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (origin && destination) {
      const bounds = L.latLngBounds(
        [origin.lat, origin.lng],
        [destination.lat, destination.lng]
      );
      map.fitBounds(bounds, { padding: [60, 60], maxZoom: 14 });
    } else if (origin) {
      map.setView([origin.lat, origin.lng], 13);
    }
  }, [origin?.lat, origin?.lng, destination?.lat, destination?.lng]);

  // Render Candidate Origin Station Pins
  useEffect(() => {
    const layer = candidatesLayerRef.current;
    if (!layer) return;
    layer.clearLayers();

    candidates.forEach((cand, idx) => {
      const isSelected = selectedCandidate?.id === cand.id;
      const isCheapest = idx === 0;
      const st = cand.originStation;

      const marker = L.circleMarker([st.lat, st.lng], {
        radius: isSelected ? 9 : isCheapest ? 8 : 5.5,
        color: isSelected ? '#1d4ed8' : isCheapest ? '#047857' : '#475569',
        weight: isSelected ? 3 : 2,
        fillColor: isSelected ? '#3b82f6' : isCheapest ? '#10b981' : '#ffffff',
        fillOpacity: 1,
      });

      marker.bindTooltip(
        `${isCheapest ? '★1位 ' : ''}${cand.isDirectBike ? st.name : `${st.name}駅`} (${st.operator})<br/>現金 ¥${cand.totalEffectiveCost.toLocaleString()} / 🚲${cand.bikeEstTimeMin}分`,
        {
          direction: 'top',
          offset: [0, -8],
          className: 'station-tooltip',
        }
      );

      marker.on('click', () => onSelectCandidate(cand.id));
      marker.addTo(layer);
    });
  }, [candidates, selectedCandidate?.id, onSelectCandidate]);

  // Render Selected Route Overlay (Bike + Rail + Dest Walk)
  useEffect(() => {
    const layer = routeLayerRef.current;
    if (!layer) return;
    layer.clearLayers();

    if (!selectedCandidate || !origin) return;

    // 1. Bicycle segment (OSRM or fallback dashed line)
    const bikeCoords: [number, number][] =
      bikeGeometry?.coordinates && bikeGeometry.coordinates.length >= 2
        ? bikeGeometry.coordinates
        : [
            [origin.lat, origin.lng],
            [selectedCandidate.originStation.lat, selectedCandidate.originStation.lng],
          ];

    // White casing for visibility
    L.polyline(bikeCoords, {
      color: '#ffffff',
      weight: 7,
      opacity: 0.85,
      interactive: false,
    }).addTo(layer);

    L.polyline(bikeCoords, {
      color: '#0d9488',
      weight: 4,
      dashArray: '8, 8',
      opacity: 0.95,
    })
      .bindTooltip(
        `🚲 自転車区間: 約${bikeGeometry?.durationMin ?? selectedCandidate.bikeEstTimeMin}分 (${(
          bikeGeometry?.distanceKm ?? selectedCandidate.bikeEstDistKm
        ).toFixed(1)}km)${bikeGeometry?.source === 'osrm' ? ' [実道路]' : ''}`,
        { sticky: true, className: 'station-tooltip' }
      )
      .addTo(layer);

    // 2. Rail segments in official line colors
    for (const leg of selectedCandidate.operatorLegs) {
      for (const step of leg.steps) {
        const coords: [number, number][] = step.stations.map((s) => [s.lat, s.lng]);
        if (coords.length < 2) continue;

        // White casing
        L.polyline(coords, {
          color: '#ffffff',
          weight: 9,
          opacity: 0.9,
          interactive: false,
        }).addTo(layer);

        // Line color polyline
        L.polyline(coords, {
          color: step.lineColor,
          weight: 5.5,
          opacity: 0.95,
        })
          .bindTooltip(
            `🚃 ${step.lineName} (${step.fromStation.name} → ${step.toStation.name})`,
            { sticky: true, className: 'station-tooltip' }
          )
          .addTo(layer);

        // Intermediate station dots
        step.stations.forEach((s, i) => {
          const isEndpoint = i === 0 || i === step.stations.length - 1;
          L.circleMarker([s.lat, s.lng], {
            radius: isEndpoint ? 6 : 3.5,
            color: step.lineColor,
            weight: 2.5,
            fillColor: '#ffffff',
            fillOpacity: 1,
          })
            .bindTooltip(`${s.name}駅`, {
              direction: 'top',
              offset: [0, -6],
              className: 'station-tooltip',
            })
            .addTo(layer);
        });
      }
    }

    // 3. Destination walking segment
    if (destination && selectedCandidate.destWalkKm > 0.05) {
      L.polyline(
        [
          [selectedCandidate.destStation.lat, selectedCandidate.destStation.lng],
          [destination.lat, destination.lng],
        ],
        {
          color: '#e11d48',
          weight: 3.5,
          dashArray: '4, 6',
          opacity: 0.85,
        }
      )
        .bindTooltip(`🚶 徒歩 約${selectedCandidate.destWalkMin}分`, {
          sticky: true,
          className: 'station-tooltip',
        })
        .addTo(layer);
    }
  }, [selectedCandidate, origin, destination, bikeGeometry]);

  // Fetch & Render OSM Bicycle Parking Layer
  useEffect(() => {
    const layer = parkingLayerRef.current;
    if (!layer) return;
    layer.clearLayers();

    if (!showOsmParking) {
      setParkingItems([]);
      return;
    }

    const anchor = selectedCandidate?.originStation ?? origin;
    if (!anchor) return;

    let cancelled = false;
    setIsLoadingParking(true);

    fetchOsmBicycleParking(anchor.lat, anchor.lng, 700).then((items) => {
      if (cancelled) return;
      setIsLoadingParking(false);
      setParkingItems(items);

      for (const item of items) {
        const feeText =
          item.charge ||
          (item.fee === 'no' ? '無料' : item.fee === 'yes' ? '有料' : '料金情報なし');
        const capText = item.capacity ? ` / 収容 ${item.capacity}台` : '';
        const coverText = item.covered === 'yes' ? ' / 屋根あり' : '';

        L.marker([item.lat, item.lng], {
          icon: makeParkingIcon(),
          zIndexOffset: 600,
        })
          .bindPopup(
            `<div style="font-size:12px;line-height:1.5;">
              <div style="font-weight:700;color:#312e81;margin-bottom:2px;">🅿️ ${item.name}</div>
              <div>料金: <b>${feeText}</b>${capText}${coverText}</div>
              <div style="font-size:10px;color:#64748b;margin-top:4px;">出典: OpenStreetMap (amenity=bicycle_parking)</div>
            </div>`
          )
          .addTo(layer);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [showOsmParking, selectedCandidate?.originStation.id, origin?.lat, origin?.lng]);

  return (
    <div className="relative h-full w-full">
      <div ref={containerRef} className="h-full w-full" />

      {/* Map Pick Mode Floating Banner */}
      {mapPickMode && (
        <div className="pointer-events-none absolute left-1/2 top-4 z-[1000] -translate-x-1/2">
          <div className="flex items-center gap-2 rounded-full bg-blue-600 px-4 py-2 text-xs font-bold text-white shadow-lg">
            <MapPin className="h-4 w-4 animate-bounce" />
            <span>
              地図上をクリックして
              {mapPickMode === 'origin' ? '「出発地」' : '「目的地」'}
              を指定してください
            </span>
          </div>
        </div>
      )}

      {/* Top-Right Floating Map Controls */}
      <div className="absolute right-4 top-4 z-[1000] flex flex-col items-end gap-2">
        <button
          type="button"
          onClick={() => setShowOsmParking((v) => !v)}
          className={`flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold shadow-md transition ${
            showOsmParking
              ? 'border-indigo-600 bg-indigo-600 text-white'
              : 'border-slate-200 bg-white/95 text-slate-700 hover:bg-slate-50'
          }`}
        >
          {isLoadingParking ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <ParkingCircle className="h-4 w-4" />
          )}
          <span>
            OSM駐輪場を表示
            {showOsmParking && !isLoadingParking ? ` (${parkingItems.length}件)` : ''}
          </span>
        </button>

        <button
          type="button"
          onClick={() =>
            setTileStyle((prev) => (prev === 'gsi' ? 'osm' : 'gsi'))
          }
          className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white/95 px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-md transition hover:bg-slate-50"
          title="地図スタイル切替"
        >
          <Layers className="h-3.5 w-3.5 text-slate-500" />
          <span>{tileStyle === 'gsi' ? 'OSM標準に切替' : '国土地理院地図に切替'}</span>
        </button>
      </div>

      {/* Bottom-Left Map Legend (Desktop) */}
      <div className="pointer-events-none absolute bottom-4 left-4 z-[1000] hidden rounded-xl border border-slate-200/80 bg-white/92 px-3 py-2 text-[11px] shadow-md backdrop-blur-xs md:block">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-700">
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-5 border-t-2 border-dashed border-teal-600" />
            自転車区間
          </span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-1.5 w-5 rounded-full bg-red-600" />
            鉄道区間（路線カラー）
          </span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-3 w-3 rounded-full border-2 border-emerald-700 bg-emerald-500" />
            最安起点駅
          </span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-3 w-3 rounded-full border border-dashed border-teal-600 bg-teal-400/20" />
            自転車到達圏
          </span>
        </div>
      </div>
    </div>
  );
};

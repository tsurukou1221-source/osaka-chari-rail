import type { BikeRouteGeometry, GeoPoint, OsmBicycleParking } from '../types/rail';
import { BIKE_DETOUR_FACTOR, haversineKm } from '../engine/railRouter';

const bikeRouteCache = new Map<string, BikeRouteGeometry>();
const parkingCache = new Map<string, OsmBicycleParking[]>();

/**
 * OSRM公開APIから自転車ルート（実道路ポリライン・距離・所要時間）を取得。
 * APIが利用できない場合やレート制限時は直線＋迂回係数(1.25)にフォールバック。
 */
export async function fetchBikeRoute(
  from: { lat: number; lng: number },
  to: { lat: number; lng: number },
  bikeSpeedKmh: number
): Promise<BikeRouteGeometry> {
  const key = `${from.lat.toFixed(4)},${from.lng.toFixed(4)}->${to.lat.toFixed(4)},${to.lng.toFixed(4)}@${bikeSpeedKmh}`;
  const cached = bikeRouteCache.get(key);
  if (cached) return cached;

  const fallback = (): BikeRouteGeometry => {
    const straight = haversineKm(from.lat, from.lng, to.lat, to.lng);
    const dist = Number((straight * BIKE_DETOUR_FACTOR).toFixed(2));
    return {
      coordinates: [
        [from.lat, from.lng],
        [to.lat, to.lng],
      ],
      distanceKm: dist,
      durationMin: Math.max(1, Math.round((dist / bikeSpeedKmh) * 60)),
      source: 'estimate',
    };
  };

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    const url = `https://router.project-osrm.org/route/v1/cycling/${from.lng},${from.lat};${to.lng},${to.lat}?overview=full&geometries=geojson`;
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) return fallback();

    const data = await res.json();
    const route = data?.routes?.[0];
    if (!route?.geometry?.coordinates?.length) return fallback();

    const coords: [number, number][] = route.geometry.coordinates.map(
      ([lng, lat]: [number, number]) => [lat, lng]
    );
    const distKm = Number((route.distance / 1000).toFixed(2));
    const durationMin = Math.max(1, Math.round((distKm / bikeSpeedKmh) * 60));

    const result: BikeRouteGeometry = {
      coordinates: coords,
      distanceKm: distKm,
      durationMin,
      source: 'osrm',
    };
    bikeRouteCache.set(key, result);
    return result;
  } catch {
    return fallback();
  }
}

/**
 * OpenStreetMap Nominatim による関西圏（大阪・京都・神戸・奈良）の住所・施設名ジオコーディング
 */
export async function searchOsmPlaces(query: string): Promise<GeoPoint[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];

  try {
    const params = new URLSearchParams({
      format: 'json',
      q: trimmed,
      limit: '5',
      viewbox: '134.90,35.15,136.15,34.20',
      bounded: '1',
      'accept-language': 'ja',
    });
    const res = await fetch(`https://nominatim.openstreetmap.org/search?${params.toString()}`);
    if (!res.ok) return [];
    const items = await res.json();
    return (items || []).map((item: { lat: string; lon: string; display_name: string }) => ({
      lat: parseFloat(item.lat),
      lng: parseFloat(item.lon),
      label: item.display_name.split(',').slice(0, 2).join(' '),
    }));
  } catch {
    return [];
  }
}

/**
 * OpenStreetMap Overpass API から指定座標周辺の駐輪場 (amenity=bicycle_parking) を取得
 */
export async function fetchOsmBicycleParking(
  lat: number,
  lng: number,
  radiusMeters = 650
): Promise<OsmBicycleParking[]> {
  const key = `${lat.toFixed(3)},${lng.toFixed(3)}@${radiusMeters}`;
  const cached = parkingCache.get(key);
  if (cached) return cached;

  const query = `
[out:json][timeout:12];
(
  node["amenity"="bicycle_parking"](around:${radiusMeters},${lat},${lng});
  way["amenity"="bicycle_parking"](around:${radiusMeters},${lat},${lng});
);
out center 60;
`;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9000);
    const res = await fetch('https://overpass-api.de/api/interpreter', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `data=${encodeURIComponent(query)}`,
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return [];
    const data = await res.json();
    const items: OsmBicycleParking[] = (data.elements || [])
      .map(
        (el: {
          id: number;
          lat?: number;
          lon?: number;
          center?: { lat: number; lon: number };
          tags?: Record<string, string>;
        }) => {
          const pLat = el.lat ?? el.center?.lat;
          const pLng = el.lon ?? el.center?.lon;
          if (pLat == null || pLng == null) return null;
          return {
            id: el.id,
            lat: pLat,
            lng: pLng,
            name: el.tags?.name || el.tags?.operator || '駐輪場 (OSM)',
            fee: el.tags?.fee,
            charge: el.tags?.charge,
            capacity: el.tags?.capacity,
            covered: el.tags?.covered,
            access: el.tags?.access,
          };
        }
      )
      .filter(Boolean);

    parkingCache.set(key, items);
    return items;
  } catch {
    return [];
  }
}

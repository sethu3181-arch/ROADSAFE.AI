import React, { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import {
  AlertTriangle,
  Compass,
  Locate,
  Mic,
  Navigation,
  Search,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import { LiveGpsFix, LocationPermissionState } from '../hooks/useLiveLocation';
import { UpcomingJunctionItem } from '../engine/roadAheadEngine';
import { ModuleId } from '../types/roadshield';

export interface ActiveDriverRoute {
  id: string;
  name: string;
  destinationLabel: string;
  distanceKm: number;
  durationMin: number | null;
  coordinates: [number, number][];
}

interface GeoPlace {
  label: string;
  lat: number;
  lng: number;
}

interface RouteNavigatorViewProps {
  units: 'km' | 'mi';
  liveFix: LiveGpsFix | null;
  liveLocationLabel: string | null;
  locationPermission: LocationPermissionState;
  initialDestQuery?: string | null;
  onConsumeInitialDest?: () => void;
  activeRoute: ActiveDriverRoute | null;
  onSetActiveRoute: (route: ActiveDriverRoute | null) => void;
  upcomingJunctions: UpcomingJunctionItem[];
  riskAvailable: boolean;
  riskLabel: string;
  riskMessage: string;
  activeConflictCount: number;
  micSupported: boolean;
  micActive: boolean;
  onStartVoice: (cb: (text: string) => void) => void;
  onStopVoice: () => void;
  onEnableLocation: () => void;
  onNavigate: (module: ModuleId) => void;
  onAskAssistant: (question: string, context: unknown) => void;
}

function formatDist(km: number, units: 'km' | 'mi'): string {
  if (units === 'mi') {
    return `${(km * 0.621371).toFixed(1)} mi`;
  }
  return `${km.toFixed(1)} km`;
}

function formatShortDist(m: number, units: 'km' | 'mi'): string {
  if (units === 'mi') {
    const ft = Math.round(m * 3.28084);
    return ft >= 1000 ? `${(m * 0.000621371).toFixed(2)} mi` : `${ft} ft`;
  }
  return m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`;
}

export const RouteNavigatorView: React.FC<RouteNavigatorViewProps> = ({
  units,
  liveFix,
  liveLocationLabel,
  locationPermission,
  initialDestQuery,
  onConsumeInitialDest,
  activeRoute,
  onSetActiveRoute,
  upcomingJunctions,
  riskAvailable,
  riskLabel,
  riskMessage,
  activeConflictCount,
  micSupported,
  micActive,
  onStartVoice,
  onStopVoice,
  onEnableLocation,
  onNavigate,
  onAskAssistant,
}) => {
  const [originQuery, setOriginQuery] = useState('');
  const [destQuery, setDestQuery] = useState('');
  const [originHits, setOriginHits] = useState<GeoPlace[]>([]);
  const [destHits, setDestHits] = useState<GeoPlace[]>([]);
  const [originPoint, setOriginPoint] = useState<GeoPlace | null>(null);
  const [destPoint, setDestPoint] = useState<GeoPlace | null>(null);
  const [alternatives, setAlternatives] = useState<ActiveDriverRoute[]>([]);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const searchPlace = async (query: string, target: 'origin' | 'dest') => {
    const trimmed = query.trim();
    if (trimmed.length < 2) return;
    setErrorMsg(null);
    try {
      const resp = await fetch(`/api/route/geocode?q=${encodeURIComponent(trimmed)}`);
      const data = (await resp.json()) as { results?: GeoPlace[]; message?: string };
      if (!resp.ok) {
        setErrorMsg(data.message || 'Location search is temporarily unavailable.');
        return;
      }
      const list = data.results ?? [];
      if (target === 'origin') setOriginHits(list);
      else setDestHits(list);
      if (list.length === 0) {
        setErrorMsg('No matching places found. Try a broader address or city name.');
      }
    } catch {
      setErrorMsg('Unable to search right now. Check your connection and try again.');
    }
  };

  // Pre-fill quick search from Drive Home
  useEffect(() => {
    if (initialDestQuery && initialDestQuery.trim().length >= 2) {
      setDestQuery(initialDestQuery);
      void searchPlace(initialDestQuery, 'dest');
      onConsumeInitialDest?.();
    }
  }, [initialDestQuery, onConsumeInitialDest]);

  const useMyLocationAsOrigin = () => {
    if (!liveFix) {
      onEnableLocation();
      return;
    }
    const label = liveLocationLabel || 'Current location';
    setOriginPoint({ label, lat: liveFix.lat, lng: liveFix.lng });
    setOriginQuery(label);
    setOriginHits([]);
    setErrorMsg(null);
  };

  const calculateRoute = async () => {
    const start = originPoint || (liveFix ? { label: liveLocationLabel || 'Current location', lat: liveFix.lat, lng: liveFix.lng } : null);
    if (!start) {
      setErrorMsg('Choose a starting point or tap Use My Location.');
      return;
    }
    if (!destPoint) {
      setErrorMsg('Search and select a destination from the suggestions list.');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      const resp = await fetch('/api/route/calculate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          origin: { lat: start.lat, lng: start.lng },
          destination: { lat: destPoint.lat, lng: destPoint.lng },
          includeSteps: true,
        }),
      });
      const data = (await resp.json()) as {
        routes?: Array<{
          id: string;
          name: string;
          distanceKm: number;
          durationMin: number | null;
          coordinates: [number, number][];
        }>;
        message?: string;
      };
      if (!resp.ok || !data.routes?.length) {
        setErrorMsg(data.message || 'No drivable route was found between these places.');
        return;
      }
      const destShort = destPoint.label.split(',')[0];
      const mapped: ActiveDriverRoute[] = data.routes.map((r) => ({
        id: r.id,
        name: r.name,
        destinationLabel: destShort,
        distanceKm: r.distanceKm,
        durationMin: r.durationMin,
        coordinates: r.coordinates,
      }));
      setAlternatives(mapped);
      onSetActiveRoute(mapped[0]);
    } catch {
      setErrorMsg('Unable to calculate a route right now. Please try again shortly.');
    } finally {
      setBusy(false);
    }
  };

  // Interactive Leaflet Map (clean consumer map, neutral world center until location/route)
  const mapElRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!mapElRef.current || mapRef.current) return;
    const initCenter: [number, number] = liveFix ? [liveFix.lat, liveFix.lng] : [20, 0];
    const initZoom = liveFix ? 14 : 2;
    const map = L.map(mapElRef.current, { center: initCenter, zoom: initZoom });
    L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
      attribution: '&copy; OpenStreetMap &copy; CARTO',
      maxZoom: 19,
    }).addTo(map);
    layerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    const ro = new ResizeObserver(() => map.invalidateSize());
    ro.observe(mapElRef.current);
    return () => {
      ro.disconnect();
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerRef.current;
    if (!map || !group) return;
    group.clearLayers();

    // Alternative routes
    alternatives.forEach((rt) => {
      if (activeRoute && rt.id === activeRoute.id) return;
      if (rt.coordinates.length < 2) return;
      L.polyline(rt.coordinates, { color: '#61666D', weight: 4, opacity: 0.6, dashArray: '6 6' })
        .on('click', () => onSetActiveRoute(rt))
        .bindTooltip(`${rt.name} · ${formatDist(rt.distanceKm, units)}`, { sticky: true })
        .addTo(group);
    });

    // Selected route
    if (activeRoute && activeRoute.coordinates.length >= 2) {
      L.polyline(activeRoute.coordinates, { color: '#F5D500', weight: 5, opacity: 0.95 }).addTo(group);
      const first = activeRoute.coordinates[0];
      const last = activeRoute.coordinates[activeRoute.coordinates.length - 1];
      L.circleMarker(first, { radius: 7, color: '#101112', weight: 2, fillColor: '#40B37E', fillOpacity: 1 })
        .bindTooltip('Start')
        .addTo(group);
      L.circleMarker(last, { radius: 8, color: '#101112', weight: 2, fillColor: '#F5D500', fillOpacity: 1 })
        .bindTooltip(activeRoute.destinationLabel)
        .addTo(group);
      map.fitBounds(L.latLngBounds(activeRoute.coordinates), { padding: [36, 36] });
    } else if (liveFix) {
      L.circleMarker([liveFix.lat, liveFix.lng], {
        radius: 8,
        color: '#101112',
        weight: 2.5,
        fillColor: '#F5D500',
        fillOpacity: 1,
      })
        .bindTooltip(liveLocationLabel || 'You')
        .addTo(group);
      map.setView([liveFix.lat, liveFix.lng], Math.max(map.getZoom(), 14));
    }
  }, [activeRoute, alternatives, liveFix, liveLocationLabel, units, onSetActiveRoute]);

  const freeDriveActive = !activeRoute && Boolean(liveFix);

  const summaryCaption = useMemo(() => {
    if (activeRoute) {
      return `${formatDist(activeRoute.distanceKm, units)}${activeRoute.durationMin ? ` · approx. ${activeRoute.durationMin} min` : ''}`;
    }
    if (freeDriveActive) return 'Free-drive mode — monitoring road ahead without a destination';
    return 'Enter a destination or enable location to drive freely';
  }, [activeRoute, freeDriveActive, units]);

  return (
    <div className="space-y-5">
      {/* Search Bar Card */}
      <section className="bg-[#1B1D1F] border border-[#2E3135] rounded-lg p-5 space-y-4 text-xs">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-start">
          {/* Origin */}
          <div className="lg:col-span-5 space-y-1">
            <div className="flex items-center justify-between">
              <label htmlFor="nav-origin" className="text-[#969B9A] font-medium">Starting point</label>
              <button
                type="button"
                onClick={useMyLocationAsOrigin}
                disabled={locationPermission === 'denied'}
                className="text-[#F5D500] hover:underline inline-flex items-center gap-1 disabled:opacity-45"
              >
                <Locate className="h-3 w-3" />
                <span>{liveFix ? 'Use my location' : 'Enable location'}</span>
              </button>
            </div>
            <div className="flex gap-1.5">
              <input
                id="nav-origin"
                type="text"
                value={originQuery}
                onChange={(e) => setOriginQuery(e.target.value)}
                placeholder={liveLocationLabel || 'Search starting address or city'}
                className="flex-1 h-10 px-3 bg-[#101112] border border-[#34383C] rounded-md text-[#F4F4F0]"
              />
              <button
                type="button"
                onClick={() => void searchPlace(originQuery, 'origin')}
                className="h-10 w-10 shrink-0 rounded-md bg-[#222426] border border-[#383C40] text-[#F4F4F0] flex items-center justify-center"
                aria-label="Search starting point"
              >
                <Search className="h-4 w-4" />
              </button>
            </div>
            {originHits.length > 0 && (
              <div className="bg-[#101112] border border-[#383C40] rounded-md overflow-hidden max-h-40 overflow-y-auto">
                {originHits.map((h, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => {
                      setOriginPoint(h);
                      setOriginQuery(h.label.split(',')[0]);
                      setOriginHits([]);
                    }}
                    className="w-full px-3 py-2 text-left text-[#F4F4F0] hover:bg-[#222426] border-b border-[#222426] last:border-b-0"
                  >
                    {h.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Destination */}
          <div className="lg:col-span-5 space-y-1">
            <label htmlFor="nav-dest" className="block text-[#969B9A] font-medium">
              Destination (optional)
            </label>
            <div className="flex gap-1.5">
              <input
                id="nav-dest"
                type="text"
                value={destQuery}
                onChange={(e) => setDestQuery(e.target.value)}
                placeholder="Where are you heading?"
                className="flex-1 h-10 px-3 bg-[#101112] border border-[#34383C] rounded-md text-[#F4F4F0]"
              />
              {micSupported && (
                <button
                  type="button"
                  onClick={() => {
                    if (micActive) onStopVoice();
                    else
                      onStartVoice((text) => {
                        setDestQuery(text);
                        void searchPlace(text, 'dest');
                      });
                  }}
                  className={`h-10 w-10 shrink-0 rounded-md border flex items-center justify-center ${
                    micActive
                      ? 'bg-[#E05252]/20 border-[#E05252] text-[#E05252]'
                      : 'bg-[#222426] border-[#383C40] text-[#F5D500]'
                  }`}
                  aria-label="Speak destination"
                >
                  <Mic className={`h-4 w-4 ${micActive ? 'animate-pulse' : ''}`} />
                </button>
              )}
              <button
                type="button"
                onClick={() => void searchPlace(destQuery, 'dest')}
                className="h-10 w-10 shrink-0 rounded-md bg-[#222426] border border-[#383C40] text-[#F4F4F0] flex items-center justify-center"
                aria-label="Search destination"
              >
                <Search className="h-4 w-4" />
              </button>
            </div>
            {destHits.length > 0 && (
              <div className="bg-[#101112] border border-[#383C40] rounded-md overflow-hidden max-h-40 overflow-y-auto">
                {destHits.map((h, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => {
                      setDestPoint(h);
                      setDestQuery(h.label.split(',')[0]);
                      setDestHits([]);
                    }}
                    className="w-full px-3 py-2 text-left text-[#F4F4F0] hover:bg-[#222426] border-b border-[#222426] last:border-b-0"
                  >
                    {h.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Action */}
          <div className="lg:col-span-2 lg:pt-5 flex gap-2">
            <button
              type="button"
              onClick={() => void calculateRoute()}
              disabled={busy}
              className="flex-1 h-10 px-4 rounded-md bg-[#F5D500] hover:bg-[#D9B900] text-[#101112] font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
            >
              <Navigation className="h-4 w-4" />
              <span>{busy ? 'Finding…' : 'Directions'}</span>
            </button>
          </div>
        </div>

        {activeRoute && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#2E3135]">
            <div className="text-[#F4F4F0]">
              <strong>{activeRoute.name}</strong> to {activeRoute.destinationLabel} ·{' '}
              <span className="text-[#F5D500] font-medium">{summaryCaption}</span>
            </div>
            <button
              type="button"
              onClick={() => {
                onSetActiveRoute(null);
                setAlternatives([]);
              }}
              className="text-[#969B9A] hover:text-[#F4F4F0]"
            >
              Clear route
            </button>
          </div>
        )}

        {errorMsg && (
          <div className="text-[#E6A23C] bg-[#E6A23C]/10 border border-[#E6A23C]/35 rounded-md px-3 py-2">
            {errorMsg}
          </div>
        )}
      </section>

      {/* Active Conflict Alert */}
      {activeConflictCount > 0 && (
        <button
          type="button"
          onClick={() => onNavigate('guardian')}
          className="w-full text-left bg-[#E05252]/14 border border-[#E05252]/55 rounded-lg p-3.5 text-xs flex items-center justify-between gap-3"
        >
          <span className="inline-flex items-center gap-2 text-[#F4F4F0] font-semibold">
            <AlertTriangle className="h-4 w-4 text-[#E05252]" />
            {activeConflictCount} nearby vehicle conflict warning{activeConflictCount === 1 ? '' : 's'} — tap to view
          </span>
        </button>
      )}

      {/* Map + Road-Ahead Sidebar */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className="xl:col-span-8 bg-[#222426] border border-[#313438] rounded-lg overflow-hidden flex flex-col">
          <div className="px-4 py-2.5 bg-[#1B1D1F] border-b border-[#2E3135] text-xs text-[#969B9A] flex flex-wrap items-center justify-between gap-2">
            <span>{summaryCaption}</span>
            {liveLocationLabel && <span className="text-[#F4F4F0]">{liveLocationLabel}</span>}
          </div>
          <div ref={mapElRef} className="h-[460px] w-full" aria-label="Navigation map" />
        </div>

        <aside className="xl:col-span-4 space-y-4 text-xs">
          {/* Route Alternatives */}
          {alternatives.length > 1 && (
            <section className="bg-[#222426] border border-[#313438] rounded-lg p-4 space-y-2.5">
              <h3 className="font-display text-sm font-semibold text-[#F4F4F0]">Route Options</h3>
              <div className="space-y-2">
                {alternatives.map((rt) => {
                  const selected = activeRoute?.id === rt.id;
                  return (
                    <button
                      key={rt.id}
                      type="button"
                      onClick={() => onSetActiveRoute(rt)}
                      className={`w-full text-left p-3 rounded-md border transition-colors ${
                        selected
                          ? 'bg-[#F5D500]/12 border-[#F5D500]/50 text-[#F4F4F0]'
                          : 'bg-[#1B1D1F] border-[#313438] text-[#D4D6D4] hover:border-[#F5D500]/30'
                      }`}
                    >
                      <div className="font-semibold">{rt.name}</div>
                      <div className="text-[#969B9A] mt-0.5">
                        {formatDist(rt.distanceKm, units)}
                        {rt.durationMin ? ` · approx. ${rt.durationMin} min` : ''}
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* Hazard Status */}
          <section className="bg-[#222426] border border-[#313438] rounded-lg p-4 space-y-2">
            <div className="flex items-center gap-2 font-display text-sm font-semibold text-[#F4F4F0]">
              <ShieldAlert className="h-4 w-4 text-[#A799C4]" />
              <span>Road Hazards Ahead</span>
            </div>
            <div className="font-medium text-[#F4F4F0]">
              {riskAvailable ? riskLabel : 'Unassessed — data unavailable'}
            </div>
            <p className="text-[#969B9A] leading-relaxed">{riskMessage}</p>
            <button
              type="button"
              onClick={() => onNavigate('safety')}
              className="text-[#F5D500] hover:underline font-medium"
            >
              Open Safety Protocol →
            </button>
          </section>

          {/* Upcoming Junctions */}
          <section className="bg-[#222426] border border-[#313438] rounded-lg p-4 space-y-2.5">
            <div className="flex items-center gap-2 font-display text-sm font-semibold text-[#F4F4F0]">
              <Compass className="h-4 w-4 text-[#F5D500]" />
              <span>Upcoming Junctions</span>
            </div>
            {upcomingJunctions.length > 0 ? (
              <div className="divide-y divide-[#2E3135]">
                {upcomingJunctions.slice(0, 5).map((j) => (
                  <div key={j.id} className="py-2 flex items-start justify-between gap-2">
                    <div>
                      <div className="text-[#F4F4F0] font-medium">{j.roads.join(' × ')}</div>
                      <div className="text-[11px] text-[#969B9A]">
                        {j.alignmentStatus === 'ahead' ? 'Ahead along your road' : 'Nearby junction'}
                      </div>
                    </div>
                    <span className="text-[#F5D500] font-medium shrink-0">
                      {formatShortDist(j.distanceM, units)}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-[#969B9A] leading-relaxed">
                {liveFix
                  ? 'No major mapped junctions detected immediately ahead right now.'
                  : 'Enable location to detect upcoming junctions while driving.'}
              </p>
            )}
          </section>

          <button
            type="button"
            onClick={() =>
              onAskAssistant(
                activeRoute
                  ? `Give me brief driving safety reminders for my route to ${activeRoute.destinationLabel}.`
                  : 'What should I watch out for while driving without a set destination?',
                {
                  activeRoute: activeRoute
                    ? {
                        destination: activeRoute.destinationLabel,
                        distance: formatDist(activeRoute.distanceKm, units),
                        estimatedMinutes: activeRoute.durationMin,
                      }
                    : null,
                  currentRoad: liveLocationLabel,
                  upcomingJunctionCount: upcomingJunctions.length,
                  roadHazardStatus: riskAvailable ? riskLabel : 'Unassessed — data unavailable',
                },
              )
            }
            className="w-full h-10 rounded-md bg-[#1B1D1F] border border-[#F5D500]/45 text-[#F5D500] hover:bg-[#F5D500]/10 font-semibold inline-flex items-center justify-center gap-2"
          >
            <Sparkles className="h-4 w-4" />
            <span>Ask Assistant About This Drive</span>
          </button>
        </aside>
      </div>
    </div>
  );
};

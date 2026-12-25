import React, { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import {
  ArrowRight,
  Layers,
  LocateFixed,
  Maximize2,
  Minimize2,
  Search,
  Box,
  Compass,
  Navigation,
} from 'lucide-react';
import { LiveGpsFix } from '../hooks/useLiveLocation';
import { CorridorMap3D, MapLayerVisibility, RISK_COLORS } from './CorridorMap3D';
import {
  ConfidenceResult,
  InspectionRecord,
  MapBasemap,
  MapMode,
  MapPreferences,
  ModuleId,
  RoadSegment,
  ScreeningResult,
  SegmentRecommendation,
} from '../types/roadshield';

interface CorridorMapViewProps {
  appMode: 'live' | 'demo';
  onChangeAppMode: (mode: 'live' | 'demo') => void;
  liveFix?: LiveGpsFix | null;
  liveLocationLabel?: string | null;
  segments: RoadSegment[];
  screenings: Record<string, ScreeningResult>;
  confidences: Record<string, ConfidenceResult>;
  inspections: InspectionRecord[];
  recommendations: SegmentRecommendation[];
  selectedSegmentId: string;
  mapPreferences: MapPreferences;
  onUpdateMapPreferences: (patch: Partial<MapPreferences>) => void;
  onSelectSegment: (id: string) => void;
  onNavigate: (module: ModuleId, segmentId?: string) => void;
}

type MapFilter = 'all' | 'High' | 'Medium' | 'Low' | 'verify';

export const CorridorMapView: React.FC<CorridorMapViewProps> = ({
  appMode,
  onChangeAppMode,
  liveFix = null,
  liveLocationLabel = null,
  segments,
  screenings,
  confidences,
  inspections,
  recommendations,
  selectedSegmentId,
  mapPreferences,
  onUpdateMapPreferences,
  onSelectSegment,
  onNavigate,
}) => {
  const [mode, setMode] = useState<MapMode>(mapPreferences.defaultMode);
  const [basemap, setBasemap] = useState<MapBasemap>(mapPreferences.defaultBasemap);
  const [filter, setFilter] = useState<MapFilter>('all');
  const [searchText, setSearchText] = useState('');
  const [showLayersPanel, setShowLayersPanel] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [cameraTrigger, setCameraTrigger] = useState<{
    type: 'fit' | 'focus' | 'tilt3d' | 'top2d';
    nonce: number;
  }>({ type: 'fit', nonce: 0 });

  const [layers, setLayers] = useState<MapLayerVisibility>({
    corridor: true,
    extrusions: mapPreferences.showExtrusions,
    terrain: mapPreferences.enableTerrain,
    activityProxies: mapPreferences.showActivityProxies,
    inspections: true,
    interventions: true,
    verificationFlags: true,
  });

  const activeSegment = useMemo(
    () => segments.find((s) => s.id === selectedSegmentId) ?? segments[0],
    [segments, selectedSegmentId],
  );
  const activeScreen = screenings[activeSegment.id];
  const activeConf = confidences[activeSegment.id];
  const activeInspections = inspections.filter((i) => i.segmentId === activeSegment.id);
  const activeApproved = recommendations.filter(
    (r) => r.segmentId === activeSegment.id && r.approvalStatus === 'Approved for Study',
  );

  const searchMatches = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    if (!q) return [];
    return segments
      .filter(
        (s) =>
          s.id.toLowerCase().includes(q) ||
          s.chainage.toLowerCase().includes(q) ||
          s.label.toLowerCase().includes(q),
      )
      .slice(0, 6);
  }, [searchText, segments]);

  const fireCamera = (type: 'fit' | 'focus' | 'tilt3d' | 'top2d') => {
    setCameraTrigger({ type, nonce: Date.now() });
  };

  const handleModeChange = (next: MapMode) => {
    setMode(next);
    onUpdateMapPreferences({ defaultMode: next });
  };

  const handleBasemapChange = (next: MapBasemap) => {
    setBasemap(next);
    onUpdateMapPreferences({ defaultBasemap: next });
  };

  const toggleLayer = (key: keyof MapLayerVisibility) => {
    setLayers((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      if (key === 'terrain') onUpdateMapPreferences({ enableTerrain: next.terrain });
      if (key === 'extrusions') onUpdateMapPreferences({ showExtrusions: next.extrusions });
      if (key === 'activityProxies') onUpdateMapPreferences({ showActivityProxies: next.activityProxies });
      return next;
    });
  };

  const jumpToSegment = (id: string) => {
    onSelectSegment(id);
    setSearchText('');
    setCameraTrigger({ type: 'focus', nonce: Date.now() });
  };

  const liveMapElRef = useRef<HTMLDivElement | null>(null);
  const liveMapRef = useRef<L.Map | null>(null);
  const liveMarkerGroupRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (appMode !== 'live' || !liveMapElRef.current || liveMapRef.current) return;
    const initCenter: [number, number] = liveFix ? [liveFix.lat, liveFix.lng] : [20, 0];
    const initZoom = liveFix ? 14 : 2;
    const map = L.map(liveMapElRef.current, { center: initCenter, zoom: initZoom });
    L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
      attribution: '&copy; OpenStreetMap &copy; CARTO',
      maxZoom: 19,
    }).addTo(map);
    liveMarkerGroupRef.current = L.layerGroup().addTo(map);
    liveMapRef.current = map;
    const ro = new ResizeObserver(() => map.invalidateSize());
    ro.observe(liveMapElRef.current);
    return () => {
      ro.disconnect();
      map.remove();
      liveMapRef.current = null;
      liveMarkerGroupRef.current = null;
    };
  }, [appMode]);

  useEffect(() => {
    if (appMode !== 'live') return;
    const map = liveMapRef.current;
    const group = liveMarkerGroupRef.current;
    if (!map || !group) return;
    group.clearLayers();
    if (!liveFix) return;
    L.circle([liveFix.lat, liveFix.lng], {
      radius: Math.max(10, liveFix.accuracyM),
      color: '#F5D500',
      weight: 1,
      fillColor: '#F5D500',
      fillOpacity: 0.12,
    }).addTo(group);
    L.circleMarker([liveFix.lat, liveFix.lng], {
      radius: 7,
      color: '#101112',
      weight: 2,
      fillColor: '#F5D500',
      fillOpacity: 1,
    })
      .bindTooltip(liveLocationLabel || 'Your Live GPS Fix', { className: 'roadshield-tooltip' })
      .addTo(group);
    map.setView([liveFix.lat, liveFix.lng], Math.max(map.getZoom(), 14));
  }, [appMode, liveFix, liveLocationLabel]);

  if (appMode === 'live') {
    return (
      <div className="space-y-4">
        <div className="bg-[#1B1D1F] border border-[#2E3135] rounded-lg px-5 py-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="font-mono text-[10.5px] font-semibold text-[#F5D500]">
              LIVE GLOBAL MAP · NO SIMULATED SEGMENTS LOADED
            </div>
            <h2 className="font-display text-base font-semibold text-[#F4F4F0] mt-0.5">
              {liveFix
                ? liveLocationLabel || `${liveFix.lat.toFixed(4)}°, ${liveFix.lng.toFixed(4)}°`
                : 'Neutral World View — Awaiting Live GPS'}
            </h2>
            <p className="text-xs text-[#969B9A] mt-0.5">
              Road risk data unavailable / Not assessed here unless a separate Road Risk Evaluation API is configured.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigate('route')}
              className="h-8.5 px-3.5 text-xs font-semibold text-[#101112] bg-[#F5D500] hover:bg-[#D9B900] rounded-md inline-flex items-center gap-1.5"
            >
              <Navigation className="h-3.5 w-3.5" />
              <span>Route Navigator</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeAppMode('demo')}
              className="h-8.5 px-3 text-xs font-medium text-[#F4F4F0] bg-[#222426] border border-[#383C40] hover:border-[#F5D500]/50 rounded-md"
            >
              View Demo 3D Corridor (TN Pilot)
            </button>
          </div>
        </div>
        <div className="bg-[#222426] border border-[#313438] rounded-lg overflow-hidden">
          <div ref={liveMapElRef} className="h-[520px] w-full" aria-label="Global live map" />
        </div>
      </div>
    );
  }

  return (
    <div className={isFullscreen ? 'fixed inset-0 z-50 bg-[#101112] p-4 flex flex-col gap-3' : 'space-y-4'}>
      {/* Map Command Bar */}
      <div className="bg-[#1B1D1F] border border-[#2E3135] rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        {/* Search Segment ID */}
        <div className="relative min-w-[210px] flex-1 max-w-xs">
          <Search className="h-3.5 w-3.5 text-[#969B9A] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="Search segment ID (e.g. RS-04)..."
            className="w-full h-8.5 pl-8 pr-3 text-xs bg-[#101112] border border-[#34383C] rounded-md text-[#F4F4F0] placeholder:text-[#6E7375]"
            aria-label="Search road segment by ID"
          />
          {searchMatches.length > 0 && (
            <div className="absolute left-0 right-0 top-10 z-50 bg-[#1B1D1F] border border-[#383C40] rounded-md shadow-2xl overflow-hidden">
              {searchMatches.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => jumpToSegment(m.id)}
                  className="w-full px-3 py-2 text-left text-xs hover:bg-[#2A2D31] flex items-center justify-between gap-2 border-b border-[#2A2D31] last:border-b-0"
                >
                  <span className="truncate">
                    <strong className="font-mono text-[#F5D500]">{m.id}</strong>{' '}
                    <span className="text-[#F4F4F0]">{m.label}</span>
                  </span>
                  <span className="font-mono text-[10px] text-[#969B9A] shrink-0">
                    {screenings[m.id].screeningIndex.toFixed(0)}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Controls */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Tier Filter */}
          <div className="flex items-center gap-0.5 p-0.5 bg-[#101112] border border-[#313438] rounded-md">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'High', label: 'High' },
                { id: 'Medium', label: 'Med' },
                { id: 'Low', label: 'Low' },
                { id: 'verify', label: 'Verify' },
              ] as { id: MapFilter; label: string }[]
            ).map((btn) => (
              <button
                key={btn.id}
                type="button"
                onClick={() => setFilter(btn.id)}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  filter === btn.id
                    ? 'bg-[#2A2D31] text-[#F5D500]'
                    : 'text-[#969B9A] hover:text-[#F4F4F0]'
                }`}
              >
                {btn.label}
              </button>
            ))}
          </div>

          {/* 2D / 3D Toggle */}
          <div className="flex items-center gap-0.5 p-0.5 bg-[#101112] border border-[#313438] rounded-md">
            <button
              type="button"
              onClick={() => handleModeChange('3d')}
              className={`px-2.5 py-1 text-xs font-semibold rounded transition-colors inline-flex items-center gap-1 ${
                mode === '3d' ? 'bg-[#F5D500] text-[#101112]' : 'text-[#969B9A] hover:text-[#F4F4F0]'
              }`}
            >
              <Box className="h-3 w-3" />
              <span>3D</span>
            </button>
            <button
              type="button"
              onClick={() => handleModeChange('2d')}
              className={`px-2.5 py-1 text-xs font-semibold rounded transition-colors ${
                mode === '2d' ? 'bg-[#F5D500] text-[#101112]' : 'text-[#969B9A] hover:text-[#F4F4F0]'
              }`}
            >
              2D
            </button>
          </div>

          {/* Basemap Selector */}
          <select
            value={basemap}
            onChange={(e) => handleBasemapChange(e.target.value as MapBasemap)}
            className="h-8 px-2.5 text-xs bg-[#101112] text-[#F4F4F0] border border-[#34383C] rounded-md"
            aria-label="Select basemap style"
          >
            <option value="street">Dark Street</option>
            <option value="satellite">Satellite Context</option>
            <option value="schematic">Schematic Grid</option>
          </select>

          <button
            type="button"
            onClick={() => setShowLayersPanel((v) => !v)}
            className={`inline-flex items-center gap-1.5 h-8 px-2.5 text-xs font-medium rounded-md border ${
              showLayersPanel
                ? 'bg-[#F5D500]/15 border-[#F5D500]/40 text-[#F5D500]'
                : 'bg-[#101112] border-[#34383C] text-[#F4F4F0] hover:border-[#F5D500]/40'
            }`}
          >
            <Layers className="h-3.5 w-3.5" />
            <span>Layers</span>
          </button>

          <button
            type="button"
            onClick={() => fireCamera('fit')}
            className="inline-flex items-center gap-1.5 h-8 px-2.5 text-xs font-medium bg-[#101112] border border-[#34383C] rounded-md text-[#F4F4F0] hover:border-[#F5D500]/40 whitespace-nowrap"
            title="Fit entire 15 km corridor"
          >
            <LocateFixed className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Fit 15 km</span>
          </button>

          <button
            type="button"
            onClick={() => setIsFullscreen((v) => !v)}
            className="inline-flex items-center justify-center h-8 w-8 bg-[#101112] border border-[#34383C] rounded-md text-[#F4F4F0] hover:border-[#F5D500]/40"
            aria-label={isFullscreen ? 'Exit fullscreen map' : 'Open fullscreen map'}
            title={isFullscreen ? 'Exit fullscreen' : 'Fullscreen map'}
          >
            {isFullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>

      {/* Layer Controls Drawer (Collapsible) */}
      {showLayersPanel && (
        <div className="bg-[#222426] border border-[#313438] rounded-lg px-4 py-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-[#F4F4F0]">
          <span className="text-[#969B9A] font-medium">Map Layers:</span>
          {(
            [
              { key: 'corridor', label: 'Corridor Segments' },
              { key: 'extrusions', label: '3D Risk Extrusions' },
              { key: 'terrain', label: '3D Terrain DEM (Open AWS)' },
              { key: 'activityProxies', label: '3D Activity Proxy Blocks' },
              { key: 'verificationFlags', label: 'Pending Verify Markers' },
              { key: 'interventions', label: 'Approved Intervention Markers' },
              { key: 'inspections', label: 'Field Inspection Pins' },
            ] as { key: keyof MapLayerVisibility; label: string }[]
          ).map((item) => (
            <label key={item.key} className="inline-flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={layers[item.key]}
                onChange={() => toggleLayer(item.key)}
                className="accent-[#F5D500]"
              />
              <span>{item.label}</span>
            </label>
          ))}
        </div>
      )}

      {/* Map Viewport + Docked Segment Inspector */}
      <div className={`grid grid-cols-1 xl:grid-cols-12 gap-5 ${isFullscreen ? 'flex-1 min-h-0' : 'items-stretch'}`}>
        <div className="xl:col-span-8 bg-[#222426] border border-[#313438] rounded-lg overflow-hidden flex flex-col">
          <div className="relative flex-1 min-h-[460px]">
            <CorridorMap3D
              segments={segments}
              screenings={screenings}
              confidences={confidences}
              inspections={inspections}
              recommendations={recommendations}
              selectedSegmentId={selectedSegmentId}
              onSelectSegment={onSelectSegment}
              mode={mode}
              basemap={basemap}
              layers={layers}
              filter={filter}
              cameraTrigger={cameraTrigger}
              heightClass={isFullscreen ? 'h-full min-h-[440px]' : 'h-[540px]'}
            />

            {/* Camera preset overlay */}
            {mode === '3d' && (
              <div className="absolute bottom-4 right-3 z-[400] flex items-center gap-1 bg-[#1B1D1F]/92 backdrop-blur-sm border border-[#383C40] rounded-md p-1 text-[11px]">
                <button
                  type="button"
                  onClick={() => fireCamera('focus')}
                  className="px-2 py-1 rounded text-[#F4F4F0] hover:bg-[#2E3135] inline-flex items-center gap-1"
                >
                  <Compass className="h-3 w-3 text-[#F5D500]" />
                  <span>Focus {selectedSegmentId}</span>
                </button>
                <button
                  type="button"
                  onClick={() => fireCamera('tilt3d')}
                  className="px-2 py-1 rounded text-[#969B9A] hover:text-[#F4F4F0] hover:bg-[#2E3135]"
                >
                  Tilt 3D
                </button>
                <button
                  type="button"
                  onClick={() => fireCamera('top2d')}
                  className="px-2 py-1 rounded text-[#969B9A] hover:text-[#F4F4F0] hover:bg-[#2E3135]"
                >
                  Top View
                </button>
              </div>
            )}
          </div>

          {/* Transparent Data Legend */}
          <div className="border-t border-[#313438] bg-[#1B1D1F] px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-[11px] text-[#969B9A]">
            <div className="flex flex-wrap items-center gap-3.5">
              <span className="inline-flex items-center gap-1.5 text-[#F4F4F0]">
                <span className="h-2.5 w-3.5 rounded-sm bg-[#E05252]" /> High
              </span>
              <span className="inline-flex items-center gap-1.5 text-[#F4F4F0]">
                <span className="h-2.5 w-3.5 rounded-sm bg-[#E6A23C]" /> Medium
              </span>
              <span className="inline-flex items-center gap-1.5 text-[#F4F4F0]">
                <span className="h-2.5 w-3.5 rounded-sm bg-[#40B37E]" /> Low
              </span>
              <span className="inline-flex items-center gap-1.5 text-[#F5D500]">
                <span className="h-2.5 w-3.5 rounded-sm bg-[#F5D500]" /> Selected
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-3.5">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rotate-45 bg-[#EB8242] inline-block" /> Pending Verify
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 bg-[#F5D500] inline-block" /> Approved Study
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-[#F4F4F0] inline-block" /> Inspected
              </span>
            </div>
          </div>
          <div className="bg-[#16181A] border-t border-[#2A2D31] px-4 py-1.5 text-[10.5px] text-[#969B9A]">
            Synthetic demonstration alignment (NOT surveyed geometry). Context basemaps and 3D activity proxy prisms are illustrative only — no real-time traffic or live road imagery is connected.
          </div>
        </div>

        {/* Docked Segment Inspector */}
        <aside className="xl:col-span-4 bg-[#222426] border border-[#313438] rounded-lg p-5 flex flex-col justify-between gap-4 overflow-y-auto">
          <div className="space-y-4">
            <div className="border-b border-[#313438] pb-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-mono font-bold text-[#F5D500]">{activeSegment.id}</span>
                <span className="text-[#969B9A] font-mono">{activeSegment.chainage}</span>
              </div>
              <h2 className="font-display text-lg font-semibold text-[#F4F4F0] mt-1">
                {activeSegment.label}
              </h2>
              <div className="text-xs text-[#969B9A] mt-0.5">{activeSegment.contextType}</div>
            </div>

            {/* Separated Scores */}
            <div className="grid grid-cols-2 gap-3">
              <div className="bg-[#1B1D1F] border border-[#313438] rounded-md p-3">
                <div className="text-[11px] text-[#969B9A]">Screening Index</div>
                <div className="mt-1 flex items-baseline gap-1.5">
                  <span
                    className="font-display text-2xl font-bold tabular"
                    style={{ color: RISK_COLORS[activeScreen.category] }}
                  >
                    {activeScreen.screeningIndex.toFixed(1)}
                  </span>
                  <span className="text-[11px] text-[#969B9A]">/ 100</span>
                </div>
                <div className="text-[11px] text-[#F4F4F0] mt-0.5">
                  {activeScreen.category} screening tier
                </div>
              </div>

              <div className="bg-[#1B1D1F] border border-[#313438] rounded-md p-3">
                <div className="text-[11px] text-[#969B9A]">Evidence Confidence</div>
                <div className="mt-1 flex items-baseline gap-1.5">
                  <span
                    className={`font-display text-2xl font-bold tabular ${
                      activeConf.requiresVerification ? 'text-[#EB8242]' : 'text-[#40B37E]'
                    }`}
                  >
                    {activeConf.confidenceScore.toFixed(1)}
                  </span>
                  <span className="text-[11px] text-[#969B9A]">/ 100</span>
                </div>
                <div className="text-[11px] text-[#F4F4F0] mt-0.5">
                  {activeConf.verifiedCount}/8 verified · {activeConf.band}
                </div>
              </div>
            </div>

            {/* Indicators */}
            <div>
              <h3 className="text-xs font-semibold text-[#F4F4F0] mb-2">
                Geometry Indicators &amp; Source
              </h3>
              <div className="divide-y divide-[#2E3135] text-xs">
                {activeScreen.breakdown.map((b) => (
                  <div key={b.key} className="py-2 flex items-start justify-between gap-2">
                    <div>
                      <div className="text-[#F4F4F0] font-medium">{b.label}</div>
                      <div className="text-[#969B9A] text-[11px]">{b.observedText}</div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-mono font-semibold text-[#F4F4F0] tabular">
                        {b.isMissing ? '—' : b.normalizedValue?.toFixed(0)}
                      </div>
                      <div
                        className={`text-[10px] ${
                          b.origin === 'field_verified'
                            ? 'text-[#40B37E]'
                            : b.origin === 'unknown'
                            ? 'text-[#E05252]'
                            : 'text-[#969B9A]'
                        }`}
                      >
                        {b.origin === 'field_verified'
                          ? 'Verified'
                          : b.origin === 'unknown'
                          ? 'Unknown'
                          : 'Simulated'}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Quick Status Summary */}
            <div className="bg-[#1B1D1F] border border-[#313438] rounded-md p-3 text-xs space-y-1.5">
              <div className="flex justify-between text-[#969B9A]">
                <span>Inspection records</span>
                <span className="font-mono text-[#F4F4F0]">{activeInspections.length}</span>
              </div>
              <div className="flex justify-between text-[#969B9A]">
                <span>Approved for study</span>
                <span className="font-mono text-[#F5D500]">{activeApproved.length}</span>
              </div>
              <div className="pt-1.5 border-t border-[#2E3135] text-[#969B9A] leading-relaxed">
                {activeSegment.notes}
              </div>
            </div>
          </div>

          <div className="space-y-2 pt-2 border-t border-[#313438]">
            <button
              type="button"
              onClick={() => onNavigate('spatial', activeSegment.id)}
              className="w-full h-9 px-3 text-xs font-semibold text-[#101112] bg-[#F5D500] hover:bg-[#D9B900] rounded-md inline-flex items-center justify-center gap-1.5 transition-colors"
            >
              <span>Open Spatial Intelligence</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onNavigate('verification', activeSegment.id)}
                className="h-8 px-2 text-xs font-medium text-[#F4F4F0] bg-[#1B1D1F] border border-[#383C40] hover:border-[#F5D500]/50 rounded-md"
              >
                Field Verify
              </button>
              <button
                type="button"
                onClick={() => onNavigate('recommendations', activeSegment.id)}
                className="h-8 px-2 text-xs font-medium text-[#F4F4F0] bg-[#1B1D1F] border border-[#383C40] hover:border-[#F5D500]/50 rounded-md"
              >
                Interventions
              </button>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
};

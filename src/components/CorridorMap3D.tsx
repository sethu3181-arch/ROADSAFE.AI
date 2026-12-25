import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import L from 'leaflet';
import type { FeatureCollection, Polygon, LineString, Point } from 'geojson';
import {
  ConfidenceResult,
  InspectionRecord,
  MapBasemap,
  MapMode,
  RoadSegment,
  ScreeningResult,
  SegmentRecommendation,
} from '../types/roadshield';

export interface MapLayerVisibility {
  corridor: boolean;
  extrusions: boolean;
  terrain: boolean;
  activityProxies: boolean;
  inspections: boolean;
  interventions: boolean;
  verificationFlags: boolean;
}

interface CorridorMap3DProps {
  segments: RoadSegment[];
  screenings: Record<string, ScreeningResult>;
  confidences: Record<string, ConfidenceResult>;
  inspections: InspectionRecord[];
  recommendations: SegmentRecommendation[];
  selectedSegmentId: string;
  onSelectSegment: (id: string) => void;
  mode: MapMode;
  basemap: MapBasemap;
  layers: MapLayerVisibility;
  filter: 'all' | 'High' | 'Medium' | 'Low' | 'verify';
  cameraTrigger?: { type: 'fit' | 'focus' | 'tilt3d' | 'top2d'; nonce: number };
  heightClass?: string;
}

export const RISK_COLORS: Record<string, string> = {
  High: '#E05252',
  Medium: '#E6A23C',
  Low: '#40B37E',
};
export const SELECTED_COLOR = '#F5D500';
export const VERIFY_COLOR = '#EB8242';

function hasWebGLSupport(): boolean {
  try {
    const canvas = document.createElement('canvas');
    return Boolean(
      window.WebGLRenderingContext &&
        (canvas.getContext('webgl2') || canvas.getContext('webgl')),
    );
  } catch {
    return false;
  }
}

/**
 * Generates a subtle ribbon polygon [lng, lat] around a polyline for crisp 3D extrusion.
 */
function buildCorridorRibbon(coords: [number, number][], halfWidthDeg = 0.00055): [number, number][] {
  if (coords.length < 2) return [];
  const left: [number, number][] = [];
  const right: [number, number][] = [];

  for (let i = 0; i < coords.length; i++) {
    const curr = coords[i];
    const prev = coords[Math.max(0, i - 1)];
    const next = coords[Math.min(coords.length - 1, i + 1)];
    const dLat = next[0] - prev[0];
    const dLng = next[1] - prev[1];
    const len = Math.hypot(dLat, dLng) || 1;
    // Perpendicular normal in [lat, lng] space
    const nLat = -dLng / len;
    const nLng = dLat / len;
    left.push([curr[1] + nLng * halfWidthDeg, curr[0] + nLat * halfWidthDeg]);
    right.push([curr[1] - nLng * halfWidthDeg, curr[0] - nLat * halfWidthDeg]);
  }
  return [...left, ...right.reverse(), left[0]];
}

/**
 * Builds deterministic schematic rectangular context blocks around segments
 * whose mapped activity proximity is elevated (>=55). Clearly labelled as
 * illustrative proxy volumes — NOT surveyed real-world buildings.
 */
function buildActivityProxyFootprints(segments: RoadSegment[]): FeatureCollection<Polygon> {
  const features: FeatureCollection<Polygon>['features'] = [];
  segments.forEach((seg, sIdx) => {
    const act = seg.indicators.activityProximity.value ?? 0;
    if (act < 55) return;
    const [lat, lng] = seg.midpoint;
    const offsets = [
      { dLat: 0.0014, dLng: -0.0016, w: 0.0008, h: 0.0006, ht: 18 + (act % 16) },
      { dLat: -0.0013, dLng: 0.0015, w: 0.0009, h: 0.0007, ht: 14 + ((sIdx * 7) % 18) },
      { dLat: 0.0018, dLng: 0.0008, w: 0.0006, h: 0.0005, ht: 12 + (act % 12) },
    ];
    offsets.forEach((o, i) => {
      const cLng = lng + o.dLng;
      const cLat = lat + o.dLat;
      features.push({
        type: 'Feature',
        properties: {
          id: `${seg.id}-proxy-${i}`,
          height: o.ht,
          segmentId: seg.id,
        },
        geometry: {
          type: 'Polygon',
          coordinates: [
            [
              [cLng - o.w, cLat - o.h],
              [cLng + o.w, cLat - o.h],
              [cLng + o.w, cLat + o.h],
              [cLng - o.w, cLat + o.h],
              [cLng - o.w, cLat - o.h],
            ],
          ],
        },
      });
    });
  });
  return { type: 'FeatureCollection', features };
}

function buildSchematicGrid(): FeatureCollection<LineString> {
  const features: FeatureCollection<LineString>['features'] = [];
  for (let lat = 10.02; lat <= 10.16; lat += 0.015) {
    features.push({
      type: 'Feature',
      properties: {},
      geometry: {
        type: 'LineString',
        coordinates: [
          [77.99, Number(lat.toFixed(4))],
          [78.17, Number(lat.toFixed(4))],
        ],
      },
    });
  }
  for (let lng = 77.99; lng <= 78.17; lng += 0.015) {
    features.push({
      type: 'Feature',
      properties: {},
      geometry: {
        type: 'LineString',
        coordinates: [
          [Number(lng.toFixed(4)), 10.02],
          [Number(lng.toFixed(4)), 10.16],
        ],
      },
    });
  }
  return { type: 'FeatureCollection', features };
}

function buildMapLibreStyle(basemap: MapBasemap, enableTerrain: boolean): maplibregl.StyleSpecification {
  const sources: maplibregl.StyleSpecification['sources'] = {
    grid: {
      type: 'geojson',
      data: buildSchematicGrid(),
    },
  };

  const layers: maplibregl.StyleSpecification['layers'] = [
    {
      id: 'bg',
      type: 'background',
      paint: { 'background-color': '#121416' },
    },
  ];

  if (basemap === 'street') {
    sources['carto-dark'] = {
      type: 'raster',
      tiles: [
        'https://a.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}@2x.png',
        'https://b.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}@2x.png',
      ],
      tileSize: 256,
      attribution: '&copy; OpenStreetMap &copy; CARTO · Basemap context only',
    };
    layers.push({
      id: 'carto-dark-layer',
      type: 'raster',
      source: 'carto-dark',
      paint: { 'raster-opacity': 0.92 },
    });
  } else if (basemap === 'satellite') {
    sources['esri-sat'] = {
      type: 'raster',
      tiles: [
        'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      ],
      tileSize: 256,
      attribution: 'Imagery &copy; Esri · Context only (not live/real-time)',
    };
    layers.push({
      id: 'esri-sat-layer',
      type: 'raster',
      source: 'esri-sat',
      paint: { 'raster-opacity': 0.85, 'raster-brightness-max': 0.88 },
    });
  } else {
    layers.push({
      id: 'schematic-grid-layer',
      type: 'line',
      source: 'grid',
      paint: {
        'line-color': '#262A2E',
        'line-width': 1,
        'line-dasharray': [2, 2],
      },
    });
  }

  if (enableTerrain) {
    sources['terrain-dem'] = {
      type: 'raster-dem',
      tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
      tileSize: 256,
      encoding: 'terrarium',
      maxzoom: 14,
    };
  }

  return {
    version: 8,
    sources,
    layers,
    ...(enableTerrain
      ? { terrain: { source: 'terrain-dem', exaggeration: 1.5 } }
      : {}),
  };
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export const CorridorMap3D: React.FC<CorridorMap3DProps> = ({
  segments,
  screenings,
  confidences,
  inspections,
  recommendations,
  selectedSegmentId,
  onSelectSegment,
  mode,
  basemap,
  layers,
  filter,
  cameraTrigger,
  heightClass = 'h-[500px]',
}) => {
  const [webglAvailable] = useState<boolean>(() => hasWebGLSupport());
  const use3D = mode === '3d' && webglAvailable;
  const [basemapWarning, setBasemapWarning] = useState<string | null>(null);

  const visibleIds = useMemo(() => {
    const set = new Set<string>();
    segments.forEach((s) => {
      if (filter === 'all') set.add(s.id);
      else if (filter === 'verify' && confidences[s.id].requiresVerification) set.add(s.id);
      else if (screenings[s.id].category === filter) set.add(s.id);
    });
    return set;
  }, [segments, screenings, confidences, filter]);

  const inspectionCounts = useMemo(() => {
    const map: Record<string, number> = {};
    inspections.forEach((i) => {
      map[i.segmentId] = (map[i.segmentId] || 0) + 1;
    });
    return map;
  }, [inspections]);

  const approvedCounts = useMemo(() => {
    const map: Record<string, number> = {};
    recommendations.forEach((r) => {
      if (r.approvalStatus === 'Approved for Study') {
        map[r.segmentId] = (map[r.segmentId] || 0) + 1;
      }
    });
    return map;
  }, [recommendations]);

  const geoData = useMemo(() => {
    const lineFeatures: FeatureCollection<LineString>['features'] = [];
    const ribbonFeatures: FeatureCollection<Polygon>['features'] = [];
    const markerFeatures: FeatureCollection<Point>['features'] = [];

    segments.forEach((seg) => {
      const sc = screenings[seg.id];
      const cf = confidences[seg.id];
      const isSelected = seg.id === selectedSegmentId;
      const isVisible = visibleIds.has(seg.id);
      const color = isSelected ? SELECTED_COLOR : RISK_COLORS[sc.category] ?? '#40B37E';
      const heightM = Math.max(16, Math.round(sc.screeningIndex * 1.45));

      lineFeatures.push({
        type: 'Feature',
        properties: {
          segmentId: seg.id,
          color: isVisible ? color : '#3B3F44',
          width: isSelected ? 6 : isVisible ? 4 : 2.5,
          opacity: isVisible ? 1 : 0.35,
          requiresVerification: cf.requiresVerification,
        },
        geometry: {
          type: 'LineString',
          coordinates: seg.coords.map(([lat, lng]) => [lng, lat]),
        },
      });

      const ring = buildCorridorRibbon(seg.coords, isSelected ? 0.0008 : 0.00055);
      if (ring.length >= 4 && isVisible) {
        ribbonFeatures.push({
          type: 'Feature',
          properties: {
            segmentId: seg.id,
            color,
            height: isSelected ? heightM + 25 : heightM,
            opacity: isSelected ? 0.92 : 0.78,
          },
          geometry: { type: 'Polygon', coordinates: [ring] },
        });
      }

      markerFeatures.push({
        type: 'Feature',
        properties: {
          segmentId: seg.id,
          num: seg.id.replace('RS-', ''),
          color,
          isSelected,
          isVisible,
          requiresVerification: cf.requiresVerification,
          hasInspection: (inspectionCounts[seg.id] || 0) > 0,
          hasApproved: (approvedCounts[seg.id] || 0) > 0,
        },
        geometry: {
          type: 'Point',
          coordinates: [seg.midpoint[1], seg.midpoint[0]],
        },
      });
    });

    return {
      lines: { type: 'FeatureCollection', features: lineFeatures } as FeatureCollection<LineString>,
      ribbons: { type: 'FeatureCollection', features: ribbonFeatures } as FeatureCollection<Polygon>,
      markers: { type: 'FeatureCollection', features: markerFeatures } as FeatureCollection<Point>,
      proxies: buildActivityProxyFootprints(segments),
    };
  }, [segments, screenings, confidences, selectedSegmentId, visibleIds, inspectionCounts, approvedCounts]);

  // --- MAPLIBRE 3D ENGINE ---
  const mlContainerRef = useRef<HTMLDivElement | null>(null);
  const mlMapRef = useRef<maplibregl.Map | null>(null);
  const mlMarkersRef = useRef<maplibregl.Marker[]>([]);
  const mlPopupRef = useRef<maplibregl.Popup | null>(null);
  const [mlStyleTick, setMlStyleTick] = useState(0);

  const syncMapLibreOverlays = (map: maplibregl.Map) => {
    // Sources
    if (!map.getSource('rs-ribbons')) {
      map.addSource('rs-ribbons', { type: 'geojson', data: geoData.ribbons });
    } else {
      (map.getSource('rs-ribbons') as maplibregl.GeoJSONSource).setData(geoData.ribbons);
    }
    if (!map.getSource('rs-lines')) {
      map.addSource('rs-lines', { type: 'geojson', data: geoData.lines });
    } else {
      (map.getSource('rs-lines') as maplibregl.GeoJSONSource).setData(geoData.lines);
    }
    if (!map.getSource('rs-proxies')) {
      map.addSource('rs-proxies', { type: 'geojson', data: geoData.proxies });
    } else {
      (map.getSource('rs-proxies') as maplibregl.GeoJSONSource).setData(geoData.proxies);
    }

    // Schematic 3D Activity Proxy Blocks
    if (!map.getLayer('rs-proxies-layer')) {
      map.addLayer({
        id: 'rs-proxies-layer',
        type: 'fill-extrusion',
        source: 'rs-proxies',
        layout: { visibility: layers.activityProxies ? 'visible' : 'none' },
        paint: {
          'fill-extrusion-color': '#35393E',
          'fill-extrusion-height': ['get', 'height'],
          'fill-extrusion-base': 0,
          'fill-extrusion-opacity': 0.55,
        },
      });
    } else {
      map.setLayoutProperty('rs-proxies-layer', 'visibility', layers.activityProxies ? 'visible' : 'none');
    }

    // 3D Extruded Corridor Ribbons (height encodes screening index)
    if (!map.getLayer('rs-ribbons-layer')) {
      map.addLayer({
        id: 'rs-ribbons-layer',
        type: 'fill-extrusion',
        source: 'rs-ribbons',
        layout: { visibility: layers.corridor && layers.extrusions ? 'visible' : 'none' },
        paint: {
          'fill-extrusion-color': ['get', 'color'],
          'fill-extrusion-height': ['get', 'height'],
          'fill-extrusion-base': 0,
          'fill-extrusion-opacity': ['get', 'opacity'],
        },
      });
      map.on('click', 'rs-ribbons-layer', (e: maplibregl.MapLayerMouseEvent) => {
        const segId = e.features?.[0]?.properties?.segmentId;
        if (typeof segId === 'string') onSelectSegment(segId);
      });
      map.on('mouseenter', 'rs-ribbons-layer', () => {
        map.getCanvas().style.cursor = 'pointer';
      });
      map.on('mouseleave', 'rs-ribbons-layer', () => {
        map.getCanvas().style.cursor = '';
      });
    } else {
      map.setLayoutProperty(
        'rs-ribbons-layer',
        'visibility',
        layers.corridor && layers.extrusions ? 'visible' : 'none',
      );
    }

    // Crisp corridor linework
    if (!map.getLayer('rs-lines-solid')) {
      map.addLayer({
        id: 'rs-lines-solid',
        type: 'line',
        source: 'rs-lines',
        filter: ['==', ['get', 'requiresVerification'], false],
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
          visibility: layers.corridor ? 'visible' : 'none',
        },
        paint: {
          'line-color': ['get', 'color'],
          'line-width': ['get', 'width'],
          'line-opacity': ['get', 'opacity'],
        },
      });
      map.on('click', 'rs-lines-solid', (e: maplibregl.MapLayerMouseEvent) => {
        const segId = e.features?.[0]?.properties?.segmentId;
        if (typeof segId === 'string') onSelectSegment(segId);
      });
    } else {
      map.setLayoutProperty('rs-lines-solid', 'visibility', layers.corridor ? 'visible' : 'none');
    }

    if (!map.getLayer('rs-lines-dashed')) {
      map.addLayer({
        id: 'rs-lines-dashed',
        type: 'line',
        source: 'rs-lines',
        filter: ['==', ['get', 'requiresVerification'], true],
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
          visibility: layers.corridor ? 'visible' : 'none',
        },
        paint: {
          'line-color': ['get', 'color'],
          'line-width': ['get', 'width'],
          'line-opacity': ['get', 'opacity'],
          'line-dasharray': [2.2, 1.8],
        },
      });
      map.on('click', 'rs-lines-dashed', (e: maplibregl.MapLayerMouseEvent) => {
        const segId = e.features?.[0]?.properties?.segmentId;
        if (typeof segId === 'string') onSelectSegment(segId);
      });
    } else {
      map.setLayoutProperty('rs-lines-dashed', 'visibility', layers.corridor ? 'visible' : 'none');
    }
  };

  // Init / teardown MapLibre when switching into 3D mode
  useEffect(() => {
    if (!use3D || !mlContainerRef.current) return;

    const map = new maplibregl.Map({
      container: mlContainerRef.current,
      style: buildMapLibreStyle(basemap, layers.terrain),
      center: [0, 20],
      zoom: 2,
      pitch: 52,
      bearing: -24,
      maxPitch: 68,
      attributionControl: { compact: true },
    });

    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');
    map.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-left');

    map.on('style.load', () => {
      syncMapLibreOverlays(map);
      setMlStyleTick((t) => t + 1);
    });

    map.on('error', () => {
      setBasemapWarning('External terrain or basemap tiles unavailable — displaying corridor geometry gracefully.');
    });

    const ro = new ResizeObserver(() => {
      map.resize();
    });
    ro.observe(mlContainerRef.current);

    mlMapRef.current = map;

    return () => {
      ro.disconnect();
      mlMarkersRef.current.forEach((m) => m.remove());
      mlMarkersRef.current = [];
      mlPopupRef.current?.remove();
      mlPopupRef.current = null;
      map.remove();
      mlMapRef.current = null;
    };
  }, [use3D]);

  // React to basemap or terrain changes cleanly
  useEffect(() => {
    const map = mlMapRef.current;
    if (!use3D || !map) return;
    setBasemapWarning(null);
    map.setStyle(buildMapLibreStyle(basemap, layers.terrain));
  }, [basemap, layers.terrain, use3D]);

  // Sync GeoJSON & visibility on data/filter/selection/layer updates
  useEffect(() => {
    const map = mlMapRef.current;
    if (!use3D || !map || !map.isStyleLoaded()) return;
    syncMapLibreOverlays(map);
  }, [geoData, layers, use3D, mlStyleTick]);

  // Sync HTML markers (segment IDs + pending verify + inspection + approved intervention)
  useEffect(() => {
    const map = mlMapRef.current;
    if (!use3D || !map) return;

    mlMarkersRef.current.forEach((m) => m.remove());
    mlMarkersRef.current = [];

    segments.forEach((seg) => {
      if (!visibleIds.has(seg.id)) return;
      const sc = screenings[seg.id];
      const cf = confidences[seg.id];
      const isSelected = seg.id === selectedSegmentId;
      const hasInsp = (inspectionCounts[seg.id] || 0) > 0;
      const hasApp = (approvedCounts[seg.id] || 0) > 0;

      const wrap = document.createElement('div');
      wrap.style.position = 'relative';
      wrap.style.cursor = 'pointer';

      const bg = isSelected ? SELECTED_COLOR : RISK_COLORS[sc.category] ?? '#40B37E';
      const fg = isSelected ? '#101112' : '#FFFFFF';
      const size = isSelected ? 30 : 23;

      const dot = document.createElement('button');
      dot.type = 'button';
      dot.textContent = seg.id.replace('RS-', '');
      dot.setAttribute('aria-label', `${seg.id} ${seg.label}`);
      dot.style.cssText = `
        width:${size}px;
        height:${size}px;
        border-radius:999px;
        background:${bg};
        color:${fg};
        border:${isSelected ? '2px solid #101112' : cf.requiresVerification ? '1.5px dashed #F4F4F0' : '1.5px solid #F4F4F0'};
        font-family:'IBM Plex Mono', monospace;
        font-size:${isSelected ? 11 : 9.5}px;
        font-weight:700;
        display:flex;
        align-items:center;
        justify-content:center;
        box-shadow:0 3px 10px rgba(0,0,0,0.55);
      `;
      dot.onclick = (ev) => {
        ev.stopPropagation();
        onSelectSegment(seg.id);
      };
      wrap.appendChild(dot);

      // Verification required indicator badge (orange)
      if (layers.verificationFlags && cf.requiresVerification) {
        const flag = document.createElement('span');
        flag.title = 'Field verification required';
        flag.style.cssText = `
          position:absolute;
          top:-4px;
          right:-5px;
          width:9px;
          height:9px;
          border-radius:2px;
          background:${VERIFY_COLOR};
          border:1px solid #101112;
          transform:rotate(45deg);
        `;
        wrap.appendChild(flag);
      }

      // Approved intervention marker (yellow square)
      if (layers.interventions && hasApp) {
        const appBadge = document.createElement('span');
        appBadge.title = `${approvedCounts[seg.id]} approved-for-study intervention(s)`;
        appBadge.style.cssText = `
          position:absolute;
          bottom:-4px;
          right:-5px;
          width:9px;
          height:9px;
          border-radius:2px;
          background:${SELECTED_COLOR};
          border:1px solid #101112;
        `;
        wrap.appendChild(appBadge);
      }

      // Field inspection marker (off-white pin dot)
      if (layers.inspections && hasInsp) {
        const inspBadge = document.createElement('span');
        inspBadge.title = `${inspectionCounts[seg.id]} inspection record(s)`;
        inspBadge.style.cssText = `
          position:absolute;
          bottom:-4px;
          left:-5px;
          width:9px;
          height:9px;
          border-radius:999px;
          background:#F4F4F0;
          border:1.5px solid #101112;
        `;
        wrap.appendChild(inspBadge);
      }

      const marker = new maplibregl.Marker({ element: wrap })
        .setLngLat([seg.midpoint[1], seg.midpoint[0]])
        .addTo(map);
      mlMarkersRef.current.push(marker);
    });
  }, [
    use3D,
    segments,
    visibleIds,
    screenings,
    confidences,
    selectedSegmentId,
    layers.verificationFlags,
    layers.interventions,
    layers.inspections,
    inspectionCounts,
    approvedCounts,
    mlStyleTick,
  ]);

  // Smooth popup & subtle focus highlight for selected segment in 3D
  useEffect(() => {
    const map = mlMapRef.current;
    if (!use3D || !map) return;
    const seg = segments.find((s) => s.id === selectedSegmentId);
    if (!seg) return;
    const sc = screenings[seg.id];
    const cf = confidences[seg.id];

    mlPopupRef.current?.remove();
    const html = `
      <div style="min-width:190px;font-size:11.5px;line-height:1.45">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:3px">
          <strong style="font-family:'IBM Plex Mono',monospace;color:#F5D500">${escapeHtml(seg.id)}</strong>
          <span style="color:#969B9A;font-size:10.5px">${escapeHtml(seg.chainage)}</span>
        </div>
        <div style="font-weight:600;color:#F4F4F0;margin-bottom:6px">${escapeHtml(seg.label)}</div>
        <div style="display:flex;justify-content:space-between;font-family:'IBM Plex Mono',monospace">
          <span>Risk: <strong style="color:${RISK_COLORS[sc.category]}">${sc.screeningIndex.toFixed(1)}</strong> (${escapeHtml(sc.category)})</span>
          <span>Conf: <strong style="color:${cf.requiresVerification ? VERIFY_COLOR : '#40B37E'}">${cf.confidenceScore.toFixed(0)}</strong></span>
        </div>
        <div style="margin-top:5px;color:#969B9A;font-size:10.5px">
          ${cf.requiresVerification ? 'Pending field verification' : 'Evidence adequate for study'}
          ${inspectionCounts[seg.id] ? ` · ${inspectionCounts[seg.id]} insp.` : ''}
          ${approvedCounts[seg.id] ? ` · ${approvedCounts[seg.id]} approved` : ''}
        </div>
      </div>
    `;

    mlPopupRef.current = new maplibregl.Popup({
      offset: 22,
      closeButton: true,
      closeOnClick: false,
    })
      .setLngLat([seg.midpoint[1], seg.midpoint[0]])
      .setHTML(html)
      .addTo(map);
  }, [use3D, selectedSegmentId, segments, screenings, confidences, inspectionCounts, approvedCounts]);

  // Handle explicit camera triggers
  useEffect(() => {
    if (!cameraTrigger || !use3D || !mlMapRef.current) return;
    const map = mlMapRef.current;
    if (cameraTrigger.type === 'fit') {
      const bounds = new maplibregl.LngLatBounds();
      segments.forEach((s) => s.coords.forEach(([lat, lng]) => bounds.extend([lng, lat])));
      map.fitBounds(bounds, { padding: 48, pitch: 48, bearing: -22, duration: 900 });
    } else if (cameraTrigger.type === 'focus') {
      const seg = segments.find((s) => s.id === selectedSegmentId);
      if (seg) {
        map.flyTo({
          center: [seg.midpoint[1], seg.midpoint[0]],
          zoom: 14.3,
          pitch: 58,
          bearing: -30,
          duration: 850,
        });
      }
    } else if (cameraTrigger.type === 'tilt3d') {
      map.easeTo({ pitch: 58, bearing: -28, duration: 600 });
    } else if (cameraTrigger.type === 'top2d') {
      map.easeTo({ pitch: 0, bearing: 0, duration: 500 });
    }
  }, [cameraTrigger, use3D, segments, selectedSegmentId]);

  // --- LEAFLET 2D FALLBACK ENGINE ---
  const lfContainerRef = useRef<HTMLDivElement | null>(null);
  const lfMapRef = useRef<L.Map | null>(null);
  const lfTileRef = useRef<L.TileLayer | null>(null);
  const lfGroupRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (use3D || !lfContainerRef.current) return;

    const map = L.map(lfContainerRef.current, {
      center: [20, 0],
      zoom: 2,
      zoomControl: true,
    });
    const group = L.layerGroup().addTo(map);
    lfMapRef.current = map;
    lfGroupRef.current = group;

    const bounds = L.latLngBounds(segments.flatMap((s) => s.coords));
    map.fitBounds(bounds, { padding: [32, 32] });

    const ro = new ResizeObserver(() => map.invalidateSize());
    ro.observe(lfContainerRef.current);

    return () => {
      ro.disconnect();
      map.remove();
      lfMapRef.current = null;
      lfTileRef.current = null;
      lfGroupRef.current = null;
    };
  }, [use3D]);

  useEffect(() => {
    const map = lfMapRef.current;
    if (use3D || !map) return;
    if (lfTileRef.current) {
      map.removeLayer(lfTileRef.current);
      lfTileRef.current = null;
    }
    if (basemap === 'street') {
      lfTileRef.current = L.tileLayer(
        'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png',
        { attribution: '&copy; OpenStreetMap &copy; CARTO · Context only', maxZoom: 18 },
      ).addTo(map);
    } else if (basemap === 'satellite') {
      lfTileRef.current = L.tileLayer(
        'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
        { attribution: 'Imagery &copy; Esri · Context only', maxZoom: 18 },
      ).addTo(map);
    }
  }, [use3D, basemap]);

  useEffect(() => {
    const group = lfGroupRef.current;
    if (use3D || !group) return;
    group.clearLayers();

    if (!layers.corridor) return;

    segments.forEach((seg) => {
      const sc = screenings[seg.id];
      const cf = confidences[seg.id];
      const isSelected = seg.id === selectedSegmentId;
      const isVisible = visibleIds.has(seg.id);
      const color = isSelected ? SELECTED_COLOR : RISK_COLORS[sc.category] ?? '#40B37E';

      const line = L.polyline(seg.coords, {
        color: isVisible ? color : '#3B3F44',
        weight: isSelected ? 7 : isVisible ? 5 : 3,
        opacity: isVisible ? 0.95 : 0.35,
        dashArray: cf.requiresVerification ? '8 6' : undefined,
        lineCap: 'round',
      });
      line.on('click', () => onSelectSegment(seg.id));
      line.bindTooltip(
        `${seg.id} · Risk ${sc.screeningIndex.toFixed(1)} (${sc.category}) · Conf ${cf.confidenceScore.toFixed(0)}`,
        { sticky: true, className: 'roadshield-tooltip' },
      );
      line.addTo(group);

      if (!isVisible) return;

      const icon = L.divIcon({
        className: 'rs-lf-marker',
        html: `<div style="
          width:${isSelected ? 30 : 24}px;
          height:${isSelected ? 30 : 24}px;
          border-radius:999px;
          background:${color};
          color:${isSelected ? '#101112' : '#FFFFFF'};
          border:${cf.requiresVerification ? '2px dashed #EB8242' : '2px solid #F4F4F0'};
          font-family:'IBM Plex Mono', monospace;
          font-size:10px;
          font-weight:700;
          display:flex;
          align-items:center;
          justify-content:center;
          box-shadow:0 2px 8px rgba(0,0,0,0.55);
        ">${seg.id.replace('RS-', '')}</div>`,
        iconSize: [isSelected ? 30 : 24, isSelected ? 30 : 24],
        iconAnchor: [isSelected ? 15 : 12, isSelected ? 15 : 12],
      });
      const marker = L.marker(seg.midpoint, { icon });
      marker.on('click', () => onSelectSegment(seg.id));
      marker.addTo(group);
    });
  }, [use3D, segments, screenings, confidences, selectedSegmentId, visibleIds, layers.corridor]);

  useEffect(() => {
    if (!cameraTrigger || use3D || !lfMapRef.current) return;
    const map = lfMapRef.current;
    if (cameraTrigger.type === 'fit') {
      map.fitBounds(L.latLngBounds(segments.flatMap((s) => s.coords)), { padding: [32, 32] });
    } else if (cameraTrigger.type === 'focus') {
      const seg = segments.find((s) => s.id === selectedSegmentId);
      if (seg) map.flyTo(seg.midpoint, 14, { duration: 0.7 });
    }
  }, [cameraTrigger, use3D, segments, selectedSegmentId]);

  return (
    <div className={`relative w-full overflow-hidden bg-[#121416] ${heightClass}`}>
      {use3D ? (
        <div ref={mlContainerRef} className="h-full w-full" aria-label="Interactive 3D road corridor map" />
      ) : (
        <div ref={lfContainerRef} className="h-full w-full" aria-label="Interactive 2D road corridor fallback map" />
      )}

      {/* Subtle status tags in bottom-right */}
      <div className="pointer-events-none absolute top-3 left-3 z-[400] flex flex-col gap-1.5">
        <div className="bg-[#101112]/85 backdrop-blur-sm border border-[#313438] rounded px-2.5 py-1 text-[10.5px] font-mono text-[#F4F4F0]">
          {use3D ? '3D WebGL · MapLibre GL' : '2D Fallback · Leaflet'}
          {' · '}
          {basemap === 'satellite'
            ? 'Satellite Context (Not Live)'
            : basemap === 'schematic'
            ? 'Schematic Grid'
            : 'Dark Street Context'}
        </div>
        {!webglAvailable && mode === '3d' && (
          <div className="bg-[#1B1D1F]/92 border border-[#EB8242]/50 rounded px-2.5 py-1 text-[10.5px] text-[#EB8242]">
            WebGL unavailable — switched automatically to 2D fallback map.
          </div>
        )}
        {basemapWarning && (
          <div className="bg-[#1B1D1F]/92 border border-[#E6A23C]/50 rounded px-2.5 py-1 text-[10.5px] text-[#E6A23C] max-w-xs">
            {basemapWarning}
          </div>
        )}
      </div>
    </div>
  );
};

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Layout } from './components/Layout';
import { DashboardView } from './components/DashboardView';
import { ActiveDriverRoute, RouteNavigatorView } from './components/RouteNavigatorView';
import { GuardianNetworkView } from './components/GuardianNetworkView';
import { SafetyProtocolItem, SafetyProtocolView } from './components/SafetyProtocolView';
import { SettingsView } from './components/SettingsView';
import { HelpGuidelinesView } from './components/HelpGuidelinesView';
import { AiAssistantDrawer } from './components/AiAssistantDrawer';
import { AdminConsoleView } from './components/AdminConsoleView';
import { useRoadShieldStore } from './storage/useRoadShieldStore';
import { useLiveLocation } from './hooks/useLiveLocation';
import {
  DriverSafetyNotification,
  useDevicePermissions,
} from './hooks/useDevicePermissions';
import {
  OverpassJunction,
  UpcomingJunctionItem,
  buildRoadAheadReport,
} from './engine/roadAheadEngine';
import { GuardianAlertPacket } from './types/guardian';
import { playGuardianAlertSound } from './utils/guardianAudio';
import { ModuleId } from './types/roadshield';

function makeClientNonce(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function formatDistanceLabel(km: number, units: 'km' | 'mi'): string {
  if (units === 'mi') return `${(km * 0.621371).toFixed(1)} mi`;
  return `${km.toFixed(1)} km`;
}

function formatShortDistance(m: number, units: 'km' | 'mi'): string {
  if (units === 'mi') {
    const ft = Math.round(m * 3.28084);
    return ft >= 1000 ? `${(m * 0.000621371).toFixed(2)} mi` : `${ft} ft`;
  }
  return m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`;
}

interface RiskStatusState {
  available: boolean;
  label: string;
  message: string;
}

const DEFAULT_RISK_STATUS: RiskStatusState = {
  available: false,
  label: 'Road risk data unavailable',
  message: 'No live road hazard evaluation service is currently connected. Unassessed roads are never treated as safe.',
};

export default function App() {
  const [activeModule, setActiveModule] = useState<ModuleId>('dashboard');
  const [aiOpen, setAiOpen] = useState(false);
  const [aiConfigured, setAiConfigured] = useState<boolean | null>(null);

  // Admin auth token stays strictly in React memory (never persisted in localStorage)
  const [adminToken, setAdminToken] = useState<string | null>(null);

  // Driver navigation & live context
  const [activeRoute, setActiveRoute] = useState<ActiveDriverRoute | null>(null);
  const [quickDestQuery, setQuickDestQuery] = useState<string | null>(null);
  const [liveLocationLabel, setLiveLocationLabel] = useState<string | null>(null);
  const [upcomingJunctions, setUpcomingJunctions] = useState<UpcomingJunctionItem[]>([]);
  const [liveRiskStatus, setLiveRiskStatus] = useState<RiskStatusState>(DEFAULT_RISK_STATUS);

  // Real notifications history (strictly from real events — zero fake alerts)
  const [notifications, setNotifications] = useState<DriverSafetyNotification[]>([]);

  // Lifted Guardian Network WebSocket relay state (strictly opt-in & ephemeral)
  const [wsConnected, setWsConnected] = useState(false);
  const [wsConnecting, setWsConnecting] = useState(false);
  const [otherParticipants, setOtherParticipants] = useState(0);
  const [liveAlerts, setLiveAlerts] = useState<GuardianAlertPacket[]>([]);

  const [queuedPrompt, setQueuedPrompt] = useState<{
    question: string;
    extraContext?: unknown;
    nonce: number;
  } | null>(null);

  // Hooks
  const store = useRoadShieldStore();
  const liveLocation = useLiveLocation();
  const perms = useDevicePermissions();
  const { state, derived } = store;

  // Ephemeral Guardian refs (never persisted, never rendered in driver UI)
  const wsRef = useRef<WebSocket | null>(null);
  const guardianSessionTokenRef = useRef<string | null>(null);
  const guardianEphemeralIdRef = useRef<string | null>(null);
  const guardianSeqRef = useRef<number>(1);
  const lastGeoLookupRef = useRef<number>(0);
  const lastAlertSoundAtRef = useRef<number>(0);
  const lastAlertIdsRef = useRef<string>('');
  const latestAudioPrefsRef = useRef(perms.audioPrefs);
  const latestSendNotifRef = useRef(perms.sendSafetyNotification);
  const latestSpeakRef = useRef(perms.speakText);

  useEffect(() => {
    latestAudioPrefsRef.current = perms.audioPrefs;
  }, [perms.audioPrefs]);
  useEffect(() => {
    latestSendNotifRef.current = perms.sendSafetyNotification;
  }, [perms.sendSafetyNotification]);
  useEffect(() => {
    latestSpeakRef.current = perms.speakText;
  }, [perms.speakText]);

  const pushDriverNotification = useCallback(
    (
      category: DriverSafetyNotification['category'],
      title: string,
      message: string,
      osKind?: 'hazard' | 'conflict' | 'navigation',
    ) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setNotifications((prev) => [
        { id, category, title, message, timestampMs: Date.now() },
        ...prev.slice(0, 14),
      ]);
      if (osKind) {
        latestSendNotifRef.current(title, message, osKind);
      }
    },
    [],
  );

  // Check consumer-safe AI availability & initial neutral hazard evaluation status
  useEffect(() => {
    let active = true;
    fetch('/api/ai/status')
      .then((res) => (res.ok ? res.json() : { configured: false }))
      .then((data: { configured?: boolean }) => {
        if (active) setAiConfigured(Boolean(data.configured));
      })
      .catch(() => {
        if (active) setAiConfigured(false);
      });

    fetch('/api/risk/evaluate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { available?: boolean; label?: string; message?: string } | null) => {
        if (active && d) {
          setLiveRiskStatus({
            available: Boolean(d.available),
            label: d.label || DEFAULT_RISK_STATUS.label,
            message: d.message || DEFAULT_RISK_STATUS.message,
          });
        }
      })
      .catch(() => {
        if (active) setLiveRiskStatus(DEFAULT_RISK_STATUS);
      });

    return () => {
      active = false;
    };
  }, []);

  // Stop & purge Guardian session cleanly
  const stopGuardian = useCallback(
    (alsoStopGps = false) => {
      const ws = wsRef.current;
      if (ws) {
        try {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'guardian:leave' }));
          }
          ws.close();
        } catch {
          // ignore close errors
        }
        wsRef.current = null;
      }
      guardianSessionTokenRef.current = null;
      guardianEphemeralIdRef.current = null;
      guardianSeqRef.current = 1;
      setWsConnected(false);
      setWsConnecting(false);
      setOtherParticipants(0);
      setLiveAlerts([]);
      liveLocation.setShareWithGuardian(false);
      if (alsoStopGps) {
        liveLocation.stopTracking();
      }
    },
    [liveLocation],
  );

  // Join Live Guardian relay ONLY after explicit driver opt-in
  const joinGuardian = useCallback(() => {
    if (liveLocation.permissionState !== 'granted' || liveLocation.trackingState !== 'active') {
      pushDriverNotification(
        'info',
        'Location required for Live Guardian',
        'Please enable Live Location first before turning on anonymous conflict sharing.',
      );
      return;
    }

    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {
        // ignore
      }
      wsRef.current = null;
    }

    setWsConnecting(true);
    liveLocation.setShareWithGuardian(true);

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${protocol}//${window.location.host}/ws/guardian`);
    wsRef.current = ws;

    ws.onopen = () => {
      ws.send(
        JSON.stringify({
          type: 'guardian:join',
          consentAccepted: true,
        }),
      );
    };

    ws.onmessage = (evt) => {
      try {
        const msg = JSON.parse(String(evt.data)) as {
          type?: string;
          ephemeralId?: string;
          sessionToken?: string;
          otherActiveDevices?: number;
          connectedParticipants?: number;
          alerts?: GuardianAlertPacket[];
        };

        if (msg.type === 'guardian:joined') {
          guardianEphemeralIdRef.current = msg.ephemeralId || null;
          guardianSessionTokenRef.current = msg.sessionToken || null;
          guardianSeqRef.current = 1;
          setWsConnected(true);
          setWsConnecting(false);
          const others = Math.max(0, Number(msg.connectedParticipants || 1) - 1);
          setOtherParticipants(others);
          pushDriverNotification(
            'info',
            'Live Guardian active',
            'Anonymous conflict alerts are on. Temporary location data clears automatically when you stop.',
            'navigation',
          );
          return;
        }

        if (msg.type === 'guardian:id_rotated') {
          if (msg.ephemeralId) guardianEphemeralIdRef.current = msg.ephemeralId;
          if (msg.sessionToken) guardianSessionTokenRef.current = msg.sessionToken;
          return;
        }

        if (msg.type === 'guardian:alerts') {
          setOtherParticipants(Math.max(0, Number(msg.otherActiveDevices ?? 0)));
          const incoming = Array.isArray(msg.alerts) ? msg.alerts : [];
          setLiveAlerts(incoming);

          const severe = incoming.filter(
            (a) => a.level === 'CONFLICT ALERT' || a.level === 'URGENT CONFLICT ALERT',
          );
          const sig = severe.map((a) => `${a.alertId}:${a.level}`).join('|');
          if (severe.length > 0 && sig !== lastAlertIdsRef.current) {
            lastAlertIdsRef.current = sig;
            const top = severe[0];
            pushDriverNotification('conflict', top.headline, top.recommendedAction, 'conflict');

            const now = Date.now();
            if (now - lastAlertSoundAtRef.current > 4000) {
              lastAlertSoundAtRef.current = now;
              if (latestAudioPrefsRef.current.safetyAlertSounds) {
                playGuardianAlertSound(top.level);
              }
              if (latestAudioPrefsRef.current.spokenInstructions) {
                latestSpeakRef.current(`${top.headline}. ${top.recommendedAction}`);
              }
            }
          } else if (severe.length === 0) {
            lastAlertIdsRef.current = '';
          }
          return;
        }

        if (msg.type === 'guardian:purged') {
          setWsConnected(false);
          setWsConnecting(false);
          setOtherParticipants(0);
          setLiveAlerts([]);
        }
      } catch {
        // Ignore malformed server frames gracefully
      }
    };

    ws.onerror = () => {
      setWsConnected(false);
      setWsConnecting(false);
    };

    ws.onclose = () => {
      if (wsRef.current === ws) {
        wsRef.current = null;
      }
      setWsConnected(false);
      setWsConnecting(false);
    };
  }, [liveLocation, pushDriverNotification]);

  // Clean up WebSocket on unmount
  useEffect(() => {
    return () => {
      if (wsRef.current) {
        try {
          wsRef.current.close();
        } catch {
          // ignore
        }
        wsRef.current = null;
      }
    };
  }, []);

  // Automatically disconnect Guardian relay if GPS stops, pauses, or permission is revoked
  useEffect(() => {
    if (
      (liveLocation.trackingState !== 'active' || liveLocation.permissionState !== 'granted') &&
      (wsConnected || wsConnecting)
    ) {
      stopGuardian(false);
    }
  }, [liveLocation.trackingState, liveLocation.permissionState, wsConnected, wsConnecting, stopGuardian]);

  // Send real temporary GPS telemetry packets while Guardian sharing is explicitly active
  useEffect(() => {
    const fix = liveLocation.fix;
    const ws = wsRef.current;
    const token = guardianSessionTokenRef.current;
    const ephId = guardianEphemeralIdRef.current;

    if (
      !liveLocation.shareWithGuardian ||
      !wsConnected ||
      !ws ||
      ws.readyState !== WebSocket.OPEN ||
      !token ||
      !ephId ||
      !fix ||
      fix.isJumpFlagged ||
      liveLocation.trackingState !== 'active'
    ) {
      return;
    }

    const seq = guardianSeqRef.current++;
    ws.send(
      JSON.stringify({
        type: 'guardian:telemetry',
        sessionToken: token,
        packet: {
          ephemeralId: ephId,
          seq,
          nonce: makeClientNonce(),
          clientTimestampMs: fix.timestampMs,
          lat: fix.lat,
          lng: fix.lng,
          accuracyM: fix.accuracyM,
          speedMps: fix.speedMps ?? 0,
          headingDeg: fix.headingDeg ?? 0,
          hasActiveRoute: Boolean(activeRoute),
          routePolyline: activeRoute ? activeRoute.coordinates.slice(0, 120) : undefined,
          isSimulated: false,
        },
      }),
    );
  }, [liveLocation.fix, liveLocation.shareWithGuardian, liveLocation.trackingState, wsConnected, activeRoute]);

  // Throttled live road name, upcoming OSM junctions, and separate Road Risk Evaluation lookup
  useEffect(() => {
    const fix = liveLocation.fix;
    if (!fix || liveLocation.trackingState !== 'active' || fix.isJumpFlagged) {
      if (!fix) {
        setLiveLocationLabel(null);
        setUpcomingJunctions([]);
      }
      return;
    }

    const now = Date.now();
    if (now - lastGeoLookupRef.current < 15000) return;
    lastGeoLookupRef.current = now;

    fetch(`/api/route/reverse-geocode?lat=${fix.lat.toFixed(6)}&lng=${fix.lng.toFixed(6)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((rev: { road?: string | null; locality?: string | null; district?: string | null } | null) => {
        if (!rev) return;
        const parts = [rev.road, rev.locality || rev.district].filter(Boolean);
        setLiveLocationLabel(parts.length > 0 ? parts.join(', ') : null);
      })
      .catch(() => {
        // leave previous road label intact
      });

    fetch('/api/road/ahead', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lat: fix.lat, lng: fix.lng, radiusM: 500 }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { junctions?: OverpassJunction[] } | null) => {
        const rawJunctions = Array.isArray(data?.junctions) ? data.junctions : [];
        const report = buildRoadAheadReport(
          [fix.lat, fix.lng],
          fix.headingDeg,
          fix.speedMps,
          rawJunctions,
          [],
          {},
          {},
        );
        setUpcomingJunctions(report.upcomingJunctions);
      })
      .catch(() => {
        // leave previous junction list intact
      });

    fetch('/api/risk/evaluate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lat: fix.lat, lng: fix.lng }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { available?: boolean; label?: string; message?: string } | null) => {
        if (!d) return;
        setLiveRiskStatus({
          available: Boolean(d.available),
          label: d.label || DEFAULT_RISK_STATUS.label,
          message: d.message || DEFAULT_RISK_STATUS.message,
        });
      })
      .catch(() => {
        // leave previous hazard service state intact
      });
  }, [liveLocation.fix, liveLocation.trackingState]);

  const handleDeleteLocationData = useCallback(() => {
    stopGuardian(false);
    liveLocation.deleteLocationData();
    setLiveLocationLabel(null);
    setUpcomingJunctions([]);
    setActiveRoute(null);
    pushDriverNotification(
      'info',
      'Temporary location data deleted',
      'Local GPS readings and active route state have been cleared from this device.',
    );
  }, [stopGuardian, liveLocation, pushDriverNotification]);

  const handleStartDrive = useCallback(() => {
    if (liveLocation.trackingState === 'paused') {
      liveLocation.resumeTracking();
    } else {
      liveLocation.enableLocation();
    }
  }, [liveLocation]);

  const handleStopDrive = useCallback(() => {
    stopGuardian(true);
  }, [stopGuardian]);

  const handleNavigate = useCallback(
    (module: ModuleId, segmentId?: string) => {
      if (segmentId) store.setSelectedSegmentId(segmentId);
      setActiveModule(module);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [store],
  );

  const handleQuickSearchDestination = useCallback((query: string) => {
    setQuickDestQuery(query);
    setActiveModule('route');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleAskAssistant = useCallback((question: string, context: unknown) => {
    setAiOpen(true);
    setQueuedPrompt({
      question,
      extraContext: context,
      nonce: Date.now(),
    });
  }, []);

  // Build plain-language driver context for RoadShield Assistant (ZERO raw lat/lng, ZERO IDs, ZERO engineering data)
  const buildDriverAiContext = useCallback(() => {
    return {
      currentRoad: liveLocationLabel || 'Not detected yet',
      liveLocationActive: liveLocation.trackingState === 'active',
      guardianActive: liveLocation.shareWithGuardian && wsConnected,
      activeConflictWarnings: liveAlerts.map((a) => ({
        level: a.level,
        headline: a.headline,
        explanation: a.explanation,
        recommendedAction: a.recommendedAction,
      })),
      activeRoute: activeRoute
        ? {
            destination: activeRoute.destinationLabel,
            distance: formatDistanceLabel(activeRoute.distanceKm, perms.profile.units),
            estimatedMinutes: activeRoute.durationMin,
          }
        : null,
      upcomingJunctions: upcomingJunctions.slice(0, 5).map((j) => ({
        roads: j.roads.join(' × '),
        distance: formatShortDistance(j.distanceM, perms.profile.units),
        position: j.alignmentStatus === 'ahead' ? 'ahead' : 'nearby',
      })),
      roadHazardStatus: {
        available: liveRiskStatus.available,
        summary: liveRiskStatus.message,
      },
    };
  }, [
    liveLocationLabel,
    liveLocation.trackingState,
    liveLocation.shareWithGuardian,
    wsConnected,
    liveAlerts,
    activeRoute,
    upcomingJunctions,
    perms.profile.units,
    liveRiskStatus,
  ]);

  // Build consumer Safety Protocol advisories strictly from real live signals & honest unassessed state
  const safetyProtocolItems: SafetyProtocolItem[] = useMemo(() => {
    const list: SafetyProtocolItem[] = [];

    for (const a of liveAlerts) {
      list.push({
        id: `conflict-${a.alertId}`,
        category: 'conflict',
        title: a.headline,
        location: a.conflictZoneLabel || liveLocationLabel || 'Nearby road',
        distanceLabel: a.distanceBucketM || null,
        evidenceStatus: 'Live anonymous alert',
        description: a.explanation,
        precaution: a.recommendedAction,
        source: 'Live Guardian',
        lastVerified: 'Live',
      });
    }

    for (const j of upcomingJunctions.slice(0, 4)) {
      list.push({
        id: `junc-${j.id}`,
        category: 'caution',
        title: `Junction: ${j.roads.join(' × ')}`,
        location: j.alignmentStatus === 'ahead' ? 'Ahead along your road' : 'Nearby junction',
        distanceLabel: formatShortDistance(j.distanceM, perms.profile.units),
        evidenceStatus: 'Mapped intersection',
        description:
          'Mapped road intersection ahead. Watch for crossing traffic, cyclists, pedestrians, and vehicles turning from side roads.',
        precaution: 'Slow down gently on approach, scan both directions, and check mirrors before turning.',
        source: 'OpenStreetMap',
        lastVerified: null,
      });
    }

    if (!liveRiskStatus.available) {
      list.push({
        id: 'risk-unassessed',
        category: 'unassessed',
        title: liveLocationLabel || 'Current location hazard status',
        location: activeRoute ? `Route to ${activeRoute.destinationLabel}` : liveLocationLabel || 'Current area',
        distanceLabel: null,
        evidenceStatus: 'Not assessed',
        description: liveRiskStatus.message,
        precaution:
          'Unassessed roads are never treated as safe. Follow posted speed limits, obey road signs, and stay alert for changing surfaces or weather.',
        source: 'Road Hazard Service',
        lastVerified: null,
      });
    }

    return list;
  }, [liveAlerts, upcomingJunctions, liveLocationLabel, activeRoute, liveRiskStatus, perms.profile.units]);

  const activeConflictCount = liveAlerts.filter(
    (a) => a.level === 'CONFLICT ALERT' || a.level === 'URGENT CONFLICT ALERT',
  ).length;

  const activeRouteSummary = activeRoute
    ? {
        destinationLabel: activeRoute.destinationLabel,
        distanceLabel: formatDistanceLabel(activeRoute.distanceKm, perms.profile.units),
        durationLabel: activeRoute.durationMin !== null ? `~${activeRoute.durationMin} min` : null,
      }
    : null;

  const nextJunctionLabel =
    upcomingJunctions.length > 0
      ? `${upcomingJunctions[0].roads.join(' × ')} (${formatShortDistance(upcomingJunctions[0].distanceM, perms.profile.units)})`
      : null;

  const handleToggleAudio = useCallback(() => {
    perms.setAudioPrefs((prev) => ({
      ...prev,
      safetyAlertSounds: !prev.safetyAlertSounds,
      spokenInstructions: !prev.safetyAlertSounds,
    }));
  }, [perms]);

  const handleTestAudio = useCallback(() => {
    if (perms.audioPrefs.safetyAlertSounds) {
      playGuardianAlertSound('CAUTION');
    }
    perms.speakText('RoadShield audio test. Safety announcements will play through your speaker.', true);
  }, [perms]);

  return (
    <>
      <Layout
        activeModule={activeModule}
        onSelectModule={setActiveModule}
        liveLocationLabel={liveLocationLabel}
        drivingActive={liveLocation.trackingState === 'active'}
        alertCount={activeConflictCount}
        onOpenAssistant={() => setAiOpen(true)}
        onOpenAdmin={() => setActiveModule('admin')}
      >
        {activeModule === 'dashboard' && (
          <DashboardView
            driverName={perms.profile.displayName}
            liveLocationLabel={liveLocationLabel}
            locationSupported={liveLocation.supported}
            locationPermission={liveLocation.permissionState}
            trackingState={liveLocation.trackingState}
            gpsError={liveLocation.lastError}
            shareWithGuardian={liveLocation.shareWithGuardian && wsConnected}
            activeRouteSummary={activeRouteSummary}
            upcomingJunctionCount={upcomingJunctions.length}
            nextJunctionLabel={nextJunctionLabel}
            riskAvailable={liveRiskStatus.available}
            riskLabel={liveRiskStatus.label}
            riskMessage={liveRiskStatus.message}
            activeConflictCount={activeConflictCount}
            notifications={notifications}
            micSupported={perms.micSupported}
            micActive={perms.micActive}
            onStartVoiceSearch={perms.startVoiceInput}
            onStopVoiceSearch={perms.stopVoiceInput}
            onStartDrive={handleStartDrive}
            onStopDrive={handleStopDrive}
            onQuickSearchDestination={handleQuickSearchDestination}
            onNavigate={handleNavigate}
          />
        )}

        {activeModule === 'route' && (
          <RouteNavigatorView
            units={perms.profile.units}
            liveFix={liveLocation.fix}
            liveLocationLabel={liveLocationLabel}
            locationPermission={liveLocation.permissionState}
            initialDestQuery={quickDestQuery}
            onConsumeInitialDest={() => setQuickDestQuery(null)}
            activeRoute={activeRoute}
            onSetActiveRoute={setActiveRoute}
            upcomingJunctions={upcomingJunctions}
            riskAvailable={liveRiskStatus.available}
            riskLabel={liveRiskStatus.label}
            riskMessage={liveRiskStatus.message}
            activeConflictCount={activeConflictCount}
            micSupported={perms.micSupported}
            micActive={perms.micActive}
            onStartVoice={perms.startVoiceInput}
            onStopVoice={perms.stopVoiceInput}
            onEnableLocation={liveLocation.enableLocation}
            onNavigate={handleNavigate}
            onAskAssistant={handleAskAssistant}
          />
        )}

        {activeModule === 'guardian' && (
          <GuardianNetworkView
            units={perms.profile.units}
            supported={liveLocation.supported}
            permissionState={liveLocation.permissionState}
            trackingState={liveLocation.trackingState}
            fix={liveLocation.fix}
            liveLocationLabel={liveLocationLabel}
            gpsError={liveLocation.lastError}
            shareWithGuardian={liveLocation.shareWithGuardian}
            wsConnected={wsConnected}
            wsConnecting={wsConnecting}
            otherParticipants={otherParticipants}
            liveAlerts={liveAlerts}
            upcomingJunctions={upcomingJunctions}
            riskAvailable={liveRiskStatus.available}
            riskLabel={liveRiskStatus.label}
            riskMessage={liveRiskStatus.message}
            audioEnabled={perms.audioPrefs.safetyAlertSounds}
            onToggleAudio={handleToggleAudio}
            onEnableLocation={liveLocation.enableLocation}
            onPauseGps={liveLocation.pauseTracking}
            onResumeGps={liveLocation.resumeTracking}
            onJoinGuardian={joinGuardian}
            onStopGuardian={stopGuardian}
            onDeleteLocationData={handleDeleteLocationData}
            onNavigate={handleNavigate}
          />
        )}

        {activeModule === 'safety' && (
          <SafetyProtocolView
            liveLocationLabel={liveLocationLabel}
            hasLiveFix={Boolean(liveLocation.fix && liveLocation.trackingState === 'active')}
            riskAvailable={liveRiskStatus.available}
            riskMessage={liveRiskStatus.message}
            activeConflictCount={activeConflictCount}
            items={safetyProtocolItems}
            cameraPermission={perms.cameraPermission}
            cameraError={perms.cameraError}
            onRequestCamera={perms.requestCameraCheck}
            onNavigate={handleNavigate}
          />
        )}

        {activeModule === 'settings' && (
          <SettingsView
            locationSupported={liveLocation.supported}
            locationPermission={liveLocation.permissionState}
            trackingState={liveLocation.trackingState}
            gpsError={liveLocation.lastError}
            onEnableLocation={liveLocation.enableLocation}
            onPauseLocation={liveLocation.pauseTracking}
            onResumeLocation={liveLocation.resumeTracking}
            onStopLocation={handleStopDrive}
            onDeleteLocationData={handleDeleteLocationData}
            shareWithGuardian={liveLocation.shareWithGuardian && wsConnected}
            onStopGuardianSharing={() => stopGuardian(false)}
            notificationPermission={perms.notificationPermission}
            notificationPrefs={perms.notificationPrefs}
            onRequestNotifications={perms.requestNotificationPermission}
            onUpdateNotificationPrefs={perms.setNotificationPrefs}
            micSupported={perms.micSupported}
            micPermission={perms.micPermission}
            micActive={perms.micActive}
            micError={perms.micError}
            onStartVoiceTest={perms.startVoiceInput}
            onStopVoiceTest={perms.stopVoiceInput}
            cameraSupported={perms.cameraSupported}
            cameraPermission={perms.cameraPermission}
            cameraError={perms.cameraError}
            onRequestCamera={perms.requestCameraCheck}
            audioSupported={perms.audioSupported}
            audioPrefs={perms.audioPrefs}
            onUpdateAudioPrefs={perms.setAudioPrefs}
            onTestAudio={handleTestAudio}
            bluetooth={perms.bluetooth}
            onConnectBluetooth={perms.connectBluetoothAccessory}
            onDisconnectBluetooth={perms.disconnectBluetoothAccessory}
            profile={perms.profile}
            onUpdateProfile={perms.setProfile}
            onNavigate={handleNavigate}
          />
        )}

        {activeModule === 'help' && <HelpGuidelinesView />}

        {activeModule === 'admin' && (
          <AdminConsoleView
            onExitAdmin={() => setActiveModule('dashboard')}
            adminToken={adminToken}
            onSetAdminToken={setAdminToken}
            segments={derived.segments}
            screenings={derived.screenings}
            confidences={derived.confidences}
            inspections={state.inspections}
            recommendations={derived.recommendations}
            boqLines={derived.boqLines}
            budgetPackages={derived.budgetPackages}
            screeningHistory={state.screeningHistory}
            config={state.config}
            budgetInr={state.budgetInr}
            prioritisationMode={state.prioritisationMode}
            deferLowConfidence={state.deferLowConfidenceInBudget}
            selectedSegmentId={state.selectedSegmentId}
            mapPreferences={state.mapPreferences}
            onSelectSegment={store.setSelectedSegmentId}
            onUpdateConfig={store.updateScreeningConfig}
            onSaveSnapshot={store.recordScreeningSnapshot}
            onResetConfig={store.resetScreeningConfig}
            onUpdateMapPreferences={store.updateMapPreferences}
            onAddInspection={store.addInspection}
            onDeleteInspection={store.deleteInspection}
            onUpdateApproval={store.updateRecommendationApproval}
            onUpdateBoq={store.updateBoqOverride}
            onResetBoq={store.resetBoqOverrides}
            onChangeBudgetSettings={store.setBudgetSettings}
            onLogBudgetSnapshot={() => store.logBudgetSnapshot(state.budgetInr)}
            onExportJson={store.exportBackupJson}
            onImportJson={store.importBackupJson}
            onResetAll={store.resetAllData}
          />
        )}
      </Layout>

      <AiAssistantDrawer
        open={aiOpen}
        onClose={() => {
          perms.stopVoiceInput();
          setAiOpen(false);
        }}
        aiConfigured={aiConfigured}
        buildContext={buildDriverAiContext}
        queuedPrompt={queuedPrompt}
        micSupported={perms.micSupported}
        micActive={perms.micActive}
        onStartVoice={perms.startVoiceInput}
        onStopVoice={perms.stopVoiceInput}
        audioSupported={perms.audioSupported}
        onSpeak={perms.speakText}
      />
    </>
  );
}

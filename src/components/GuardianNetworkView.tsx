import React, { useState } from 'react';
import {
  AlertTriangle,
  Compass,
  Locate,
  Pause,
  Play,
  Radio,
  ShieldCheck,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  WifiOff,
} from 'lucide-react';
import { GuardianAlertLevel, GuardianAlertPacket } from '../types/guardian';
import {
  LiveGpsFix,
  LocationPermissionState,
  TrackingState,
} from '../hooks/useLiveLocation';
import { UpcomingJunctionItem } from '../engine/roadAheadEngine';
import { ModuleId } from '../types/roadshield';

interface GuardianNetworkViewProps {
  units: 'km' | 'mi';
  supported: boolean;
  permissionState: LocationPermissionState;
  trackingState: TrackingState;
  fix: LiveGpsFix | null;
  liveLocationLabel: string | null;
  gpsError: string | null;
  shareWithGuardian: boolean;
  wsConnected: boolean;
  wsConnecting: boolean;
  otherParticipants: number;
  liveAlerts: GuardianAlertPacket[];
  upcomingJunctions: UpcomingJunctionItem[];
  riskAvailable: boolean;
  riskLabel: string;
  riskMessage: string;
  audioEnabled: boolean;
  onToggleAudio: () => void;
  onEnableLocation: () => void;
  onPauseGps: () => void;
  onResumeGps: () => void;
  onJoinGuardian: () => void;
  onStopGuardian: (alsoStopGps?: boolean) => void;
  onDeleteLocationData: () => void;
  onNavigate: (module: ModuleId) => void;
}

const ALERT_TONE: Record<GuardianAlertLevel, { border: string; bg: string; text: string; label: string }> = {
  INFORMATION: {
    border: 'border-[#40B37E]/40',
    bg: 'bg-[#40B37E]/10',
    text: 'text-[#40B37E]',
    label: 'Information',
  },
  CAUTION: {
    border: 'border-[#E6A23C]/45',
    bg: 'bg-[#E6A23C]/10',
    text: 'text-[#E6A23C]',
    label: 'Caution',
  },
  'CONFLICT ALERT': {
    border: 'border-[#EB8242]/55',
    bg: 'bg-[#EB8242]/12',
    text: 'text-[#EB8242]',
    label: 'Conflict Warning',
  },
  'URGENT CONFLICT ALERT': {
    border: 'border-[#E05252]/65',
    bg: 'bg-[#E05252]/14',
    text: 'text-[#E05252]',
    label: 'Urgent Conflict Warning',
  },
};

function signalLabel(fix: LiveGpsFix | null, tracking: TrackingState): { text: string; color: string } {
  if (tracking !== 'active') return { text: 'Paused or stopped', color: 'text-[#969B9A]' };
  if (!fix) return { text: 'Waiting for signal…', color: 'text-[#E6A23C]' };
  if (fix.isStale) return { text: 'Signal temporarily delayed', color: 'text-[#E6A23C]' };
  if (fix.isPoorAccuracy) return { text: 'Weak GPS signal', color: 'text-[#E6A23C]' };
  return { text: 'Strong live GPS signal', color: 'text-[#40B37E]' };
}

function formatShortDist(m: number, units: 'km' | 'mi'): string {
  if (units === 'mi') {
    const ft = Math.round(m * 3.28084);
    return ft >= 1000 ? `${(m * 0.000621371).toFixed(2)} mi` : `${ft} ft`;
  }
  return m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`;
}

export const GuardianNetworkView: React.FC<GuardianNetworkViewProps> = ({
  units,
  supported,
  permissionState,
  trackingState,
  fix,
  liveLocationLabel,
  gpsError,
  shareWithGuardian,
  wsConnected,
  wsConnecting,
  otherParticipants,
  liveAlerts,
  upcomingJunctions,
  riskAvailable,
  riskLabel,
  riskMessage,
  audioEnabled,
  onToggleAudio,
  onEnableLocation,
  onPauseGps,
  onResumeGps,
  onJoinGuardian,
  onStopGuardian,
  onDeleteLocationData,
  onNavigate,
}) => {
  const [consentChecked, setConsentChecked] = useState(false);
  const sig = signalLabel(fix, trackingState);

  return (
    <div className="space-y-5 max-w-5xl">
      {/* Header Status */}
      <section className="bg-[#1B1D1F] border border-[#2E3135] rounded-xl p-5 flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1 max-w-2xl">
          <h2 className="font-display text-lg font-semibold text-[#F4F4F0]">
            Live Guardian
          </h2>
          <p className="text-xs text-[#969B9A] leading-relaxed">
            Optional anonymous safety alerts between nearby participating drivers approaching the same road or junction. Other drivers never see your name, contact details, or exact live location.
          </p>
        </div>
        <button
          type="button"
          onClick={onToggleAudio}
          className="h-9 px-3.5 rounded-md bg-[#222426] border border-[#383C40] text-xs font-medium text-[#F4F4F0] inline-flex items-center gap-1.5"
        >
          {audioEnabled ? (
            <Volume2 className="h-4 w-4 text-[#F5D500]" />
          ) : (
            <VolumeX className="h-4 w-4 text-[#E05252]" />
          )}
          <span>{audioEnabled ? 'Alert sounds on' : 'Alert sounds muted'}</span>
        </button>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Controls Column */}
        <div className="lg:col-span-5 space-y-4 text-xs">
          {/* Device Location Status */}
          <section className="bg-[#222426] border border-[#313438] rounded-lg p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-semibold text-[#F4F4F0]">
                1. Device Location
              </h3>
              <span className={sig.color}>{sig.text}</span>
            </div>
            <div className="text-[#D4D6D4]">
              {liveLocationLabel || (trackingState === 'active' ? 'Detecting current road…' : 'Location not active')}
            </div>
            {gpsError && <div className="text-[11px] text-[#E6A23C]">{gpsError}</div>}
            <div className="flex flex-wrap gap-2">
              {permissionState !== 'granted' ? (
                <button
                  type="button"
                  onClick={onEnableLocation}
                  disabled={!supported || permissionState === 'denied'}
                  className="h-9 px-3.5 rounded-md bg-[#F5D500] hover:bg-[#D9B900] text-[#101112] font-semibold inline-flex items-center gap-1.5 disabled:opacity-45"
                >
                  <Locate className="h-3.5 w-3.5" />
                  <span>{permissionState === 'denied' ? 'Blocked in Browser' : 'Enable Location'}</span>
                </button>
              ) : trackingState !== 'active' ? (
                <button
                  type="button"
                  onClick={onResumeGps}
                  className="h-9 px-3.5 rounded-md bg-[#F5D500] hover:bg-[#D9B900] text-[#101112] font-semibold inline-flex items-center gap-1.5"
                >
                  <Play className="h-3.5 w-3.5" />
                  <span>Resume</span>
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={onPauseGps}
                    className="h-9 px-3 rounded-md bg-[#1B1D1F] border border-[#383C40] text-[#F4F4F0] inline-flex items-center gap-1.5"
                  >
                    <Pause className="h-3.5 w-3.5" />
                    <span>Pause</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onStopGuardian(true)}
                    className="h-9 px-3 rounded-md bg-[#1B1D1F] border border-[#E05252]/40 text-[#E05252] inline-flex items-center gap-1.5"
                  >
                    <Square className="h-3.5 w-3.5" />
                    <span>Stop Drive</span>
                  </button>
                </>
              )}
              {fix && (
                <button
                  type="button"
                  onClick={onDeleteLocationData}
                  className="h-9 px-3 rounded-md border border-[#383C40] text-[#969B9A] hover:text-[#E05252] inline-flex items-center gap-1"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Delete Data</span>
                </button>
              )}
            </div>
          </section>

          {/* Consent & Participation */}
          <section className="bg-[#222426] border border-[#313438] rounded-lg p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-semibold text-[#F4F4F0]">
                2. Guardian Participation
              </h3>
              <span className={shareWithGuardian ? 'text-[#40B37E] font-medium' : 'text-[#969B9A]'}>
                {shareWithGuardian ? 'On' : 'Off'}
              </span>
            </div>
            <p className="text-[#969B9A] leading-relaxed">
              Separate from your device location permission. Only temporary movement information is used to check for approaching conflicts, and it is removed automatically when you stop.
            </p>
            {!wsConnected && (
              <label className="flex items-start gap-2.5 text-[#D4D6D4] cursor-pointer">
                <input
                  type="checkbox"
                  checked={consentChecked}
                  onChange={(e) => setConsentChecked(e.target.checked)}
                  className="accent-[#F5D500] mt-0.5"
                />
                <span>
                  I consent to temporary, anonymous safety-alert sharing while Guardian Drive is active.
                </span>
              </label>
            )}
            <div className="flex flex-wrap gap-2">
              {!wsConnected ? (
                <button
                  type="button"
                  onClick={onJoinGuardian}
                  disabled={!consentChecked || trackingState !== 'active' || wsConnecting}
                  className="h-10 px-4 rounded-md bg-[#F5D500] hover:bg-[#D9B900] text-[#101112] font-semibold inline-flex items-center gap-1.5 disabled:opacity-45"
                >
                  <Radio className="h-4 w-4" />
                  <span>{wsConnecting ? 'Starting…' : 'Start Guardian Drive'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onStopGuardian(false)}
                  className="h-10 px-4 rounded-md bg-[#E05252]/15 border border-[#E05252]/50 text-[#E05252] font-semibold inline-flex items-center gap-1.5"
                >
                  <WifiOff className="h-4 w-4" />
                  <span>Stop Guardian Sharing</span>
                </button>
              )}
            </div>
          </section>

          <div className="flex items-center gap-2 text-[11px] text-[#969B9A] px-1">
            <ShieldCheck className="h-4 w-4 text-[#40B37E] shrink-0" />
            <span>Your name, contact info, and exact live position are never shared with other drivers.</span>
          </div>
        </div>

        {/* Alerts & Road Ahead Column */}
        <div className="lg:col-span-7 space-y-4 text-xs">
          {/* Participating Vehicle Warnings */}
          <section className="bg-[#222426] border border-[#313438] rounded-lg p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-semibold text-[#F4F4F0]">
                Nearby Vehicle &amp; Intersection Alerts
              </h3>
              <span className="text-[#969B9A]">
                {wsConnected
                  ? otherParticipants > 0
                    ? 'Active'
                    : 'No other drivers nearby'
                  : 'Off'}
              </span>
            </div>

            {!wsConnected ? (
              <div className="bg-[#16181A] border border-[#313438] rounded-md p-4 text-[#969B9A]">
                Start Guardian Drive on the left to receive alerts from nearby participating drivers.
              </div>
            ) : otherParticipants === 0 ? (
              <div className="bg-[#16181A] border border-[#E6A23C]/35 rounded-md p-4 space-y-1">
                <div className="text-[#E6A23C] font-medium">No other participating drivers online right now</div>
                <div className="text-[#969B9A]">
                  Non-participating vehicles cannot be detected. Always stay alert and follow posted road signs.
                </div>
              </div>
            ) : liveAlerts.length === 0 ? (
              <div className="bg-[#16181A] border border-[#313438] rounded-md p-4 text-[#969B9A]">
                No vehicle conflict warnings right now. Continue driving carefully — not all vehicles on the road participate.
              </div>
            ) : (
              <div className="space-y-2.5">
                {liveAlerts.map((alert) => {
                  const tone = ALERT_TONE[alert.level];
                  return (
                    <div key={alert.alertId} className={`rounded-lg border p-4 space-y-1.5 ${tone.bg} ${tone.border}`}>
                      <div className="flex items-center gap-2 font-semibold" style={{ color: undefined }}>
                        <AlertTriangle className={`h-4 w-4 shrink-0 ${tone.text}`} />
                        <span className={tone.text}>{tone.label}</span>
                      </div>
                      <div className="text-sm font-semibold text-[#F4F4F0]">{alert.headline}</div>
                      <p className="text-[#D4D6D4] leading-relaxed">{alert.explanation}</p>
                      <div className="text-[#F5D500] font-medium pt-0.5">{alert.recommendedAction}</div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Road Ahead & Known Hazards */}
          <section className="bg-[#222426] border border-[#313438] rounded-lg p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-semibold text-[#F4F4F0] inline-flex items-center gap-1.5">
                <Compass className="h-4 w-4 text-[#F5D500]" />
                <span>Road Ahead &amp; Known Hazards</span>
              </h3>
              <button
                type="button"
                onClick={() => onNavigate('safety')}
                className="text-[#F5D500] hover:underline font-medium"
              >
                Safety Protocol →
              </button>
            </div>

            <div className="bg-[#16181A] border border-[#313438] rounded-md p-3.5 space-y-1">
              <div className="font-medium text-[#F4F4F0]">
                {riskAvailable ? riskLabel : 'Road risk data unavailable (Unassessed)'}
              </div>
              <div className="text-[#969B9A]">{riskMessage}</div>
            </div>

            {upcomingJunctions.length > 0 ? (
              <div className="divide-y divide-[#2E3135] border border-[#313438] rounded-md overflow-hidden">
                {upcomingJunctions.slice(0, 4).map((j) => (
                  <div key={j.id} className="px-3.5 py-2.5 bg-[#1B1D1F] flex items-center justify-between gap-3">
                    <div>
                      <div className="text-[#F4F4F0] font-medium">{j.roads.join(' × ')}</div>
                      <div className="text-[11px] text-[#969B9A]">
                        {j.alignmentStatus === 'ahead' ? 'Upcoming junction ahead' : 'Nearby junction'}
                      </div>
                    </div>
                    <span className="text-[#F5D500] font-medium shrink-0">
                      {formatShortDist(j.distanceM, units)}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-[#969B9A]">
                {fix
                  ? 'No mapped junctions detected immediately ahead.'
                  : 'Enable location to see upcoming junctions along your road.'}
              </p>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};

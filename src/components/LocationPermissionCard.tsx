import React from 'react';
import {
  Locate,
  LocateOff,
  Pause,
  Play,
  Radio,
  ShieldCheck,
  Square,
  Trash2,
} from 'lucide-react';
import {
  LiveGpsFix,
  LocationPermissionState,
  TrackingState,
} from '../hooks/useLiveLocation';
import { ModuleId } from '../types/roadshield';

interface LocationPermissionCardProps {
  supported: boolean;
  permissionState: LocationPermissionState;
  trackingState: TrackingState;
  fix: LiveGpsFix | null;
  fixAgeSec: number | null;
  lastError: string | null;
  shareWithGuardian: boolean;
  guardianConnectedPeers: number;
  aiConfigured: boolean | null;
  onEnableLocation: () => void;
  onPause: () => void;
  onResume: () => void;
  onStop: () => void;
  onDeleteLocation: () => void;
  onNavigate: (module: ModuleId) => void;
}

export const LocationPermissionCard: React.FC<LocationPermissionCardProps> = ({
  supported,
  permissionState,
  trackingState,
  fix,
  fixAgeSec,
  lastError,
  shareWithGuardian,
  guardianConnectedPeers,
  aiConfigured,
  onEnableLocation,
  onPause,
  onResume,
  onStop,
  onDeleteLocation,
  onNavigate,
}) => {
  const permLabel =
    permissionState === 'granted'
      ? 'Granted'
      : permissionState === 'denied'
      ? 'Blocked in Browser'
      : permissionState === 'unsupported'
      ? 'Unsupported'
      : permissionState === 'checking'
      ? 'Checking…'
      : 'Not Yet Granted';

  const permColor =
    permissionState === 'granted'
      ? 'text-[#40B37E]'
      : permissionState === 'denied' || permissionState === 'unsupported'
      ? 'text-[#E05252]'
      : 'text-[#E6A23C]';

  return (
    <section className="bg-[#1B1D1F] border border-[#313438] rounded-lg p-4 lg:p-5 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1 max-w-2xl">
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
            <span className="text-[#F5D500] font-semibold">LIVE LOCATION &amp; DRIVE ENTRY</span>
            <span className="text-[#4B5056]">·</span>
            <span className={permColor}>Permission: {permLabel}</span>
            <span className="text-[#4B5056]">·</span>
            <span className={shareWithGuardian ? 'text-[#40B37E]' : 'text-[#969B9A]'}>
              Guardian Sharing: {shareWithGuardian ? 'Active (Opted-In)' : 'Off (Default)'}
            </span>
          </div>
          <p className="text-xs text-[#969B9A] leading-relaxed">
            {permissionState === 'granted' && trackingState === 'active' && fix
              ? `Live GPS fix ±${fix.accuracyM} m · Updated ${fixAgeSec ?? 0}s ago${
                  fix.isStale ? ' (STALE)' : ''
                }${fix.isPoorAccuracy ? ' (LOW ACCURACY)' : ''}. Heading: ${
                  fix.headingDeg !== null ? `${Math.round(fix.headingDeg)}°` : 'Unavailable'
                }. Speed: ${
                  fix.speedMps !== null ? `${(fix.speedMps * 3.6).toFixed(0)} km/h` : 'Unavailable'
                }.`
              : permissionState === 'denied'
              ? 'Location access is denied in your browser settings. All desk screening, 3D map, Route Navigator, BOQ, and Scenario Workbench modules continue working without GPS.'
              : !supported
              ? 'This browser does not expose the Geolocation API. Non-location engineering modules remain fully functional.'
              : 'Grant foreground device location only when you want live GPS road-ahead warnings. Location permission never automatically shares your position with other vehicles.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {permissionState !== 'granted' && permissionState !== 'unsupported' && (
            <button
              type="button"
              onClick={onEnableLocation}
              disabled={permissionState === 'denied'}
              className="h-9 px-3.5 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 bg-[#F5D500] text-[#101112] hover:bg-[#D9B900] disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
            >
              <Locate className="h-3.5 w-3.5" />
              <span>{permissionState === 'denied' ? 'Blocked in Settings' : 'Enable Live Location'}</span>
            </button>
          )}

          {permissionState === 'granted' && trackingState !== 'active' && (
            <button
              type="button"
              onClick={onResume}
              className="h-9 px-3.5 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 bg-[#F5D500] text-[#101112] hover:bg-[#D9B900] transition-colors"
            >
              <Play className="h-3.5 w-3.5" />
              <span>{trackingState === 'paused' ? 'Resume GPS' : 'Start Live GPS'}</span>
            </button>
          )}

          {trackingState === 'active' && (
            <>
              <button
                type="button"
                onClick={onPause}
                className="h-9 px-3 rounded-md text-xs font-medium inline-flex items-center gap-1.5 bg-[#222426] border border-[#383C40] text-[#F4F4F0] hover:bg-[#2A2D31]"
              >
                <Pause className="h-3.5 w-3.5" />
                <span>Pause</span>
              </button>
              <button
                type="button"
                onClick={onStop}
                className="h-9 px-3 rounded-md text-xs font-medium inline-flex items-center gap-1.5 bg-[#222426] border border-[#E05252]/40 text-[#E05252] hover:bg-[#E05252]/10"
              >
                <Square className="h-3.5 w-3.5" />
                <span>Stop</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => onNavigate('guardian')}
            className="h-9 px-3.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 bg-[#222426] border border-[#F5D500]/45 text-[#F5D500] hover:bg-[#F5D500]/10 transition-colors"
          >
            <Radio className="h-3.5 w-3.5" />
            <span>Start Guardian Drive</span>
          </button>

          {fix && (
            <button
              type="button"
              onClick={onDeleteLocation}
              className="h-9 px-2.5 rounded-md text-xs text-[#969B9A] hover:text-[#E05252] border border-[#313438] inline-flex items-center gap-1"
              title="Delete temporary GPS location data"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {lastError && (
        <div className="flex items-start gap-2 text-[11px] text-[#E6A23C] bg-[#16181A] border border-[#E6A23C]/35 rounded-md px-3 py-2">
          <LocateOff className="h-3.5 w-3.5 shrink-0 mt-0.5" />
          <span>{lastError}</span>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#2E3135] text-[11px] text-[#969B9A]">
        <div className="flex flex-wrap items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5 text-[#40B37E]" />
            <span>Relay: /ws/guardian ({guardianConnectedPeers} opted-in)</span>
          </span>
          <span>
            AI Assistant:{' '}
            <strong className={aiConfigured ? 'text-[#40B37E]' : 'text-[#E6A23C]'}>
              {aiConfigured === null ? 'Checking' : aiConfigured ? 'Configured' : 'Key missing'}
            </strong>
          </span>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('settings')}
          className="text-[#F5D500] hover:underline font-medium"
        >
          API Configuration &amp; Privacy Controls →
        </button>
      </div>
    </section>
  );
};

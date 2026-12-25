import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  Compass,
  Locate,
  MapPin,
  Mic,
  Navigation,
  Play,
  Radio,
  Search,
  ShieldAlert,
  Square,
} from 'lucide-react';
import { LocationPermissionState, TrackingState } from '../hooks/useLiveLocation';
import { DriverSafetyNotification } from '../hooks/useDevicePermissions';
import { ModuleId } from '../types/roadshield';

interface DashboardViewProps {
  driverName: string;
  liveLocationLabel: string | null;
  locationSupported: boolean;
  locationPermission: LocationPermissionState;
  trackingState: TrackingState;
  gpsError: string | null;
  shareWithGuardian: boolean;
  activeRouteSummary: {
    destinationLabel: string;
    distanceLabel: string;
    durationLabel: string | null;
  } | null;
  upcomingJunctionCount: number;
  nextJunctionLabel: string | null;
  riskAvailable: boolean;
  riskLabel: string;
  riskMessage: string;
  activeConflictCount: number;
  notifications: DriverSafetyNotification[];
  micSupported: boolean;
  micActive: boolean;
  onStartVoiceSearch: (cb: (text: string) => void) => void;
  onStopVoiceSearch: () => void;
  onStartDrive: () => void;
  onStopDrive: () => void;
  onQuickSearchDestination: (query: string) => void;
  onNavigate: (module: ModuleId) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  driverName,
  liveLocationLabel,
  locationSupported,
  locationPermission,
  trackingState,
  gpsError,
  shareWithGuardian,
  activeRouteSummary,
  upcomingJunctionCount,
  nextJunctionLabel,
  riskAvailable,
  riskLabel,
  riskMessage,
  activeConflictCount,
  notifications,
  micSupported,
  micActive,
  onStartVoiceSearch,
  onStopVoiceSearch,
  onStartDrive,
  onStopDrive,
  onQuickSearchDestination,
  onNavigate,
}) => {
  const [destQuery, setDestQuery] = useState('');

  const isDriving = locationPermission === 'granted' && trackingState === 'active';
  const permStatusText = !locationSupported
    ? 'Unavailable on this device'
    : locationPermission === 'granted'
    ? trackingState === 'active'
      ? 'Active'
      : 'Paused'
    : locationPermission === 'denied'
    ? 'Blocked in browser settings'
    : 'Not yet enabled';

  const permStatusColor =
    locationPermission === 'granted' && trackingState === 'active'
      ? 'text-[#40B37E]'
      : locationPermission === 'denied'
      ? 'text-[#E05252]'
      : 'text-[#E6A23C]';

  const handleSubmitSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = destQuery.trim();
    if (!q) {
      onNavigate('route');
      return;
    }
    onQuickSearchDestination(q);
  };

  return (
    <div className="space-y-5 max-w-5xl">
      {/* Primary Drive Status Card */}
      <section className="bg-[#1B1D1F] border border-[#2E3135] rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="text-xs text-[#969B9A]">
              {driverName ? `Welcome, ${driverName}` : 'Your current driving status'}
            </div>
            <h2 className="font-display text-2xl font-bold text-[#F4F4F0] flex items-center gap-2">
              <MapPin className="h-5 w-5 text-[#F5D500] shrink-0" />
              <span>{liveLocationLabel || (isDriving ? 'Detecting your current road…' : 'Ready to drive')}</span>
            </h2>
            <div className="text-xs text-[#969B9A] flex flex-wrap items-center gap-3">
              <span>
                Location permission: <strong className={permStatusColor}>{permStatusText}</strong>
              </span>
              <span className="text-[#3E4247]">•</span>
              <span>
                Live Guardian:{' '}
                <strong className={shareWithGuardian ? 'text-[#40B37E]' : 'text-[#969B9A]'}>
                  {shareWithGuardian ? 'Participating' : 'Off'}
                </strong>
              </span>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {!isDriving ? (
              <button
                type="button"
                onClick={onStartDrive}
                disabled={locationPermission === 'denied' || !locationSupported}
                className="h-11 px-5 rounded-lg bg-[#F5D500] hover:bg-[#D9B900] text-[#101112] text-sm font-bold inline-flex items-center gap-2 disabled:opacity-45 transition-colors"
              >
                <Play className="h-4 w-4" />
                <span>Start Drive</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onStopDrive}
                className="h-11 px-5 rounded-lg bg-[#E05252]/15 border border-[#E05252]/50 hover:bg-[#E05252]/25 text-[#E05252] text-sm font-bold inline-flex items-center gap-2 transition-colors"
              >
                <Square className="h-4 w-4" />
                <span>Stop Drive</span>
              </button>
            )}
          </div>
        </div>

        {gpsError && (
          <div className="text-xs text-[#E6A23C] bg-[#16181A] border border-[#E6A23C]/35 rounded-md px-3.5 py-2.5">
            {gpsError}
          </div>
        )}

        {/* Quick Destination Search (with optional Voice input) */}
        <form onSubmit={handleSubmitSearch} className="flex gap-2">
          <div className="relative flex-1">
            <Search className="h-4 w-4 text-[#969B9A] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={destQuery}
              onChange={(e) => setDestQuery(e.target.value)}
              placeholder="Where are you heading? Search any city or address…"
              className="w-full h-11 pl-10 pr-3 bg-[#101112] border border-[#34383C] rounded-lg text-sm text-[#F4F4F0] placeholder:text-[#73787A]"
              aria-label="Search destination"
            />
          </div>
          {micSupported && (
            <button
              type="button"
              onClick={() => {
                if (micActive) onStopVoiceSearch();
                else onStartVoiceSearch((spoken) => setDestQuery(spoken));
              }}
              className={`h-11 w-11 shrink-0 rounded-lg border flex items-center justify-center transition-colors ${
                micActive
                  ? 'bg-[#E05252]/20 border-[#E05252] text-[#E05252]'
                  : 'bg-[#222426] border-[#383C40] text-[#F5D500] hover:border-[#F5D500]/50'
              }`}
              aria-label={micActive ? 'Stop listening' : 'Speak destination'}
              title={micActive ? 'Stop listening' : 'Speak destination'}
            >
              <Mic className={`h-4 w-4 ${micActive ? 'animate-pulse' : ''}`} />
            </button>
          )}
          <button
            type="submit"
            className="h-11 px-4 rounded-lg bg-[#222426] border border-[#383C40] hover:border-[#F5D500]/50 text-[#F4F4F0] text-sm font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Navigation className="h-4 w-4 text-[#F5D500]" />
            <span className="hidden sm:inline">Go</span>
          </button>
        </form>
      </section>

      {/* Active Conflict Alert Banner (only shown when real conflict warnings exist!) */}
      {activeConflictCount > 0 && (
        <button
          type="button"
          onClick={() => onNavigate('guardian')}
          className="w-full text-left bg-[#E05252]/14 border border-[#E05252]/55 rounded-lg p-4 flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-3">
            <AlertTriangle className="h-5 w-5 text-[#E05252] shrink-0" />
            <div>
              <div className="text-sm font-semibold text-[#F4F4F0]">
                {activeConflictCount} active vehicle conflict warning{activeConflictCount === 1 ? '' : 's'}
              </div>
              <div className="text-xs text-[#D4D6D4]">Tap to view safety guidance on Live Guardian.</div>
            </div>
          </div>
          <ArrowRight className="h-4 w-4 text-[#E05252] shrink-0" />
        </button>
      )}

      {/* Essential Situation Cards (No Clutter, No Fake Metrics!) */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Current Route */}
        <button
          type="button"
          onClick={() => onNavigate('route')}
          className="text-left bg-[#222426] border border-[#313438] hover:border-[#F5D500]/45 rounded-lg p-5 space-y-2 transition-colors"
        >
          <div className="flex items-center justify-between text-xs text-[#969B9A]">
            <span className="inline-flex items-center gap-1.5 font-medium text-[#F4F4F0]">
              <Navigation className="h-4 w-4 text-[#F5D500]" />
              Current Route
            </span>
            <ArrowRight className="h-3.5 w-3.5 text-[#F5D500]" />
          </div>
          {activeRouteSummary ? (
            <div className="space-y-0.5">
              <div className="text-sm font-semibold text-[#F4F4F0] truncate">
                To {activeRouteSummary.destinationLabel}
              </div>
              <div className="text-xs text-[#969B9A]">
                {activeRouteSummary.distanceLabel}
                {activeRouteSummary.durationLabel ? ` · ${activeRouteSummary.durationLabel}` : ''}
              </div>
            </div>
          ) : (
            <div className="text-xs text-[#969B9A]">
              No destination selected. You can still drive with road-ahead awareness or plan a route anytime.
            </div>
          )}
        </button>

        {/* Upcoming Road Information */}
        <button
          type="button"
          onClick={() => onNavigate('guardian')}
          className="text-left bg-[#222426] border border-[#313438] hover:border-[#F5D500]/45 rounded-lg p-5 space-y-2 transition-colors"
        >
          <div className="flex items-center justify-between text-xs text-[#969B9A]">
            <span className="inline-flex items-center gap-1.5 font-medium text-[#F4F4F0]">
              <Compass className="h-4 w-4 text-[#F5D500]" />
              Upcoming Road Information
            </span>
            <ArrowRight className="h-3.5 w-3.5 text-[#F5D500]" />
          </div>
          {isDriving ? (
            <div className="space-y-0.5">
              <div className="text-sm font-semibold text-[#F4F4F0]">
                {nextJunctionLabel || (upcomingJunctionCount > 0 ? `${upcomingJunctionCount} nearby junction${upcomingJunctionCount === 1 ? '' : 's'} detected` : 'Monitoring road ahead')}
              </div>
              <div className="text-xs text-[#969B9A]">
                Based on live road map information near your current position.
              </div>
            </div>
          ) : (
            <div className="text-xs text-[#969B9A]">
              Tap Start Drive to see upcoming junctions along your road.
            </div>
          )}
        </button>

        {/* Verified Hazards Ahead */}
        <button
          type="button"
          onClick={() => onNavigate('safety')}
          className="text-left bg-[#222426] border border-[#313438] hover:border-[#F5D500]/45 rounded-lg p-5 space-y-2 transition-colors"
        >
          <div className="flex items-center justify-between text-xs text-[#969B9A]">
            <span className="inline-flex items-center gap-1.5 font-medium text-[#F4F4F0]">
              <ShieldAlert className="h-4 w-4 text-[#A799C4]" />
              Road Hazards Ahead
            </span>
            <ArrowRight className="h-3.5 w-3.5 text-[#F5D500]" />
          </div>
          <div className="text-sm font-semibold text-[#F4F4F0]">
            {riskAvailable ? riskLabel : 'Unassessed — data unavailable'}
          </div>
          <div className="text-xs text-[#969B9A] leading-relaxed">{riskMessage}</div>
        </button>

        {/* Live Guardian Status */}
        <button
          type="button"
          onClick={() => onNavigate('guardian')}
          className="text-left bg-[#222426] border border-[#313438] hover:border-[#F5D500]/45 rounded-lg p-5 space-y-2 transition-colors"
        >
          <div className="flex items-center justify-between text-xs text-[#969B9A]">
            <span className="inline-flex items-center gap-1.5 font-medium text-[#F4F4F0]">
              <Radio className="h-4 w-4 text-[#40B37E]" />
              Live Guardian Network
            </span>
            <ArrowRight className="h-3.5 w-3.5 text-[#F5D500]" />
          </div>
          <div className="text-sm font-semibold text-[#F4F4F0]">
            {shareWithGuardian ? 'Active — sharing anonymously' : 'Not participating (Off)'}
          </div>
          <div className="text-xs text-[#969B9A]">
            {shareWithGuardian
              ? 'You will be warned if a nearby participating vehicle creates a conflict.'
              : 'Optional anonymous alerts from nearby participating drivers. Off until you opt in.'}
          </div>
        </button>
      </section>

      {/* Important Safety Notifications (Real only — honest empty state!) */}
      <section className="bg-[#222426] border border-[#313438] rounded-lg p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-sm font-semibold text-[#F4F4F0] inline-flex items-center gap-2">
            <Bell className="h-4 w-4 text-[#F5D500]" />
            <span>Safety Notifications</span>
          </h3>
          <button
            type="button"
            onClick={() => onNavigate('settings')}
            className="text-xs text-[#F5D500] hover:underline"
          >
            Preferences
          </button>
        </div>
        {notifications.length === 0 ? (
          <p className="text-xs text-[#969B9A]">
            No active safety notifications right now. Always watch the road ahead and follow posted traffic signs.
          </p>
        ) : (
          <div className="divide-y divide-[#2E3135] text-xs">
            {notifications.slice(0, 5).map((n) => (
              <div key={n.id} className="py-2.5 flex items-start justify-between gap-3">
                <div>
                  <div className="font-medium text-[#F4F4F0]">{n.title}</div>
                  <div className="text-[#969B9A] mt-0.5">{n.message}</div>
                </div>
                <span className="text-[11px] text-[#73787A] shrink-0">
                  {new Date(n.timestampMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {locationPermission === 'prompt' && (
        <div className="flex items-center gap-2 text-xs text-[#969B9A]">
          <Locate className="h-3.5 w-3.5 text-[#F5D500] shrink-0" />
          <span>RoadShield requests location access only when you tap Start Drive or Use My Location.</span>
        </div>
      )}
    </div>
  );
};

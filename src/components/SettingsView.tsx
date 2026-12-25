import React, { useRef, useState } from 'react';
import {
  Bell,
  Bluetooth,
  Camera,
  CheckCircle2,
  HelpCircle,
  Locate,
  Mic,
  MicOff,
  Pause,
  Play,
  ShieldCheck,
  Square,
  Trash2,
  Upload,
  User,
  Volume2,
} from 'lucide-react';
import {
  LocationPermissionState,
  TrackingState,
} from '../hooks/useLiveLocation';
import {
  AudioPrefs,
  BluetoothDeviceState,
  DriverProfilePrefs,
  NotificationPrefs,
  SimplePermissionState,
} from '../hooks/useDevicePermissions';
import { ModuleId } from '../types/roadshield';

interface SettingsViewProps {
  locationSupported: boolean;
  locationPermission: LocationPermissionState;
  trackingState: TrackingState;
  gpsError: string | null;
  onEnableLocation: () => void;
  onPauseLocation: () => void;
  onResumeLocation: () => void;
  onStopLocation: () => void;
  onDeleteLocationData: () => void;
  shareWithGuardian: boolean;
  onStopGuardianSharing: () => void;
  notificationPermission: SimplePermissionState;
  notificationPrefs: NotificationPrefs;
  onRequestNotifications: () => Promise<boolean>;
  onUpdateNotificationPrefs: (next: NotificationPrefs) => void;
  micSupported: boolean;
  micPermission: SimplePermissionState;
  micActive: boolean;
  micError: string | null;
  onStartVoiceTest: (onText: (t: string) => void) => void;
  onStopVoiceTest: () => void;
  cameraSupported: boolean;
  cameraPermission: SimplePermissionState;
  cameraError: string | null;
  onRequestCamera: () => Promise<boolean>;
  audioSupported: boolean;
  audioPrefs: AudioPrefs;
  onUpdateAudioPrefs: (next: AudioPrefs) => void;
  onTestAudio: (text: string, force?: boolean) => void;
  bluetooth: BluetoothDeviceState;
  onConnectBluetooth: () => Promise<void>;
  onDisconnectBluetooth: () => void;
  profile: DriverProfilePrefs;
  onUpdateProfile: (next: DriverProfilePrefs) => void;
  onNavigate: (module: ModuleId) => void;
}

function StatusLabel({ state }: { state: SimplePermissionState | LocationPermissionState }) {
  if (state === 'granted') return <span className="text-[#40B37E] font-medium">Allowed</span>;
  if (state === 'denied') return <span className="text-[#E05252] font-medium">Blocked in browser</span>;
  if (state === 'unsupported') return <span className="text-[#969B9A] font-medium">Unavailable on this device</span>;
  if (state === 'checking') return <span className="text-[#969B9A] font-medium">Checking…</span>;
  return <span className="text-[#E6A23C] font-medium">Not yet enabled</span>;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  locationSupported,
  locationPermission,
  trackingState,
  gpsError,
  onEnableLocation,
  onPauseLocation,
  onResumeLocation,
  onStopLocation,
  onDeleteLocationData,
  shareWithGuardian,
  onStopGuardianSharing,
  notificationPermission,
  notificationPrefs,
  onRequestNotifications,
  onUpdateNotificationPrefs,
  micSupported,
  micPermission,
  micActive,
  micError,
  onStartVoiceTest,
  onStopVoiceTest,
  cameraSupported,
  cameraPermission,
  cameraError,
  onRequestCamera,
  audioSupported,
  audioPrefs,
  onUpdateAudioPrefs,
  onTestAudio,
  bluetooth,
  onConnectBluetooth,
  onDisconnectBluetooth,
  profile,
  onUpdateProfile,
  onNavigate,
}) => {
  const [voiceHeard, setVoiceHeard] = useState<string | null>(null);
  const [photoAttachedName, setPhotoAttachedName] = useState<string | null>(null);
  const cameraFileRef = useRef<HTMLInputElement | null>(null);
  const uploadFileRef = useRef<HTMLInputElement | null>(null);

  return (
    <div className="space-y-5 max-w-4xl text-xs">
      <div className="space-y-1">
        <h2 className="font-display text-lg font-semibold text-[#F4F4F0]">
          Settings &amp; Permissions
        </h2>
        <p className="text-[#969B9A]">
          Control how RoadShield uses location, notifications, voice, camera, audio, and privacy on this device. Permissions are only requested when you turn on a feature.
        </p>
      </div>

      {/* A. Location */}
      <section className="bg-[#222426] border border-[#313438] rounded-lg p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Locate className="h-4 w-4 text-[#F5D500]" />
            <h3 className="font-display text-sm font-semibold text-[#F4F4F0]">Location</h3>
          </div>
          <StatusLabel state={locationSupported ? locationPermission : 'unsupported'} />
        </div>
        <p className="text-[#969B9A] leading-relaxed">
          Used for live navigation, detecting your current road, and checking upcoming junctions. Turning on location never automatically shares it with other drivers. In a web browser, location updates may pause when the browser tab is closed or suspended.
        </p>
        {locationPermission === 'denied' && (
          <div className="text-[11px] text-[#E6A23C] bg-[#16181A] border border-[#E6A23C]/35 rounded p-2.5">
            To re-enable location, open your browser site settings (lock icon near the address bar) and set Location to Allow.
          </div>
        )}
        {gpsError && <div className="text-[11px] text-[#E6A23C]">{gpsError}</div>}
        <div className="flex flex-wrap gap-2">
          {locationPermission !== 'granted' ? (
            <button
              type="button"
              onClick={onEnableLocation}
              disabled={locationPermission === 'denied' || !locationSupported}
              className="h-9 px-3.5 rounded-md bg-[#F5D500] hover:bg-[#D9B900] text-[#101112] font-semibold disabled:opacity-45"
            >
              Enable Location
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={trackingState === 'active' ? onPauseLocation : onResumeLocation}
                className="h-9 px-3.5 rounded-md bg-[#F5D500] hover:bg-[#D9B900] text-[#101112] font-semibold inline-flex items-center gap-1.5"
              >
                {trackingState === 'active' ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                <span>{trackingState === 'active' ? 'Pause Tracking' : 'Resume Tracking'}</span>
              </button>
              <button
                type="button"
                onClick={onStopLocation}
                className="h-9 px-3.5 rounded-md bg-[#1B1D1F] border border-[#383C40] text-[#F4F4F0] inline-flex items-center gap-1.5"
              >
                <Square className="h-3.5 w-3.5" />
                <span>Stop Tracking</span>
              </button>
            </>
          )}
        </div>
      </section>

      {/* B. Notifications */}
      <section className="bg-[#222426] border border-[#313438] rounded-lg p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Bell className="h-4 w-4 text-[#F5D500]" />
            <h3 className="font-display text-sm font-semibold text-[#F4F4F0]">Notifications</h3>
          </div>
          <StatusLabel state={notificationPermission} />
        </div>
        <p className="text-[#969B9A] leading-relaxed">
          Receive timely alerts for verified road hazards, potential vehicle conflicts, and navigation updates. Notifications are never sent without your permission.
        </p>
        {notificationPermission !== 'granted' && notificationPermission !== 'unsupported' && (
          <button
            type="button"
            onClick={() => void onRequestNotifications()}
            disabled={notificationPermission === 'denied'}
            className="h-9 px-3.5 rounded-md bg-[#F5D500] hover:bg-[#D9B900] text-[#101112] font-semibold disabled:opacity-45"
          >
            {notificationPermission === 'denied' ? 'Blocked in Browser Settings' : 'Allow Notifications'}
          </button>
        )}
        <div className="space-y-2 pt-1 text-[#D4D6D4]">
          {(
            [
              { key: 'enabled', label: 'Enable safety notifications' },
              { key: 'hazardAlerts', label: 'Road hazard alerts' },
              { key: 'conflictWarnings', label: 'Vehicle conflict warnings' },
              { key: 'navigationUpdates', label: 'Navigation updates' },
            ] as const
          ).map((row) => (
            <label key={row.key} className="flex items-center gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={notificationPrefs[row.key]}
                disabled={notificationPermission !== 'granted'}
                onChange={(e) =>
                  onUpdateNotificationPrefs({ ...notificationPrefs, [row.key]: e.target.checked })
                }
                className="accent-[#F5D500]"
              />
              <span className={notificationPermission !== 'granted' ? 'text-[#73787A]' : ''}>
                {row.label}
              </span>
            </label>
          ))}
        </div>
      </section>

      {/* C. Voice Assistant (Microphone) */}
      <section className="bg-[#222426] border border-[#313438] rounded-lg p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {micActive ? (
              <Mic className="h-4 w-4 text-[#E05252] animate-pulse" />
            ) : (
              <MicOff className="h-4 w-4 text-[#F5D500]" />
            )}
            <h3 className="font-display text-sm font-semibold text-[#F4F4F0]">
              Voice Assistant (Microphone)
            </h3>
          </div>
          <StatusLabel state={micSupported ? micPermission : 'unsupported'} />
        </div>
        <p className="text-[#969B9A] leading-relaxed">
          Used only when you tap the microphone button to speak a destination or ask the driving assistant a question. RoadShield never listens in the background. You can always type instead.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {!micActive ? (
            <button
              type="button"
              onClick={() => onStartVoiceTest((t) => setVoiceHeard(t))}
              disabled={!micSupported || micPermission === 'denied'}
              className="h-9 px-3.5 rounded-md bg-[#1B1D1F] border border-[#383C40] hover:border-[#F5D500]/50 text-[#F4F4F0] font-medium inline-flex items-center gap-1.5 disabled:opacity-45"
            >
              <Mic className="h-3.5 w-3.5 text-[#F5D500]" />
              <span>Test Voice Command</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onStopVoiceTest}
              className="h-9 px-3.5 rounded-md bg-[#E05252]/15 border border-[#E05252]/45 text-[#E05252] font-semibold inline-flex items-center gap-1.5"
            >
              <Mic className="h-3.5 w-3.5 animate-pulse" />
              <span>Listening… Tap to Stop</span>
            </button>
          )}
          {voiceHeard && (
            <span className="text-[#40B37E] inline-flex items-center gap-1">
              <CheckCircle2 className="h-3.5 w-3.5" /> Heard: &ldquo;{voiceHeard}&rdquo;
            </span>
          )}
        </div>
        {micError && <div className="text-[11px] text-[#E6A23C]">{micError}</div>}
      </section>

      {/* D. Camera */}
      <section className="bg-[#222426] border border-[#313438] rounded-lg p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Camera className="h-4 w-4 text-[#F5D500]" />
            <h3 className="font-display text-sm font-semibold text-[#F4F4F0]">
              Camera (Hazard Photos)
            </h3>
          </div>
          <StatusLabel state={cameraSupported ? cameraPermission : 'unsupported'} />
        </div>
        <p className="text-[#969B9A] leading-relaxed">
          Only accessed when you choose to take a photo of a road hazard while safely parked. You can also upload an existing photo without enabling your camera.
        </p>
        <input
          ref={cameraFileRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) setPhotoAttachedName(f.name);
          }}
        />
        <input
          ref={uploadFileRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) setPhotoAttachedName(f.name);
          }}
        />
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={async () => {
              const ok = await onRequestCamera();
              if (ok) cameraFileRef.current?.click();
            }}
            disabled={!cameraSupported || cameraPermission === 'denied'}
            className="h-9 px-3.5 rounded-md bg-[#1B1D1F] border border-[#383C40] hover:border-[#F5D500]/50 text-[#F4F4F0] font-medium inline-flex items-center gap-1.5 disabled:opacity-45"
          >
            <Camera className="h-3.5 w-3.5 text-[#F5D500]" />
            <span>Capture Photo</span>
          </button>
          <button
            type="button"
            onClick={() => uploadFileRef.current?.click()}
            className="h-9 px-3.5 rounded-md bg-[#1B1D1F] border border-[#383C40] hover:border-[#F5D500]/50 text-[#F4F4F0] font-medium inline-flex items-center gap-1.5"
          >
            <Upload className="h-3.5 w-3.5 text-[#F5D500]" />
            <span>Upload Existing Photo</span>
          </button>
          {photoAttachedName && <span className="text-[#40B37E]">Selected: {photoAttachedName}</span>}
        </div>
        {cameraError && <div className="text-[11px] text-[#E6A23C]">{cameraError}</div>}
      </section>

      {/* E. Audio & Speaker (Strictly separate from Microphone!) */}
      <section className="bg-[#222426] border border-[#313438] rounded-lg p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Volume2 className="h-4 w-4 text-[#F5D500]" />
            <h3 className="font-display text-sm font-semibold text-[#F4F4F0]">
              Audio &amp; Speaker
            </h3>
          </div>
          <span className={audioSupported ? 'text-[#40B37E] font-medium' : 'text-[#969B9A]'}>
            {audioSupported ? 'Available' : 'Voice output unavailable'}
          </span>
        </div>
        <p className="text-[#969B9A] leading-relaxed">
          Playback preferences for spoken navigation instructions and safety alert chimes. Does not require microphone permission.
        </p>
        <div className="space-y-2.5 text-[#D4D6D4]">
          <label className="flex items-center gap-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={audioPrefs.spokenInstructions}
              onChange={(e) => onUpdateAudioPrefs({ ...audioPrefs, spokenInstructions: e.target.checked })}
              className="accent-[#F5D500]"
            />
            <span>Spoken instructions &amp; hazard voice alerts</span>
          </label>
          <label className="flex items-center gap-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={audioPrefs.safetyAlertSounds}
              onChange={(e) => onUpdateAudioPrefs({ ...audioPrefs, safetyAlertSounds: e.target.checked })}
              className="accent-[#F5D500]"
            />
            <span>Safety alert chimes</span>
          </label>
          <div className="flex items-center gap-3 pt-1">
            <label htmlFor="audio-vol" className="text-[#969B9A] w-16">
              Volume
            </label>
            <input
              id="audio-vol"
              type="range"
              min={0}
              max={100}
              value={audioPrefs.volumePct}
              onChange={(e) => onUpdateAudioPrefs({ ...audioPrefs, volumePct: Number(e.target.value) })}
              className="flex-1 max-w-xs accent-[#F5D500]"
            />
            <span className="font-mono w-10 text-right">{audioPrefs.volumePct}%</span>
          </div>
          {audioSupported && (
            <button
              type="button"
              onClick={() => onTestAudio('RoadShield safety alerts are ready.', true)}
              className="h-8.5 px-3 rounded bg-[#1B1D1F] border border-[#383C40] text-[#F5D500] hover:border-[#F5D500]/50"
            >
              Play Test Audio
            </button>
          )}
        </div>
      </section>

      {/* F. Connected Devices (Bluetooth) */}
      <section className="bg-[#222426] border border-[#313438] rounded-lg p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Bluetooth className="h-4 w-4 text-[#F5D500]" />
            <h3 className="font-display text-sm font-semibold text-[#F4F4F0]">Connected Devices</h3>
          </div>
          <span className={bluetooth.connected ? 'text-[#40B37E] font-medium' : 'text-[#969B9A]'}>
            {!bluetooth.supported
              ? 'Not supported in this browser'
              : bluetooth.connected
              ? `Connected: ${bluetooth.deviceName}`
              : 'Not connected'}
          </span>
        </div>
        <p className="text-[#969B9A] leading-relaxed">
          Optional pairing for supported vehicle accessories or external sensors. Never required for ordinary navigation or Live Guardian alerts.
        </p>
        <div className="flex flex-wrap gap-2">
          {!bluetooth.connected ? (
            <button
              type="button"
              onClick={() => void onConnectBluetooth()}
              disabled={!bluetooth.supported}
              className="h-9 px-3.5 rounded-md bg-[#1B1D1F] border border-[#383C40] hover:border-[#F5D500]/50 text-[#F4F4F0] font-medium disabled:opacity-45"
            >
              Connect Accessory
            </button>
          ) : (
            <button
              type="button"
              onClick={onDisconnectBluetooth}
              className="h-9 px-3.5 rounded-md bg-[#1B1D1F] border border-[#E05252]/40 text-[#E05252] font-medium"
            >
              Disconnect
            </button>
          )}
        </div>
        {bluetooth.error && <div className="text-[11px] text-[#E6A23C]">{bluetooth.error}</div>}
      </section>

      {/* G. Privacy */}
      <section className="bg-[#222426] border border-[#313438] rounded-lg p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-[#40B37E]" />
            <h3 className="font-display text-sm font-semibold text-[#F4F4F0]">Privacy</h3>
          </div>
          <span className={shareWithGuardian ? 'text-[#40B37E] font-medium' : 'text-[#969B9A]'}>
            Guardian Sharing: {shareWithGuardian ? 'On' : 'Off'}
          </span>
        </div>
        <p className="text-[#969B9A] leading-relaxed">
          Live Guardian sharing is separate from device location permission and stays off until you explicitly opt in on the Live Guardian screen. Temporary movement data is cleared automatically when you stop sharing. Other drivers never see your name or exact location.
        </p>
        <div className="flex flex-wrap gap-2">
          {shareWithGuardian && (
            <button
              type="button"
              onClick={onStopGuardianSharing}
              className="h-9 px-3.5 rounded-md bg-[#E05252]/15 border border-[#E05252]/45 text-[#E05252] font-semibold"
            >
              Stop Sharing
            </button>
          )}
          <button
            type="button"
            onClick={onDeleteLocationData}
            className="h-9 px-3.5 rounded-md bg-[#1B1D1F] border border-[#E05252]/40 text-[#E05252] inline-flex items-center gap-1.5"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Delete Temporary Location Data</span>
          </button>
        </div>
      </section>

      {/* H. Account & Support */}
      <section className="bg-[#222426] border border-[#313438] rounded-lg p-5 space-y-4">
        <div className="flex items-center gap-2">
          <User className="h-4 w-4 text-[#F5D500]" />
          <h3 className="font-display text-sm font-semibold text-[#F4F4F0]">Account &amp; Preferences</h3>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="drv-name" className="block text-[#969B9A] mb-1">
              Display name (stored on this device only)
            </label>
            <input
              id="drv-name"
              type="text"
              value={profile.displayName}
              onChange={(e) => onUpdateProfile({ ...profile, displayName: e.target.value })}
              placeholder="Driver"
              className="w-full h-9 px-3 bg-[#101112] border border-[#34383C] rounded-md text-[#F4F4F0]"
            />
          </div>
          <div>
            <label htmlFor="drv-units" className="block text-[#969B9A] mb-1">
              Distance units
            </label>
            <select
              id="drv-units"
              value={profile.units}
              onChange={(e) => onUpdateProfile({ ...profile, units: e.target.value === 'mi' ? 'mi' : 'km' })}
              className="w-full h-9 px-3 bg-[#101112] border border-[#34383C] rounded-md text-[#F4F4F0]"
            >
              <option value="km">Kilometres (km)</option>
              <option value="mi">Miles (mi)</option>
            </select>
          </div>
        </div>
        <div className="pt-2 border-t border-[#2E3135]">
          <button
            type="button"
            onClick={() => onNavigate('help')}
            className="text-[#F5D500] hover:underline inline-flex items-center gap-1.5 font-medium"
          >
            <HelpCircle className="h-3.5 w-3.5" />
            <span>Help &amp; Support</span>
          </button>
        </div>
      </section>
    </div>
  );
};

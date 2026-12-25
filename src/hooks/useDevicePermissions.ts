import { useCallback, useEffect, useRef, useState } from 'react';

export type SimplePermissionState = 'prompt' | 'granted' | 'denied' | 'unsupported';

export interface NotificationPrefs {
  enabled: boolean;
  hazardAlerts: boolean;
  conflictWarnings: boolean;
  navigationUpdates: boolean;
}

export interface AudioPrefs {
  spokenInstructions: boolean;
  safetyAlertSounds: boolean;
  volumePct: number;
}

export interface DriverProfilePrefs {
  displayName: string;
  units: 'km' | 'mi';
}

export interface BluetoothDeviceState {
  supported: boolean;
  connected: boolean;
  deviceName: string | null;
  error: string | null;
}

export interface DriverSafetyNotification {
  id: string;
  category: 'verified' | 'caution' | 'conflict' | 'unassessed' | 'info';
  title: string;
  message: string;
  timestampMs: number;
}

interface SpeechRecognitionAlternativeLike {
  transcript?: string;
}

interface SpeechRecognitionResultLike {
  0?: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  results?: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  continuous: boolean;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

interface BluetoothNavigatorLike {
  requestDevice: (opts: { acceptAllDevices: boolean }) => Promise<{
    name?: string;
    gatt?: { disconnect?: () => void };
  }>;
}

const PREFS_STORAGE_KEY = 'roadshield_driver_prefs_v1';

function loadStoredPrefs(): {
  notifications: NotificationPrefs;
  audio: AudioPrefs;
  profile: DriverProfilePrefs;
} {
  try {
    const raw = localStorage.getItem(PREFS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as {
        notifications?: Partial<NotificationPrefs>;
        audio?: Partial<AudioPrefs>;
        profile?: Partial<DriverProfilePrefs>;
      };
      return {
        notifications: {
          enabled: Boolean(parsed.notifications?.enabled),
          hazardAlerts: parsed.notifications?.hazardAlerts ?? true,
          conflictWarnings: parsed.notifications?.conflictWarnings ?? true,
          navigationUpdates: parsed.notifications?.navigationUpdates ?? true,
        },
        audio: {
          spokenInstructions: parsed.audio?.spokenInstructions ?? true,
          safetyAlertSounds: parsed.audio?.safetyAlertSounds ?? true,
          volumePct:
            typeof parsed.audio?.volumePct === 'number'
              ? Math.max(0, Math.min(100, parsed.audio.volumePct))
              : 80,
        },
        profile: {
          displayName: typeof parsed.profile?.displayName === 'string' ? parsed.profile.displayName : '',
          units: parsed.profile?.units === 'mi' ? 'mi' : 'km',
        },
      };
    }
  } catch {
    // ignore storage errors
  }
  return {
    notifications: {
      enabled: false,
      hazardAlerts: true,
      conflictWarnings: true,
      navigationUpdates: true,
    },
    audio: {
      spokenInstructions: true,
      safetyAlertSounds: true,
      volumePct: 80,
    },
    profile: {
      displayName: '',
      units: 'km',
    },
  };
}

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

export function useDevicePermissions() {
  const initial = loadStoredPrefs();

  // Notifications
  const [notificationPermission, setNotificationPermission] = useState<SimplePermissionState>(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
    return Notification.permission === 'default' ? 'prompt' : Notification.permission;
  });
  const [notificationPrefs, setNotificationPrefs] = useState<NotificationPrefs>(initial.notifications);

  // Microphone (Voice commands — strictly on demand, never for audio playback)
  const micSupported =
    typeof window !== 'undefined' && Boolean(getSpeechRecognitionCtor());
  const [micPermission, setMicPermission] = useState<SimplePermissionState>(
    micSupported ? 'prompt' : 'unsupported',
  );
  const [micActive, setMicActive] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  // Camera (Optional hazard photo capture — strictly on demand)
  const cameraSupported =
    typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia);
  const [cameraPermission, setCameraPermission] = useState<SimplePermissionState>(
    cameraSupported ? 'prompt' : 'unsupported',
  );
  const [cameraError, setCameraError] = useState<string | null>(null);

  // Audio & Speaker (Independent of microphone!)
  const audioSupported = typeof window !== 'undefined' && 'speechSynthesis' in window;
  const [audioPrefs, setAudioPrefs] = useState<AudioPrefs>(initial.audio);

  // Bluetooth (Optional accessory connection — never mandatory)
  const btSupported =
    typeof navigator !== 'undefined' &&
    Boolean((navigator as unknown as { bluetooth?: BluetoothNavigatorLike }).bluetooth);
  const [bluetooth, setBluetooth] = useState<BluetoothDeviceState>({
    supported: btSupported,
    connected: false,
    deviceName: null,
    error: null,
  });
  const btDeviceRef = useRef<{ gatt?: { disconnect?: () => void } } | null>(null);

  // Profile & units
  const [profile, setProfile] = useState<DriverProfilePrefs>(initial.profile);

  // Persist simple non-sensitive driver preferences only
  useEffect(() => {
    try {
      localStorage.setItem(
        PREFS_STORAGE_KEY,
        JSON.stringify({ notifications: notificationPrefs, audio: audioPrefs, profile }),
      );
    } catch {
      // ignore quota errors
    }
  }, [notificationPrefs, audioPrefs, profile]);

  // Passive permission status query (never prompts user!)
  useEffect(() => {
    if (!navigator.permissions?.query) return;
    const watchPerm = (
      name: PermissionName,
      setter: (s: SimplePermissionState) => void,
    ) => {
      navigator.permissions
        .query({ name })
        .then((status) => {
          setter(status.state === 'prompt' ? 'prompt' : status.state);
          status.onchange = () => {
            setter(status.state === 'prompt' ? 'prompt' : status.state);
          };
        })
        .catch(() => {
          // Some browsers do not expose certain permission queries
        });
    };

    if (micSupported) watchPerm('microphone' as PermissionName, setMicPermission);
    if (cameraSupported) watchPerm('camera' as PermissionName, setCameraPermission);
    if (typeof window !== 'undefined' && 'Notification' in window) {
      watchPerm('notifications' as PermissionName, setNotificationPermission);
    }
  }, [micSupported, cameraSupported]);

  // Request notifications permission just-in-time
  const requestNotificationPermission = useCallback(async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setNotificationPermission('unsupported');
      return false;
    }
    if (Notification.permission === 'denied') {
      setNotificationPermission('denied');
      return false;
    }
    try {
      const result = await Notification.requestPermission();
      const mapped: SimplePermissionState = result === 'default' ? 'prompt' : result;
      setNotificationPermission(mapped);
      if (result === 'granted') {
        setNotificationPrefs((p) => ({ ...p, enabled: true }));
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }, []);

  const sendSafetyNotification = useCallback(
    (title: string, body: string, kind: 'hazard' | 'conflict' | 'navigation') => {
      if (notificationPermission !== 'granted' || !notificationPrefs.enabled) return;
      if (kind === 'hazard' && !notificationPrefs.hazardAlerts) return;
      if (kind === 'conflict' && !notificationPrefs.conflictWarnings) return;
      if (kind === 'navigation' && !notificationPrefs.navigationUpdates) return;
      try {
        new Notification(title, { body, tag: `roadshield-${kind}` });
      } catch {
        // ignore browser notification failures
      }
    },
    [notificationPermission, notificationPrefs],
  );

  // Stop voice recognition cleanly
  const stopVoiceInput = useCallback(() => {
    try {
      recognitionRef.current?.stop();
    } catch {
      // ignore stop errors
    }
    recognitionRef.current = null;
    setMicActive(false);
  }, []);

  // Start one-shot voice command ONLY on explicit user click
  const startVoiceInput = useCallback(
    (onTranscript: (text: string) => void) => {
      setMicError(null);
      const Ctor = getSpeechRecognitionCtor();
      if (!Ctor) {
        setMicPermission('unsupported');
        setMicError('Voice input is not supported in this browser. Please type instead.');
        return;
      }
      if (micPermission === 'denied') {
        setMicError('Microphone access is blocked. Allow it in your browser settings to use voice search.');
        return;
      }
      stopVoiceInput();
      try {
        const rec = new Ctor();
        rec.lang = navigator.language || 'en-US';
        rec.interimResults = false;
        rec.maxAlternatives = 1;
        rec.continuous = false;

        rec.onresult = (evt) => {
          const text = evt.results?.[0]?.[0]?.transcript?.trim();
          if (text) onTranscript(text);
          setMicPermission('granted');
        };
        rec.onerror = (evt) => {
          if (evt.error === 'not-allowed' || evt.error === 'service-not-allowed') {
            setMicPermission('denied');
            setMicError('Microphone access was denied. You can continue using text search.');
          } else if (evt.error && evt.error !== 'no-speech' && evt.error !== 'aborted') {
            setMicError('Could not capture voice right now. Please try typing instead.');
          }
          setMicActive(false);
        };
        rec.onend = () => {
          setMicActive(false);
          recognitionRef.current = null;
        };

        recognitionRef.current = rec;
        setMicActive(true);
        rec.start();
      } catch {
        setMicActive(false);
        setMicError('Voice input could not start. Please type instead.');
      }
    },
    [micPermission, stopVoiceInput],
  );

  useEffect(() => {
    return () => {
      stopVoiceInput();
    };
  }, [stopVoiceInput]);

  // Request camera permission ONLY when user explicitly tests/opens camera capture
  const requestCameraCheck = useCallback(async (): Promise<boolean> => {
    setCameraError(null);
    if (!cameraSupported) {
      setCameraPermission('unsupported');
      setCameraError('Camera access is not available on this device. You can upload an existing photo.');
      return false;
    }
    if (cameraPermission === 'denied') {
      setCameraError('Camera access is blocked in your browser settings. You can still upload an existing photo.');
      return false;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      stream.getTracks().forEach((t) => t.stop());
      setCameraPermission('granted');
      return true;
    } catch {
      setCameraPermission('denied');
      setCameraError('Camera permission was denied. You can still upload an existing photo instead.');
      return false;
    }
  }, [cameraSupported, cameraPermission]);

  // Spoken playback using device speaker (NO microphone permission!)
  const speakText = useCallback(
    (text: string, force = false) => {
      if (!audioSupported) return;
      if (!force && !audioPrefs.spokenInstructions) return;
      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(text);
        utter.volume = Math.max(0, Math.min(1, audioPrefs.volumePct / 100));
        utter.rate = 1.0;
        window.speechSynthesis.speak(utter);
      } catch {
        // ignore speech synthesis failures
      }
    },
    [audioSupported, audioPrefs.spokenInstructions, audioPrefs.volumePct],
  );

  // Optional Bluetooth accessory pairing (ONLY on explicit click)
  const connectBluetoothAccessory = useCallback(async () => {
    const bt = (navigator as unknown as { bluetooth?: BluetoothNavigatorLike }).bluetooth;
    if (!bt) {
      setBluetooth({
        supported: false,
        connected: false,
        deviceName: null,
        error: 'Bluetooth accessories are not supported in this browser.',
      });
      return;
    }
    try {
      const dev = await bt.requestDevice({ acceptAllDevices: true });
      btDeviceRef.current = dev;
      setBluetooth({
        supported: true,
        connected: true,
        deviceName: dev.name || 'Paired Accessory',
        error: null,
      });
    } catch {
      setBluetooth((prev) => ({
        ...prev,
        connected: false,
        error: 'No accessory was selected or Bluetooth pairing was cancelled.',
      }));
    }
  }, []);

  const disconnectBluetoothAccessory = useCallback(() => {
    try {
      btDeviceRef.current?.gatt?.disconnect?.();
    } catch {
      // ignore disconnect errors
    }
    btDeviceRef.current = null;
    setBluetooth((prev) => ({
      ...prev,
      connected: false,
      deviceName: null,
      error: null,
    }));
  }, []);

  return {
    notificationPermission,
    notificationPrefs,
    setNotificationPrefs,
    requestNotificationPermission,
    sendSafetyNotification,
    micSupported,
    micPermission,
    micActive,
    micError,
    startVoiceInput,
    stopVoiceInput,
    cameraSupported,
    cameraPermission,
    cameraError,
    requestCameraCheck,
    audioSupported,
    audioPrefs,
    setAudioPrefs,
    speakText,
    bluetooth,
    connectBluetoothAccessory,
    disconnectBluetoothAccessory,
    profile,
    setProfile,
  };
}

import { useCallback, useEffect, useRef, useState } from 'react';
import { distanceMetres } from '../engine/guardianConflictEngine';

export type LocationPermissionState =
  | 'checking'
  | 'unsupported'
  | 'prompt'
  | 'granted'
  | 'denied';

export type TrackingState = 'idle' | 'active' | 'paused' | 'stopped' | 'error';

export interface LiveGpsFix {
  lat: number;
  lng: number;
  accuracyM: number;
  /** Null when device/browser cannot report a reliable heading */
  headingDeg: number | null;
  /** Null when device/browser cannot report speed */
  speedMps: number | null;
  timestampMs: number;
  isStale: boolean;
  isPoorAccuracy: boolean;
  isJumpFlagged: boolean;
}

const PREF_AUTO_RESUME_KEY = 'roadshield_gps_auto_resume_v1';
const POOR_ACCURACY_THRESHOLD_M = 45;
const STALE_AFTER_MS = 12_000;
const JUMP_MAX_SPEED_MPS = 55; // ~198 km/h sanity guard

export function useLiveLocation() {
  const [supported] = useState<boolean>(
    () => typeof navigator !== 'undefined' && 'geolocation' in navigator,
  );
  const [permissionState, setPermissionState] = useState<LocationPermissionState>(() =>
    typeof navigator !== 'undefined' && 'geolocation' in navigator ? 'checking' : 'unsupported',
  );
  const [trackingState, setTrackingState] = useState<TrackingState>('idle');
  const [fix, setFix] = useState<LiveGpsFix | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);
  const [fixAgeSec, setFixAgeSec] = useState<number | null>(null);
  // Strictly OFF by default! Device GPS permission NEVER auto-enables Guardian sharing.
  const [shareWithGuardian, setShareWithGuardian] = useState<boolean>(false);
  const [autoResumePref, setAutoResumePref] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(PREF_AUTO_RESUME_KEY) === 'true';
    } catch {
      return false;
    }
  });

  const watchIdRef = useRef<number | null>(null);
  const lastValidFixRef = useRef<LiveGpsFix | null>(null);
  const hasAutoResumedRef = useRef<boolean>(false);

  const clearWatcher = useCallback(() => {
    if (watchIdRef.current !== null && typeof navigator !== 'undefined' && 'geolocation' in navigator) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
  }, []);

  const handlePosition = useCallback((pos: GeolocationPosition) => {
    const c = pos.coords;
    const nowMs = Date.now();
    const tsMs = Number.isFinite(pos.timestamp) && pos.timestamp > 0 ? pos.timestamp : nowMs;
    const accuracyM = Number.isFinite(c.accuracy) ? Math.round(c.accuracy) : 999;

    // Treat heading & speed as null when unavailable or invalid
    const rawSpeed = c.speed;
    const speedMps =
      rawSpeed !== null && Number.isFinite(rawSpeed) && rawSpeed >= 0 ? rawSpeed : null;
    const rawHeading = c.heading;
    const headingDeg =
      rawHeading !== null &&
      Number.isFinite(rawHeading) &&
      rawHeading >= 0 &&
      rawHeading <= 360 &&
      (speedMps === null || speedMps >= 0.8) // Stationary GPS compass heading is unreliable
        ? rawHeading
        : null;

    let isJumpFlagged = false;
    const prev = lastValidFixRef.current;
    if (prev) {
      const dtSec = Math.max(0.25, (tsMs - prev.timestampMs) / 1000);
      const jumpM = distanceMetres([prev.lat, prev.lng], [c.latitude, c.longitude]);
      if (jumpM > 80 && jumpM / dtSec > JUMP_MAX_SPEED_MPS) {
        isJumpFlagged = true;
      }
    }

    const nextFix: LiveGpsFix = {
      lat: c.latitude,
      lng: c.longitude,
      accuracyM,
      headingDeg,
      speedMps,
      timestampMs: tsMs,
      isStale: nowMs - tsMs > STALE_AFTER_MS,
      isPoorAccuracy: accuracyM > POOR_ACCURACY_THRESHOLD_M,
      isJumpFlagged,
    };

    if (!isJumpFlagged) {
      lastValidFixRef.current = nextFix;
    }
    setFix(nextFix);
    setFixAgeSec(Math.max(0, Math.round((nowMs - tsMs) / 1000)));
    setLastError(
      isJumpFlagged
        ? 'Flagged a sudden GPS location jump — verifying next reading before trusting movement.'
        : nextFix.isPoorAccuracy
        ? `GPS accuracy is low (±${accuracyM} m). Warnings use widened uncertainty margins.`
        : null,
    );
    setTrackingState('active');
    setPermissionState('granted');
  }, []);

  const handleGeoError = useCallback(
    (err: GeolocationPositionError) => {
      if (err.code === err.PERMISSION_DENIED) {
        clearWatcher();
        setPermissionState('denied');
        setTrackingState('stopped');
        setShareWithGuardian(false);
        setLastError(
          'Location permission denied. Open your browser site settings (lock icon in the address bar) to allow Location access if you wish to use Live GPS.',
        );
      } else if (err.code === err.POSITION_UNAVAILABLE) {
        setTrackingState('error');
        setLastError(
          'Device GPS position is currently unavailable. Check device location services or move outdoors for a clearer signal.',
        );
      } else if (err.code === err.TIMEOUT) {
        setTrackingState('error');
        setLastError(
          'GPS reading timed out before acquiring a fix. Retrying automatically while tracking remains active.',
        );
      } else {
        setTrackingState('error');
        setLastError('Unable to retrieve device location.');
      }
    },
    [clearWatcher],
  );

  const startWatch = useCallback(() => {
    if (!supported) {
      setPermissionState('unsupported');
      setLastError('This browser or device does not support the Geolocation API.');
      return;
    }
    clearWatcher();
    setLastError(null);
    setTrackingState('active');
    watchIdRef.current = navigator.geolocation.watchPosition(handlePosition, handleGeoError, {
      enableHighAccuracy: true,
      timeout: 12000,
      maximumAge: 2000,
    });
  }, [supported, clearWatcher, handlePosition, handleGeoError]);

  // Check browser permission status WITHOUT prompting the user!
  useEffect(() => {
    if (!supported) return;
    let statusObj: PermissionStatus | null = null;
    let mounted = true;

    const inspect = async () => {
      try {
        if (!navigator.permissions?.query) {
          if (mounted) setPermissionState('prompt');
          return;
        }
        statusObj = await navigator.permissions.query({ name: 'geolocation' as PermissionName });
        if (!mounted) return;
        const mapState = (s: PermissionState): LocationPermissionState =>
          s === 'granted' ? 'granted' : s === 'denied' ? 'denied' : 'prompt';
        const next = mapState(statusObj.state);
        setPermissionState(next);

        if (next === 'granted' && autoResumePref && !hasAutoResumedRef.current) {
          hasAutoResumedRef.current = true;
          startWatch();
        }

        statusObj.onchange = () => {
          if (!mounted || !statusObj) return;
          const updated = mapState(statusObj.state);
          setPermissionState(updated);
          if (updated === 'denied') {
            clearWatcher();
            setTrackingState('stopped');
            setShareWithGuardian(false);
            setLastError(
              'Location permission was revoked in browser settings. Live tracking and Guardian sharing stopped.',
            );
          } else if (updated === 'granted') {
            setLastError(null);
          }
        };
      } catch {
        if (mounted) setPermissionState('prompt');
      }
    };

    void inspect();
    return () => {
      mounted = false;
      if (statusObj) statusObj.onchange = null;
    };
  }, [supported, autoResumePref, startWatch, clearWatcher]);

  // Cleanly stop watcher on unmount
  useEffect(() => () => clearWatcher(), [clearWatcher]);

  // Update fix age & stale flag every 2 seconds without fabricating movement
  useEffect(() => {
    const id = window.setInterval(() => {
      if (!fix) {
        setFixAgeSec(null);
        return;
      }
      const ageMs = Date.now() - fix.timestampMs;
      setFixAgeSec(Math.max(0, Math.round(ageMs / 1000)));
      if (ageMs > STALE_AFTER_MS && !fix.isStale) {
        setFix((prev) => (prev ? { ...prev, isStale: true } : prev));
      }
    }, 2000);
    return () => window.clearInterval(id);
  }, [fix]);

  const enableLocation = useCallback(() => {
    if (permissionState === 'denied') {
      // Never re-prompt after denial — explain settings instead
      setLastError(
        'Location access is blocked by browser settings. Click the site-info icon beside the address bar, change Location to "Allow", then refresh or click Resume.',
      );
      return;
    }
    try {
      window.localStorage.setItem(PREF_AUTO_RESUME_KEY, 'true');
      setAutoResumePref(true);
    } catch {
      // ignore storage errors
    }
    startWatch();
  }, [permissionState, startWatch]);

  const pauseTracking = useCallback(() => {
    clearWatcher();
    setTrackingState('paused');
    setShareWithGuardian(false);
  }, [clearWatcher]);

  const resumeTracking = useCallback(() => {
    if (permissionState === 'denied') {
      setLastError(
        'Cannot resume while browser Location permission is denied. Enable it in browser site settings first.',
      );
      return;
    }
    startWatch();
  }, [permissionState, startWatch]);

  const stopTracking = useCallback(() => {
    clearWatcher();
    setTrackingState('stopped');
    setShareWithGuardian(false);
    try {
      window.localStorage.setItem(PREF_AUTO_RESUME_KEY, 'false');
      setAutoResumePref(false);
    } catch {
      // ignore
    }
  }, [clearWatcher]);

  const deleteLocationData = useCallback(() => {
    clearWatcher();
    lastValidFixRef.current = null;
    setFix(null);
    setFixAgeSec(null);
    setTrackingState('idle');
    setShareWithGuardian(false);
    setLastError(null);
    try {
      window.localStorage.removeItem(PREF_AUTO_RESUME_KEY);
      setAutoResumePref(false);
    } catch {
      // ignore
    }
  }, [clearWatcher]);

  return {
    supported,
    permissionState,
    trackingState,
    fix,
    fixAgeSec,
    lastError,
    shareWithGuardian,
    setShareWithGuardian,
    autoResumePref,
    enableLocation,
    pauseTracking,
    resumeTracking,
    stopTracking,
    deleteLocationData,
  };
}

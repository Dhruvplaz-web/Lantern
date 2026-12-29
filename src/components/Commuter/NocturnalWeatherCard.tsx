/**
 * SurakshitPath - Nocturnal Weather & Visibility HUD
 *
 * - Refreshes weather every 10 minutes, after moving > 500m, and when returning to foreground
 * - Never shows fabricated fallback numbers when offline or on request error:
 *   displays "Old" / "Offline" badge on stale cached readings, or honest unavailable "--" state
 * - Cleans up all intervals and DOM listeners on unmount
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  CloudMoon,
  Droplets,
  Wind,
  Gauge,
  Sparkles,
  ChevronDown,
  RefreshCw,
  ShieldCheck,
  X,
  CloudRain,
  CloudFog,
  Sun,
  WifiOff,
  AlertTriangle
} from 'lucide-react';

import {
  fetchLiveIndiaWeather,
  WeatherTelemetry,
  WEATHER_REFRESH_INTERVAL_MS,
  WEATHER_MOVEMENT_THRESHOLD_METERS
} from '../../services/weatherService';
import { useMovementThresholdCoords } from '../../utils/movementThreshold';

export type WeatherMode = 'clear' | 'rain' | 'fog';

export interface WeatherRiskProfile {
  mode: WeatherMode;
  lightingMultiplier: number;
  scorePenalty: number;
  description: string;
}

export const WEATHER_PROFILES: Record<WeatherMode, WeatherRiskProfile> = {
  clear: {
    mode: 'clear',
    lightingMultiplier: 1.0,
    scorePenalty: 0,
    description: 'Optimal visibility & starlight illumination.'
  },
  rain: {
    mode: 'rain',
    lightingMultiplier: 0.75,
    scorePenalty: 12,
    description: 'Monsoon Downpour: Wet asphalt puddle glare reduces illumination by 25%.'
  },
  fog: {
    mode: 'fog',
    lightingMultiplier: 0.65,
    scorePenalty: 18,
    description: 'Dense Winter Fog: Streetlamp penetration drops by 35%.'
  }
};

export interface NocturnalWeatherCardProps {
  compact?: boolean;
  activeWeatherMode?: WeatherMode;
  onWeatherModeChange?: (mode: WeatherMode, profile: WeatherRiskProfile) => void;
  currentCoordinates?: [number, number];
}

export const NocturnalWeatherCard: React.FC<NocturnalWeatherCardProps> = ({
  compact = false,
  activeWeatherMode = 'clear',
  onWeatherModeChange,
  currentCoordinates
}) => {
  const [isExpanded, setIsExpanded] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [currentMode, setCurrentMode] = useState<WeatherMode>(activeWeatherMode);
  const [liveWeather, setLiveWeather] = useState<WeatherTelemetry | null>(null);
  const [isOffline, setIsOffline] = useState<boolean>(
    typeof navigator !== 'undefined' && navigator.onLine === false
  );

  const containerRef = useRef<HTMLDivElement>(null);
  const isMountedRef = useRef<boolean>(true);
  const lastForegroundTriggerRef = useRef<number>(0);

  // Anchor coordinates strictly by > 500m movement
  const anchoredCoords = useMovementThresholdCoords(
    currentCoordinates,
    WEATHER_MOVEMENT_THRESHOLD_METERS
  );
  const anchoredCoordsRef = useRef<[number, number]>(anchoredCoords);
  anchoredCoordsRef.current = anchoredCoords;

  const refreshWeather = useCallback(async (coords: [number, number], force: boolean) => {
    setIsRefreshing(true);
    try {
      const data = await fetchLiveIndiaWeather(coords, { force });
      if (!isMountedRef.current) return;
      setLiveWeather(data);
      setIsOffline(data.isOffline);
    } finally {
      if (isMountedRef.current) {
        setIsRefreshing(false);
      }
    }
  }, []);

  // Track unmount cleanly
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // Load initial weather & refresh whenever user moves > 500m
  useEffect(() => {
    void refreshWeather(anchoredCoords, true);
  }, [anchoredCoords[0], anchoredCoords[1], refreshWeather]);

  // 10-minute periodic refresh + foreground & connectivity listeners with full cleanup
  useEffect(() => {
    const intervalId = setInterval(() => {
      void refreshWeather(anchoredCoordsRef.current, true);
    }, WEATHER_REFRESH_INTERVAL_MS);

    const handleForegroundReturn = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const now = Date.now();
      if (now - lastForegroundTriggerRef.current < 1500) return;
      lastForegroundTriggerRef.current = now;
      void refreshWeather(anchoredCoordsRef.current, true);
    };

    const handleVisibilityChange = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        handleForegroundReturn();
      }
    };

    const handleOffline = () => {
      if (!isMountedRef.current) return;
      setIsOffline(true);
      setLiveWeather(prev =>
        prev
          ? { ...prev, isLive: false, isStale: true, isOffline: true, errorReason: 'Offline' }
          : prev
      );
    };

    const handleOnline = () => {
      if (!isMountedRef.current) return;
      setIsOffline(false);
      void refreshWeather(anchoredCoordsRef.current, true);
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('focus', handleForegroundReturn);
      window.addEventListener('online', handleOnline);
      window.addEventListener('offline', handleOffline);
    }

    return () => {
      clearInterval(intervalId);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('focus', handleForegroundReturn);
        window.removeEventListener('online', handleOnline);
        window.removeEventListener('offline', handleOffline);
      }
    };
  }, [refreshWeather]);

  // ESC and outside-click popup dismissal
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isExpanded) {
        setIsExpanded(false);
      }
    };
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsExpanded(false);
      }
    };

    if (isExpanded) {
      window.addEventListener('keydown', handleKeyDown);
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isExpanded]);

  const handleManualRefresh = (e: React.MouseEvent) => {
    e.stopPropagation();
    setCurrentMode('clear');
    void refreshWeather(anchoredCoordsRef.current, true);
  };

  const handleSetWeatherMode = (mode: WeatherMode) => {
    setCurrentMode(mode);
    onWeatherModeChange?.(mode, WEATHER_PROFILES[mode]);
  };

  // Simulation overlay applies only when user explicitly selects Rain or Fog simulation; Clear displays real liveWeather
  const isSimulated = currentMode !== 'clear';
  const displayedTemp = isSimulated
    ? currentMode === 'rain'
      ? 20
      : 17
    : liveWeather?.tempCelsius ?? null;
  const displayedFeels = isSimulated
    ? currentMode === 'rain'
      ? 19
      : 16
    : liveWeather?.feelsLikeCelsius ?? null;
  const displayedVis = isSimulated
    ? currentMode === 'rain'
      ? 2.2
      : 1.2
    : liveWeather?.visibilityKm ?? null;
  const displayedGrip = isSimulated
    ? currentMode === 'rain'
      ? 62
      : 82
    : liveWeather?.roadGripPercent ?? null;
  const displayedPrecip = isSimulated
    ? currentMode === 'rain'
      ? 88
      : 20
    : liveWeather?.precipitationRiskPercent ?? null;
  const displayedHumidity = liveWeather?.humidityPercent ?? null;
  const displayedWind = liveWeather?.windSpeedKmh ?? null;
  const displayedMoon = liveWeather?.lunarIlluminationPercent ?? null;

  const isDataOld = Boolean(!isSimulated && (isOffline || liveWeather?.isStale || liveWeather?.isOffline));
  const hasRealData = Boolean(liveWeather && liveWeather.tempCelsius !== null);

  const statusLine = isSimulated
    ? `Simulated · ${WEATHER_PROFILES[currentMode].description}`
    : !liveWeather
      ? isRefreshing
        ? 'Loading live weather...'
        : 'Weather unavailable'
      : isDataOld
        ? liveWeather.lastUpdated
          ? `${isOffline || liveWeather.isOffline ? 'Offline' : 'Request failed'} · Old data (Last updated ${liveWeather.lastUpdated})`
          : `${isOffline || liveWeather.isOffline ? 'Offline' : 'Request failed'} · Weather unavailable`
        : liveWeather.lastUpdated
          ? `Last updated ${liveWeather.lastUpdated}`
          : 'Live Open-Meteo';

  const compactPillLabel = isSimulated
    ? `${displayedTemp}°C (${currentMode === 'rain' ? 'Sim Rain' : 'Sim Fog'})`
    : displayedTemp !== null
      ? `${displayedTemp}°C${isDataOld ? ' (Old)' : ''}`
      : isOffline
        ? 'Offline'
        : isRefreshing
          ? '...'
          : 'N/A';

  return (
    <div ref={containerRef} style={{ position: 'relative', display: 'inline-block' }}>
      {compact ? (
        <button
          type="button"
          onClick={() => setIsExpanded(!isExpanded)}
          className="btn-civic"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            padding: '6px 12px',
            background: isDataOld
              ? 'rgba(245, 158, 11, 0.14)'
              : isExpanded
                ? 'rgba(96, 165, 250, 0.16)'
                : 'rgba(255, 255, 255, 0.06)',
            border: isDataOld
              ? '1px solid rgba(245, 158, 11, 0.45)'
              : isExpanded
                ? '1px solid var(--haven-blue, #60a5fa)'
                : '1px solid var(--border-subtle)',
            borderRadius: 'var(--radius-full)',
            fontSize: '11px',
            fontWeight: 700,
            color: isDataOld ? '#fcd34d' : 'var(--text-primary)',
            cursor: 'pointer',
            transition: 'all 0.15s ease'
          }}
          title={statusLine}
          aria-expanded={isExpanded}
          aria-label="Live Nocturnal Weather Telemetry"
        >
          {isDataOld ? <WifiOff size={13} color="#fbbf24" /> : <CloudMoon size={14} color="var(--haven-blue, #60a5fa)" />}
          <span>{compactPillLabel}</span>
        </button>
      ) : (
        <button
          type="button"
          onClick={() => setIsExpanded(!isExpanded)}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            padding: '6px 14px',
            backgroundColor: 'rgba(15, 23, 42, 0.88)',
            backdropFilter: 'blur(16px)',
            border: isDataOld ? '1px solid rgba(245, 158, 11, 0.5)' : '1px solid rgba(255, 255, 255, 0.12)',
            borderRadius: '9999px',
            boxShadow: '0 8px 24px rgba(0, 0, 0, 0.45)',
            color: '#ffffff',
            cursor: 'pointer',
            transition: 'all 0.2s cubic-bezier(0.16, 1, 0.3, 1)',
            outline: 'none'
          }}
          title={statusLine}
          aria-expanded={isExpanded}
          aria-label="Live Nocturnal Weather Telemetry"
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            {isDataOld ? <WifiOff size={15} color="#fbbf24" /> : <CloudMoon size={16} color="var(--haven-blue, #60a5fa)" />}
            <span style={{ fontWeight: 800, fontSize: '13px', color: '#ffffff' }}>
              {displayedTemp !== null ? `${displayedTemp}°C` : '--°C'}
            </span>
            <span style={{ fontSize: '11px', color: isDataOld ? '#fcd34d' : 'rgba(255, 255, 255, 0.75)', fontWeight: 600 }}>
              {isDataOld ? (hasRealData ? 'Old data' : 'Offline') : liveWeather?.lastUpdated ? `Updated ${liveWeather.lastUpdated}` : 'Loading'}
            </span>
          </div>

          <span style={{ width: '3px', height: '3px', borderRadius: '50%', backgroundColor: 'rgba(255, 255, 255, 0.3)' }} />

          <span style={{ fontSize: '11px', color: 'var(--safe-emerald, #34d399)', fontWeight: 700 }}>
            {displayedVis !== null ? `${displayedVis}km Vis` : '-- Vis'}
          </span>

          <span style={{ width: '3px', height: '3px', borderRadius: '50%', backgroundColor: 'rgba(255, 255, 255, 0.3)' }} />

          <span style={{ fontSize: '11px', color: 'var(--accent-amber, #fbbf24)', fontWeight: 700 }}>
            {displayedGrip !== null ? `${displayedGrip}% Grip` : '-- Grip'}
          </span>

          <ChevronDown
            size={13}
            style={{
              transform: isExpanded ? 'rotate(180deg)' : 'none',
              transition: 'transform 0.2s ease',
              color: 'rgba(255, 255, 255, 0.6)'
            }}
          />
        </button>
      )}

      {isExpanded && (
        <div
          style={{
            position: 'absolute',
            top: 'calc(100% + 8px)',
            right: 0,
            width: '320px',
            backgroundColor: 'rgba(15, 23, 42, 0.94)',
            backdropFilter: 'blur(20px)',
            border: '1px solid rgba(255, 255, 255, 0.14)',
            borderRadius: '14px',
            padding: '14px 16px',
            boxShadow: '0 16px 40px rgba(0, 0, 0, 0.6)',
            zIndex: 2000,
            animation: 'slideUp 0.18s cubic-bezier(0.16, 1, 0.3, 1)',
            color: '#ffffff'
          }}
        >
          {/* Card Header */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <div
                style={{
                  width: '30px',
                  height: '30px',
                  borderRadius: '8px',
                  backgroundColor: isDataOld ? 'rgba(245, 158, 11, 0.18)' : 'rgba(96, 165, 250, 0.15)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: isDataOld ? '#fbbf24' : 'var(--haven-blue, #60a5fa)'
                }}
              >
                {isDataOld ? <WifiOff size={17} /> : <CloudMoon size={18} />}
              </div>
              <div>
                <div style={{ fontSize: '13px', fontWeight: 800, color: '#ffffff', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <span>Live Nocturnal Weather</span>
                  {isDataOld && (
                    <span style={{ fontSize: '9px', fontWeight: 800, padding: '1px 5px', borderRadius: '4px', backgroundColor: 'rgba(245, 158, 11, 0.2)', color: '#fcd34d', border: '1px solid rgba(245, 158, 11, 0.45)' }}>
                      {hasRealData ? 'OLD' : 'OFFLINE'}
                    </span>
                  )}
                </div>
                <div style={{ fontSize: '10px', color: isDataOld ? '#fcd34d' : 'rgba(255, 255, 255, 0.65)' }}>
                  {statusLine}
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
              <button
                type="button"
                onClick={handleManualRefresh}
                disabled={isRefreshing}
                style={{
                  padding: '4px 6px',
                  background: 'transparent',
                  border: 'none',
                  color: 'rgba(255, 255, 255, 0.6)',
                  cursor: 'pointer'
                }}
                title="Refresh live weather"
                aria-label="Refresh weather sensors"
              >
                <RefreshCw size={13} className={isRefreshing ? 'animate-spin' : ''} />
              </button>

              <button
                type="button"
                onClick={() => setIsExpanded(false)}
                style={{
                  padding: '4px',
                  background: 'transparent',
                  border: 'none',
                  color: 'rgba(255, 255, 255, 0.6)',
                  cursor: 'pointer'
                }}
                aria-label="Close weather flyout"
              >
                <X size={15} />
              </button>
            </div>
          </div>

          {isDataOld && !isSimulated && (
            <div
              style={{
                backgroundColor: 'rgba(245, 158, 11, 0.14)',
                border: '1px solid rgba(245, 158, 11, 0.4)',
                borderRadius: '8px',
                padding: '7px 10px',
                marginBottom: '10px',
                fontSize: '10px',
                color: '#fde68a',
                display: 'flex',
                alignItems: 'center',
                gap: '6px'
              }}
            >
              <AlertTriangle size={13} color="#fbbf24" style={{ flexShrink: 0 }} />
              <span>
                {hasRealData
                  ? `Showing older cached reading from ${liveWeather?.lastUpdated || 'earlier'} (${liveWeather?.errorReason || 'offline'}).`
                  : `${isOffline ? 'Offline' : 'Weather request failed'} — no cached live reading available.`}
              </span>
            </div>
          )}

          {/* Weather & Monsoon Night Risk Simulation Switcher */}
          <div style={{
            display: 'flex',
            backgroundColor: 'rgba(0, 0, 0, 0.4)',
            padding: '3px',
            borderRadius: '8px',
            marginBottom: '12px',
            gap: '3px',
            border: '1px solid rgba(255, 255, 255, 0.08)'
          }}>
            <button
              type="button"
              onClick={() => handleSetWeatherMode('clear')}
              style={{
                flex: 1,
                padding: '5px 4px',
                fontSize: '10px',
                fontWeight: 800,
                borderRadius: '6px',
                border: currentMode === 'clear' ? '1px solid rgba(96, 165, 250, 0.5)' : '1px solid transparent',
                cursor: 'pointer',
                backgroundColor: currentMode === 'clear' ? 'rgba(59, 130, 246, 0.25)' : 'transparent',
                color: currentMode === 'clear' ? '#93c5fd' : 'rgba(255, 255, 255, 0.6)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '4px'
              }}
              title="Live weather telemetry without simulated hazard penalties"
            >
              <Sun size={11} />
              <span>Live / Clear</span>
            </button>
            <button
              type="button"
              onClick={() => handleSetWeatherMode('rain')}
              style={{
                flex: 1,
                padding: '5px 4px',
                fontSize: '10px',
                fontWeight: 800,
                borderRadius: '6px',
                border: currentMode === 'rain' ? '1px solid rgba(16, 185, 129, 0.5)' : '1px solid transparent',
                cursor: 'pointer',
                backgroundColor: currentMode === 'rain' ? 'rgba(16, 185, 129, 0.25)' : 'transparent',
                color: currentMode === 'rain' ? '#6ee7b7' : 'rgba(255, 255, 255, 0.6)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '4px'
              }}
              title="Simulate Monsoon Downpour penalty (-25% street lighting)"
            >
              <CloudRain size={11} />
              <span>Sim Rain</span>
            </button>
            <button
              type="button"
              onClick={() => handleSetWeatherMode('fog')}
              style={{
                flex: 1,
                padding: '5px 4px',
                fontSize: '10px',
                fontWeight: 800,
                borderRadius: '6px',
                border: currentMode === 'fog' ? '1px solid rgba(245, 158, 11, 0.5)' : '1px solid transparent',
                cursor: 'pointer',
                backgroundColor: currentMode === 'fog' ? 'rgba(245, 158, 11, 0.25)' : 'transparent',
                color: currentMode === 'fog' ? '#fcd34d' : 'rgba(255, 255, 255, 0.6)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '4px'
              }}
              title="Simulate Winter Fog penalty (-35% streetlight penetration)"
            >
              <CloudFog size={11} />
              <span>Sim Fog</span>
            </button>
          </div>

          {/* Key Metric Grid */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '6px', marginBottom: '12px' }}>
            <div
              style={{
                backgroundColor: 'rgba(255, 255, 255, 0.04)',
                border: '1px solid rgba(255, 255, 255, 0.08)',
                borderRadius: '8px',
                padding: '8px 6px',
                textAlign: 'center'
              }}
            >
              <div style={{ fontSize: '9px', fontWeight: 700, color: 'rgba(255, 255, 255, 0.6)', textTransform: 'uppercase' }}>
                NIGHT TEMP
              </div>
              <div style={{ fontSize: '15px', fontWeight: 800, color: '#ffffff', marginTop: '2px' }}>
                {displayedTemp !== null ? `${displayedTemp}°C` : '--'}
              </div>
              <div style={{ fontSize: '9px', color: 'rgba(255, 255, 255, 0.5)' }}>
                {displayedFeels !== null ? `Feels ${displayedFeels}°C` : 'Unavailable'}
              </div>
            </div>

            <div
              style={{
                backgroundColor: 'rgba(255, 255, 255, 0.04)',
                border: '1px solid rgba(255, 255, 255, 0.08)',
                borderRadius: '8px',
                padding: '8px 6px',
                textAlign: 'center'
              }}
            >
              <div style={{ fontSize: '9px', fontWeight: 700, color: 'rgba(255, 255, 255, 0.6)', textTransform: 'uppercase' }}>
                VISIBILITY
              </div>
              <div style={{ fontSize: '15px', fontWeight: 800, color: 'var(--safe-emerald, #34d399)', marginTop: '2px' }}>
                {displayedVis !== null ? `${displayedVis} km` : '--'}
              </div>
              <div style={{ fontSize: '9px', color: 'var(--safe-emerald, #34d399)' }}>
                {displayedVis !== null ? (displayedVis >= 5 ? 'Clear' : 'Reduced') : 'Unavailable'}
              </div>
            </div>

            <div
              style={{
                backgroundColor: 'rgba(255, 255, 255, 0.04)',
                border: '1px solid rgba(255, 255, 255, 0.08)',
                borderRadius: '8px',
                padding: '8px 6px',
                textAlign: 'center'
              }}
            >
              <div style={{ fontSize: '9px', fontWeight: 700, color: 'rgba(255, 255, 255, 0.6)', textTransform: 'uppercase' }}>
                ROAD GRIP
              </div>
              <div style={{ fontSize: '15px', fontWeight: 800, color: 'var(--accent-amber, #fbbf24)', marginTop: '2px' }}>
                {displayedGrip !== null ? `${displayedGrip}%` : '--'}
              </div>
              <div style={{ fontSize: '9px', color: 'rgba(255, 255, 255, 0.5)' }}>
                {displayedGrip !== null ? (displayedGrip >= 80 ? 'Dry Surface' : 'Low Traction') : 'Unavailable'}
              </div>
            </div>
          </div>

          {/* Meteorological Attributes */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', fontSize: '11px', marginBottom: '10px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: 'rgba(255, 255, 255, 0.8)' }}>
              <Droplets size={13} color="var(--haven-blue, #60a5fa)" />
              <span>Humidity: <strong>{displayedHumidity !== null ? `${displayedHumidity}%` : '--'}</strong></span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: 'rgba(255, 255, 255, 0.8)' }}>
              <Wind size={13} color="var(--safe-emerald, #34d399)" />
              <span>Wind: <strong>{displayedWind !== null ? `${displayedWind} km/h` : '--'}</strong></span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: 'rgba(255, 255, 255, 0.8)' }}>
              <Sparkles size={13} color="var(--accent-amber, #fbbf24)" />
              <span>Moonlight: <strong>{displayedMoon !== null ? `${displayedMoon}%` : '--'}</strong></span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: 'rgba(255, 255, 255, 0.8)' }}>
              <Gauge size={13} color="var(--safe-emerald, #34d399)" />
              <span>Precip: <strong>{displayedPrecip !== null ? `${displayedPrecip}%` : '--'}</strong></span>
            </div>
          </div>

          {/* Safe Travel Advisory */}
          <div
            style={{
              backgroundColor: isDataOld ? 'rgba(245, 158, 11, 0.1)' : 'rgba(16, 185, 129, 0.1)',
              border: isDataOld ? '1px solid rgba(245, 158, 11, 0.25)' : '1px solid rgba(16, 185, 129, 0.25)',
              borderRadius: '8px',
              padding: '8px 10px',
              fontSize: '11px',
              color: 'rgba(255, 255, 255, 0.9)',
              lineHeight: 1.4,
              display: 'flex',
              alignItems: 'flex-start',
              gap: '6px'
            }}
          >
            <ShieldCheck size={14} color={isDataOld ? '#fbbf24' : 'var(--safe-emerald, #34d399)'} style={{ flexShrink: 0, marginTop: '2px' }} />
            <span>
              <strong>Advisory:</strong>{' '}
              {isSimulated
                ? WEATHER_PROFILES[currentMode].description
                : liveWeather?.advisoryText || 'Waiting for live weather telemetry.'}
            </span>
          </div>
        </div>
      )}
    </div>
  );
};

export default NocturnalWeatherCard;

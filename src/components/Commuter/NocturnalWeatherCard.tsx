/**
 * Lantern - Pune Nocturnal Weather & Night Visibility Floating HUD
 * 
 * Elegant Windows Fluent Acrylic floating weather chip designed for maps:
 * - Ultra-compact resting pill (Temperature, Sky, Visibility, Road Grip)
 * - Click-to-expand acrylic telemetry card (Humidity, Wind, Lunar Phase, Advisory)
 * - Auto-close on click-outside & ESC key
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
import { hasMovedBeyondMeters } from '../../utils/movementThreshold';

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
  const anchorRef = useRef<[number, number] | null>(currentCoordinates ? [currentCoordinates[0], currentCoordinates[1]] : null);
  const [anchoredCoords, setAnchoredCoords] = useState<[number, number] | null>(
    currentCoordinates ? [currentCoordinates[0], currentCoordinates[1]] : null
  );
  const anchoredCoordsRef = useRef<[number, number] | null>(anchoredCoords);
  anchoredCoordsRef.current = anchoredCoords;
  const lastForegroundTriggerRef = useRef<number>(0);

  // Only re-anchor coordinates after moving strictly > 500 m
  useEffect(() => {
    if (!currentCoordinates) {
      anchorRef.current = null;
      setAnchoredCoords(null);
      return;
    }
    if (!anchorRef.current || hasMovedBeyondMeters(anchorRef.current, currentCoordinates, WEATHER_MOVEMENT_THRESHOLD_METERS)) {
      const next: [number, number] = [currentCoordinates[0], currentCoordinates[1]];
      anchorRef.current = next;
      setAnchoredCoords(next);
    }
  }, [currentCoordinates?.[0], currentCoordinates?.[1]]);

  const syncWeather = useCallback(async (coords: [number, number] | null, force: boolean) => {
    if (!coords) return;
    setIsRefreshing(true);
    try {
      const data = await fetchLiveIndiaWeather(coords, { force });
      if (!isMountedRef.current) return;
      setLiveWeather(data);
      setIsOffline(Boolean(data.isOffline));
    } finally {
      if (isMountedRef.current) setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // Load initial weather & refresh after > 500 m movement (respects in-flight dedup & 429 backoff)
  useEffect(() => {
    if (!anchoredCoords) {
      setLiveWeather(null);
      return;
    }
    void syncWeather(anchoredCoords, true);
  }, [anchoredCoords?.[0], anchoredCoords?.[1], syncWeather]);

  // 10-minute refresh + foreground return + online/offline listeners with cleanup
  useEffect(() => {
    const interval = setInterval(() => {
      if (anchoredCoordsRef.current) {
        void syncWeather(anchoredCoordsRef.current, true);
      }
    }, WEATHER_REFRESH_INTERVAL_MS);

    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      const now = Date.now();
      if (now - lastForegroundTriggerRef.current < 1500) return;
      lastForegroundTriggerRef.current = now;
      if (anchoredCoordsRef.current) {
        void syncWeather(anchoredCoordsRef.current, true);
      }
    };
    const onFocus = () => {
      const now = Date.now();
      if (now - lastForegroundTriggerRef.current < 1500) return;
      lastForegroundTriggerRef.current = now;
      if (anchoredCoordsRef.current) {
        void syncWeather(anchoredCoordsRef.current, true);
      }
    };
    const onOffline = () => {
      if (!isMountedRef.current) return;
      setIsOffline(true);
      setLiveWeather(prev =>
        prev ? { ...prev, isLive: false, isStale: true, isOffline: true, errorReason: 'Offline' } : prev
      );
    };
    const onOnline = () => {
      if (!isMountedRef.current) return;
      setIsOffline(false);
      if (anchoredCoordsRef.current) {
        void syncWeather(anchoredCoordsRef.current, true);
      }
    };

    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onFocus);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [syncWeather]);

  // Handle ESC key and outside click to dismiss popup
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

  const handleRefresh = async (e: React.MouseEvent) => {
    e.stopPropagation();
    setCurrentMode('clear');
    await syncWeather(anchoredCoordsRef.current, true);
  };

  const handleSetWeatherMode = (mode: WeatherMode) => {
    setCurrentMode(mode);
    const profile = WEATHER_PROFILES[mode];
    onWeatherModeChange?.(mode, profile);
  };

  const isSimulated = currentMode !== 'clear';
  const hasRealReading = Boolean(liveWeather && (liveWeather.isLive || (liveWeather.isStale && liveWeather.fetchedAt)));
  const isDataOld = Boolean(!isSimulated && (isOffline || liveWeather?.isStale || liveWeather?.isOffline));
  const weather: WeatherTelemetry = liveWeather || {
    tempCelsius: 0,
    feelsLikeCelsius: 0,
    conditionText: isOffline ? 'Offline · Weather unavailable' : 'Weather unavailable',
    visibilityKm: 0,
    roadGripPercent: 0,
    precipitationRiskPercent: 0,
    humidityPercent: 0,
    windSpeedKmh: 0,
    lunarPhase: 'Unknown',
    lunarIlluminationPercent: 0,
    advisoryText: isOffline
      ? 'Offline — no cached weather reading available.'
      : anchoredCoords
        ? 'Waiting for live weather reading.'
        : 'Select a location to check current weather conditions.',
    lastUpdated: isOffline ? 'Offline' : 'Unavailable',
    fetchedAt: null,
    isLive: false,
    isStale: true,
    isOffline,
  };
  const lastRefreshed = isSimulated
    ? `Simulated scenario (${currentMode === 'rain' ? 'Monsoon' : 'Winter Fog'})`
    : isDataOld
      ? hasRealReading
        ? `${isOffline || weather.isOffline ? 'Offline' : 'Request failed'} · Old data (Last updated ${weather.lastUpdated})`
        : `${isOffline || weather.isOffline ? 'Offline' : 'Request failed'} · Weather unavailable`
      : weather.isLive
        ? `Last updated ${weather.lastUpdated}`
        : weather.lastUpdated;

  return (
    <div ref={containerRef} style={{ position: 'relative', display: 'inline-block' }}>
      {/* Resting Weather Button: Header Compact Cloud Button OR Map Pill */}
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
            background: isExpanded ? 'rgba(96, 165, 250, 0.16)' : 'rgba(255, 255, 255, 0.06)',
            border: isExpanded ? '1px solid var(--haven-blue, #60a5fa)' : '1px solid var(--border-subtle)',
            borderRadius: 'var(--radius-full)',
            fontSize: '11px',
            fontWeight: 700,
            color: 'var(--text-primary)',
            cursor: 'pointer',
            transition: 'all 0.15s ease'
          }}
          title={hasRealReading ? `Weather: ${weather.tempCelsius}°C ${weather.conditionText}${isDataOld ? ' (Old data)' : ''}` : 'Weather unavailable'}
          aria-expanded={isExpanded}
          aria-label="Live Weather Telemetry"
        >
          {isOffline ? (
            <WifiOff size={13} color="#fca5a5" />
          ) : isDataOld && hasRealReading ? (
            <AlertTriangle size={13} color="#fbbf24" />
          ) : (
            <CloudMoon size={14} color="var(--haven-blue, #60a5fa)" />
          )}
          <span>{hasRealReading ? `${weather.tempCelsius}°C` : '--°C'}</span>
          {isDataOld && (
            <span style={{ fontSize: '9px', color: isOffline ? '#fca5a5' : '#fde68a', fontWeight: 800 }}>
              {isOffline ? 'OFFLINE' : 'OLD'}
            </span>
          )}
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
            border: '1px solid rgba(255, 255, 255, 0.12)',
            borderRadius: '9999px',
            boxShadow: '0 8px 24px rgba(0, 0, 0, 0.45)',
            color: '#ffffff',
            cursor: 'pointer',
            transition: 'all 0.2s cubic-bezier(0.16, 1, 0.3, 1)',
            outline: 'none'
          }}
          title="Click to view Live Nocturnal Weather & Road Grip Details"
          aria-expanded={isExpanded}
          aria-label="Live Nocturnal Weather Telemetry"
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <CloudMoon size={16} color="var(--haven-blue, #60a5fa)" />
            <span style={{ fontWeight: 800, fontSize: '13px', color: '#ffffff' }}>
              {hasRealReading ? `${weather.tempCelsius}°C` : '--°C'}
            </span>
            <span style={{ fontSize: '11px', color: 'rgba(255, 255, 255, 0.75)', fontWeight: 600 }}>
              {hasRealReading ? weather.conditionText : (isOffline ? 'Offline' : 'Unavailable')}
            </span>
          </div>

          <span style={{ width: '3px', height: '3px', borderRadius: '50%', backgroundColor: 'rgba(255, 255, 255, 0.3)' }} />

          <span style={{ fontSize: '11px', color: 'var(--safe-emerald, #34d399)', fontWeight: 700 }}>
            {hasRealReading ? `${weather.visibilityKm}km Vis` : '-- Vis'}
          </span>

          <span style={{ width: '3px', height: '3px', borderRadius: '50%', backgroundColor: 'rgba(255, 255, 255, 0.3)' }} />

          <span style={{ fontSize: '11px', color: 'var(--accent-amber, #fbbf24)', fontWeight: 700 }}>
            {hasRealReading ? `${weather.roadGripPercent}% Grip` : '-- Grip'}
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

      {/* Expanded Acrylic Flyout Telemetry Card */}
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
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <div
                style={{
                  width: '30px',
                  height: '30px',
                  borderRadius: '8px',
                  backgroundColor: 'rgba(96, 165, 250, 0.15)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: 'var(--haven-blue, #60a5fa)'
                }}
              >
                <CloudMoon size={18} />
              </div>
              <div>
                <div style={{ fontSize: '13px', fontWeight: 800, color: '#ffffff' }}>
                  Live Nocturnal Weather
                </div>
                <div style={{ fontSize: '10px', color: 'rgba(255, 255, 255, 0.6)' }}>
                  {lastRefreshed}
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
              <button
                type="button"
                onClick={handleRefresh}
                disabled={isRefreshing}
                style={{
                  padding: '4px 6px',
                  background: 'transparent',
                  border: 'none',
                  color: 'rgba(255, 255, 255, 0.6)',
                  cursor: 'pointer'
                }}
                title="Refresh live sensors"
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

          {/* IDEA 2: Weather & Monsoon Night Risk Simulation Switcher */}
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
              title="Standard Clear Night: Normal illumination & dry road surface"
            >
              <Sun size={11} />
              <span>Clear Sky</span>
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
              title="Monsoon Downpour: -25% street lighting, slick asphalt risk multiplier"
            >
              <CloudRain size={11} />
              <span>Monsoon</span>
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
              title="Dense Winter Fog: -35% streetlight penetration, increased threat penalty"
            >
              <CloudFog size={11} />
              <span>Winter Fog</span>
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
                {hasRealReading ? `${weather.tempCelsius}°C` : '--°C'}
              </div>
              <div style={{ fontSize: '9px', color: 'rgba(255, 255, 255, 0.5)' }}>
                {hasRealReading ? `Feels ${weather.feelsLikeCelsius}°C` : 'Unavailable'}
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
                {hasRealReading ? `${weather.visibilityKm} km` : '--'}
              </div>
              <div style={{ fontSize: '9px', color: hasRealReading ? 'var(--safe-emerald, #34d399)' : 'rgba(255, 255, 255, 0.5)' }}>
                {hasRealReading ? (weather.visibilityKm < 5 ? 'Reduced' : 'Clear') : 'Unavailable'}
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
                {hasRealReading ? `${weather.roadGripPercent}%` : '--'}
              </div>
              <div style={{ fontSize: '9px', color: 'rgba(255, 255, 255, 0.5)' }}>
                {hasRealReading ? (weather.roadGripPercent < 70 ? 'Wet / Low' : 'Est. Grip') : 'Unavailable'}
              </div>
            </div>
          </div>

          {/* Meteorological Attributes */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', fontSize: '11px', marginBottom: '10px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: 'rgba(255, 255, 255, 0.8)' }}>
              <Droplets size={13} color="var(--haven-blue, #60a5fa)" />
              <span>Humidity: <strong>{hasRealReading ? `${weather.humidityPercent}%` : '--'}</strong></span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: 'rgba(255, 255, 255, 0.8)' }}>
              <Wind size={13} color="var(--safe-emerald, #34d399)" />
              <span>Wind: <strong>{hasRealReading ? `${weather.windSpeedKmh} km/h` : '--'}</strong></span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: 'rgba(255, 255, 255, 0.8)' }}>
              <Sparkles size={13} color="var(--accent-amber, #fbbf24)" />
              <span>Moonlight: <strong>{hasRealReading ? `${weather.lunarIlluminationPercent}%` : '--'}</strong></span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: 'rgba(255, 255, 255, 0.8)' }}>
              <Gauge size={13} color="var(--safe-emerald, #34d399)" />
              <span>Precip: <strong>{hasRealReading ? `${weather.precipitationRiskPercent}%` : '--'}</strong></span>
            </div>
          </div>

          {/* Safe Travel Advisory */}
          <div
            style={{
              backgroundColor: 'rgba(16, 185, 129, 0.1)',
              border: '1px solid rgba(16, 185, 129, 0.25)',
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
            <ShieldCheck size={14} color="var(--safe-emerald, #34d399)" style={{ flexShrink: 0, marginTop: '2px' }} />
            <span>
              <strong>Night Advisory:</strong> {weather.advisoryText}
            </span>
          </div>
        </div>
      )}
    </div>
  );
};

export default NocturnalWeatherCard;

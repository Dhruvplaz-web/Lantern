import React, { useEffect, useState } from 'react';
import { Clock } from 'lucide-react';

interface LiveDeviceClockProps {
  compact?: boolean;
}

export function formatDeviceClockTime(date: Date): string {
  return date.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  });
}

/**
 * Ticking clock displaying the user's live device local time.
 * Cleans up its interval timer on unmount.
 */
export const LiveDeviceClock: React.FC<LiveDeviceClockProps> = ({ compact = false }) => {
  const [now, setNow] = useState<Date>(() => new Date());

  useEffect(() => {
    const timer = setInterval(() => {
      setNow(new Date());
    }, 1000);

    return () => {
      clearInterval(timer);
    };
  }, []);

  const formattedTime = formatDeviceClockTime(now);

  return (
    <div
      data-testid="live-device-clock"
      aria-label={`Current local time ${formattedTime}`}
      title={`Device local time: ${formattedTime}`}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '5px',
        padding: compact ? '4px 8px' : '5px 10px',
        borderRadius: 'var(--radius-full, 9999px)',
        backgroundColor: 'rgba(255, 255, 255, 0.05)',
        border: '1px solid var(--border-subtle, rgba(255, 255, 255, 0.12))',
        fontSize: '11px',
        fontWeight: 700,
        color: 'var(--text-primary, #e2e8f0)',
        whiteSpace: 'nowrap',
        flexShrink: 0
      }}
    >
      <Clock size={12} color="var(--safe-emerald, #10b981)" />
      <span className="mono-num">{formattedTime}</span>
    </div>
  );
};

export default LiveDeviceClock;

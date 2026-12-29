import React, { useMemo } from 'react';
import { encode } from 'uqr';

/**
 * Generates an SVG path string for a QR code strictly in browser memory.
 * Never call external QR image APIs — live share links carry a private
 * `#shareId.viewKey` fragment that must never leave the device.
 */
export function buildQrSvgPath(value: string): { size: number; path: string } | null {
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 2048) return null;
  const qr = encode(trimmed, { ecc: 'M', border: 2 });
  const parts: string[] = [];
  for (let y = 0; y < qr.size; y++) {
    const row = qr.data[y];
    for (let x = 0; x < qr.size; x++) {
      if (row[x]) {
        parts.push(`M${x},${y}h1v1h-1z`);
      }
    }
  }
  return { size: qr.size, path: parts.join('') };
}

interface ShareQrCodeProps {
  value: string;
}

export const ShareQrCode: React.FC<ShareQrCodeProps> = ({ value }) => {
  const matrix = useMemo(() => {
    try {
      return buildQrSvgPath(value);
    } catch {
      return null;
    }
  }, [value]);

  if (!matrix) return null;

  return (
    <div
      data-testid="share-qr-container"
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: '8px',
        padding: '12px',
        borderRadius: '12px',
        backgroundColor: 'var(--surface-elevated)',
        border: '1px solid var(--border-subtle)',
        marginBottom: '12px',
      }}
    >
      <div
        style={{
          backgroundColor: '#ffffff',
          padding: '8px',
          borderRadius: '8px',
          lineHeight: 0,
        }}
      >
        <svg
          role="img"
          aria-label="QR code for private live location link"
          width="168"
          height="168"
          viewBox={`0 0 ${matrix.size} ${matrix.size}`}
          shapeRendering="crispEdges"
        >
          <rect width={matrix.size} height={matrix.size} fill="#ffffff" />
          <path d={matrix.path} fill="#111827" />
        </svg>
      </div>
      <div style={{ fontSize: '11px', color: 'var(--text-muted)', textAlign: 'center', lineHeight: 1.4 }}>
        Scan with your guardian&apos;s camera to open the live link directly. Generated on this device — the secret link is never sent to a QR server.
      </div>
    </div>
  );
};

export default ShareQrCode;

/**
 * Cross-tab live bridge connecting the /kavach 3D Concept Explorer simulator
 * to the main Surakshit Path web app on the same origin via BroadcastChannel.
 *
 * Strictly labeled SIMULATED — never pretends real Bluetooth hardware is paired.
 */

export type KavachBridgeMessage =
  | { type: 'connect_sim' }
  | { type: 'disconnect_sim' }
  | { type: 'panic_sos'; reason: string }
  | { type: 'clasp_opened'; reason: string }
  | { type: 'connection_lost'; reason: string }
  | { type: 'lux_update'; lux: number };

const CHANNEL_NAME = 'surakshit-kavach-live-bridge-v1';

let sharedChannel: BroadcastChannel | null = null;

function getChannel(): BroadcastChannel | null {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return null;
  if (!sharedChannel) {
    try {
      sharedChannel = new BroadcastChannel(CHANNEL_NAME);
    } catch {
      return null;
    }
  }
  return sharedChannel;
}

export function broadcastKavachEvent(msg: KavachBridgeMessage): boolean {
  const ch = getChannel();
  if (!ch) return false;
  try {
    ch.postMessage(msg);
    return true;
  } catch {
    return false;
  }
}

export function subscribeKavachBridge(onMessage: (msg: KavachBridgeMessage) => void): () => void {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return () => {};
  let ch: BroadcastChannel | null = null;
  try {
    ch = new BroadcastChannel(CHANNEL_NAME);
    const handler = (e: MessageEvent) => {
      if (e.data && typeof e.data.type === 'string') {
        onMessage(e.data as KavachBridgeMessage);
      }
    };
    ch.addEventListener('message', handler);
    return () => {
      ch?.removeEventListener('message', handler);
      ch?.close();
    };
  } catch {
    return () => {};
  }
}

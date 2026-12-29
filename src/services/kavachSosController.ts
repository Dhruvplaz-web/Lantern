/**
 * Kavach panic button SOS controller (Batch 1).
 *
 * - Runs globally (not tied to LanternHardwareCockpit being open).
 * - On panic signal: 5-second countdown with vibration where supported.
 * - Duplicate presses while active are ignored (no duplicate countdowns/alerts).
 * - After countdown:
 *   - Active live share -> calls locationShareService.setSos(true).
 *     Shows 'sent' ONLY if setSos(true) resolves true.
 *     Otherwise shows 'retrying' ("Not sent yet") and retries every 5 seconds.
 *   - No active live share -> 'no_active_share' (states no one has been alerted).
 * - "I'm safe" calls locationShareService.setSos(false) when a share is active.
 * - Never claims police are messaged or alerts were delivered unless confirmed.
 */
import { locationShareService } from './locationShareService';
import { safeVibrate } from '../utils/haptics';

export type KavachSosPhase =
  | 'idle'
  | 'countdown'
  | 'sending'
  | 'sent'
  | 'retrying'
  | 'no_active_share'
  | 'clearing';

export type KavachTriggerKind = 'panic' | 'clasp_opened' | 'connection_lost';

export interface KavachSosState {
  phase: KavachSosPhase;
  secondsLeft: number;
  attempts: number;
  isSharingActive: boolean;
  clearError: string | null;
  triggerReason: string | null;
  triggerKind: KavachTriggerKind | null;
}

export interface KavachShareAdapter {
  isActive: () => boolean;
  setSos: (active: boolean) => Promise<boolean>;
}

export interface KavachBleAdapter {
  addAlertListener: (
    cb: (type: 'hostile_decoupling' | 'hardware_squeeze_sos' | 'dark_corridor_detected', data?: unknown) => void
  ) => () => void;
}

export const KAVACH_COUNTDOWN_SECONDS = 5;
export const KAVACH_CONNECTION_LOST_SECONDS = 15;
export const KAVACH_RETRY_INTERVAL_MS = 5000;

type Listener = (state: KavachSosState) => void;

const INITIAL_STATE: KavachSosState = {
  phase: 'idle',
  secondsLeft: KAVACH_COUNTDOWN_SECONDS,
  attempts: 0,
  isSharingActive: false,
  clearError: null,
  triggerReason: null,
  triggerKind: null,
};

const defaultShareAdapter: KavachShareAdapter = {
  isActive: () => locationShareService.getSession().isActive,
  setSos: (active) => locationShareService.setSos(active),
};

export class KavachSosController {
  private state: KavachSosState = { ...INITIAL_STATE };
  private listeners = new Set<Listener>();
  private countdownTimer: ReturnType<typeof setInterval> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private share: KavachShareAdapter;
  private vibrate: (pattern: number | number[]) => boolean;
  private runToken = 0;

  constructor(
    share: KavachShareAdapter = defaultShareAdapter,
    vibrate: (pattern: number | number[]) => boolean = safeVibrate
  ) {
    this.share = share;
    this.vibrate = vibrate;
  }

  public getState(): KavachSosState {
    return { ...this.state };
  }

  public subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit() {
    const snap = this.getState();
    this.listeners.forEach(fn => fn(snap));
  }

  private update(patch: Partial<KavachSosState>) {
    this.state = { ...this.state, ...patch };
    this.emit();
  }

  private clearTimers() {
    if (this.countdownTimer) {
      clearInterval(this.countdownTimer);
      this.countdownTimer = null;
    }
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
  }

  /**
   * Starts the countdown for a Kavach event.
   * Ignored if an alert flow is already active so repeated events never duplicate countdowns or alerts.
   */
  private startCountdown(seconds: number, kind: KavachTriggerKind, reason: string): boolean {
    if (this.state.phase !== 'idle') {
      return false;
    }

    this.clearTimers();
    this.runToken += 1;
    const token = this.runToken;

    this.update({
      phase: 'countdown',
      secondsLeft: seconds,
      attempts: 0,
      isSharingActive: this.share.isActive(),
      clearError: null,
      triggerReason: reason,
      triggerKind: kind,
    });

    this.vibrate([300, 150, 300]);

    this.countdownTimer = setInterval(() => {
      if (token !== this.runToken || this.state.phase !== 'countdown') {
        this.clearTimers();
        return;
      }
      const next = this.state.secondsLeft - 1;
      if (next <= 0) {
        if (this.countdownTimer) {
          clearInterval(this.countdownTimer);
          this.countdownTimer = null;
        }
        this.update({ secondsLeft: 0, isSharingActive: this.share.isActive() });
        void this.attemptSend(token);
      } else {
        this.update({ secondsLeft: next, isSharingActive: this.share.isActive() });
        this.vibrate(120);
      }
    }, 1000);

    return true;
  }

  /** Panic button held for 2s -> 5-second countdown. */
  public triggerPanic(reason = 'Kavach panic button pressed'): boolean {
    return this.startCountdown(KAVACH_COUNTDOWN_SECONDS, 'panic', reason);
  }

  /** Breakaway clasp physically opened -> 5-second countdown. */
  public triggerClaspOpened(reason = 'Breakaway clasp opened'): boolean {
    return this.startCountdown(KAVACH_COUNTDOWN_SECONDS, 'clasp_opened', reason);
  }

  /** Device went silent (out of range or flat battery) -> 15-second "Are you safe?" countdown. */
  public triggerConnectionLost(reason = 'Connection to your Kavach was lost'): boolean {
    return this.startCountdown(KAVACH_CONNECTION_LOST_SECONDS, 'connection_lost', reason);
  }

  /** Cancels the countdown or dismisses the inactive-share prompt without sending any alert. */
  public cancel(): void {
    if (this.state.phase === 'countdown' || this.state.phase === 'no_active_share') {
      this.runToken += 1;
      this.clearTimers();
      this.vibrate(0);
      this.state = { ...INITIAL_STATE };
      this.emit();
    }
  }

  /** Manually retries sending immediately when in 'retrying' state. */
  public retryNow(): void {
    if (this.state.phase !== 'retrying') return;
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    void this.attemptSend(this.runToken);
  }

  private async attemptSend(token: number): Promise<void> {
    if (token !== this.runToken) return;

    if (!this.share.isActive()) {
      this.clearTimers();
      this.update({
        phase: 'no_active_share',
        isSharingActive: false,
      });
      return;
    }

    const nextAttempts = this.state.attempts + 1;
    this.update({
      phase: 'sending',
      attempts: nextAttempts,
      isSharingActive: true,
      clearError: null,
    });

    let ok = false;
    try {
      ok = await this.share.setSos(true);
    } catch {
      ok = false;
    }

    if (token !== this.runToken) return;

    if (!this.share.isActive()) {
      this.clearTimers();
      this.update({
        phase: 'no_active_share',
        isSharingActive: false,
      });
      return;
    }

    if (ok) {
      this.clearTimers();
      this.update({ phase: 'sent', isSharingActive: true, clearError: null });
      this.vibrate([200, 100, 200]);
    } else {
      this.update({ phase: 'retrying', isSharingActive: true });
      this.retryTimer = setTimeout(() => {
        this.retryTimer = null;
        void this.attemptSend(token);
      }, KAVACH_RETRY_INTERVAL_MS);
    }
  }

  /**
   * "I'm safe" — clears the active SOS on the server with setSos(false).
   * If clearing fails while a share is active, keeps the state visible with an error message.
   */
  public async markSafe(): Promise<boolean> {
    const prevPhase = this.state.phase;
    if (prevPhase === 'idle') return true;
    if (prevPhase === 'countdown' || prevPhase === 'no_active_share') {
      this.cancel();
      return true;
    }

    this.runToken += 1;
    const token = this.runToken;
    this.clearTimers();
    this.vibrate(0);

    if (!this.share.isActive()) {
      this.state = { ...INITIAL_STATE };
      this.emit();
      return true;
    }

    this.update({ phase: 'clearing', clearError: null });

    let cleared = false;
    try {
      cleared = await this.share.setSos(false);
    } catch {
      cleared = false;
    }

    if (token !== this.runToken) return false;

    if (cleared) {
      this.state = { ...INITIAL_STATE };
      this.emit();
      return true;
    }

    this.update({
      phase: prevPhase === 'sent' ? 'sent' : 'retrying',
      clearError: 'Could not clear the alert on the server yet. Check your connection and try again.',
    });
    return false;
  }

  /** Subscribes to the BLE bridge so panic presses, clasp opens, and lost connections work even when the hardware screen is closed. */
  public attachToBleBridge(bridge: KavachBleAdapter): () => void {
    return bridge.addAlertListener((type, data) => {
      if (type === 'hardware_squeeze_sos') {
        this.triggerPanic('Kavach panic button pressed');
      } else if (type === 'hostile_decoupling') {
        const source = (data as { source?: string } | undefined)?.source;
        if (source === 'clasp_opened') {
          this.triggerClaspOpened('Breakaway clasp opened');
        } else {
          this.triggerConnectionLost('Connection to your Kavach was lost');
        }
      }
    });
  }

  /** Resets controller state and clears timers (for tests/unmount cleanup). */
  public reset(): void {
    this.runToken += 1;
    this.clearTimers();
    this.state = { ...INITIAL_STATE };
    this.emit();
  }
}

export const kavachSosController = new KavachSosController();

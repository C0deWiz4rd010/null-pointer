export const easeOutCubic = (t: number): number => 1 - (1 - t) ** 3;

export const easeInOutQuad = (t: number): number => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

/** 0 -> 1 -> 0 over t in [0, 1]; used for lunges and flashes. */
export const pulse = (t: number): number => Math.sin(Math.PI * Math.min(1, Math.max(0, t)));

/**
 * Frame-rate independent exponential smoothing: moves `current` toward `target`.
 * `rate` is roughly "1 / seconds to cover ~63% of the distance".
 */
export function damp(current: number, target: number, rate: number, dtSeconds: number): number {
  const k = 1 - Math.exp(-rate * Math.max(0, dtSeconds));
  const next = current + (target - current) * k;
  return Math.abs(target - next) < 0.01 ? target : next;
}

export interface Tween {
  /** Total length in ms. */
  duration: number;
  /** Called every frame with eased progress in [0, 1]. */
  update: (t: number) => void;
  onDone?: () => void;
  ease?: (t: number) => number;
  /** Internal elapsed time. */
  elapsed: number;
}

/** Tiny tween runner; the renderer ticks it once per frame. */
export class TweenPool {
  private tweens: Tween[] = [];

  get size(): number {
    return this.tweens.length;
  }

  add(duration: number, update: (t: number) => void, onDone?: () => void, ease: (t: number) => number = (t) => t): void {
    if (duration <= 0) {
      update(1);
      onDone?.();
      return;
    }
    this.tweens.push({ duration, update, onDone, ease, elapsed: 0 });
  }

  tick(dtMs: number): void {
    if (this.tweens.length === 0) return;
    const finished: Tween[] = [];
    for (const tw of this.tweens) {
      tw.elapsed += dtMs;
      const raw = Math.min(1, tw.elapsed / tw.duration);
      try {
        tw.update(tw.ease ? tw.ease(raw) : raw);
      } catch (error) {
        // Thrown into the ticker, one broken tween would freeze the whole board.
        console.error(error);
        finished.push(tw);
        continue;
      }
      if (raw >= 1) finished.push(tw);
    }
    if (finished.length > 0) {
      this.tweens = this.tweens.filter((tw) => !finished.includes(tw));
      for (const tw of finished) tw.onDone?.();
    }
  }

  /**
   * Jumps every tween to its end and runs its cleanup, so nothing half-finished stays on screen.
   * The end of a tween may start others (a bolt that lands): they are finished as well.
   */
  finishAll(): void {
    for (let round = 0; round < 20 && this.tweens.length > 0; round += 1) {
      const pending = this.tweens;
      this.tweens = [];
      for (const tw of pending) {
        tw.update(tw.ease ? tw.ease(1) : 1);
        tw.onDone?.();
      }
    }
  }
}

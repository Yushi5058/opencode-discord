/**
 * Delays the idle card after the last session goes idle.
 *
 * Showing "X is idle" the instant a response finishes is noisy; users often
 * start the next prompt seconds later. `richPresence.idleAfterSeconds` holds
 * the idle card back, and any new activity cancels the pending transition.
 */

export interface IdleSchedulerOptions {
  /** Delay before `onIdle` fires; `<= 0` fires synchronously. */
  delayMs: number
  onIdle: () => void
  setTimeoutImpl?: typeof setTimeout
  clearTimeoutImpl?: typeof clearTimeout
}

export class IdleScheduler {
  private timer: ReturnType<typeof setTimeout> | null = null
  private readonly delayMs: number
  private readonly onIdle: () => void
  private readonly setTimeoutImpl: typeof setTimeout
  private readonly clearTimeoutImpl: typeof clearTimeout

  constructor(options: IdleSchedulerOptions) {
    this.delayMs = Number.isFinite(options.delayMs) ? Math.max(0, options.delayMs) : 0
    this.onIdle = options.onIdle
    this.setTimeoutImpl = options.setTimeoutImpl ?? setTimeout
    this.clearTimeoutImpl = options.clearTimeoutImpl ?? clearTimeout
  }

  /** Schedules the idle transition, replacing any pending one. */
  schedule(): void {
    this.cancel()
    if (this.delayMs <= 0) {
      this.onIdle()
      return
    }
    this.timer = this.setTimeoutImpl(() => {
      this.timer = null
      this.onIdle()
    }, this.delayMs)
    this.timer.unref?.()
  }

  cancel(): void {
    if (!this.timer) return
    this.clearTimeoutImpl(this.timer)
    this.timer = null
  }

  stop(): void {
    this.cancel()
  }

  isPending(): boolean {
    return this.timer !== null
  }
}

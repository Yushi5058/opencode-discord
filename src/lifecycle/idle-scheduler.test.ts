import { describe, expect, test } from "bun:test"
import { IdleScheduler } from "./idle-scheduler"

function harness(delayMs: number) {
  const timers = new Map<number, () => void>()
  let timerId = 0
  let fired = 0

  const scheduler = new IdleScheduler({
    delayMs,
    onIdle: () => {
      fired++
    },
    setTimeoutImpl: ((fn: () => void) => {
      const id = ++timerId
      timers.set(id, fn)
      return id
    }) as unknown as typeof setTimeout,
    clearTimeoutImpl: ((id: number) => {
      timers.delete(id)
    }) as unknown as typeof clearTimeout,
  })

  return {
    scheduler,
    get fired() {
      return fired
    },
    get pending() {
      return scheduler.isPending()
    },
    advance() {
      for (const fn of [...timers.values()]) fn()
      timers.clear()
    },
  }
}

describe("IdleScheduler", () => {
  test("fires after the configured delay", () => {
    const h = harness(5000)
    h.scheduler.schedule()

    expect(h.fired).toBe(0)
    expect(h.pending).toBe(true)

    h.advance()
    expect(h.fired).toBe(1)
    expect(h.pending).toBe(false)
  })

  test("activity cancels a pending idle transition", () => {
    const h = harness(5000)
    h.scheduler.schedule()
    h.scheduler.cancel()

    expect(h.pending).toBe(false)
    h.advance()
    expect(h.fired).toBe(0)
  })

  test("rescheduling replaces the pending timer instead of stacking", () => {
    const h = harness(5000)
    h.scheduler.schedule()
    h.scheduler.schedule()

    h.advance()
    expect(h.fired).toBe(1)
  })

  test("a zero delay fires synchronously", () => {
    const h = harness(0)
    h.scheduler.schedule()

    expect(h.fired).toBe(1)
    expect(h.pending).toBe(false)
  })

  test("negative and non-finite delays are clamped to immediate", () => {
    expect(() => {
      const h = harness(-100)
      h.scheduler.schedule()
      expect(h.fired).toBe(1)
    }).not.toThrow()

    const h = harness(Number.NaN)
    h.scheduler.schedule()
    expect(h.fired).toBe(1)
  })

  test("stop clears a pending timer", () => {
    const h = harness(5000)
    h.scheduler.schedule()
    h.scheduler.stop()

    expect(h.pending).toBe(false)
    h.advance()
    expect(h.fired).toBe(0)
  })
})

import { describe, expect, test } from "bun:test"
import { DEFAULT_BUTTONS, getConfig } from "./config"

function rich(options: Parameters<typeof getConfig>[0] = {}) {
  return getConfig(options).richPresence
}

describe("rich presence default options", () => {
  test("carries default templates/buttons/assets and no ipc override", () => {
    const opts = rich()
    expect(opts.templates).toEqual({})
    expect(opts.buttons).toEqual(DEFAULT_BUTTONS)
    expect(opts.assets).toEqual({ fileIcons: {}, overrides: {} })
    expect(opts.ipcPath).toBeUndefined()
    expect(opts.idleAfterSeconds).toBe(0)
  })
})

describe("template parsing", () => {
  test("keeps string fields and drops non-strings", () => {
    const opts = rich({
      richPresence: {
        templates: {
          details: " {agent} on {project} ",
          state: 42 as unknown as string,
          largeImageText: "",
        },
      },
    })

    expect(opts.templates.details).toBe("{agent} on {project}")
    expect(opts.templates.state).toBeUndefined()
    expect(opts.templates.largeImageText).toBeUndefined()
  })

  test("parses card overrides and ignores unknown cards", () => {
    const opts = rich({
      richPresence: {
        templates: {
          overrides: {
            idle: { details: "{agent} is away" },
            bogus: { details: "nope" },
          } as never,
        },
      },
    })

    expect(opts.templates.overrides?.idle?.details).toBe("{agent} is away")
    expect(opts.templates.overrides).not.toHaveProperty("bogus")
  })
})

describe("button parsing", () => {
  test("keeps valid buttons up to Discord's limit of two", () => {
    const opts = rich({
      richPresence: {
        buttons: [
          { label: "One", url: "https://example.com/1" },
          { label: "Two", url: "https://example.com/2" },
          { label: "Three", url: "https://example.com/3" },
        ],
      },
    })

    expect(opts.buttons).toEqual([
      { label: "One", url: "https://example.com/1" },
      { label: "Two", url: "https://example.com/2" },
    ])
  })

  test("drops entries with invalid URLs or overlong labels", () => {
    const opts = rich({
      richPresence: {
        buttons: [
          { label: "Bad scheme", url: "javascript:alert(1)" },
          { label: "Whitespace", url: " https://example.com" },
          { label: "Control", url: "https://exam\nple.com" },
          { label: "Too long label that definitely exceeds thirty two chars", url: "https://a.b" },
          { label: "Too long url", url: `https://example.com/${"a".repeat(600)}` },
          null as unknown as { label: string; url: string },
          "nope" as unknown as { label: string; url: string },
          { label: "Good", url: "https://example.com" },
        ],
      },
    })

    expect(opts.buttons).toEqual([{ label: "Good", url: "https://example.com" }])
  })

  test("an explicit empty array disables buttons", () => {
    expect(rich({ richPresence: { buttons: [] } }).buttons).toEqual([])
  })

  test("falls back to defaults for a non-array buttons value", () => {
    expect(rich({ richPresence: { buttons: {} as never } }).buttons).toEqual(DEFAULT_BUTTONS)
  })

  test("enforces Discord label and URL length limits at the boundary", () => {
    const label32 = "a".repeat(32)
    const label33 = "b".repeat(33)
    const url512 = `https://example.com/${"c".repeat(512 - "https://example.com/".length)}`
    const url513 = `${url512}c`

    const opts = rich({
      richPresence: {
        buttons: [
          { label: label32, url: url512 },
          { label: label33, url: "https://example.com/33" },
          { label: "Too long URL", url: url513 },
        ],
      },
    })

    expect(opts.buttons).toEqual([{ label: label32, url: url512 }])
  })
})

describe("asset parsing", () => {
  test("lowercases file icon keys and validates override cards", () => {
    const opts = rich({
      richPresence: {
        assets: {
          fileIcons: { TS: "typescript-custom", ext: 5 as unknown as string },
          overrides: { idle: "idle-custom", nope: "ignored" } as never,
        },
      },
    })

    expect(opts.assets.fileIcons).toEqual({ ts: "typescript-custom" })
    expect(opts.assets.overrides?.idle).toBe("idle-custom")
    expect(opts.assets.overrides).not.toHaveProperty("nope")
  })

  test("ignores non-string asset override values", () => {
    const opts = rich({
      richPresence: {
        assets: {
          overrides: { idle: 42, stats: { key: "x" } } as never,
        },
      },
    })

    expect(opts.assets.overrides).toBeUndefined()
  })
})

describe("ipcPath and idleAfterSeconds", () => {
  test("keeps a non-empty ipcPath and drops blank values", () => {
    expect(rich({ richPresence: { ipcPath: " /tmp/discord-ipc-0 " } }).ipcPath).toBe(
      "/tmp/discord-ipc-0",
    )
    expect(rich({ richPresence: { ipcPath: "   " } }).ipcPath).toBeUndefined()
    expect(rich({ richPresence: { ipcPath: "/tmp/discord\0evil" } }).ipcPath).toBeUndefined()
  })

  test("clamps idleAfterSeconds into 0..3600", () => {
    expect(rich({ richPresence: { idleAfterSeconds: 120 } }).idleAfterSeconds).toBe(120)
    expect(rich({ richPresence: { idleAfterSeconds: -5 } }).idleAfterSeconds).toBe(0)
    expect(rich({ richPresence: { idleAfterSeconds: 99_999 } }).idleAfterSeconds).toBe(3600)
    expect(rich({ richPresence: { idleAfterSeconds: Number.NaN } }).idleAfterSeconds).toBe(0)
  })
})

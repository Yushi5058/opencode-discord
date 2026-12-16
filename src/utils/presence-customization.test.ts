import { describe, expect, test } from "bun:test"
import { getConfig } from "../config"
import {
  createInitialPresenceState,
  presenceReducer,
  updateDiagnosticsSummary,
  updateFileAction,
  updateIdentity,
  updateIdle,
  updateRecapCache,
  updateTodoSummary,
} from "../state/presence-state"
import { composeActivity, getActivity } from "./activity-rotation"
import { applyPresenceTemplates, buildTemplateVariables } from "./presence-template"

const baseOpts = getConfig().richPresence

function snapshotWith(updates: Parameters<typeof presenceReducer>[1][]) {
  return updates.reduce(presenceReducer, createInitialPresenceState())
}

describe("composeActivity cards", () => {
  test("reports the card that produced the payload", () => {
    expect(composeActivity(createInitialPresenceState(), baseOpts).card).toBe("stats")

    const idle = snapshotWith([updateIdle(true)])
    expect(composeActivity(idle, baseOpts).card).toBe("idle")

    const file = snapshotWith([
      updateFileAction({ file: "/repo/src/app.ts", action: "edit", operation: "Editing" }),
    ])
    const opts = { ...baseOpts, enableFileSpotlight: true, enableMissionBoard: false }
    expect(composeActivity(file, opts, 0).card).toBe("file")
  })

  test("getActivity stays payload-only", () => {
    const payload = getActivity(createInitialPresenceState(), baseOpts)
    expect(payload).not.toHaveProperty("card")
    expect(payload.details).toContain("OpenCode")
  })

  test("reports recap, error, complete, task, and warn cards", () => {
    const now = Date.now()
    const recap = snapshotWith([updateRecapCache({ timestamp: now, messageCount: 3 })])
    expect(composeActivity(recap, baseOpts).card).toBe("recap")

    const error = snapshotWith([updateDiagnosticsSummary({ errors: 2 })])
    expect(composeActivity(error, baseOpts).card).toBe("error")

    const complete = snapshotWith([
      updateTodoSummary({ total: 2, completed: 2, pending: 0, allDone: true }),
    ])
    expect(composeActivity(complete, baseOpts).card).toBe("complete")

    const task = snapshotWith([
      updateTodoSummary({ total: 2, completed: 0, pending: 2, allDone: false }),
    ])
    const boardOpts = { ...baseOpts, enableMissionBoard: true }
    expect(composeActivity(task, boardOpts, 0).card).toBe("task")

    const warn = snapshotWith([updateDiagnosticsSummary({ warnings: 2 })])
    expect(composeActivity(warn, boardOpts, 1).card).toBe("warn")
  })
})

describe("asset overrides", () => {
  test("replaces the large image for the matching card only", () => {
    const idle = snapshotWith([updateIdle(true)])
    const opts = { ...baseOpts, assets: { overrides: { idle: "custom-idle" } } }

    expect(composeActivity(idle, opts).payload.assets?.largeImageKey).toBe("custom-idle")
    expect(composeActivity(createInitialPresenceState(), opts).payload.assets?.largeImageKey).toBe(
      "stats",
    )
  })
})

describe("custom file icons", () => {
  test("custom extension mapping wins over built-ins", () => {
    const file = snapshotWith([
      updateFileAction({ file: "/repo/script.py", action: "edit", operation: "Editing" }),
    ])
    const opts = {
      ...baseOpts,
      enableFileSpotlight: true,
      enableMissionBoard: false,
      assets: { fileIcons: { py: "python-custom" } },
    }

    expect(composeActivity(file, opts, 0).payload.assets?.largeImageKey).toBe("python-custom")
  })

  test("language mapping wins over extension mapping", () => {
    const file = snapshotWith([
      updateFileAction({ file: "/repo/script.weird", language: "python", action: "edit" }),
    ])
    const opts = {
      ...baseOpts,
      enableFileSpotlight: true,
      enableMissionBoard: false,
      assets: { fileIcons: { python: "lang-icon", weird: "ext-icon" } },
    }

    expect(composeActivity(file, opts, 0).payload.assets?.largeImageKey).toBe("lang-icon")
  })
})

describe("presence templates", () => {
  const workspace = { project: "dotfiles", branch: "main" }
  const snapshot = snapshotWith([updateIdentity({ agent: "Claude", model: "sonnet" })])

  test("renders global templates with workspace variables", () => {
    const opts = {
      ...baseOpts,
      templates: { details: "{agent} on {project}", state: "{branch} • {model}" },
    }
    const { card, payload } = composeActivity(snapshot, opts, 0, "en")
    const rendered = applyPresenceTemplates(payload, card, snapshot, opts, "en", workspace)

    expect(rendered.details).toBe("Claude on dotfiles")
    expect(rendered.state).toBe("main • sonnet")
  })

  test("card overrides win over global templates", () => {
    const idle = snapshotWith([updateIdle(true), updateIdentity({ agent: "Claude" })])
    const opts = {
      ...baseOpts,
      templates: {
        details: "global {agent}",
        overrides: { idle: { details: "{agent} is away", state: "{status}" } },
      },
    }
    const { card, payload } = composeActivity(idle, opts)
    const rendered = applyPresenceTemplates(payload, card, idle, opts, "en", workspace)

    expect(rendered.details).toBe("Claude is away")
    expect(rendered.state).toBe("idle")
  })

  test("an empty optional template clears the state line", () => {
    const opts = { ...baseOpts, templates: { state: "{missing}" } }
    const { card, payload } = composeActivity(snapshot, opts)
    const rendered = applyPresenceTemplates(payload, card, snapshot, opts, "en", workspace)

    expect(rendered.state).toBeUndefined()
    expect(rendered.details).toBe(payload.details)
  })

  test("no templates leaves the payload untouched", () => {
    const { card, payload } = composeActivity(snapshot, baseOpts)
    expect(applyPresenceTemplates(payload, card, snapshot, baseOpts, "en")).toEqual(payload)
  })

  test("partial card overrides inherit the remaining global templates", () => {
    const idle = snapshotWith([updateIdle(true), updateIdentity({ agent: "Claude" })])
    const opts = {
      ...baseOpts,
      templates: {
        details: "global {agent}",
        state: "branch {branch}",
        overrides: { idle: { details: "{agent} is away" } },
      },
    }
    const { card, payload } = composeActivity(idle, opts)
    const rendered = applyPresenceTemplates(payload, card, idle, opts, "en", workspace)

    expect(rendered.details).toBe("Claude is away")
    expect(rendered.state).toBe("branch main")
  })

  test("renders image text templates and can clear small image text", () => {
    const opts = {
      ...baseOpts,
      templates: { largeImageText: "{project}", smallImageText: "{missing}" },
    }
    const { card, payload } = composeActivity(snapshot, opts)
    const rendered = applyPresenceTemplates(payload, card, snapshot, opts, "en", workspace)

    expect(rendered.assets?.largeImageText).toBe("dotfiles")
    expect(rendered.assets?.smallImageText).toBeUndefined()
  })

  test("card overrides can set image text independently", () => {
    const idle = snapshotWith([updateIdle(true), updateIdentity({ agent: "Claude" })])
    const opts = {
      ...baseOpts,
      templates: {
        largeImageText: "global {agent}",
        overrides: { idle: { largeImageText: "{project}" } },
      },
    }
    const { card, payload } = composeActivity(idle, opts)
    const rendered = applyPresenceTemplates(payload, card, idle, opts, "en", workspace)

    expect(rendered.assets?.largeImageText).toBe("dotfiles")
  })

  test("buildTemplateVariables exposes workspace, metrics, and file context", () => {
    const state = snapshotWith([
      updateIdentity({ agent: "Claude", model: "sonnet" }),
      updateFileAction({ file: "/repo/src/app.ts", action: "edit" }),
    ])
    const variables = buildTemplateVariables(state, "en", workspace)

    expect(variables).toMatchObject({
      agent: "Claude",
      model: "sonnet",
      project: "dotfiles",
      branch: "main",
      lang: "ts",
      status: "working",
    })
    expect(variables.file).toBe("app.ts")
  })
})

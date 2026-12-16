import { describe, expect, test } from "bun:test"
import { renderTemplate } from "./template"

describe("renderTemplate", () => {
  test("replaces known variables", () => {
    expect(renderTemplate("{agent} on {project}", { agent: "Claude", project: "dotfiles" })).toBe(
      "Claude on dotfiles",
    )
  })

  test("renders missing and unknown variables as empty strings", () => {
    expect(renderTemplate("Working with {agent}{unknown}", { agent: "Claude" })).toBe(
      "Working with Claude",
    )
  })

  test("drops dangling bullet separators left by empty variables", () => {
    expect(renderTemplate("{project} • {branch}", { project: "dotfiles" })).toBe("dotfiles")
    expect(renderTemplate("{model} • {file}", { model: "sonnet" })).toBe("sonnet")
    expect(renderTemplate("{model} • {file}", {})).toBe("")
  })

  test("collapses whitespace and keeps meaningful separators", () => {
    expect(
      renderTemplate("Working  with   {agent} • {file}", { agent: "Claude", file: "a.ts" }),
    ).toBe("Working with Claude • a.ts")
  })

  test("renders numeric variables", () => {
    expect(renderTemplate("{prompts} prompts • {files} files", { prompts: 12, files: 3 })).toBe(
      "12 prompts • 3 files",
    )
  })
})

/**
 * Applies user-defined `{variable}` templates to a composed activity payload.
 *
 * Templates are resolved per card: a global set from
 * `richPresence.templates`, optionally extended by
 * `richPresence.templates.overrides.<card>`. Missing variables render as an
 * empty string and dangling `•` separators are dropped by the renderer, so a
 * template can reference `{branch}` even outside a git repository.
 */

import type { PresenceSnapshot } from "../state/presence-state.js"
import type {
  Language,
  PresenceCard,
  PresenceTemplateConfig,
  RichPresenceOptions,
} from "../types/index.js"
import { TEMPLATE_FIELDS } from "../types/index.js"
import type { ActivityPayload } from "./activity-rotation.js"
import { formatFileLabel } from "./file-label.js"
import { renderTemplate, type TemplateVariables } from "./template.js"
import type { WorkspaceContext } from "./workspace.js"

function fileExtension(filePath?: string): string | undefined {
  if (!filePath) return undefined
  const basename = filePath.replaceAll("\\", "/").split("/").pop() ?? ""
  const dot = basename.lastIndexOf(".")
  if (dot <= 0 || dot === basename.length - 1) return undefined
  return basename.slice(dot + 1).toLowerCase()
}

/** Builds the placeholder values available to every template. */
export function buildTemplateVariables(
  snapshot: PresenceSnapshot,
  language: Language,
  workspace: WorkspaceContext = {},
): TemplateVariables {
  const { identity, fileAction, todoSummary, sessionMetrics, idle } = snapshot
  const filesTouched = sessionMetrics.uniqueFilesTouched?.size ?? 0

  return {
    agent: identity.agent || "OpenCode",
    model: identity.model || undefined,
    file: fileAction.file ? formatFileLabel(fileAction.file) : undefined,
    lang: (fileAction.language ?? fileExtension(fileAction.file))?.trim().toLowerCase(),
    project: workspace.project,
    repo: workspace.project,
    branch: workspace.branch,
    prompts: sessionMetrics.messageCount,
    files: filesTouched,
    todos: todoSummary.total > 0 ? `${todoSummary.completed}/${todoSummary.total}` : undefined,
    task: todoSummary.activeTaskLabel,
    status: idle
      ? language === "ko"
        ? "휴식중"
        : "idle"
      : language === "ko"
        ? "작업중"
        : "working",
  }
}

/** Merges global templates with a card-specific override. */
export function resolveTemplates(
  templates: PresenceTemplateConfig | undefined,
  card: PresenceCard,
): PresenceTemplateConfig {
  if (!templates) return {}
  const override = templates.overrides?.[card]
  if (!override) return templates

  const merged: PresenceTemplateConfig = {}
  for (const field of TEMPLATE_FIELDS) {
    const value = override[field] ?? templates[field]
    if (value !== undefined) merged[field] = value
  }
  return merged
}

/**
 * Renders templates onto a payload. `details` falls back to the composed value
 * when a template renders empty; optional fields are omitted instead.
 */
export function applyPresenceTemplates(
  payload: ActivityPayload,
  card: PresenceCard,
  snapshot: PresenceSnapshot,
  opts: RichPresenceOptions,
  language: Language,
  workspace: WorkspaceContext = {},
): ActivityPayload {
  const templates = resolveTemplates(opts.templates, card)
  if (Object.keys(templates).length === 0) return payload

  const variables = buildTemplateVariables(snapshot, language, workspace)
  const render = (template: string | undefined): string | undefined => {
    if (template === undefined) return undefined
    const rendered = renderTemplate(template, variables)
    return rendered.length > 0 ? rendered : undefined
  }

  const details = render(templates.details) ?? payload.details
  const state = templates.state !== undefined ? render(templates.state) : payload.state
  const largeImageText = render(templates.largeImageText) ?? payload.assets?.largeImageText
  const smallImageText =
    templates.smallImageText !== undefined
      ? render(templates.smallImageText)
      : payload.assets?.smallImageText

  return {
    ...payload,
    details,
    state,
    assets: payload.assets ? { ...payload.assets, largeImageText, smallImageText } : payload.assets,
  }
}

/**
 * Minimal `{variable}` template renderer for presence strings.
 *
 * Design goals:
 *   - never throw on unknown or missing variables — presence must not break
 *     because a user typo'd a placeholder;
 *   - drop empty `•` segments so templates like `{project} • {branch}` do not
 *     leave a dangling separator when the branch is unknown.
 */

export type TemplateVariables = Record<string, string | number | undefined>

const VARIABLE_RE = /\{([a-zA-Z][a-zA-Z0-9_]*)\}/g

/** Renders a template and normalizes the result. */
export function renderTemplate(template: string, variables: TemplateVariables): string {
  const replaced = template.replace(VARIABLE_RE, (_match, name: string) => {
    const value = variables[name]
    return value === undefined || value === null ? "" : String(value)
  })

  const segments = replaced
    .split("•")
    .map((segment) => segment.replace(/\s+/g, " ").trim())
    .filter((segment) => segment.length > 0)

  return segments.join(" • ").trim()
}

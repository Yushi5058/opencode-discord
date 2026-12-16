/**
 * Discord Rich Presence limits shared by config validation and the RPC service.
 * Keeping them in one module prevents the two layers from drifting apart.
 */

import type { PresenceButtonConfig } from "../types/index.js"

export const MAX_BUTTONS = 2
export const MAX_BUTTON_LABEL_LENGTH = 32
export const MAX_BUTTON_URL_LENGTH = 512

/** True for absolute HTTP(S) URLs without surrounding whitespace. */
export function isValidHttpUrl(value: string): boolean {
  if (value !== value.trim()) return false
  for (const char of value) {
    const code = char.charCodeAt(0)
    if (code <= 0x1f || code === 0x7f) return false
  }
  try {
    const parsed = new URL(value)
    return parsed.protocol === "http:" || parsed.protocol === "https:"
  } catch {
    return false
  }
}

/**
 * Validates one button entry and returns its normalized form. Both the config
 * parser and the exported RPC service use this so their limits cannot drift.
 */
export function sanitizeButton(entry: unknown): PresenceButtonConfig | undefined {
  if (entry == null || typeof entry !== "object") return undefined

  const rawUrl = (entry as Record<string, unknown>).url
  if (typeof rawUrl !== "string" || rawUrl !== rawUrl.trim()) return undefined
  if (rawUrl.length > MAX_BUTTON_URL_LENGTH || !isValidHttpUrl(rawUrl)) return undefined

  const rawLabel = (entry as Record<string, unknown>).label
  if (typeof rawLabel !== "string") return undefined
  const label = rawLabel.trim()
  if (label.length === 0 || label.length > MAX_BUTTON_LABEL_LENGTH) return undefined

  return { label, url: rawUrl }
}

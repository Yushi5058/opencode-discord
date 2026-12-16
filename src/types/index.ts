import type { SetActivity } from "@xhayper/discord-rpc"

export type Language = "en" | "ko"

/**
 * Minimal diagnostics config structure for future-safe extensibility.
 * v1 fix pins errors only, but config exposes errorsOnly to allow
 * future promotion of warnings without a breaking config change.
 */
export interface RichPresenceDiagnosticsConfig {
  errorsOnly: boolean
}

/**
 * Card identifiers used by template/asset overrides. Mirrors the precedence
 * engine in utils/activity-rotation.ts.
 */
export const PRESENCE_CARDS = [
  "recap",
  "error",
  "idle",
  "complete",
  "file",
  "task",
  "warn",
  "stats",
] as const

export type PresenceCard = (typeof PRESENCE_CARDS)[number]

/** Ordered field names supported by presence templates. */
export const TEMPLATE_FIELDS = ["details", "state", "largeImageText", "smallImageText"] as const

/**
 * Optional string templates for activity fields. Every template supports the
 * `{variable}` placeholders listed in the README; unknown variables render as
 * an empty string and empty `•` segments are dropped.
 *
 * `overrides` lets a specific card use its own templates on top of the global
 * ones (e.g. a different idle line).
 */
export interface PresenceTemplateConfig {
  details?: string
  state?: string
  largeImageText?: string
  smallImageText?: string
  overrides?: Partial<Record<PresenceCard, PresenceTemplateConfig>>
}

/** Discord Rich Presence link button (max two per activity). */
export interface PresenceButtonConfig {
  label: string
  url: string
}

/**
 * Custom asset mapping. `fileIcons` maps a language name or file extension to
 * a Discord application asset key; `overrides` replaces the large image of a
 * specific card.
 */
export interface PresenceAssetConfig {
  fileIcons?: Record<string, string>
  overrides?: Partial<Record<PresenceCard, string>>
}

/**
 * Rich presence behavior options.
 * Keep surface minimal and only as broad as Task 3 requires.
 */
export interface RichPresenceOptions {
  enableFileSpotlight: boolean
  enableMissionBoard: boolean
  rotationIntervalSeconds: number
  diagnostics: RichPresenceDiagnosticsConfig
  /**
   * When true, only chat.message events from the MAIN session (root, no parentID)
   * update Discord presence; sub-agent / task sessions are filtered out so a
   * background planner or explore agent does not flicker the user's profile.
   *
   * When false (default), every chat.message overwrites presence — last writer
   * wins. The orchestrator still tracks busy/idle across all sessions so the
   * "X is idle" text appears only when every tracked session reports idle.
   */
  mainAgentOnly: boolean
  /**
   * Seconds with zero attached OpenCode clients (TUI / web / desktop) before
   * the Discord activity is cleared. Quitting the TUI closes its event-stream
   * connection to the background service; this watchdog notices and clears
   * presence ~this-many seconds later instead of leaving it stale forever.
   *
   * `0` disables the auto-clear entirely. Detection reads the operating
   * system's socket table (procfs on Linux, lsof on macOS, netstat on Windows)
   * and is inert on any other platform.
   */
  autoClearSeconds: number
  /** Seconds of inactivity before the idle card is shown (`0` = immediately). */
  idleAfterSeconds: number
  /** Field templates rendered with `{variable}` placeholders. */
  templates: PresenceTemplateConfig
  /** Custom Discord link buttons (max two). */
  buttons: PresenceButtonConfig[]
  /** Custom Discord asset keys. */
  assets: PresenceAssetConfig
  /** Explicit Discord IPC path (socket or named pipe); overrides auto-discovery. */
  ipcPath?: string
}

export interface PresenceConfig {
  enabled: boolean
  clientId: string
  language: Language
  richPresence: RichPresenceOptions
  debug: boolean
}

export interface DiscordPresenceOptions {
  enabled?: boolean
  applicationId?: string
  discordPresence?: {
    applicationId?: string
  }
  language?: string
  richPresence?: Partial<RichPresenceOptions>
  debug?: boolean
}

export interface PresenceState {
  agent: string
  model: string
  idle: boolean
}

export type { SetActivity }

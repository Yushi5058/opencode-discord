/**
 * Resolves the local port of the OpenCode service process this plugin runs in.
 *
 * OpenCode V2 exposes several listeners from one process: the main API port
 * registered in `service.json` (used by TUI / Desktop / web clients) plus
 * auxiliary servers owned by plugins (for example the browser plugin's
 * WebSocket bridge). Counting connections to every listener would treat those
 * bridges as attached clients and keep Discord presence alive forever, so the
 * watchdog needs the registered API port.
 *
 * The V1 plugin input already provides `serverUrl`; the V2 adapter does not, so
 * this module can fall back to reading `service.json` when its PID matches the
 * current process.
 */

import { readFile } from "node:fs/promises"
import { homedir } from "node:os"
import { join } from "node:path"

export interface ServiceRegistration {
  url?: string
  pid?: number
}

/** Extracts the explicit port from a URL (`http://127.0.0.1:49374`). */
export function resolveServicePort(serverUrl?: URL | string | null): number | undefined {
  if (!serverUrl) return undefined
  try {
    const parsed = serverUrl instanceof URL ? serverUrl : new URL(serverUrl)
    if (!parsed.port) return undefined
    const port = Number.parseInt(parsed.port, 10)
    return Number.isFinite(port) && port > 0 ? port : undefined
  } catch {
    return undefined
  }
}

export interface ReadServicePortOptions {
  pid?: number
  home?: string
  env?: NodeJS.ProcessEnv
  platform?: NodeJS.Platform
  readFileImpl?: (path: string, encoding: "utf8") => Promise<string>
}

/** Candidate locations for OpenCode's runtime `service.json` file. */
export function serviceRegistryPaths(options: ReadServicePortOptions = {}): string[] {
  const home = options.home ?? homedir()
  const env = options.env ?? process.env
  const platform = options.platform ?? process.platform
  const paths: string[] = []
  const names = ["service.json", "service-local.json"]

  const stateDirs: string[] = []
  if (env.XDG_STATE_HOME) stateDirs.push(join(env.XDG_STATE_HOME, "opencode"))
  if (platform === "win32") {
    const appData = env.LOCALAPPDATA ?? env.APPDATA
    if (appData) stateDirs.push(join(appData, "opencode"))
  } else if (platform === "darwin") {
    stateDirs.push(join(home, "Library", "Application Support", "opencode"))
  }
  stateDirs.push(join(home, ".local", "state", "opencode"))

  for (const dir of [...new Set(stateDirs)]) {
    for (const name of names) paths.push(join(dir, name))
  }

  const configDir = env.OPENCODE_CONFIG_DIR
  if (configDir) paths.push(join(configDir, "service.json"))
  return [...new Set(paths)]
}

/**
 * Reads the service URL/port registered for this process. Returns `undefined`
 * when the file is missing, malformed, has no URL, or belongs to another PID.
 */
export async function readRegisteredServiceUrl(
  options: ReadServicePortOptions = {},
): Promise<string | undefined> {
  try {
    const pid = options.pid ?? process.pid
    const read = options.readFileImpl ?? readFile

    for (const path of serviceRegistryPaths(options)) {
      try {
        const raw = await read(path, "utf8")
        const parsed = JSON.parse(raw) as ServiceRegistration
        if (typeof parsed?.url !== "string" || !parsed.url) continue
        if (typeof parsed.pid === "number" && parsed.pid !== pid) continue
        const url = new URL(parsed.url)
        if (!url.port) continue
        return parsed.url
      } catch {
        // Missing or unreadable file — try the next candidate.
      }
    }
  } catch {
    // No usable HOME/env — leave the watchdog on its fallback path.
  }
  return undefined
}

export async function readRegisteredServicePort(
  options: ReadServicePortOptions = {},
): Promise<number | undefined> {
  return resolveServicePort(await readRegisteredServiceUrl(options))
}

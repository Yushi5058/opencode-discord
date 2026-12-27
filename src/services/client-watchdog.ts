/**
 * Client-connection watchdog: clears Discord presence when no OpenCode client
 * (TUI / web / desktop) is attached to the service.
 *
 * OpenCode V2 runs plugins inside the long-lived background service, which
 * outlives every client: quitting the TUI (Ctrl+C / Q) or closing OpenCode
 * Desktop closes its event-stream/API connections but leaves the service — and
 * this plugin's Discord RPC connection — running, so presence used to stay
 * visible forever. The plugin API exposes no client connect/disconnect events,
 * so the only observable signal is the set of TCP connections accepted by the
 * service itself.
 *
 * Important details:
 *   - Only the service's main API port counts. OpenCode V2 can own extra
 *     listeners from plugins (for example the browser plugin's WebSocket
 *     bridge on port 4517); connections to those are not OpenCode clients.
 *   - Connections the service makes to itself (internal HTTP keep-alive
 *     sockets) are excluded by pairing the accepted socket with its outbound
 *     counterpart owned by this process.
 *
 * On Linux we derive this from procfs with no subprocesses:
 *   1. `/proc/self/fd/*` → socket inodes owned by THIS process (the plugin
 *      runs in-process with the server).
 *   2. `/proc/net/tcp{,6}` LISTEN rows whose inode is ours → the service's
 *      listen ports.
 *   3. ESTABLISHED rows whose *local* port is one of those → one row per
 *      attached client (accepted server-side sockets; outbound sockets use
 *      ephemeral local ports and never match).
 *
 * macOS uses `lsof -p <pid>` and Windows uses `netstat -ano -p tcp`, both
 * filtered to this process, because neither exposes a socket table in-process.
 * Other platforms stay inert.
 *
 * `countAttachedClients()` returns `null` ("unsupported / inconclusive") when:
 *   - the platform is not Linux/macOS/Windows, or
 *   - procfs is unreadable, or
 *   - no LISTEN socket belongs to this process — e.g. the V1 CLI, where the
 *     plugin runs in a process that does not host the server. "Zero listen
 *     ports" must NOT read as "zero clients", otherwise presence would be
 *     suppressed forever on such setups.
 */

import { execFile } from "node:child_process"
import { readdir, readFile, readlink } from "node:fs/promises"
import { join } from "node:path"

/** How often the watchdog samples attached clients. */
export const WATCHDOG_POLL_INTERVAL_MS = 2000

const STATE_ESTABLISHED = "01"
const STATE_LISTEN = "0A"
const SOCKET_INODE_RE = /^socket:\[(\d+)\]$/

export interface ProcNetRow {
  localAddress: string
  localPort: number
  remoteAddress: string
  remotePort: number
  state: string
  inode: string
}

function splitHexEndpoint(endpoint: string): { address: string; port: number } | undefined {
  const colon = endpoint.lastIndexOf(":")
  if (colon === -1) return undefined
  const port = Number.parseInt(endpoint.slice(colon + 1), 16)
  if (!Number.isFinite(port)) return undefined
  return { address: endpoint.slice(0, colon), port }
}

function normalizeAddress(address: string): string {
  return address.replace(/^\[/, "").replace(/\]$/, "").split("%")[0].toLowerCase()
}

function endpointKey(address: string, port: number): string {
  return `${normalizeAddress(address)}:${port}`
}

function connectionKey(
  localAddress: string,
  localPort: number,
  remoteAddress: string,
  remotePort: number,
): string {
  return `${endpointKey(localAddress, localPort)}->${endpointKey(remoteAddress, remotePort)}`
}

function reverseConnectionKey(
  localAddress: string,
  localPort: number,
  remoteAddress: string,
  remotePort: number,
): string {
  return connectionKey(remoteAddress, remotePort, localAddress, localPort)
}

/**
 * Parses `/proc/net/tcp` and `/proc/net/tcp6` content into rows. Both files
 * share the same column layout: field 1 is `ip:port` in hex (the port is
 * always the last 4 hex digits), field 2 the remote endpoint, field 3 the
 * socket state, field 9 the inode. The header line and malformed lines are
 * skipped.
 */
export function parseProcNet(content: string): ProcNetRow[] {
  const rows: ProcNetRow[] = []
  for (const line of content.split("\n")) {
    const parts = line.trim().split(/\s+/)
    if (parts.length < 10) continue
    const local = splitHexEndpoint(parts[1])
    const remote = splitHexEndpoint(parts[2])
    if (!local || !remote) continue
    const inode = parts[9]
    if (!/^\d+$/.test(inode)) continue // header line has "inode" here
    rows.push({
      localAddress: local.address,
      localPort: local.port,
      remoteAddress: remote.address,
      remotePort: remote.port,
      state: parts[3],
      inode,
    })
  }
  return rows
}

/** Collects the local ports of LISTEN sockets owned by this process. */
export function findListenPorts(rows: ProcNetRow[], ownInodes: Set<string>): Set<number> {
  const ports = new Set<number>()
  for (const row of rows) {
    if (row.state === STATE_LISTEN && ownInodes.has(row.inode)) ports.add(row.localPort)
  }
  return ports
}

/**
 * Restricts owned listen ports to the registered OpenCode API port when known.
 * Auxiliary listeners (plugin bridges) are ignored, because their connections
 * are not OpenCode clients. Falls back to all owned ports when the registered
 * port is not among our listeners (e.g. V1 CLI where serverUrl differs).
 */
export function selectClientListenPorts(
  listenPorts: Set<number>,
  servicePort?: number,
): Set<number> {
  if (servicePort !== undefined && listenPorts.has(servicePort)) {
    return new Set([servicePort])
  }
  return listenPorts
}

/**
 * Counts ESTABLISHED sockets accepted on a service listen port, excluding
 * connections this process opened to itself (their outbound counterpart is
 * also owned by this process).
 */
export function countEstablishedClients(
  rows: ProcNetRow[],
  listenPorts: Set<number>,
  ownInodes?: Set<string>,
): number {
  let ownKeys: Set<string> | undefined
  if (ownInodes) {
    ownKeys = new Set<string>()
    for (const row of rows) {
      if (!ownInodes.has(row.inode)) continue
      ownKeys.add(connectionKey(row.localAddress, row.localPort, row.remoteAddress, row.remotePort))
    }
  }

  let count = 0
  for (const row of rows) {
    if (row.state !== STATE_ESTABLISHED || !listenPorts.has(row.localPort)) continue
    if (
      ownKeys?.has(
        reverseConnectionKey(row.localAddress, row.localPort, row.remoteAddress, row.remotePort),
      )
    ) {
      continue // self-connection (internal keep-alive)
    }
    count++
  }
  return count
}

/** Reads the socket inodes held by this process via `/proc/self/fd`. */
export async function readSelfSocketInodes(dir = "/proc/self/fd"): Promise<Set<string>> {
  const inodes = new Set<string>()
  const entries = await readdir(dir)
  await Promise.all(
    entries.map(async (entry) => {
      try {
        const target = await readlink(join(dir, entry))
        const match = SOCKET_INODE_RE.exec(target)
        if (match) inodes.add(match[1])
      } catch {
        // fd closed between readdir and readlink, or not a socket — ignore.
      }
    }),
  )
  return inodes
}

export type ExecFileLike = (file: string, args: string[]) => Promise<string>

export interface ClientProbeOptions {
  platform?: NodeJS.Platform
  execImpl?: ExecFileLike
  /** Registered OpenCode API port, when known. */
  servicePort?: number
  /** Process ID to inspect (tests). Defaults to `process.pid`. */
  pid?: number
}

/**
 * Samples how many OpenCode clients hold an established connection to this
 * service process. Returns `null` when the platform or process shape makes
 * the answer unknowable — callers must treat that as "feature disabled",
 * never as "zero clients".
 *
 * Linux uses procfs in-process; macOS shells out to `lsof` and Windows to
 * `netstat -ano` (both limited to this process, sampled every 2s). Shelling out
 * only happens on platforms without a cheap in-process socket table.
 */
export async function countAttachedClients(
  optionsOrPlatform: ClientProbeOptions | NodeJS.Platform = {},
  legacyExecImpl?: ExecFileLike,
): Promise<number | null> {
  const options: ClientProbeOptions =
    typeof optionsOrPlatform === "string"
      ? { platform: optionsOrPlatform, execImpl: legacyExecImpl }
      : optionsOrPlatform
  const platform = options.platform ?? process.platform
  const execImpl = options.execImpl ?? runCommand
  const pid = options.pid ?? process.pid
  if (platform === "linux") return countLinuxClients(options.servicePort)
  if (platform === "darwin") return countMacClients(execImpl, options.servicePort, pid)
  if (platform === "win32") return countWindowsClients(execImpl, options.servicePort, pid)
  return null
}

async function countLinuxClients(servicePort?: number): Promise<number | null> {
  try {
    const [inodes, tcp4, tcp6] = await Promise.all([
      readSelfSocketInodes(),
      readFile("/proc/net/tcp", "utf8").catch(() => ""),
      readFile("/proc/net/tcp6", "utf8").catch(() => ""),
    ])
    const rows = [...parseProcNet(tcp4), ...parseProcNet(tcp6)]
    const listenPorts = findListenPorts(rows, inodes)
    if (listenPorts.size === 0) return null
    const clientPorts = selectClientListenPorts(listenPorts, servicePort)
    return countEstablishedClients(rows, clientPorts, inodes)
  } catch {
    return null
  }
}

/** Runs a command and resolves its stdout; failures resolve to "". */
function runCommand(file: string, args: string[]): Promise<string> {
  return new Promise((resolve) => {
    execFile(file, args, { timeout: 3000, maxBuffer: 1024 * 1024 }, (_error, stdout) => {
      resolve(typeof stdout === "string" ? stdout : "")
    })
  })
}

export interface LsofRow {
  localAddress: string
  localPort: number
  remoteAddress?: string
  remotePort?: number
  state: string
}

const LSOF_TCP_RE = /TCP\s+(.+?):(\d+)(?:->(.+?):(\d+))?\s+\(([A-Z_]+)\)/

/** Parses TCP rows from `lsof -nP -iTCP ... -p <pid>` output. */
export function parseLsofRows(output: string): LsofRow[] {
  const rows: LsofRow[] = []
  for (const line of output.split("\n")) {
    const match = LSOF_TCP_RE.exec(line)
    if (!match) continue
    const localPort = Number.parseInt(match[2], 10)
    if (!Number.isFinite(localPort)) continue
    const remotePort = match[4] ? Number.parseInt(match[4], 10) : undefined
    rows.push({
      localAddress: match[1],
      localPort,
      remoteAddress: match[3],
      remotePort: Number.isFinite(remotePort) ? remotePort : undefined,
      state: match[5],
    })
  }
  return rows
}

/** Ports from `lsof -sTCP:LISTEN` NAME column (`*:4096`, `[::1]:4096`). */
export function parseLsofListenPorts(output: string): Set<number> {
  const ports = new Set<number>()
  for (const row of parseLsofRows(output)) {
    if (row.state === "LISTEN") ports.add(row.localPort)
  }
  return ports
}

/**
 * Counts established connections accepted on a listen port, excluding
 * self-connections (reverse endpoint owned by the same lsof process output).
 */
export function countLsofEstablished(output: string, listenPorts: Set<number>): number {
  const rows = parseLsofRows(output).filter((row) => row.state === "ESTABLISHED")
  const ownKeys = new Set<string>()
  for (const row of rows) {
    if (row.remoteAddress === undefined || row.remotePort === undefined) continue
    ownKeys.add(connectionKey(row.localAddress, row.localPort, row.remoteAddress, row.remotePort))
  }

  let count = 0
  for (const row of rows) {
    if (!listenPorts.has(row.localPort)) continue
    if (
      row.remoteAddress !== undefined &&
      row.remotePort !== undefined &&
      ownKeys.has(
        reverseConnectionKey(row.localAddress, row.localPort, row.remoteAddress, row.remotePort),
      )
    ) {
      continue // self-connection
    }
    count++
  }
  return count
}

async function countMacClients(
  execImpl: ExecFileLike,
  servicePort?: number,
  pid: number = process.pid,
): Promise<number | null> {
  try {
    const common = ["-nP", "-a", "-p", String(pid)]
    const [listen, established] = await Promise.all([
      execImpl("/usr/sbin/lsof", ["-iTCP", "-sTCP:LISTEN", ...common]),
      execImpl("/usr/sbin/lsof", ["-iTCP", "-sTCP:ESTABLISHED", ...common]),
    ])
    const listenPorts = parseLsofListenPorts(listen)
    if (listenPorts.size === 0) return null
    const clientPorts = selectClientListenPorts(listenPorts, servicePort)
    return countLsofEstablished(established, clientPorts)
  } catch {
    return null
  }
}

export interface NetstatRow {
  localAddress: string
  localPort: number
  remoteAddress: string
  remotePort: number
  state: string
  pid: number
}

function splitHostPort(endpoint: string): { address: string; port: number } | undefined {
  const colon = endpoint.lastIndexOf(":")
  if (colon === -1) return undefined
  const port = Number.parseInt(endpoint.slice(colon + 1), 10)
  if (!Number.isFinite(port)) return undefined
  return { address: endpoint.slice(0, colon), port }
}

/** Parses Windows `netstat -ano -p tcp` rows. */
export function parseNetstat(output: string): NetstatRow[] {
  const rows: NetstatRow[] = []
  for (const line of output.split("\n")) {
    const parts = line.trim().split(/\s+/)
    if (parts.length < 5 || parts[0] !== "TCP") continue
    const local = splitHostPort(parts[1])
    const remote = splitHostPort(parts[2])
    if (!local || !remote) continue
    const state = parts[3]
    const pid = Number.parseInt(parts[4], 10)
    if (!Number.isFinite(pid)) continue
    rows.push({
      localAddress: local.address,
      localPort: local.port,
      remoteAddress: remote.address,
      remotePort: remote.port,
      state,
      pid,
    })
  }
  return rows
}

/**
 * Counts established rows for `pid` accepted on its LISTENING ports, excluding
 * self-connections paired within the same PID's established rows.
 */
export function countNetstatClients(rows: NetstatRow[], pid: number, servicePort?: number): number {
  const listenPorts = new Set<number>()
  for (const row of rows) {
    if (row.pid === pid && row.state === "LISTENING") listenPorts.add(row.localPort)
  }
  const clientPorts = selectClientListenPorts(listenPorts, servicePort)

  const ownEstablished = rows.filter((row) => row.pid === pid && row.state === "ESTABLISHED")
  const ownKeys = new Set<string>()
  for (const row of ownEstablished) {
    ownKeys.add(connectionKey(row.localAddress, row.localPort, row.remoteAddress, row.remotePort))
  }

  let count = 0
  for (const row of ownEstablished) {
    if (!clientPorts.has(row.localPort)) continue
    if (
      ownKeys.has(
        reverseConnectionKey(row.localAddress, row.localPort, row.remoteAddress, row.remotePort),
      )
    ) {
      continue // self-connection
    }
    count++
  }
  return count
}

async function countWindowsClients(
  execImpl: ExecFileLike,
  servicePort?: number,
  pid: number = process.pid,
): Promise<number | null> {
  try {
    const systemRoot = process.env.SystemRoot ?? "C:\\Windows"
    const netstatPath =
      process.platform === "win32" ? join(systemRoot, "System32", "netstat.exe") : "netstat"
    const rows = parseNetstat(await execImpl(netstatPath, ["-ano", "-p", "tcp"]))
    const hasListen = rows.some((row) => row.pid === pid && row.state === "LISTENING")
    if (!hasListen) return null
    return countNetstatClients(rows, pid, servicePort)
  } catch {
    return null
  }
}

export interface ClientWatchdogOptions {
  /** Samples the number of attached clients; `null` disables the watchdog. */
  countClients: () => Promise<number | null>
  /** Uninterrupted zero-client time (ms) before `onDetach` fires. */
  graceMs: number
  /** Called once when the grace elapses with zero attached clients. */
  onDetach: () => void
  /** Called once when a client attaches again after a detach. */
  onAttach: () => void
  onError?: (error: unknown) => void
  now?: () => number
  pollIntervalMs?: number
  setIntervalImpl?: typeof setInterval
  clearIntervalImpl?: typeof clearInterval
}

/**
 * Polls the attached-client count and fires onDetach/onAttach on transitions.
 *
 * Safety latch: onDetach only ever fires after at least one client was seen
 * attached at some point. A process that never observes a client (V1 CLI,
 * unsupported platform races) can therefore never suppress presence.
 *
 * `tick()` is public so tests can drive sampling deterministically; the
 * interval simply calls it.
 */
export class ClientWatchdog {
  private timer: ReturnType<typeof setInterval> | null = null
  private readonly options: ClientWatchdogOptions
  private readonly now: () => number
  private readonly pollIntervalMs: number
  private readonly setIntervalImpl: typeof setInterval
  private readonly clearIntervalImpl: typeof clearInterval
  private detached = false
  private everAttached = false
  private zeroSince: number | null = null
  private ticking = false

  constructor(options: ClientWatchdogOptions) {
    this.options = options
    this.now = options.now ?? Date.now
    this.pollIntervalMs = options.pollIntervalMs ?? WATCHDOG_POLL_INTERVAL_MS
    this.setIntervalImpl = options.setIntervalImpl ?? setInterval
    this.clearIntervalImpl = options.clearIntervalImpl ?? clearInterval
  }

  isDetached(): boolean {
    return this.detached
  }

  start(): void {
    if (this.timer) return
    this.timer = this.setIntervalImpl(() => {
      void this.tick()
    }, this.pollIntervalMs)
    // Never keep the process alive for presence bookkeeping alone.
    this.timer.unref?.()
  }

  stop(): void {
    if (!this.timer) return
    this.clearIntervalImpl(this.timer)
    this.timer = null
  }

  /** One sample + state transition. Exposed for tests. */
  async tick(): Promise<void> {
    if (this.ticking) return
    this.ticking = true
    try {
      const count = await this.options.countClients()
      if (count === null) return // unsupported — stay passive forever
      const now = this.now()
      if (count > 0) {
        this.everAttached = true
        this.zeroSince = null
        if (this.detached) {
          this.detached = false
          this.options.onAttach()
        }
        return
      }
      if (!this.everAttached) return // never saw a client: nothing to clear
      if (this.zeroSince === null) {
        this.zeroSince = now
        return
      }
      if (!this.detached && now - this.zeroSince >= this.options.graceMs) {
        this.detached = true
        this.options.onDetach()
      }
    } catch (error) {
      this.options.onError?.(error)
    } finally {
      this.ticking = false
    }
  }
}

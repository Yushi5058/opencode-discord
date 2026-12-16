/**
 * Workspace / VCS discovery without shelling out.
 *
 * Discord Rich Presence users want to show which project and branch they are
 * working on. Spawning `git` on every update would be wasteful and fails when
 * the binary is missing, so this module reads the filesystem directly:
 *
 *   - a repository root is the nearest ancestor containing `.git`;
 *   - `.git` may be a directory, or a file (`gitdir: …`) for worktrees and
 *     submodules, so both shapes are resolved;
 *   - the current branch comes from `<gitdir>/HEAD`, falling back to the short
 *     commit hash for a detached HEAD.
 */

import { readFileSync, statSync } from "node:fs"
import { basename, dirname, join, resolve } from "node:path"

export interface WorkspaceContext {
  /** Absolute path of the repository root, when one was found. */
  root?: string
  /** Repository directory name. */
  project?: string
  /** Current branch name, or short commit hash when detached. */
  branch?: string
}

const GITDIR_RE = /^gitdir:\s*(.+)$/m
const HEAD_REF_RE = /^ref:\s*refs\/(?:heads|tags|remotes)\/(.+)$/
const SHA_RE = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/i

/** Resolves the git directory for `dir`, handling `.git` files (worktrees). */
function resolveGitDir(dir: string): string | undefined {
  const dotGit = join(dir, ".git")
  try {
    const stats = statSync(dotGit)
    if (stats.isDirectory()) return dotGit
    if (stats.isFile()) {
      const match = GITDIR_RE.exec(readFileSync(dotGit, "utf8"))
      if (match?.[1]) return resolve(dir, match[1].trim())
    }
  } catch {
    // Not a repository at this level.
  }
  return undefined
}

/** Walks up from `start` looking for a `.git` entry, resolving it once. */
function findRepoRoot(start: string): { root: string; gitDir: string } | undefined {
  let current = resolve(start)
  while (true) {
    const gitDir = resolveGitDir(current)
    if (gitDir) return { root: current, gitDir }
    const parent = dirname(current)
    if (parent === current) return undefined
    current = parent
  }
}

/** Walks up from `start` to the filesystem root looking for a `.git` entry. */
export function findGitRoot(start: string): string | undefined {
  return findRepoRoot(start)?.root
}

/** Reads the current branch from a resolved git directory. */
function readBranchFromGitDir(gitDir: string): string | undefined {
  try {
    const head = readFileSync(join(gitDir, "HEAD"), "utf8").trim()
    const ref = HEAD_REF_RE.exec(head)
    if (ref?.[1]) return ref[1]
    if (SHA_RE.test(head)) return head.slice(0, 8)
  } catch {
    // Missing or unreadable HEAD (bare/corrupt repo) — no branch to show.
  }
  return undefined
}

/** Reads the current branch from `<gitdir>/HEAD`; detached HEAD → short hash. */
export function readGitBranch(root: string): string | undefined {
  const gitDir = resolveGitDir(root)
  return gitDir ? readBranchFromGitDir(gitDir) : undefined
}

/** Builds the template variable context for a project directory. */
export function getWorkspaceContext(directory: string): WorkspaceContext {
  const repo = findRepoRoot(directory)
  if (!repo) return {}
  return {
    root: repo.root,
    project: basename(repo.root) || undefined,
    branch: readBranchFromGitDir(repo.gitDir),
  }
}

/**
 * Wraps {@link getWorkspaceContext} with a short TTL cache. Presence pushes can
 * happen every few seconds; walking up the tree and reading `.git/HEAD` on
 * every push is wasted I/O, while a multi-second TTL still catches branch
 * switches quickly enough.
 */
export function createWorkspaceProvider(
  directory: string,
  ttlMs = 2000,
  now: () => number = Date.now,
): () => WorkspaceContext {
  let cached: WorkspaceContext | undefined
  let cachedAt = 0

  return () => {
    const timestamp = now()
    const elapsed = Math.max(0, timestamp - cachedAt)
    if (!cached || elapsed >= ttlMs) {
      try {
        cached = getWorkspaceContext(directory)
      } catch {
        // A transient filesystem error must never break a presence update.
        cached = {}
      }
      cachedAt = timestamp
    }
    return cached
  }
}

import { afterEach, describe, expect, test } from "bun:test"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  createWorkspaceProvider,
  findGitRoot,
  getWorkspaceContext,
  readGitBranch,
} from "./workspace"

const tempDirs: string[] = []

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "opencode-discord-workspace-"))
  tempDirs.push(dir)
  return dir
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

describe("workspace discovery", () => {
  test("finds the repository root from a nested directory and reads the branch", async () => {
    const root = await makeTempDir()
    await mkdir(join(root, ".git"))
    await writeFile(join(root, ".git", "HEAD"), "ref: refs/heads/feat/templates\n")
    const nested = join(root, "src", "utils")
    await mkdir(nested, { recursive: true })

    expect(findGitRoot(nested)).toBe(root)
    expect(readGitBranch(root)).toBe("feat/templates")
    expect(getWorkspaceContext(nested)).toEqual({
      root,
      project: root.split("/").pop() ?? "",
      branch: "feat/templates",
    })
  })

  test("returns an empty context outside a repository", async () => {
    const dir = await makeTempDir()
    expect(findGitRoot(dir)).toBeUndefined()
    expect(getWorkspaceContext(dir)).toEqual({})
  })

  test("uses the short commit hash for a detached HEAD", async () => {
    const root = await makeTempDir()
    await mkdir(join(root, ".git"))
    const sha = "0123456789abcdef0123456789abcdef01234567"
    await writeFile(join(root, ".git", "HEAD"), `${sha}\n`)

    expect(readGitBranch(root)).toBe("01234567")
  })

  test("resolves a worktree .git file pointing at the real git directory", async () => {
    const root = await makeTempDir()
    const realGitDir = join(root, "actual-gitdir")
    await mkdir(realGitDir)
    await writeFile(join(realGitDir, "HEAD"), "ref: refs/heads/worktree-branch\n")

    const worktree = join(root, "worktree")
    await mkdir(worktree)
    await writeFile(join(worktree, ".git"), "gitdir: ../actual-gitdir\n")

    expect(findGitRoot(worktree)).toBe(worktree)
    expect(readGitBranch(worktree)).toBe("worktree-branch")
  })

  test("keeps root/project when HEAD is unreadable", async () => {
    const root = await makeTempDir()
    await mkdir(join(root, ".git"))

    const context = getWorkspaceContext(root)
    expect(context.root).toBe(root)
    expect(context.branch).toBeUndefined()
  })

  test("shows tag refs and absolute gitdir targets", async () => {
    const root = await makeTempDir()
    const realGitDir = join(root, "gitdir-elsewhere")
    await mkdir(realGitDir)
    await writeFile(join(realGitDir, "HEAD"), "ref: refs/tags/v1.2.3\n")

    const worktree = join(root, "worktree")
    await mkdir(worktree)
    await writeFile(join(worktree, ".git"), `gitdir: ${realGitDir}\n`)

    expect(readGitBranch(worktree)).toBe("v1.2.3")
  })

  test("provider caches context until the TTL elapses", async () => {
    const root = await makeTempDir()
    await mkdir(join(root, ".git"))
    await writeFile(join(root, ".git", "HEAD"), "ref: refs/heads/main\n")

    let now = 1_000
    const provider = createWorkspaceProvider(root, 2_000, () => now)

    expect(provider().branch).toBe("main")

    await writeFile(join(root, ".git", "HEAD"), "ref: refs/heads/dev\n")
    now = 2_000
    expect(provider().branch).toBe("main") // still cached

    now = 3_000
    expect(provider().branch).toBe("dev")
  })
})

import { describe, expect, test } from "bun:test"
import {
  readRegisteredServicePort,
  readRegisteredServiceUrl,
  resolveServicePort,
  serviceRegistryPaths,
} from "./service-url"

describe("resolveServicePort", () => {
  test("extracts explicit ports from URL objects and strings", () => {
    expect(resolveServicePort(new URL("http://127.0.0.1:49374"))).toBe(49374)
    expect(resolveServicePort("http://127.0.0.1:4517/")).toBe(4517)
  })

  test("ignores URLs without an explicit port or invalid input", () => {
    expect(resolveServicePort(new URL("http://127.0.0.1"))).toBeUndefined()
    expect(resolveServicePort("not a url")).toBeUndefined()
    expect(resolveServicePort(undefined)).toBeUndefined()
  })
})

describe("serviceRegistryPaths", () => {
  test("prefers XDG_STATE_HOME and falls back to ~/.local/state", () => {
    const paths = serviceRegistryPaths({
      home: "/home/u",
      env: { XDG_STATE_HOME: "/xdg/state" } as NodeJS.ProcessEnv,
      platform: "linux",
    })
    expect(paths).toContain("/xdg/state/opencode/service.json")
    expect(paths).toContain("/home/u/.local/state/opencode/service.json")
  })

  test("includes platform-specific state locations", () => {
    const mac = serviceRegistryPaths({
      home: "/Users/u",
      env: {} as NodeJS.ProcessEnv,
      platform: "darwin",
    })
    expect(mac).toContain("/Users/u/Library/Application Support/opencode/service.json")

    const win = serviceRegistryPaths({
      home: "C:\\Users\\u",
      env: { LOCALAPPDATA: "C:\\Users\\u\\AppData\\Local" } as NodeJS.ProcessEnv,
      platform: "win32",
    })
    expect(
      win.some((path) => path.includes("AppData\\Local") && path.includes("service.json")),
    ).toBe(true)
  })
})

describe("readRegisteredServiceUrl / readRegisteredServicePort", () => {
  const pid = 4242

  function fakeReader(files: Record<string, string>) {
    return async (path: string) => {
      if (!(path in files)) throw Object.assign(new Error("missing"), { code: "ENOENT" })
      return files[path]
    }
  }

  test("reads the URL when the registered PID matches", async () => {
    const path = "/home/u/.local/state/opencode/service.json"
    const url = "http://127.0.0.1:49374"
    const options = {
      pid,
      home: "/home/u",
      env: {} as NodeJS.ProcessEnv,
      platform: "linux" as const,
      readFileImpl: fakeReader({
        [path]: JSON.stringify({ url, pid, password: "secret" }),
      }),
    }

    expect(await readRegisteredServiceUrl(options)).toBe(url)
    expect(await readRegisteredServicePort(options)).toBe(49374)
  })

  test("ignores a registration owned by another process", async () => {
    const path = "/home/u/.local/state/opencode/service.json"
    const options = {
      pid,
      home: "/home/u",
      env: {} as NodeJS.ProcessEnv,
      platform: "linux" as const,
      readFileImpl: fakeReader({
        [path]: JSON.stringify({ url: "http://127.0.0.1:49374", pid: pid + 1 }),
      }),
    }

    expect(await readRegisteredServiceUrl(options)).toBeUndefined()
    expect(await readRegisteredServicePort(options)).toBeUndefined()
  })

  test("skips malformed files and continues to the next candidate", async () => {
    const xdg = "/xdg/opencode/service.json"
    const fallback = "/home/u/.local/state/opencode/service.json"
    const options = {
      pid,
      home: "/home/u",
      env: { XDG_STATE_HOME: "/xdg" } as NodeJS.ProcessEnv,
      platform: "linux" as const,
      readFileImpl: fakeReader({
        [xdg]: "{not json",
        [fallback]: JSON.stringify({ url: "http://127.0.0.1:5000", pid }),
      }),
    }

    expect(await readRegisteredServicePort(options)).toBe(5000)
  })

  test("ignores registrations without an explicit port", async () => {
    const path = "/home/u/.local/state/opencode/service.json"
    const options = {
      pid,
      home: "/home/u",
      env: {} as NodeJS.ProcessEnv,
      platform: "linux" as const,
      readFileImpl: fakeReader({
        [path]: JSON.stringify({ url: "http://127.0.0.1", pid }),
      }),
    }

    expect(await readRegisteredServicePort(options)).toBeUndefined()
  })
})

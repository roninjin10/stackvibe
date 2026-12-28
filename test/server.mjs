import { spawn } from "node:child_process"
import { createServer } from "node:net"
import { once } from "node:events"
import { setTimeout as delay } from "node:timers/promises"

const entries = { vibe: "dist/app-vibe/server.js", ts: "dist/baseline/app-ts-baseline/server.js" }
export async function start(kind, filename, {
  args = [entries[kind]], startupMs = 12000, shutdownMs = 1000
} = {}) {
  const socket = createServer().listen(0, "127.0.0.1")
  await once(socket, "listening")
  const port = socket.address().port
  await new Promise(resolve => socket.close(resolve))
  const child = spawn(process.execPath, args, { env: { ...process.env, PORT: String(port),
    STACKVIBE_DB: filename }, stdio: ["ignore", "pipe", "pipe"] })
  const done = once(child, "exit")
  let log = ""
  for (const out of [child.stdout, child.stderr]) out.on("data", chunk => { log = (log + chunk).slice(-12000) })
  const url = "http://127.0.0.1:" + port
  const running = () => child.exitCode === null && child.signalCode === null
  const waitForExit = () => Promise.race([done, delay(shutdownMs, false, {ref:false})])
  const close = async () => {
    if (!running()) return
    child.kill("SIGTERM")
    if (await waitForExit()) return
    child.kill("SIGKILL")
    if (!await waitForExit()) throw Error(kind + " failed to stop\n" + log)
  }
  // One deadline covers all health requests, including stalled connections.
  const signal = AbortSignal.timeout(startupMs)
  while (!signal.aborted && running()) {
    try {
      const response = await fetch(url + "/api/health", { signal })
      await response.body?.cancel()
      if (response.ok) return { url, close, logs: () => log }
    } catch {
      // Refused connections are expected while the process starts.
    }
    await delay(100, undefined, { signal }).catch(error => {
      if (!signal.aborted) throw error
    })
  }
  await close()
  throw Error(kind + " failed to start\n" + log)
}

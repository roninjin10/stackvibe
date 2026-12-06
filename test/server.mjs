import { spawn } from "node:child_process"
import { createServer } from "node:net"
import { once } from "node:events"
import { setTimeout as delay } from "node:timers/promises"

const entries = { vibe: "dist/app-vibe/server.js", ts: "dist/baseline/app-ts-baseline/server.js" }
export async function start(kind, filename) {
  const socket = createServer().listen(0, "127.0.0.1")
  await once(socket, "listening")
  const port = socket.address().port
  await new Promise(resolve => socket.close(resolve))
  const child = spawn(process.execPath, [entries[kind]], { env: { ...process.env, PORT: String(port),
    STACKVIBE_DB: filename }, stdio: ["ignore", "pipe", "pipe"] })
  const done = once(child, "exit")
  let log = ""
  for (const out of [child.stdout, child.stderr]) out.on("data", chunk => { log = (log + chunk).slice(-12000) })
  const url = "http://127.0.0.1:" + port
  const close = async () => {
    if (child.exitCode === null && child.signalCode === null) child.kill("SIGTERM")
    await done
  }
  for (let i = 0; i < 120 && child.exitCode === null; i++) {
    try { if ((await fetch(url + "/api/health")).ok) return { url, close, logs: () => log } } catch {}
    await delay(100)
  }
  await close()
  throw Error(kind + " failed to start\n" + log)
}

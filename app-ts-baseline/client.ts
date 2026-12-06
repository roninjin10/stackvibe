import { hc } from "hono/client"
import type { routes } from "./api.js"

export const trackerClient = (baseUrl: string) => hc<typeof routes>(baseUrl)

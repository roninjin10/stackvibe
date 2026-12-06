import { Effect } from "effect"
import { FetchHttpClient } from "effect/http"
import { HttpApiClient } from "effect/http-api"
import { TrackerApi, ProjectId, IssueId } from "../dist/app-vibe/tracker.js"

export const readProjectIssues = (baseUrl: string, id: typeof ProjectId.Type) => Effect.gen(function* () {
  const client = yield* HttpApiClient.make(TrackerApi,{ baseUrl })
  return yield* client.TrackerApi.issues({ params: { id }, query: {} })
}).pipe(Effect.provide(FetchHttpClient.layer))

export function verifyBrands(id: typeof IssueId.Type) {
  // @ts-expect-error A stock TypeScript caller cannot substitute an IssueId.
  return readProjectIssues("http://localhost",id)
}
export async function exercise(baseUrl: string) {
  const client = Effect.gen(function* () {
    const api = yield* HttpApiClient.make(TrackerApi,{baseUrl})
    const projects = yield* api.TrackerApi.projects()
    const total = yield* api.TrackerApi.health()
    return { projects, total:total.total }
  }).pipe(Effect.provide(FetchHttpClient.layer))
  return Effect.runPromise(client)
}

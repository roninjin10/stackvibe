import { createRoute } from "@hono/zod-openapi"
interface Plain { name: string }
export const check = createRoute({method:"get",path:"/plain",responses:{200:{description:"Success",content:{"application/json":{schema:Plain}}}}})

import { sql } from "drizzle-orm"
export const check = sql`SELECT titel FROM issues`

import { sql } from "drizzle-orm"
export const check = (table: string) => sql`SELECT id FROM ${sql.raw(table)}`

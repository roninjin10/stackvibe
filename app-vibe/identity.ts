import { randomUUID } from "node:crypto"

/** @throws {never} */
export function nextId(): string {
  return randomUUID()
}

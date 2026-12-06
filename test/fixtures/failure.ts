class Missing extends Error {}
export async function check(): Promise<number> { throw new Missing() }

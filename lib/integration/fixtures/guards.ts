import { createQuery, UnauthorizedError } from "seamlessrpc/server"

export const protectedQuery = createQuery(() => {
	throw new UnauthorizedError()
})

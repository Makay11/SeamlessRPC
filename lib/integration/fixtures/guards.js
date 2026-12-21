import { createProcedure, UnauthorizedError } from "seamlessrpc/server"

export const protectedProcedure = createProcedure(() => {
	throw new UnauthorizedError()
})

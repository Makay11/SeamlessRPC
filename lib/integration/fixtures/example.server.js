import { procedure } from "seamlessrpc/server"
import { z } from "zod"

import { protectedProcedure } from "./guards.js"

export const echo = procedure(z.string(), (value) => value)
export const restricted = protectedProcedure(() => "private value")
export const failure = procedure(() => {
	throw new Error("private diagnostic")
})

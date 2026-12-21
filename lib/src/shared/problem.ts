import type { JsonValue } from "type-fest"

const codes = [
	"INVALID_REQUEST",
	"UNSUPPORTED_MEDIA_TYPE",
	"VALIDATION",
	"UNAUTHORIZED",
	"FORBIDDEN",
	"NOT_FOUND",
	"RPC_ERROR",
	"INTERNAL",
] as const
export type RpcProblem<Details extends JsonValue = JsonValue> = {
	code: (typeof codes)[number]
	message: string
	details?: Details
}

export function parseProblem(text: string): RpcProblem | undefined {
	try {
		const value = JSON.parse(text) as RpcProblem | null
		if (
			value != null
			&& codes.includes(value.code)
			&& typeof value.message === "string"
		)
			return value
	} catch {
		// Custom error responses can be plain text.
	}
	return undefined
}

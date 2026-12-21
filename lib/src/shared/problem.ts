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

export function asProblem(input: unknown): RpcProblem | undefined {
	const value = input as RpcProblem | null
	if (
		value != null
		&& codes.includes(value.code)
		&& typeof value.message === "string"
	)
		return value
	return undefined
}

export function parseProblem(text: string): RpcProblem | undefined {
	try {
		return asProblem(JSON.parse(text))
	} catch {
		// Custom error responses can be plain text.
	}
	return undefined
}

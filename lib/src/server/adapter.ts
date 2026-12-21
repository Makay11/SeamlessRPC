import {
	createRpc,
	getHttpStatusCode,
	RpcError,
	UnsupportedMediaTypeError,
	ValidationError,
} from "../server.ts"
import type { RpcProblem } from "../shared/problem.ts"

export const adapter = { createRpc, getHttpStatusCode }
export type Diagnostic = (error: unknown) => void

export function requireJson(request: Request) {
	if (
		request.headers.get("content-type")?.split(";", 1)[0]!.trim().toLowerCase()
		!== "application/json"
	)
		throw new UnsupportedMediaTypeError()
}

export function problem(
	error: unknown,
	report: Diagnostic = console.error,
): RpcProblem {
	if (error instanceof RpcError) {
		const body: RpcProblem = { code: error.code, message: error.message }
		if (error instanceof ValidationError && error.error !== undefined)
			body.details = error.error
		return body
	}
	report(error)
	return { code: "INTERNAL", message: "Internal Server Error" }
}
export function failure(error: unknown, report?: Diagnostic) {
	return Response.json(problem(error, report), {
		status: error instanceof RpcError ? adapter.getHttpStatusCode(error) : 500,
	})
}

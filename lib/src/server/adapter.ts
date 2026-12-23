import {
	createRpc,
	getHttpStatusCode,
	MethodNotAllowedError,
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

function problem(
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
		headers:
			error instanceof MethodNotAllowedError ? { Allow: error.allow } : {},
		status: error instanceof RpcError ? adapter.getHttpStatusCode(error) : 500,
	})
}

// Flush headers even when the procedure has not produced a value yet.
export function eventResponse(
	source: ReadableStream<unknown>,
	report?: Diagnostic,
): Response {
	const reader = source.getReader()
	const encoder = new TextEncoder()
	let cancelled = false
	const body = new ReadableStream<Uint8Array>({
		start(controller) {
			controller.enqueue(encoder.encode("[2]\n"))
		},
		async pull(controller) {
			try {
				const { value, done } = await reader.read()
				if (cancelled) return
				if (done) {
					reader.releaseLock()
					controller.close()
					return
				}
				controller.enqueue(encoder.encode(`[0,${JSON.stringify(value)}]\n`))
			} catch (error) {
				// Serialization can fail while the source is still producing values.
				await reader.cancel(error).catch(() => undefined)
				reader.releaseLock()
				controller.enqueue(
					encoder.encode(`[1,${JSON.stringify(problem(error, report))}]\n`),
				)
				controller.close()
			}
		},
		async cancel(reason: unknown) {
			cancelled = true
			try {
				await reader.cancel(reason)
			} finally {
				reader.releaseLock()
			}
		},
	})
	return new Response(body, {
		headers: {
			"Content-Type": "application/x-ndjson",
			"Cache-Control": "no-cache",
		},
	})
}

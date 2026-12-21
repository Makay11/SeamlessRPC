import type { Context } from "elysia"
import type { JsonValue, Promisable } from "type-fest"

import {
	defineState,
	InvalidRequestBodyError,
	type Options as RpcOptions,
	runWithAsyncState,
} from "./server.ts"
import {
	adapter,
	type Diagnostic,
	failure,
	problem,
	requireJson,
} from "./server/adapter.ts"
import { setRequestSignal } from "./server/signal.ts"

export type OnRequest = (ctx: Context) => Promisable<void>
export type OnError = (ctx: Context, error: unknown) => Promisable<Response>
export type Options = {
	onDiagnostic?: Diagnostic
	onRequest?: OnRequest | undefined
	onError?: OnError | undefined
	files?: RpcOptions | undefined
}

const { createState: createContext, useStateOrThrow: useContext } =
	defineState<Context>()
export { useContext }

export async function createRpc({
	onRequest,
	onError,
	files,
	onDiagnostic,
}: Options = {}) {
	const rpc = await adapter.createRpc(files)
	return async (ctx: Context, procedureId: string): Promise<Response> =>
		runWithAsyncState(async () => {
			try {
				createContext(ctx)
				setRequestSignal(ctx.request.signal)
				await onRequest?.(ctx)
				requireJson(ctx.request)
				const args: unknown =
					ctx.body === undefined ?
						await ctx.request.json().catch(() => null)
					:	ctx.body
				if (!Array.isArray(args)) throw new InvalidRequestBodyError()
				const result = await rpc(procedureId, args as Array<JsonValue>)
				if (result === undefined) return new Response(null, { status: 204 })
				if (result instanceof ReadableStream)
					return eventResponse(result, onDiagnostic)
				return Response.json(result)
			} catch (error) {
				if (onError != null) return onError(ctx, error)
				return failure(error, onDiagnostic)
			}
		})
}

function eventResponse(
	source: ReadableStream<unknown>,
	report?: Diagnostic,
): Response {
	const reader = source.getReader()
	const encoder = new TextEncoder()
	const body = new ReadableStream<Uint8Array>({
		start(controller) {
			controller.enqueue(encoder.encode("event: connected\ndata: \n\n"))
		},
		async pull(controller) {
			try {
				const { value, done } = await reader.read()
				if (done) {
					reader.releaseLock()
					controller.close()
					return
				}
				controller.enqueue(encoder.encode(`data: ${JSON.stringify(value)}\n\n`))
			} catch (error) {
				reader.releaseLock()
				controller.enqueue(
					encoder.encode(
						`event: error\ndata: ${JSON.stringify(problem(error, report))}\n\n`,
					),
				)
				controller.close()
			}
		},
		async cancel(reason: unknown) {
			try {
				await reader.cancel(reason)
			} finally {
				reader.releaseLock()
			}
		},
	})
	return new Response(body, {
		headers: {
			"Content-Type": "text/event-stream",
			"Cache-Control": "no-cache",
		},
	})
}

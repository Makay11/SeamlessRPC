import type { Context } from "elysia"
import type { JsonValue, Promisable } from "type-fest"

import {
	defineState,
	InvalidRequestBodyError,
	type Options as RpcOptions,
	RpcError,
	runWithAsyncState,
} from "./server.ts"
import { adapter } from "./server/adapter.ts"
import { setRequestSignal } from "./server/signal.ts"

export type OnRequest = (ctx: Context) => Promisable<void>
export type OnError = (ctx: Context, error: unknown) => Promisable<Response>
export type Options = {
	onRequest?: OnRequest | undefined
	onError?: OnError | undefined
	files?: RpcOptions | undefined
}

const { createState: createContext, useStateOrThrow: useContext } =
	defineState<Context>()
export { useContext }

export async function createRpc({ onRequest, onError, files }: Options = {}) {
	const rpc = await adapter.createRpc(files)
	return async (ctx: Context, procedureId: string): Promise<Response> =>
		runWithAsyncState(async () => {
			try {
				createContext(ctx)
				setRequestSignal(ctx.request.signal)
				await onRequest?.(ctx)
				if (!Array.isArray(ctx.body)) throw new InvalidRequestBodyError()
				const result = await rpc(procedureId, ctx.body as Array<JsonValue>)
				if (result === undefined) return new Response(null, { status: 204 })
				if (result instanceof ReadableStream) return eventResponse(result)
				return Response.json(result)
			} catch (error) {
				if (onError != null) return onError(ctx, error)
				if (error instanceof RpcError)
					return Response.json(error, {
						status: adapter.getHttpStatusCode(error),
					})
				return Response.json("Internal Server Error", { status: 500 })
			}
		})
}

function eventResponse(source: ReadableStream<unknown>): Response {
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
				controller.error(error)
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

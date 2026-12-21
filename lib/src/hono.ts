import type { Context } from "hono"
import { streamSSE } from "hono/streaming"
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

	return async (ctx: Context, procedureId: string) =>
		runWithAsyncState(async () => {
			try {
				createContext(ctx)
				setRequestSignal(ctx.req.raw.signal)

				if (onRequest != null) {
					await onRequest(ctx)
				}

				const mediaType = ctx.req
					.header("content-type")
					?.split(";", 1)[0]!
					.trim()
					.toLowerCase()
				if (mediaType !== "application/json")
					return ctx.json("Unsupported Media Type", 415)

				let args

				try {
					args = await ctx.req.json<JsonValue>()
				} catch {
					throw new InvalidRequestBodyError()
				}

				if (!Array.isArray(args)) {
					throw new InvalidRequestBodyError()
				}

				const result = await rpc(procedureId, args)

				if (result === undefined) {
					ctx.status(204)
					return ctx.body(null)
				}

				if (result instanceof ReadableStream) {
					return streamSSE(ctx, async (stream) => {
						const reader: ReadableStreamDefaultReader<unknown> =
							result.getReader()

						stream.onAbort(async () => reader.cancel())

						await stream.writeSSE({
							event: "connected",
							data: "",
						})

						try {
							for (;;) {
								const { done, value } = await reader.read()

								if (done) break

								await stream.writeSSE({
									data: JSON.stringify(value),
								})
							}
						} catch (error) {
							await stream.writeSSE({
								event: "error",
								data:
									error instanceof RpcError ?
										error.message
									:	"Internal Server Error",
							})
						} finally {
							reader.releaseLock()
						}
					})
				}

				return ctx.json(result)
			} catch (error) {
				if (onError != null) {
					return onError(ctx, error)
				}

				if (error instanceof RpcError) {
					return ctx.json(error, adapter.getHttpStatusCode(error))
				}

				throw error
			}
		})
}

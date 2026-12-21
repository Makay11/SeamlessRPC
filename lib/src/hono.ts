import type { Context } from "hono"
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
	eventResponse,
	failure,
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

	return async (ctx: Context, procedureId: string) =>
		runWithAsyncState(async () => {
			try {
				createContext(ctx)
				setRequestSignal(ctx.req.raw.signal)

				if (onRequest != null) {
					await onRequest(ctx)
				}

				requireJson(ctx.req.raw)
				let args

				try {
					args = await ctx.req.json<JsonValue>()
				} catch {
					throw new InvalidRequestBodyError()
				}

				if (!Array.isArray(args)) {
					throw new InvalidRequestBodyError()
				}

				const result = await rpc(procedureId, args, ctx.req.raw.method)

				if (result === undefined) {
					ctx.status(204)
					return ctx.body(null)
				}

				if (result instanceof ReadableStream) {
					return eventResponse(result, onDiagnostic)
				}

				return ctx.json(result)
			} catch (error) {
				if (onError != null) {
					return onError(ctx, error)
				}

				return failure(error, onDiagnostic)
			}
		})
}

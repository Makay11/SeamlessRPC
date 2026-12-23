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
				const result = await rpc(
					procedureId,
					args as Array<JsonValue>,
					ctx.request.method,
				)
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

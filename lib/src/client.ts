import type { JsonValue, Promisable } from "type-fest"

import { eventStream } from "./shared/eventStream.ts"
import { asProblem, parseProblem, type RpcProblem } from "./shared/problem.ts"

export type { RpcProblem } from "./shared/problem.ts"

declare const __SEAMLESSRPC_URL: string
declare const __SEAMLESSRPC_CREDENTIALS: RequestCredentials
declare const __SEAMLESSRPC_QUERY: boolean
declare const __SEAMLESSRPC_STREAMING: boolean

export class RpcClientError extends Error {
	public response
	readonly problem: RpcProblem | undefined

	constructor(response: Response, problem?: RpcProblem) {
		super(problem?.message ?? response.statusText)
		this.problem = problem
		this.response = response
	}
}

export type CallOptions = {
	signal?: AbortSignal
	timeoutMs?: number
	headers?: Record<string, string>
}
export type ClientOptions = Omit<CallOptions, "signal"> & {
	url?: string
	fetch?: typeof fetch
	onRequest?: (init: RequestInit) => Promisable<void>
	onResponse?: (response: Response) => Promisable<void>
}

let defaults: ClientOptions = {}
const bindings = new WeakMap<object, { id: string; options: CallOptions }>()
export function isRpcClient(value: object) {
	return bindings.has(value)
}

export function configureClient(options: ClientOptions) {
	defaults = { ...options }
}

export function withOptions<Args extends Array<JsonValue>, Result>(
	procedure: (...args: Args) => Promise<Result>,
	options: CallOptions,
): (...args: Args) => Promise<Result> {
	const binding = bindings.get(procedure)
	if (binding === undefined)
		throw new TypeError("Expected a Vite RPC procedure")
	const previous = binding.options
	const headers = new Headers(previous.headers)
	for (const [key, value] of Object.entries(options.headers ?? {}))
		headers.set(key, value)
	const merged = {
		...previous,
		...options,
		headers: Object.fromEntries(headers),
	}
	if (previous.signal != null && options.signal != null)
		merged.signal = AbortSignal.any([previous.signal, options.signal])
	return rpc(binding.id, merged) as unknown as (
		...args: Args
	) => Promise<Result>
}

export function rpc(
	procedureId: string,
	options: CallOptions & { query?: true } = {},
) {
	const execute = async (...args: Array<JsonValue>) => {
		const config = defaults
		const abortController = new AbortController()
		const signals = [abortController.signal]
		if (options.signal != null) signals.push(options.signal)
		const timeout = options.timeoutMs ?? config.timeoutMs
		if (timeout !== undefined) signals.push(AbortSignal.timeout(timeout))
		const signal = AbortSignal.any(signals)
		signal.throwIfAborted()
		const headers = new Headers(config.headers)
		for (const [key, value] of Object.entries(options.headers ?? {}))
			headers.set(key, value)
		headers.set("Content-Type", "application/json")
		const init: RequestInit = {
			method: __SEAMLESSRPC_QUERY && options.query === true ? "QUERY" : "POST",
			credentials: __SEAMLESSRPC_CREDENTIALS,
			headers,
			body: JSON.stringify(args),
			signal,
		}
		await config.onRequest?.(init)
		signal.throwIfAborted()
		const response = await (config.fetch ?? fetch)(
			`${config.url ?? __SEAMLESSRPC_URL}/${procedureId}`,
			init,
		)
		try {
			await config.onResponse?.(response)
		} catch (error) {
			abortController.abort()
			throw error
		}
		const type = response.headers.get("Content-Type") ?? ""
		if (!response.ok) {
			const body =
				type.includes("application/json") ?
					parseProblem(await response.clone().text())
				:	undefined
			throw new RpcClientError(response, body)
		}

		if (response.status === 204) {
			return
		}

		if (/^\s*application\/x-ndjson\s*(?:;|$)/i.test(type)) {
			if (!__SEAMLESSRPC_STREAMING) {
				abortController.abort()
				throw new Error("JSONL support is not enabled.")
			}

			function abort() {
				abortController.abort()
			}

			window.addEventListener("beforeunload", abort)

			return eventStream(({ enqueue, close, error }) => {
				response
					.body!.pipeThrough(new TextDecoderStream())
					.pipeThrough(splitLines())
					.pipeTo(
						new WritableStream({
							write(line) {
								const frame: unknown = JSON.parse(line)
								if (!Array.isArray(frame))
									throw new Error("Invalid stream frame")
								if (frame.length === 1 && frame[0] === 2) return
								if (frame.length === 2 && frame[0] === 0) {
									enqueue(frame[1] as JsonValue)
									return
								}
								if (frame.length === 2 && frame[0] === 1) {
									const body = asProblem(frame[1])
									if (body !== undefined)
										throw new RpcClientError(response, body)
								}
								throw new Error("Invalid stream frame")
							},
							close,
						}),
					)
					.catch((e: unknown) => {
						error(e as Error)
					})

				return () => {
					abort()
					window.removeEventListener("beforeunload", abort)
				}
			})
		}

		return response.json() as Promise<JsonValue>
	}
	bindings.set(execute, { id: procedureId, options })
	return execute
}

function splitLines() {
	const fragments: Array<string> = []
	return new TransformStream<string, string>({
		transform(chunk, controller) {
			let start = 0
			for (;;) {
				const end = chunk.indexOf("\n", start)
				if (end === -1) break
				fragments.push(chunk.slice(start, end))
				controller.enqueue(fragments.join(""))
				fragments.length = 0
				start = end + 1
			}
			if (start < chunk.length) fragments.push(chunk.slice(start))
		},
		flush(controller) {
			if (fragments.length > 0) controller.enqueue(fragments.join(""))
		},
	})
}

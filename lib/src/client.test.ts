import assert from "node:assert"
import { beforeEach, describe, it, type Mock, mock } from "node:test"

import {
	configureClient,
	isRpcClient,
	rpc,
	RpcClientError,
	withOptions,
} from "./client.ts"

declare global {
	var __SEAMLESSRPC_URL: string
	var __SEAMLESSRPC_CREDENTIALS: RequestCredentials
	var __SEAMLESSRPC_QUERY: boolean
	var __SEAMLESSRPC_STREAMING: boolean

	var window: Window & typeof globalThis
}

describe("RpcClientError", () => {
	it("extends Error", () => {
		assert(
			new RpcClientError(new Response(null, { status: 500 })) instanceof Error,
		)
	})

	it("sets the message to the response status text", () => {
		const response = new Response(null, {
			status: 500,
			statusText: "Internal Server Error",
		})

		assert.strictEqual(
			new RpcClientError(response).message,
			"Internal Server Error",
		)
	})

	it("exposes the response", () => {
		const response = new Response(null, { status: 500 })

		assert.strictEqual(new RpcClientError(response).response, response)
	})
})

describe("rpc", () => {
	let window: typeof globalThis.window

	let fetch: Mock<typeof globalThis.fetch>

	beforeEach(() => {
		globalThis.__SEAMLESSRPC_QUERY = false
		globalThis.__SEAMLESSRPC_URL = "http://localhost:3000"
		globalThis.__SEAMLESSRPC_CREDENTIALS = "include"
		globalThis.__SEAMLESSRPC_STREAMING = false

		window = globalThis.window = {} as typeof globalThis.window

		fetch = globalThis.fetch = mock.fn(() => {
			throw new Error("Missing mock implementation.")
		})
	})

	function mockResponse(response: Response) {
		fetch.mock.mockImplementationOnce(async () => Promise.resolve(response))
	}

	it("keeps the query method through composed options without affecting mutations", async () => {
		globalThis.__SEAMLESSRPC_QUERY = true
		mockResponse(Response.json(1))
		await withOptions(
			withOptions(rpc("list", { query: true }), { headers: { a: "1" } }),
			{ timeoutMs: 1000 },
		)()
		mockResponse(Response.json(2))
		await rpc("save")()
		assert.deepStrictEqual(
			fetch.mock.calls.map((call) => call.arguments[1]!.method),
			["QUERY", "POST"],
		)
	})
	it("requires an exact JSONL media type before parameters", async () => {
		mockResponse(
			new Response("42", {
				headers: {
					"Content-Type": "application/x-ndjson-extra; charset=utf-8",
				},
			}),
		)
		assert.strictEqual(await rpc("value")(), 42)
	})

	it("recognizes JSONL with media type parameters", async () => {
		globalThis.__SEAMLESSRPC_STREAMING = true
		window.addEventListener = mock.fn()
		window.removeEventListener = mock.fn()
		mockResponse(
			new Response("", {
				headers: { "content-type": "Application/X-Ndjson; charset=utf-8" },
			}),
		)
		const stream = await rpc("events")()
		assert(stream instanceof ReadableStream)
		await stream.cancel()
	})

	it("sends a POST request", async () => {
		globalThis.__SEAMLESSRPC_QUERY = false
		globalThis.__SEAMLESSRPC_URL = "http://localhost:1234"
		globalThis.__SEAMLESSRPC_CREDENTIALS = "same-origin"

		mockResponse(new Response(JSON.stringify("hello world!")))

		const execute = rpc("foo/bar/baz")

		const result = await execute("hello", "world")

		assert.deepStrictEqual(result, "hello world!")

		assert.strictEqual(fetch.mock.callCount(), 1)

		const [url, rawOptions] = fetch.mock.calls[0]!.arguments

		assert.strictEqual(url, "http://localhost:1234/foo/bar/baz")

		assert(rawOptions != null)

		const { signal, headers, ...options } = rawOptions
		assert.strictEqual(
			new Headers(headers).get("content-type"),
			"application/json",
		)

		assert.deepStrictEqual(options, {
			method: "POST",
			credentials: "same-origin",
			body: JSON.stringify(["hello", "world"]),
		})

		assert(signal != null)
	})

	it("throws if the response is not ok", async () => {
		mockResponse(new Response(null, { status: 500 }))

		const execute = rpc("foo/bar/baz")

		await assert.rejects(
			execute(),
			new RpcClientError(new Response(null, { status: 500 })),
		)
	})

	it("exposes typed problems while preserving the original response", async () => {
		const body = { code: "VALIDATION", message: "invalid", details: ["field"] }
		const response = Response.json(body, { status: 400 })
		mockResponse(response)
		await assert.rejects(rpc("bad")(), { problem: body })
		assert.deepStrictEqual(await response.json(), body)
	})
	it("accepts nonstandard JSON failures", async () => {
		mockResponse(
			new Response("bad", {
				status: 500,
				headers: { "content-type": "application/json" },
			}),
		)
		await assert.rejects(rpc("bad")(), RpcClientError)
	})
	it("returns undefined if the response is 204", async () => {
		mockResponse(new Response(null, { status: 204 }))

		const execute = rpc("foo/bar/baz")

		assert.strictEqual(await execute(), undefined)
	})

	it("returns the parsed JSON response body if the response is not an event stream", async () => {
		mockResponse(new Response(JSON.stringify({ hello: "world" })))

		const execute = rpc("foo/bar/baz")

		assert.deepStrictEqual(await execute(), { hello: "world" })
	})

	describe("JSONL", () => {
		let addEventListener: Mock<typeof window.addEventListener>
		let removeEventListener: Mock<typeof window.removeEventListener>

		let responseStreamController: ReadableStreamController<Uint8Array>

		let _execute: ReturnType<typeof rpc>

		beforeEach(() => {
			globalThis.__SEAMLESSRPC_STREAMING = true

			addEventListener = window.addEventListener = mock.fn()
			removeEventListener = window.removeEventListener = mock.fn()

			mockResponse(
				new Response(
					new ReadableStream({
						start(controller) {
							responseStreamController = controller
						},
					}),
					{
						status: 200,
						headers: { "content-type": "application/x-ndjson" },
					},
				),
			)

			_execute = rpc("foo/bar/baz")
		})

		async function execute() {
			const stream = await _execute()

			assert(stream instanceof ReadableStream)

			return stream
		}

		function getSignal() {
			return fetch.mock.calls[0]!.arguments[1]!.signal!
		}

		const encoder = new TextEncoder()

		function enqueueMessage(frame: unknown) {
			responseStreamController.enqueue(
				encoder.encode(`${JSON.stringify(frame)}\n`),
			)
		}
		for (const frame of [{}, [3, 1], [0], [2, null], [1, null]]) {
			it(`rejects malformed frame ${JSON.stringify(frame)}`, async () => {
				const reader = (await execute()).getReader()
				enqueueMessage(frame)
				await assert.rejects(reader.read(), /Invalid stream frame/)
				assert(getSignal().aborted)
			})
		}
		it("throws if the response is an event stream but JSONL support is not enabled", async () => {
			globalThis.__SEAMLESSRPC_STREAMING = false

			await assert.rejects(
				execute(),
				new Error("JSONL support is not enabled."),
			)
			assert.strictEqual(getSignal().aborted, true)
		})

		it("aborts the request on beforeunload", async () => {
			assert.strictEqual(addEventListener.mock.callCount(), 0)

			await execute()

			assert.strictEqual(addEventListener.mock.callCount(), 1)

			const [addedEvent, addedListener] =
				addEventListener.mock.calls[0]!.arguments

			assert.strictEqual(addedEvent, "beforeunload")
			assert(addedListener instanceof Function)

			const signal = getSignal()

			assert.strictEqual(signal.aborted, false)

			addedListener(new Event("fake_event"))

			assert.strictEqual(signal.aborted, true)
		})

		it("aborts the request when the stream is cancelled", async () => {
			const stream = await execute()

			const signal = getSignal()

			assert.strictEqual(signal.aborted, false)

			await stream.cancel()

			assert.strictEqual(signal.aborted, true)
		})

		it("removes the beforeunload event listener when the stream is cancelled", async () => {
			const stream = await execute()

			const [, addedListener] = addEventListener.mock.calls[0]!.arguments

			assert.strictEqual(removeEventListener.mock.callCount(), 0)

			await stream.cancel()

			assert.strictEqual(removeEventListener.mock.callCount(), 1)

			const [removedEvent, removedListener] =
				removeEventListener.mock.calls[0]!.arguments

			assert.strictEqual(removedEvent, "beforeunload")
			assert.strictEqual(addedListener, removedListener)
		})

		it("streams the events received from the server", async () => {
			const stream = await execute()

			const reader = stream.getReader()

			enqueueMessage([0, "hello"])
			enqueueMessage([0, "world"])

			assert.deepStrictEqual(await reader.read(), {
				done: false,
				value: "hello",
			})
			assert.deepStrictEqual(await reader.read(), {
				done: false,
				value: "world",
			})
		})

		it("decodes byte-fragmented UTF-8, BOM, CRLF, nested tuples and a final line without LF", async () => {
			const reader = (await execute()).getReader()
			const wire = '\uFEFF[2]\r\n[0,"🍊\\n"]\r\n[0,[1,2]]\n[0,null]'
			for (const byte of encoder.encode(wire))
				responseStreamController.enqueue(Uint8Array.of(byte))
			responseStreamController.close()
			for (const value of ["🍊\n", [1, 2], null])
				assert.deepStrictEqual(await reader.read(), { done: false, value })
			assert((await reader.read()).done)
		})

		it("preserves large fragmented values without a new message size limit", async () => {
			const reader = (await execute()).getReader()
			const value = "a".repeat(2 ** 20)
			const bytes = encoder.encode(`[0,"${value}"]\n`)
			for (let i = 0; i < bytes.length; i += 257)
				responseStreamController.enqueue(bytes.subarray(i, i + 257))
			assert.strictEqual((await reader.read()).value, value)
			await reader.cancel()
		})

		it("aborts on malformed data and discards later events", async () => {
			const reader = (await execute()).getReader()
			responseStreamController.enqueue(encoder.encode("invalid\n[0,1]\n"))
			await assert.rejects(reader.read(), SyntaxError)
			assert(getSignal().aborted)
			assert.strictEqual(removeEventListener.mock.callCount(), 1)
		})

		it("cancels during an incomplete event", async () => {
			const reader = (await execute()).getReader()
			responseStreamController.enqueue(encoder.encode("[0,"))
			await new Promise<void>((resolve) => setImmediate(resolve))
			await reader.cancel()
			assert(getSignal().aborted)
			assert.strictEqual(removeEventListener.mock.callCount(), 1)
		})

		it("aborts an overflowing JSONL subscription", async () => {
			const stream = await execute()
			responseStreamController.enqueue(encoder.encode("[0,1]\n".repeat(1025)))
			await new Promise<void>((resolve) => setImmediate(resolve))
			assert.strictEqual(getSignal().aborted, true)
			await assert.rejects(stream.getReader().read(), /buffer limit/)
		})

		it("filters out the connected event", async () => {
			const stream = await execute()

			const reader = stream.getReader()

			enqueueMessage([2])
			enqueueMessage([0, "hello"])

			assert.deepStrictEqual(await reader.read(), {
				done: false,
				value: "hello",
			})
		})

		it("closes the stream when the server closes the event stream", async () => {
			const stream = await execute()

			const reader = stream.getReader()

			responseStreamController.close()

			assert.deepStrictEqual(await reader.read(), {
				done: true,
				value: undefined,
			})
		})

		it("decodes typed stream errors", async () => {
			const reader = (await execute()).getReader()
			responseStreamController.enqueue(
				encoder.encode('[1,{"code":"INTERNAL","message":"failed"}]\n'),
			)
			await assert.rejects(reader.read(), {
				problem: { code: "INTERNAL", message: "failed" },
			})
		})
		it("errors the stream when the response stream errors", async () => {
			const stream = await execute()

			const reader = stream.getReader()

			responseStreamController.error(new Error("Something went wrong."))

			await assert.rejects(reader.read(), new Error("Something went wrong."))
		})
	})

	it("composes headers and abort signals without mutating the source", async () => {
		const first = new AbortController()
		const second = new AbortController()
		const base = withOptions(rpc("user"), {
			headers: { Authorization: "token", Tenant: "old" },
			signal: first.signal,
		})
		assert(isRpcClient(base))
		const call = withOptions(base, {
			headers: { tenant: "new" },
			signal: second.signal,
		})
		mockResponse(Response.json(1))
		assert.strictEqual(await call(), 1)
		const headers = new Headers(fetch.mock.calls[0]!.arguments[1]!.headers)
		assert.strictEqual(headers.get("authorization"), "token")
		assert.strictEqual(headers.get("tenant"), "new")
		second.abort()
		await assert.rejects(call(), { name: "AbortError" })
		mockResponse(Response.json(2))
		assert.strictEqual(await base(), 2)
		assert.strictEqual(
			new Headers(fetch.mock.calls[1]!.arguments[1]!.headers).get("tenant"),
			"old",
		)
		first.abort()
		await assert.rejects(withOptions(base, { timeoutMs: 100 })(), {
			name: "AbortError",
		})
	})
	it("applies runtime configuration and per-call options", async (t) => {
		t.after(() => {
			configureClient({})
		})
		const onResponse = mock.fn()
		configureClient({
			url: "/custom",
			headers: { Tenant: "default", Authorization: "old" },
			onRequest(init) {
				const headers = new Headers(init.headers)
				assert.strictEqual(headers.get("authorization"), "new")
				headers.set("authorization", "token")
				init.headers = headers
			},
			onResponse,
			fetch: async (url, init) => {
				assert.strictEqual(url, "/custom/user")
				const headers = new Headers(init?.headers)
				assert.strictEqual(headers.get("tenant"), "override")
				assert.strictEqual(headers.get("authorization"), "token")
				assert.strictEqual(headers.get("content-type"), "application/json")
				return Promise.resolve(Response.json(1))
			},
		})
		assert.strictEqual(
			await withOptions(rpc("user"), {
				headers: {
					tenant: "override",
					authorization: "new",
					"content-type": "text/plain",
				},
			})(),
			1,
		)
		assert.strictEqual(onResponse.mock.callCount(), 1)
		assert.throws(
			() => withOptions(async () => Promise.resolve(1), {}),
			TypeError,
		)
	})

	it("propagates cancellation and timeouts", async (t) => {
		t.after(() => {
			configureClient({})
		})
		configureClient({
			fetch: async (_, init) =>
				new Promise((_, reject) => {
					init!.signal!.addEventListener("abort", () => {
						reject(init!.signal!.reason as Error)
					})
				}),
		})
		const controller = new AbortController()
		const call = withOptions(rpc("slow"), { signal: controller.signal })
		const response = call()
		await Promise.resolve()
		controller.abort()
		await assert.rejects(response, { name: "AbortError" })
		await assert.rejects(call(), { name: "AbortError" })
		const timer = setTimeout(() => {
			controller.abort()
		}, 1000)
		t.after(() => {
			clearTimeout(timer)
		})
		await assert.rejects(withOptions(rpc("slow"), { timeoutMs: 1 })(), {
			name: "TimeoutError",
		})
	})

	it("aborts when a response hook fails", async (t) => {
		t.after(() => {
			configureClient({})
		})
		let signal: AbortSignal
		configureClient({
			fetch: async (_, init) => {
				signal = init!.signal!
				return Promise.resolve(Response.json(1))
			},
			onResponse() {
				throw new Error("hook")
			},
		})
		await assert.rejects(rpc("test")(), /hook/)
		assert(signal!.aborted)
	})
})

import assert from "node:assert/strict"
import { beforeEach, it, mock } from "node:test"

import { fromPartial } from "@total-typescript/shoehorn"
import type { Context } from "elysia"
import { Elysia } from "elysia"

import * as server from "./server.ts"
import { adapter } from "./server/adapter.ts"

const run =
	mock.fn<
		ReturnType<typeof server.createRpc> extends Promise<infer T> ? T : never
	>()
const createCoreRpc = mock.method(adapter, "createRpc", async () =>
	Promise.resolve(run),
)
const { createRpc, useContext } = await import("./elysia.ts")

beforeEach(() => {
	run.mock.resetCalls()
	createCoreRpc.mock.resetCalls()
})

it("handles an Elysia request with parsed arguments and request context", async () => {
	run.mock.mockImplementationOnce(async (_id, args) =>
		Promise.resolve({
			args,
			hasContext:
				useContext().request.method === "POST"
				&& server.useRequestSignal() === useContext().request.signal,
		}),
	)
	const rpc = await createRpc()
	const app = new Elysia().post("/rpc/:id", async (ctx) =>
		rpc(ctx, ctx.params.id),
	)
	const response = await app.handle(
		new Request("http://localhost/rpc/test", {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify(["hello"]),
		}),
	)
	assert.deepEqual(await response.json(), { args: ["hello"], hasContext: true })
})

it("validates request bodies and maps RPC errors", async () => {
	const rpc = await createRpc()
	const response = await rpc(
		fromPartial<Context>({
			request: new Request("http://localhost", {
				headers: { "Content-Type": "application/json" },
			}),
			body: {},
		}),
		"x",
	)
	assert.equal(response.status, 400)
	assert.deepEqual(await response.json(), {
		code: "INVALID_REQUEST",
		message: "Invalid request body",
	})
})

it("handles void results, request hooks and custom errors", async () => {
	const ctx = fromPartial<Context>({
		request: new Request("http://localhost", {
			headers: { "Content-Type": "application/json" },
		}),
		body: [],
	})
	const rpc = await createRpc({
		onRequest: () => {
			throw new Error("failed")
		},
		onError: (_ctx, error) => new Response(String(error), { status: 418 }),
	})
	assert.equal((await rpc(ctx, "x")).status, 418)
	run.mock.mockImplementationOnce(async () => Promise.resolve(undefined))
	assert.equal((await (await createRpc())(ctx, "x")).status, 204)
})
it("keeps unexpected errors private in Elysia responses", async (t) => {
	const failure = new Error("failed")
	const report = t.mock.method(console, "error", () => undefined)
	const fail = await createRpc({
		onRequest: () => {
			throw failure
		},
	})
	const app = new Elysia().post("/rpc/x", async (ctx) => fail(ctx, "x"))
	const response = await app.handle(
		new Request("http://localhost/rpc/x", { method: "POST" }),
	)
	assert.equal(response.status, 500)
	assert.deepEqual(
		report.mock.calls.map((call) => call.arguments),
		[[failure]],
	)
	assert.deepEqual(await response.json(), {
		code: "INTERNAL",
		message: "Internal Server Error",
	})
})

it("streams JSONL values and closes", async () => {
	run.mock.mockImplementationOnce(async () =>
		Promise.resolve(
			new ReadableStream({
				start(c) {
					c.enqueue({ value: 1 })
					c.close()
				},
			}),
		),
	)
	const response = await (
		await createRpc()
	)(
		fromPartial<Context>({
			request: new Request("http://localhost", {
				headers: { "Content-Type": "application/json" },
			}),
			body: [],
		}),
		"x",
	)
	assert.equal(response.headers.get("content-type"), "application/x-ndjson")
	assert.equal(await response.text(), '[2]\n[0,{"value":1}]\n')
})

it("cancels the source when the response is cancelled", async () => {
	let cancelled = false
	run.mock.mockImplementationOnce(async () =>
		Promise.resolve(
			new ReadableStream({
				cancel() {
					cancelled = true
				},
			}),
		),
	)
	const response = await (
		await createRpc()
	)(
		fromPartial<Context>({
			request: new Request("http://localhost", {
				headers: { "Content-Type": "application/json" },
			}),
			body: [],
		}),
		"x",
	)
	await response.body!.cancel()
	assert.equal(cancelled, true)
})

it("propagates stream errors", async () => {
	const failure = new Error("stream failed")
	const diagnostics: Array<unknown> = []
	run.mock.mockImplementationOnce(async () =>
		Promise.resolve(
			new ReadableStream({
				start(c) {
					c.error(failure)
				},
			}),
		),
	)
	const response = await (
		await createRpc({
			onDiagnostic(error) {
				diagnostics.push(error)
			},
		})
	)(
		fromPartial<Context>({
			request: new Request("http://localhost", {
				headers: { "Content-Type": "application/json" },
			}),
			body: [],
		}),
		"x",
	)
	assert.match(await response.text(), /\[1,.*INTERNAL/)
	assert.deepEqual(diagnostics, [failure])
})

it("streams async generator values and runs cleanup on cancellation", async () => {
	let cleaned = false
	const generate = server.query(async function* () {
		try {
			yield await Promise.resolve("first")
			yield "second"
		} finally {
			cleaned = true
		}
	})
	run.mock.mockImplementationOnce(async () => generate())
	const response = await (
		await createRpc()
	)(
		fromPartial<Context>({
			request: new Request("http://localhost", {
				headers: { "Content-Type": "application/json" },
			}),
			body: [],
		}),
		"x",
	)
	const reader = response.body!.getReader()
	const decoder = new TextDecoder()
	assert.match(decoder.decode((await reader.read()).value), /\[2\]/)
	assert.match(decoder.decode((await reader.read()).value), /first/)
	await reader.cancel()
	assert.equal(cleaned, true)
})

it("reports private failures and returns validation details", async () => {
	const diagnostics: Array<unknown> = []
	const rpc = await createRpc({
		onDiagnostic(error) {
			diagnostics.push(error)
		},
	})
	const ctx = fromPartial<Context>({
		request: new Request("http://localhost", {
			headers: { "Content-Type": "application/json" },
		}),
		body: [],
	})
	run.mock.mockImplementationOnce(async () =>
		Promise.reject(new server.ValidationError({ field: "name" })),
	)
	assert.deepEqual(await (await rpc(ctx, "x")).json(), {
		code: "VALIDATION",
		message: "Validation error",
		details: { field: "name" },
	})
	run.mock.mockImplementationOnce(async () =>
		Promise.reject(new Error("secret")),
	)
	assert.equal((await rpc(ctx, "x")).status, 500)
	assert.deepEqual(diagnostics, [new Error("secret")])
})

it("reads unparsed JSON when Elysia skips body parsing", async () => {
	const rpc = await createRpc()
	const invoke = async (body: string) =>
		rpc(
			fromPartial<Context>({
				request: new Request("http://localhost", {
					method: "POST",
					headers: { "content-type": "application/json" },
					body,
				}),
			}),
			"test",
		)
	run.mock.mockImplementationOnce(async (_, args) => Promise.resolve(args))
	assert.deepEqual(await (await invoke("[1]")).json(), [1])
	assert.equal((await invoke("{")).status, 400)
})

it("cancels the source if a value cannot be serialized", async () => {
	let cancelled = false
	const source = new ReadableStream({
		start(controller) {
			controller.enqueue(1n)
		},
		cancel() {
			cancelled = true
		},
	})
	run.mock.mockImplementationOnce(async () => Promise.resolve(source))
	const errors: Array<unknown> = []
	const rpc = await createRpc({
		onDiagnostic(error) {
			errors.push(error)
		},
	})
	const response = await rpc(
		fromPartial<Context>({
			request: new Request("http://localhost", {
				headers: { "Content-Type": "application/json" },
			}),
			body: [],
		}),
		"x",
	)
	assert.match(await response.text(), /\[1,.*INTERNAL/)
	assert.equal(cancelled, true)
	assert.equal(source.locked, false)
	assert(errors[0] instanceof TypeError)
})

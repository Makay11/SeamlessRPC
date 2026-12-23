import assert from "node:assert/strict"
import { it } from "node:test"

import { z } from "zod"

import { ValidationError } from "./errors.ts"
import { createMutation, isProcedure, mutation } from "./procedure.ts"
import { defineState, runWithAsyncState } from "./state.ts"

it("validates arguments before invoking the handler and uses transformed values", async () => {
	let called = false
	const run = mutation(z.string().transform(Number), (value) => {
		called = true
		return value + 1
	})
	assert.equal(await run("41"), 42)
	assert.equal(called, true)
	called = false
	// @ts-expect-error Invalid input is rejected at runtime too.
	await assert.rejects(run(42), ValidationError)
	assert.equal(called, false)
})

it("infers the resolved return type of an async handler", async () => {
	const run = mutation(async () => Promise.resolve(42))
	const result: Promise<number> = run()
	assert.equal(await result, 42)
})

it("rejects arguments for a schema-free procedure", async () => {
	const run = mutation(() => "ok")
	assert.equal(await run(), "ok")
	// @ts-expect-error No arguments are allowed.
	await assert.rejects(run("unexpected"), ValidationError)
})

it("validates multiple arguments and preserves input and output types", async () => {
	const run = mutation(
		[z.string().transform(Number), z.boolean()],
		(count, enabled) => (enabled ? count : 0),
	)
	assert.equal(await run("42", true), 42)
	// @ts-expect-error All arguments are required.
	await assert.rejects(run("42"), ValidationError)
	// @ts-expect-error Extra arguments are rejected.
	await assert.rejects(run("42", true, false), ValidationError)
	// @ts-expect-error The second argument must be a boolean.
	await assert.rejects(run("42", "yes"), ValidationError)
})

it("supports a single array-valued input schema", async () => {
	const run = mutation(z.array(z.string()), (items) => items.join(","))
	assert.equal(await run(["a", "b"]), "a,b")
})

it("returns a readable stream for async iterables and cleans up on cancellation", async () => {
	let cleaned = false
	const run = mutation(async function* () {
		await Promise.resolve()
		try {
			yield "first"
			yield "second"
		} finally {
			cleaned = true
		}
	})
	const stream: ReadableStream<string> = await run()
	const reader = stream.getReader()
	assert.deepEqual(await reader.read(), { value: "first", done: false })
	await reader.cancel()
	assert.equal(cleaned, true)
})

it("closes streams when async iterables finish and propagates errors", async () => {
	const run = mutation(async function* () {
		await Promise.resolve()
		yield 1
	})
	const reader = (await run()).getReader()
	assert.equal((await reader.read()).value, 1)
	assert.equal((await reader.read()).done, true)
	const fail = mutation(async function* () {
		await Promise.resolve()
		yield 1
		throw new Error("failed")
	})
	const failedReader = (await fail()).getReader()
	await failedReader.read()
	await assert.rejects(failedReader.read(), /failed/)
})

it("preserves existing readable streams", async () => {
	const stream = new ReadableStream()
	assert.equal(await mutation(() => stream)(), stream)
})

it("does not start a generator when arguments fail validation", async () => {
	let started = false
	const run = mutation(z.string(), async function* (value) {
		started = true
		yield await Promise.resolve(value)
	})
	// @ts-expect-error Invalid input is rejected before the generator starts.
	await assert.rejects(run(1), ValidationError)
	assert.equal(started, false)
})

it("propagates iterator cancellation failures", async () => {
	const iterable: AsyncIterable<number> = {
		[Symbol.asyncIterator]() {
			return {
				next: async () => Promise.resolve({ value: 1, done: false }),
				return: async () => Promise.reject(new Error("cleanup failed")),
			}
		},
	}
	const stream = await mutation(() => iterable)()
	await assert.rejects(stream.cancel(), /cleanup failed/)
})

it("handles an empty iterable and a non-iterable object", async () => {
	const empty = mutation(async function* () {
		await Promise.resolve()
		yield* []
	})
	assert.equal((await (await empty()).getReader().read()).done, true)
	const object = { [Symbol.asyncIterator]: "not a function" }
	assert.equal(await mutation(() => object)(), object)
})

it("keeps values ordered across asynchronous yields and runs cleanup on completion", async () => {
	let cleaned = false
	const run = mutation(async function* () {
		try {
			for (let index = 0; index < 25; index++)
				yield await Promise.resolve(index)
		} finally {
			cleaned = true
		}
	})
	const stream = await run()
	const values: Array<number> = []
	for await (const value of stream) values.push(value)
	assert.deepEqual(
		values,
		Array.from({ length: 25 }, (_, index) => index),
	)
	assert.equal(cleaned, true)
})

it("handles an iterator without a return method", async () => {
	const iterable: AsyncIterable<number> = {
		[Symbol.asyncIterator]() {
			return { next: async () => Promise.resolve({ value: 1, done: false }) }
		},
	}
	const reader = (await mutation(() => iterable)()).getReader()
	assert.equal((await reader.read()).value, 1)
	await reader.cancel()
})

it("propagates failure before the first yielded value", async () => {
	const run = mutation(async function* () {
		await Promise.reject(new Error("early failure"))
		yield 1
	})
	await assert.rejects((await run()).getReader().read(), /early failure/)
})

it("converts an iterable returned by an asynchronous handler", async () => {
	const run = mutation(async () =>
		Promise.resolve(
			(async function* () {
				yield await Promise.resolve("value")
			})(),
		),
	)
	const stream: ReadableStream<string> = await run()
	assert.equal((await stream.getReader().read()).value, "value")
})

it("restricts transport values to JSON while allowing schema transforms", () => {
	mutation(
		z.string().transform((value) => new Date(value)),
		(date) => date.toISOString(),
	)
	// @ts-expect-error Dates cannot be sent as procedure arguments.
	mutation(z.date(), () => null)
	// @ts-expect-error Every schema input must be JSON-compatible.
	mutation([z.string(), z.date()], () => null)
	// @ts-expect-error Dates cannot be returned over JSON.
	mutation(() => new Date())
	// @ts-expect-error Stream values must be JSON-compatible.
	mutation(async function* () {
		yield await Promise.resolve(new Date())
	})
})

it("validates callable schemas before invoking the handler", async () => {
	const schema = Object.assign(() => "unused", {
		"~standard": z.string().transform(Number)["~standard"],
	})
	const run = mutation(schema, (value) => value + 1)
	assert.equal(await run("41"), 42)
	// @ts-expect-error Missing input must fail at runtime.
	await assert.rejects(run(), ValidationError)
})

it("preserves request state across delayed reads and cancellation", async () => {
	const state = defineState<string>()
	let cleanup: string | undefined
	const run = mutation(async function* () {
		await Promise.resolve()
		try {
			for (;;) yield state.useStateOrThrow()
		} finally {
			cleanup = state.useStateOrThrow()
		}
	})
	const stream = await runWithAsyncState(async () => {
		state.createState("original")
		return run()
	})
	const reader = stream.getReader()
	for (let i = 0; i < 4; i++) {
		await new Promise<void>((resolve) => setImmediate(resolve))
		assert.equal((await reader.read()).value, "original")
	}
	await reader.cancel()
	assert.equal(cleanup, "original")
})

it("runs guards in order before validation and stops on denial", async () => {
	const calls: Array<string> = []
	let allowed = false
	const protectedMutation = createMutation(
		async () => {
			await Promise.resolve()
			calls.push("first")
		},
		() => {
			calls.push("second")
			if (!allowed) throw new Error("denied")
		},
	)
	const run = protectedMutation(z.string().transform(Number), (value) => {
		calls.push("handler")
		return value + 1
	})
	assert(isProcedure(run))
	await assert.rejects(run("1"), /denied/)
	assert.deepEqual(calls, ["first", "second"])
	allowed = true
	assert.equal(await run("41"), 42)
	assert.deepEqual(calls.slice(2), ["first", "second", "handler"])
})

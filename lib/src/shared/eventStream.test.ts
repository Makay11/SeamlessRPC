import assert from "node:assert"
import { describe, it, mock } from "node:test"

import { eventStream } from "./eventStream.ts"

describe("eventStream", () => {
	it("enqueues values and closes the stream", async () => {
		const cleanup = mock.fn()

		const stream = eventStream(({ enqueue, close }) => {
			setImmediate(() => {
				enqueue("hello")
				enqueue("world")
				close()
			})

			return cleanup
		})

		const reader = stream.getReader()

		assert.deepStrictEqual(await reader.read(), { done: false, value: "hello" })
		assert.deepStrictEqual(await reader.read(), { done: false, value: "world" })

		assert.deepStrictEqual(await reader.read(), {
			done: true,
			value: undefined,
		})

		assert.strictEqual(cleanup.mock.callCount(), 1)
	})

	it("errors the stream", async () => {
		const cleanup = mock.fn()

		const stream = eventStream(({ error }) => {
			setImmediate(() => {
				error(new Error("boom"))
			})

			return cleanup
		})

		const reader = stream.getReader()

		await assert.rejects(reader.read(), new Error("boom"))

		assert.strictEqual(cleanup.mock.callCount(), 1)
	})

	it("cleans up when the stream is canceled", async () => {
		const cleanup = mock.fn()

		const stream = eventStream(() => cleanup)

		const reader = stream.getReader()

		await reader.cancel()

		assert.strictEqual(cleanup.mock.callCount(), 1)
	})
})

it("cleans up once after synchronous termination", async () => {
	const cleanup = mock.fn()
	const stream = eventStream(({ close }) => {
		close()
		close()
		return cleanup
	})
	assert.strictEqual((await stream.getReader().read()).done, true)
	assert.strictEqual(cleanup.mock.callCount(), 1)
})

it("fails and cleans up when a slow consumer exceeds the queue limit", async () => {
	const cleanup = mock.fn()
	const stream = eventStream(({ enqueue }) => {
		for (let i = 0; i < 1026; i++) enqueue(i)
		return cleanup
	})
	await assert.rejects(stream.getReader().read(), /buffer limit/)
	assert.strictEqual(cleanup.mock.callCount(), 1)
})

it("validates the buffer size and cleans up once on repeated errors", async () => {
	assert.throws(() => eventStream(() => mock.fn(), 0), RangeError)
	assert.throws(() => eventStream(() => mock.fn(), Infinity), RangeError)
	const cleanup = mock.fn()
	let fail!: (reason: Error) => void
	const stream = eventStream(({ error }) => {
		fail = error
		return cleanup
	}, 2)
	fail(new Error("first"))
	fail(new Error("second"))
	await assert.rejects(stream.getReader().read(), /first/)
	assert.strictEqual(cleanup.mock.callCount(), 1)
})

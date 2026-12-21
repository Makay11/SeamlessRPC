import assert from "node:assert"
import { beforeEach, describe, it, mock } from "node:test"
import { scheduler } from "node:timers/promises"

import { computed, shallowRef } from "vue"

import { configureClient, rpc } from "./client.ts"
import type { OnData } from "./vue.ts"

const onBeforeUnmount = mock.fn<(callback: () => void) => void>()

beforeEach(() => {
	onBeforeUnmount.mock.resetCalls()
})

mock.module("vue", {
	exports: {
		computed,
		onBeforeUnmount,
		shallowRef,
	},
})

const { useSubscription } = await import("./vue.ts")

function noop() {
	// do nothing
}

describe("useSubscription", () => {
	it("subscribes and unsubscribes", async () => {
		const { isSubscribed, isSubscribing, subscribe, unsubscribe } =
			useSubscription({
				source: async () => Promise.resolve(new ReadableStream()),
				onData: noop,
			})

		assert.strictEqual(isSubscribed.value, false)
		assert.strictEqual(isSubscribing.value, false)

		const promise = subscribe()

		assert.strictEqual(isSubscribed.value, false)
		assert.strictEqual(isSubscribing.value, true)

		await promise

		assert.strictEqual(isSubscribed.value, true)
		assert.strictEqual(isSubscribing.value, false)

		await unsubscribe()

		assert.strictEqual(isSubscribed.value, false)
		assert.strictEqual(isSubscribing.value, false)
	})

	it("throws if subscribe is called while already subscribing", async () => {
		const { isSubscribed, isSubscribing, subscribe } = useSubscription({
			source: async () => Promise.resolve(new ReadableStream()),
			onData: noop,
		})

		const promise = subscribe()

		assert.strictEqual(isSubscribed.value, false)
		assert.strictEqual(isSubscribing.value, true)

		await assert.rejects(subscribe(), new Error("Already subscribing."))

		await promise
	})

	it("throws if subscribe is called while already subscribed", async () => {
		const { isSubscribed, isSubscribing, subscribe } = useSubscription({
			source: async () => Promise.resolve(new ReadableStream()),
			onData: noop,
		})

		await subscribe()

		assert.strictEqual(isSubscribed.value, true)
		assert.strictEqual(isSubscribing.value, false)

		await assert.rejects(subscribe(), new Error("Already subscribed."))
	})

	it("sets the flags correctly when subscribe fails", async () => {
		const { isSubscribed, isSubscribing, subscribe } = useSubscription({
			source: async () => Promise.reject(new Error("Failed to subscribe.")),
			onData: noop,
		})

		assert.strictEqual(isSubscribed.value, false)
		assert.strictEqual(isSubscribing.value, false)

		const promise = subscribe()

		assert.strictEqual(isSubscribed.value, false)
		assert.strictEqual(isSubscribing.value, true)

		await assert.rejects(promise, new Error("Failed to subscribe."))

		assert.strictEqual(isSubscribed.value, false)
		assert.strictEqual(isSubscribing.value, false)
	})

	it("unsubscribes before the component is unmounted", async () => {
		assert.strictEqual(onBeforeUnmount.mock.callCount(), 0)

		const { isSubscribed, isSubscribing, subscribe } = useSubscription({
			source: async () => Promise.resolve(new ReadableStream()),
			onData: noop,
		})

		assert.strictEqual(onBeforeUnmount.mock.callCount(), 1)

		await subscribe()

		const callback = onBeforeUnmount.mock.calls[0]!.arguments[0]

		await scheduler.yield()

		assert.strictEqual(isSubscribed.value, true)
		assert.strictEqual(isSubscribing.value, false)

		callback()

		await scheduler.yield()

		assert.strictEqual(isSubscribed.value, false)
		assert.strictEqual(isSubscribing.value, false)
	})

	it("calls onData with the enqueued data", async () => {
		let controller: ReadableStreamDefaultController<string>

		const stream = new ReadableStream<string>({
			start(_controller) {
				controller = _controller
			},
		})

		const onData = mock.fn<OnData<string>>()

		const { subscribe } = useSubscription({
			source: async () => Promise.resolve(stream),
			onData,
		})

		await subscribe()

		await scheduler.yield()

		assert.strictEqual(onData.mock.callCount(), 0)

		controller!.enqueue("hello")

		await scheduler.yield()

		assert.strictEqual(onData.mock.callCount(), 1)

		controller!.enqueue("world")

		await scheduler.yield()

		assert.strictEqual(onData.mock.callCount(), 2)

		assert.deepStrictEqual(
			onData.mock.calls.map((call) => call.arguments),
			[["hello"], ["world"]],
		)
	})

	it("calls onClose when the stream closes", async () => {
		let controller: ReadableStreamDefaultController<string>

		const stream = new ReadableStream<string>({
			start(_controller) {
				controller = _controller
			},
		})

		const onClose = mock.fn()

		const { subscribe } = useSubscription({
			source: async () => Promise.resolve(stream),
			onData: noop,
			onClose,
		})

		await subscribe()

		await scheduler.yield()

		assert.strictEqual(onClose.mock.callCount(), 0)

		controller!.close()

		await scheduler.yield()

		assert.strictEqual(onClose.mock.callCount(), 1)
	})

	it("calls onError when the stream errors", async () => {
		let controller: ReadableStreamDefaultController<string>

		const stream = new ReadableStream<string>({
			start(_controller) {
				controller = _controller
			},
		})

		const onError = mock.fn()

		const { subscribe } = useSubscription({
			source: async () => Promise.resolve(stream),
			onData: noop,
			onError,
		})

		await subscribe()

		await scheduler.yield()

		assert.strictEqual(onError.mock.callCount(), 0)

		controller!.error(new Error("some_error"))

		await scheduler.yield()

		assert.strictEqual(onError.mock.callCount(), 1)

		assert.deepStrictEqual(onError.mock.calls[0]!.arguments, [
			new Error("some_error"),
		])
	})

	it("defaults to console.error for onError", async (t) => {
		let controller: ReadableStreamDefaultController<string>

		const stream = new ReadableStream<string>({
			start(_controller) {
				controller = _controller
			},
		})

		const consoleError = t.mock.method(console, "error", noop)

		const { subscribe } = useSubscription({
			source: async () => Promise.resolve(stream),
			onData: noop,
		})

		await subscribe()

		await scheduler.yield()

		assert.strictEqual(consoleError.mock.callCount(), 0)

		controller!.error(new Error("some_error"))

		await scheduler.yield()

		assert.strictEqual(consoleError.mock.callCount(), 1)

		assert.deepStrictEqual(consoleError.mock.calls[0]!.arguments, [
			new Error("some_error"),
		])
	})
})

it("cancels a source that resolves after unmount", async () => {
	const cancel = mock.fn()
	const sub = useSubscription({
		source: async () => Promise.resolve(new ReadableStream<string>({ cancel })),
		onData: noop,
	})
	const started = sub.subscribe()
	onBeforeUnmount.mock.calls[0]!.arguments[0]()
	await started
	assert.strictEqual(sub.isSubscribed.value, false)
	assert.strictEqual(cancel.mock.callCount(), 1)
})

it("cancels the source when onData throws", async () => {
	const cancel = mock.fn()
	const onError = mock.fn()
	const sub = useSubscription({
		source: async () =>
			Promise.resolve(
				new ReadableStream<string>({
					start(c) {
						c.enqueue("message")
					},
					cancel,
				}),
			),
		onData() {
			throw new Error("failed")
		},
		onError,
	})
	await sub.subscribe()
	await scheduler.yield()
	assert.strictEqual(onError.mock.callCount(), 1)
	assert.strictEqual(cancel.mock.callCount(), 1)
})

it("waits for async data handlers and cancels on rejection", async () => {
	const cancel = mock.fn()
	const onError = mock.fn()
	const seen = mock.fn()
	const sub = useSubscription({
		source: async () =>
			Promise.resolve(
				new ReadableStream<string>({
					start(c) {
						c.enqueue("one")
						c.enqueue("two")
					},
					cancel,
				}),
			),
		async onData(value) {
			seen(value)
			await scheduler.yield()
			throw new Error("async failure")
		},
		onError,
	})
	await sub.subscribe()
	await scheduler.yield()
	await scheduler.yield()
	assert.strictEqual(seen.mock.callCount(), 1)
	assert.strictEqual(cancel.mock.callCount(), 1)
	assert.deepStrictEqual(onError.mock.calls[0]!.arguments, [
		new Error("async failure"),
	])
	assert.strictEqual(sub.isSubscribed.value, false)
})

it("aborts pending RPC connections on unmount", async (t) => {
	globalThis.__SEAMLESSRPC_QUERY = false
	globalThis.__SEAMLESSRPC_CREDENTIALS = "same-origin"
	globalThis.__SEAMLESSRPC_URL = "/rpc"
	t.after(() => {
		configureClient({})
	})
	let signal: AbortSignal
	configureClient({
		fetch: async (_, init) =>
			new Promise((_, reject) => {
				signal = init!.signal!
				signal.addEventListener("abort", () => {
					reject(signal.reason as Error)
				})
			}),
	})
	const sub = useSubscription({
		source: rpc("watch") as () => Promise<ReadableStream<string>>,
		onData: noop,
	})
	const started = sub.subscribe()
	await scheduler.yield()
	onBeforeUnmount.mock.calls[0]!.arguments[0]()
	assert(signal!.aborted)
	await started
	assert.strictEqual(sub.isSubscribing.value, false)
})

it(
	"can unsubscribe inside an async data handler",
	{ timeout: 2000 },
	async () => {
		let finish!: () => void
		const done = new Promise<void>((resolve) => {
			finish = resolve
		})
		const sub = useSubscription({
			source: async () =>
				Promise.resolve(
					new ReadableStream<string>({
						start(c) {
							c.enqueue("stop")
						},
					}),
				),
			async onData() {
				await sub.unsubscribe()
				finish()
			},
		})
		await sub.subscribe()
		await done
		await scheduler.yield()
		assert.strictEqual(sub.isSubscribed.value, false)
	},
)

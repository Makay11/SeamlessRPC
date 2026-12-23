import assert from "node:assert/strict"
import { getEventListeners, once, setMaxListeners } from "node:events"
import type { TestContext } from "node:test"
import { setTimeout as delay } from "node:timers/promises"

import type * as entry from "./entry.ts"
import { lifecycle } from "./fixtures/lifecycle.ts"

type Client = typeof entry

const concurrency = 32
const rounds = 4
const events = 128

async function batch(client: Client) {
	let cleaned = 0
	const count = () => cleaned++
	lifecycle.on("cleanup", count)
	try {
		const readers = await Promise.all(
			Array.from({ length: concurrency }, async () => {
				const controller = new AbortController()
				const stream = await client.withOptions(client.burst, {
					signal: controller.signal,
				})(events)
				return { controller, reader: stream.getReader() }
			}),
		)
		await Promise.all(
			readers.map(async ({ reader, controller }, index) => {
				for (let n = 0; n < events; n++) {
					if (n % 16 === 0) await delay((index % 5) + 1)
					assert.deepEqual(await reader.read(), { done: false, value: n })
				}
				if (index % 2 === 0) await reader.cancel()
				else {
					controller.abort()
					await assert.rejects(reader.read(), { name: "AbortError" })
				}
			}),
		)
		for (let i = 0; i < 200 && cleaned < concurrency; i++) await delay(10)
		assert.equal(cleaned, concurrency)
	} finally {
		lifecycle.off("cleanup", count)
	}
}

export async function stress(t: TestContext, client: Client) {
	const target = globalThis.window
	setMaxListeners(concurrency + 1, target)
	// Each live browser subscription installs one unload listener.
	const heap = []
	for (let i = 0; i < rounds; i++) {
		await batch(client)
		assert.equal(getEventListeners(target, "beforeunload").length, 0)
		assert(globalThis.gc !== undefined)
		globalThis.gc()
		heap.push(process.memoryUsage().heapUsed)
	}
	t.diagnostic(
		JSON.stringify({ concurrency, rounds, events, heapBytesAfterGC: heap }),
	)
	const cleaned = once(lifecycle, "cleanup")
	const overflow = await client.burst(1025)
	await assert.rejects(
		overflow.getReader().read(),
		(error) =>
			error instanceof client.RpcClientError
			&& error.problem?.code === "INTERNAL",
	)
	await cleaned
}

import type { JsonValue, Promisable } from "type-fest"
import { computed, onBeforeUnmount, shallowRef } from "vue"

import { isRpcClient, withOptions } from "./client.ts"

export type Args = Array<JsonValue>
export type Data = JsonValue

export type Source<TArgs extends Args, TData extends Data> = (
	...args: TArgs
) => Promise<ReadableStream<TData>>

export type OnData<TData extends Data> = (data: TData) => Promisable<void>
export type OnClose = () => void
export type OnError = (error: unknown) => void

export type Options<TArgs extends Args, TData extends Data> = {
	source: Source<TArgs, TData>
	onData: OnData<TData>
	onClose?: OnClose | undefined
	onError?: OnError | undefined
}

export function useSubscription<TArgs extends Args, TData extends Data>({
	source,
	onData,
	onClose,
	onError,
}: Options<TArgs, TData>) {
	const isSubscribing = shallowRef(false)
	const isSubscribed = shallowRef(false)

	let handlingData = false
	let pending: AbortController | undefined
	let reader: ReadableStreamDefaultReader<TData> | undefined
	let readPromise: Promise<void> | undefined

	async function subscribe(...args: TArgs) {
		if (isSubscribing.value) {
			throw new Error("Already subscribing.")
		}

		if (isSubscribed.value) {
			throw new Error("Already subscribed.")
		}

		try {
			const controller = new AbortController()
			pending = controller
			isSubscribing.value = true

			const connect =
				isRpcClient(source) ?
					withOptions(source, { signal: controller.signal })
				:	source
			const stream = await connect(...args).catch((error: unknown) => {
				if (controller.signal.aborted) return undefined
				throw error
			})
			if (stream === undefined) return
			if (controller.signal.aborted) {
				await stream.cancel()
				return
			}
			reader = stream.getReader()

			isSubscribed.value = true

			readPromise = read(reader, async (value) => {
				handlingData = true
				try {
					await onData(value)
				} finally {
					handlingData = false
				}
			})
				.then(onClose)
				.catch(onError ?? console.error)
				.finally(() => {
					reader!.releaseLock()

					reader = undefined
					readPromise = undefined

					isSubscribed.value = false
				})
		} finally {
			pending = undefined
			isSubscribing.value = false
		}
	}

	async function unsubscribe() {
		pending?.abort()
		await reader?.cancel()
		// A callback can await unsubscribe itself.
		if (!handlingData) await readPromise
	}

	onBeforeUnmount(() => {
		unsubscribe().catch(console.error)
	})

	/// keep-sorted
	return {
		isSubscribed: computed(() => isSubscribed.value),
		isSubscribing: computed(() => isSubscribing.value),
		subscribe,
		unsubscribe,
	}
}

async function read<TData extends Data>(
	reader: ReadableStreamDefaultReader<TData>,
	onData: OnData<TData>,
) {
	for (;;) {
		const { done, value } = await reader.read()

		if (done) break

		try {
			await onData(value)
		} catch (error) {
			await reader.cancel(error)
			throw error
		}
	}
}

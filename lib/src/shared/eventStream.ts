import type { JsonValue } from "type-fest"

export type Setup<T extends JsonValue> = (controller: Controller<T>) => Cleanup

export type Controller<T extends JsonValue> = {
	enqueue: (value: T) => void
	close: () => void
	error: (error: Error) => void
}

export type Cleanup = () => void

export function eventStream<T extends JsonValue>(
	setup: Setup<T>,
	maxBufferedEvents = 1024,
) {
	if (!Number.isSafeInteger(maxBufferedEvents) || maxBufferedEvents < 1)
		throw new RangeError("Expected a positive event buffer limit")
	let cleanup: Cleanup | undefined
	let finished = false
	function finish() {
		if (finished) return
		finished = true
		cleanup?.()
	}
	return new ReadableStream<T>(
		{
			start(controller) {
				function error(reason: Error) {
					controller.error(reason)
					finish()
				}
				cleanup = setup({
					enqueue(value) {
						if (finished) return
						if (controller.desiredSize! <= 0) {
							error(new Error("Event stream buffer limit exceeded"))
							return
						}
						controller.enqueue(value)
					},
					close() {
						if (finished) return
						controller.close()
						finish()
					},
					error,
				})
				if (finished) cleanup()
			},
			cancel: finish,
		},
		{ highWaterMark: maxBufferedEvents },
	)
}

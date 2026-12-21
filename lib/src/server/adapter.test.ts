import assert from "node:assert/strict"
import { it } from "node:test"

import { eventResponse, failure, requireJson } from "./adapter.ts"
import { UnsupportedMediaTypeError, ValidationError } from "./errors.ts"

it("rejects requests without a content type", () => {
	assert.throws(() => {
		requireJson(new Request("http://localhost"))
	}, UnsupportedMediaTypeError)
})

it("omits details for validation errors without an underlying error", async () => {
	assert.deepEqual(await failure(new ValidationError()).json(), {
		code: "VALIDATION",
		message: "Validation error",
	})
})

it("cancels a pending source read and releases its lock", async () => {
	let started!: () => void
	const pending = new Promise<void>((resolve) => {
		started = resolve
	})
	const source = new ReadableStream(
		{
			pull() {
				started()
			},
		},
		{ highWaterMark: 0 },
	)
	const reader = eventResponse(source).body!.getReader()
	await reader.read()
	await pending
	await reader.cancel()
	assert.equal(source.locked, false)
	assert.equal((await reader.read()).done, true)
})

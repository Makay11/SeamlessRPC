import assert from "node:assert/strict"
import { it } from "node:test"

import { z } from "zod"

import { ValidationError } from "./errors.ts"
import { procedure } from "./procedure.ts"

it("validates arguments before invoking the handler and uses transformed values", async () => {
	let called = false
	const run = procedure(z.string().transform(Number), (value) => {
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
	const run = procedure(async () => Promise.resolve(42))
	const result: Promise<number> = run()
	assert.equal(await result, 42)
})

it("rejects arguments for a schema-free procedure", async () => {
	const run = procedure(() => "ok")
	assert.equal(await run(), "ok")
	// @ts-expect-error No arguments are allowed.
	await assert.rejects(run("unexpected"), ValidationError)
})

it("validates multiple arguments and preserves input and output types", async () => {
	const run = procedure(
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
	const run = procedure(z.array(z.string()), (items) => items.join(","))
	assert.equal(await run(["a", "b"]), "a,b")
})

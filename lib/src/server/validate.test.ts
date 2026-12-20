import assert from "node:assert/strict"
import { describe, it } from "node:test"

import type { StandardSchemaV1 } from "@standard-schema/spec"
import { z } from "zod"

import { ValidationError } from "./errors.ts"
import { validate } from "./validate.ts"

describe("validate", () => {
	it("returns transformed schema output", async () => {
		const result: number = await validate("42", z.string().transform(Number))
		assert.equal(result, 42)
	})

	it("supports asynchronous validation", async () => {
		const schema = z
			.string()
			.transform(async (value) => (await Promise.resolve(value)).toUpperCase())
		assert.equal(await validate("hello", schema), "HELLO")
	})

	it("reports JSON-compatible standard issues", async () => {
		const schema: StandardSchemaV1 = {
			"~standard": {
				version: 1,
				vendor: "test",
				validate: () => ({
					issues: [
						{
							message: "invalid",
							path: ["field", { key: 0 }, Symbol.for("key")],
						},
						{ message: "missing" },
					],
				}),
			},
		}
		await assert.rejects(validate(null, schema), (error: unknown) => {
			assert.ok(error instanceof ValidationError)
			assert.deepEqual(error.toJSON(), [
				{ message: "invalid", path: ["field", 0, "Symbol(key)"] },
				{ message: "missing", path: [] },
			])
			return true
		})
	})
})

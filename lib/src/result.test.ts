import assert from "node:assert"
import { describe, it } from "node:test"

import { err, errConst, ok, okConst } from "./result.ts"

describe("result payload types", () => {
	it("keeps result payload type checks available", () => {
		// These expressions are never executed; TypeScript checks the public constraints.
		function checkResultTypes() {
			// @ts-expect-error Dates are not JSON values.
			ok(new Date())
			// @ts-expect-error Undefined is not a JSON value.
			ok(undefined)
			// @ts-expect-error Error objects are not JSON values.
			err(new Error("failure"))
		}
		assert.strictEqual(typeof checkResultTypes, "function")
	})
})

describe("ok", () => {
	it("returns a null value when called without arguments", () => {
		const result: { ok: true; value: null } = ok()
		assert.deepStrictEqual(result, ok(null))
	})

	it("returns a result with the given value", () => {
		assert.deepStrictEqual(ok(42), { ok: true, value: 42 })
	})
})

describe("okConst", () => {
	it("returns a result with the given value", () => {
		assert.deepStrictEqual(okConst(42), { ok: true, value: 42 })
	})
})

describe("err", () => {
	it("returns a result with the given error", () => {
		assert.deepStrictEqual(err("some_error"), {
			ok: false,
			error: "some_error",
		})
	})
})

describe("errConst", () => {
	it("returns a result with the given error", () => {
		assert.deepStrictEqual(errConst("some_error"), {
			ok: false,
			error: "some_error",
		})
	})
})

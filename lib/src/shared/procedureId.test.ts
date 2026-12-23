import assert from "node:assert"
import { describe, it } from "node:test"

import { getHashedProcedureId, getProcedureId } from "./procedureId.ts"

describe("getProcedureId", () => {
	it("returns the procedure id regardless of the file extension", () => {
		assert.strictEqual(getProcedureId("foo/bar.js", "baz"), "foo/bar/baz")
		assert.strictEqual(getProcedureId("foo/bar.ts", "baz"), "foo/bar/baz")
	})
})

describe("getHashedProcedureId", () => {
	it("returns the hashed procedure id regardless of the file extension", () => {
		assert.strictEqual(
			getHashedProcedureId("foo/bar.js", "baz"),
			"zF1GvbSZHG6uPrc5/baz",
		)
		assert.strictEqual(
			getHashedProcedureId("foo/bar.ts", "baz"),
			"zF1GvbSZHG6uPrc5/baz",
		)
	})
})

it("uses identical IDs for Windows and POSIX separators", () => {
	for (const id of [getProcedureId, getHashedProcedureId]) {
		assert.strictEqual(id("foo\\bar.ts", "baz"), id("foo/bar.ts", "baz"))
	}
})

import assert from "node:assert"
import { beforeEach, describe, it, mock } from "node:test"

import type { glob as _glob } from "tinyglobby"
import { z } from "zod"

import { loader } from "./server/importModule.ts"
import { mutation } from "./server/procedure.ts"
import {
	DEFAULT_EXCLUDE,
	DEFAULT_INCLUDE,
	DEFAULT_ROOT_DIR,
} from "./shared/defaults.ts"

const glob = mock.fn<typeof _glob>(async () => Promise.resolve([]))

beforeEach(() => {
	glob.mock.resetCalls()
})

mock.module("tinyglobby", {
	exports: {
		glob,
	},
})

const importModule = mock.method(loader, "importModule", () => {
	throw new Error("Missing mock implementation.")
})

beforeEach(() => {
	importModule.mock.resetCalls()
})

const { createRpc } = await import("./server.ts")

describe("createRpc", () => {
	it("rejects exports that are not procedures", async () => {
		glob.mock.mockImplementationOnce(async () => Promise.resolve(["bad.js"]))
		importModule.mock.mockImplementationOnce(async () =>
			Promise.resolve({ bad: () => 1 }),
		)
		await assert.rejects(
			createRpc({ logProcedures: false }),
			/Export "bad" in "bad.js" is not a procedure/,
		)
	})
	it("logs procedures grouped by file in a stable order", async (t) => {
		const log = t.mock.method(console, "log", () => undefined)
		glob.mock.mockImplementationOnce(async () =>
			Promise.resolve(["z.js", "path/to/file.js"]),
		)
		const mockImport = async (path: string) =>
			Promise.resolve(
				path.endsWith("z.js") ?
					{ zed: mutation(async () => Promise.resolve()) }
				:	{
						someMethod: mutation(async () => Promise.resolve()),
						another: mutation(async () => Promise.resolve()),
					},
			)
		importModule.mock.mockImplementationOnce(mockImport, 0)
		importModule.mock.mockImplementationOnce(mockImport, 1)

		await createRpc({ rootDir: "/fake" })

		assert.strictEqual(log.mock.callCount(), 1)
		assert.strictEqual(
			log.mock.calls[0]!.arguments[0],
			`SeamlessRPC procedures:
├ path/to/file.js
│ ├ another
│ │ ├ path/to/file/another
│ │ └ wQ4kqGqVjBdtgwua/another
│ └ someMethod
│   ├ path/to/file/someMethod
│   └ wQ4kqGqVjBdtgwua/someMethod
└ z.js
  └ zed
    ├ z/zed
    └ WU5RmuSZMSspQzt9/zed`,
		)
	})

	it("logs one procedure in one file", async (t) => {
		const log = t.mock.method(console, "log", () => undefined)
		glob.mock.mockImplementationOnce(async () => Promise.resolve(["z.js"]))
		importModule.mock.mockImplementationOnce(async () =>
			Promise.resolve({ zed: mutation(async () => Promise.resolve()) }),
		)
		await createRpc({ rootDir: "/fake" })
		assert.strictEqual(
			log.mock.calls[0]!.arguments[0],
			`SeamlessRPC procedures:
└ z.js
  └ zed
    ├ z/zed
    └ WU5RmuSZMSspQzt9/zed`,
		)
	})

	it("logs multiple procedures in one file in sorted order", async (t) => {
		const log = t.mock.method(console, "log", () => undefined)
		glob.mock.mockImplementationOnce(async () =>
			Promise.resolve(["path/to/file.js"]),
		)
		importModule.mock.mockImplementationOnce(async () =>
			Promise.resolve({
				someMethod: mutation(async () => Promise.resolve()),
				another: mutation(async () => Promise.resolve()),
			}),
		)
		await createRpc()
		assert.strictEqual(
			log.mock.calls[0]!.arguments[0],
			`SeamlessRPC procedures:
└ path/to/file.js
  ├ another
  │ ├ path/to/file/another
  │ └ wQ4kqGqVjBdtgwua/another
  └ someMethod
    ├ path/to/file/someMethod
    └ wQ4kqGqVjBdtgwua/someMethod`,
		)
	})

	it("reports an empty discovery", async (t) => {
		const log = t.mock.method(console, "log", () => undefined)
		await createRpc()
		assert.deepStrictEqual(log.mock.calls[0]!.arguments, [
			"SeamlessRPC procedures:\n└ (none)",
		])
	})

	it("does not log discovered procedures when disabled", async (t) => {
		const log = t.mock.method(console, "log", () => undefined)
		glob.mock.mockImplementationOnce(async () => Promise.resolve(["z.js"]))
		importModule.mock.mockImplementationOnce(async () =>
			Promise.resolve({ zed: mutation(async () => Promise.resolve()) }),
		)
		const rpc = await createRpc({ logProcedures: false })
		assert.strictEqual(log.mock.callCount(), 0)
		assert.strictEqual(await rpc("z/zed", []), undefined)
	})

	it("calls glob", async () => {
		assert.strictEqual(glob.mock.callCount(), 0)

		await createRpc({
			rootDir: "/path/to",
			include: ["a", "b"],
			exclude: ["c", "d"],
			logProcedures: false,
		})

		assert.strictEqual(glob.mock.callCount(), 1)

		assert.deepStrictEqual(glob.mock.calls[0]!.arguments, [
			["a", "b"],
			{
				cwd: "/path/to",
				ignore: ["c", "d"],
			},
		])
	})

	it("calls glob with default options", async (t) => {
		t.mock.method(console, "log", () => undefined)
		assert.strictEqual(glob.mock.callCount(), 0)

		await createRpc()

		assert.strictEqual(glob.mock.callCount(), 1)

		assert.deepStrictEqual(glob.mock.calls[0]!.arguments, [
			DEFAULT_INCLUDE,
			{
				cwd: DEFAULT_ROOT_DIR,
				ignore: DEFAULT_EXCLUDE,
			},
		])
	})

	it("imports matching files and allows calling procedures by id or hashed id", async () => {
		glob.mock.mockImplementationOnce(async () =>
			Promise.resolve(["path/to/file.js"]),
		)

		importModule.mock.mockImplementationOnce(async () =>
			Promise.resolve({
				someMethod: mutation([z.string(), z.string()], (arg0, arg1) => ({
					arg0,
					arg1,
				})),
			}),
		)

		const rpc = await createRpc({
			rootDir: "/fake",
			logProcedures: false,
		})

		assert.deepStrictEqual(
			await rpc("path/to/file/someMethod", ["hello", "world"]),
			{
				arg0: "hello",
				arg1: "world",
			},
		)

		assert.deepStrictEqual(
			await rpc("wQ4kqGqVjBdtgwua/someMethod", ["hello", "world"]),
			{
				arg0: "hello",
				arg1: "world",
			},
		)
	})
})

it("rejects duplicate IDs across extensions", async () => {
	glob.mock.mockImplementationOnce(async () =>
		Promise.resolve(["a.js", "a.ts"]),
	)
	for (const i of [0, 1])
		importModule.mock.mockImplementationOnce(
			async () => Promise.resolve({ run: mutation(() => 1) }),
			i,
		)
	await assert.rejects(createRpc(), /already defined/)
})
it("reports unknown procedure IDs", async () => {
	const rpc = await createRpc({ logProcedures: false })
	await assert.rejects(rpc("missing", []), /Procedure not found/)
})

it("enforces the registered method before guards and handlers for both IDs", async () => {
	const called = mock.fn()
	const { query, createMutation } = await import("./server/procedure.ts")
	const { getHashedProcedureId } = await import("./shared/procedureId.ts")
	const change = createMutation(() => {
		called()
	})
	glob.mock.mockImplementationOnce(async () => Promise.resolve(["items.js"]))
	importModule.mock.mockImplementationOnce(async () =>
		Promise.resolve({ list: query(() => 42), save: change(() => 1) }),
	)
	const run = await createRpc({ logProcedures: false })
	for (const id of ["items/save", getHashedProcedureId("items.js", "save")]) {
		await assert.rejects(run(id, [], "QUERY"), { code: "INVALID_REQUEST" })
	}
	assert.strictEqual(called.mock.callCount(), 0)
	assert.strictEqual(await run("items/list", [], "QUERY"), 42)
	assert.strictEqual(await run("items/list", [], "POST"), 42)
	assert.strictEqual(await run("items/save", [], "POST"), 1)
	assert.strictEqual(called.mock.callCount(), 1)
})

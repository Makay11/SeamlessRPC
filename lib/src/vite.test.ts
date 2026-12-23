import assert from "node:assert"
import { resolve } from "node:path"
import { beforeEach, describe, it, mock } from "node:test"

import { fromPartial } from "@total-typescript/shoehorn"
import type { ResolvedConfig, UserConfig } from "vite"
import * as vite from "vite"

import {
	DEFAULT_EXCLUDE,
	DEFAULT_INCLUDE,
	DEFAULT_ROOT_DIR,
} from "./shared/defaults.ts"

const root = vite.normalizePath(resolve("test-root"))
const createFilter = mock.fn(vite.createFilter)

beforeEach(() => {
	createFilter.mock.resetCalls()
})

mock.module("vite", {
	exports: {
		...vite,
		createFilter,
	},
})

const { rpc } = await import("./vite.ts")

const configCtx = fromPartial<vite.ConfigPluginContext>({})
const configResolvedCtx =
	fromPartial<vite.MinimalPluginContextWithoutEnvironment>({})

describe("rpc", () => {
	it("returns a vite plugin", () => {
		const plugin = rpc()

		assert.strictEqual(plugin.name, "seamlessrpc")
	})

	it("sets config.define with default values", () => {
		const plugin = rpc()

		const config: UserConfig = {}

		plugin.config.call(configCtx, config)

		assert.deepStrictEqual(config.define, {
			__SEAMLESSRPC_URL: '"/rpc"',
			__SEAMLESSRPC_CREDENTIALS: '"same-origin"',
			__SEAMLESSRPC_QUERY: "false",
			__SEAMLESSRPC_STREAMING: "false",
		})
	})

	it("sets config.define with custom values", () => {
		const plugin = rpc({
			url: "/rpc/v1",
			credentials: "include",
			streaming: true,
		})

		const config: UserConfig = {}

		plugin.config.call(configCtx, config)

		assert.deepStrictEqual(config.define, {
			__SEAMLESSRPC_URL: '"/rpc/v1"',
			__SEAMLESSRPC_CREDENTIALS: '"include"',
			__SEAMLESSRPC_QUERY: "false",
			__SEAMLESSRPC_STREAMING: "true",
		})
	})

	it("preserves existing config.define values", () => {
		const plugin = rpc({
			url: "/rpc/v1",
			credentials: "include",
			streaming: true,
		})

		const config: UserConfig = {
			define: {
				foo: '"bar"',
			},
		}

		plugin.config.call(configCtx, config)

		assert.deepStrictEqual(config.define, {
			foo: '"bar"',
			__SEAMLESSRPC_URL: '"/rpc/v1"',
			__SEAMLESSRPC_CREDENTIALS: '"include"',
			__SEAMLESSRPC_QUERY: "false",
			__SEAMLESSRPC_STREAMING: "true",
		})
	})

	it("creates a filter with default values", () => {
		const plugin = rpc()

		assert.strictEqual(createFilter.mock.callCount(), 0)

		plugin.configResolved.call(configResolvedCtx, {
			root,
			mode: "development",
		} as ResolvedConfig)

		assert.strictEqual(createFilter.mock.callCount(), 1)

		const { arguments: args, result: filter } = createFilter.mock.calls[0]!

		assert.deepStrictEqual(args, [
			DEFAULT_INCLUDE,
			DEFAULT_EXCLUDE,
			{
				resolve: resolve(root, DEFAULT_ROOT_DIR),
			},
		])

		assert(filter != null)

		assert.strictEqual(
			filter(`${root}/${DEFAULT_ROOT_DIR}/foo.server.ts`),
			true,
		)

		assert.strictEqual(filter(`${root}/random-dir/foo.server.ts`), false)
		assert.strictEqual(filter("/random-root/src/foo.server.ts"), false)
	})

	it("creates a filter with custom values", () => {
		const plugin = rpc({
			rootDir: "custom-dir",
			include: "./**/*.custom.ts",
			exclude: "./**/exclude/*.custom.ts",
		})

		assert.strictEqual(createFilter.mock.callCount(), 0)

		plugin.configResolved.call(configResolvedCtx, {
			root,
			mode: "development",
		} as ResolvedConfig)

		assert.strictEqual(createFilter.mock.callCount(), 1)

		const args = createFilter.mock.calls[0]!.arguments

		assert.deepStrictEqual(args, [
			"./**/*.custom.ts",
			"./**/exclude/*.custom.ts",
			{
				resolve: resolve(root, "custom-dir"),
			},
		])
	})

	it("transforms a file", () => {
		const plugin = rpc({
			rootDir: "src",
		})

		plugin.configResolved.call(configResolvedCtx, {
			root,
			mode: "development",
		} as ResolvedConfig)

		const code = `
			export const bar = mutation(async () => "baz")

			export const hello = mutation(async () => "world")
		`

		const transformedCode = plugin.transform(code, `${root}/src/foo.server.ts`)

		assert.strictEqual(
			transformedCode,
			`import { rpc } from "seamlessrpc/client"
export const bar = /* @__PURE__ */ rpc("foo.server/bar")
export const hello = /* @__PURE__ */ rpc("foo.server/hello")
`,
		)
	})

	it("transforms procedure exports and rejects other variable exports", () => {
		const plugin = rpc()
		plugin.configResolved.call(configResolvedCtx, {
			root,
			mode: "development",
		} as ResolvedConfig)
		assert.match(
			plugin.transform(
				"export const foo = mutation(schema, handler)",
				`${root}/src/foo.server.ts`,
			)!,
			/export const foo = \/\* @__PURE__ \*\/ rpc/,
		)
		assert.match(
			plugin.transform(
				"export const foo = protectedMutation(handler)",
				`${root}/src/foo.server.ts`,
			)!,
			/export const foo = \/\* @__PURE__ \*\/ rpc/,
		)
		for (const code of [
			"export const { foo } = mutation(schema, handler)",
			"export let foo",
			"export const foo = object.mutation(schema, handler)",
			"export const foo = other(schema, handler)",
		]) {
			assert.throws(() => plugin.transform(code, `${root}/src/foo.server.ts`))
		}
	})

	it("does not transform filtered out files", () => {
		const plugin = rpc({
			rootDir: "src",
			exclude: ["**/excluded/**"],
		})

		plugin.configResolved.call(configResolvedCtx, {
			root,
			mode: "development",
		} as ResolvedConfig)

		const code = `
			export const bar = mutation(async () => "baz")
		`

		const transformedCode = plugin.transform(
			code,
			`${root}/src/excluded/foo.server.ts`,
		)

		assert.strictEqual(transformedCode, undefined)
	})

	it("transforms a file with hashed paths when hashPaths is true", () => {
		const plugin = rpc({
			rootDir: "src",
			hashPaths: true,
		})

		plugin.configResolved.call(configResolvedCtx, {
			root,
			mode: "development",
		} as ResolvedConfig)

		const code = `
			export const bar = mutation(async () => "baz")

			export const hello = mutation(async () => "world")
		`

		const transformedCode = plugin.transform(code, `${root}/src/foo.server.ts`)

		assert.strictEqual(
			transformedCode,
			`import { rpc } from "seamlessrpc/client"
export const bar = /* @__PURE__ */ rpc("-5KgEd_NKIC7DUMm/bar")
export const hello = /* @__PURE__ */ rpc("-5KgEd_NKIC7DUMm/hello")
`,
		)
	})

	it("transforms a file with hashed paths when hashPaths is undefined and config.mode is production", () => {
		const plugin = rpc({
			rootDir: "src",
		})

		plugin.configResolved.call(configResolvedCtx, {
			root,
			mode: "production",
		} as ResolvedConfig)

		const code = `
			export const bar = mutation(async () => "baz")

			export const hello = mutation(async () => "world")
		`

		const transformedCode = plugin.transform(code, `${root}/src/foo.server.ts`)

		assert.strictEqual(
			transformedCode,
			`import { rpc } from "seamlessrpc/client"
export const bar = /* @__PURE__ */ rpc("-5KgEd_NKIC7DUMm/bar")
export const hello = /* @__PURE__ */ rpc("-5KgEd_NKIC7DUMm/hello")
`,
		)
	})

	it("transforms a file without hashed paths when hashPaths is false and config.mode is production", () => {
		const plugin = rpc({
			rootDir: "src",
			hashPaths: false,
		})

		plugin.configResolved.call(configResolvedCtx, {
			root,
			mode: "production",
		} as ResolvedConfig)

		const code = `
			export const bar = mutation(async () => "baz")

			export const hello = mutation(async () => "world")
		`

		const transformedCode = plugin.transform(code, `${root}/src/foo.server.ts`)

		assert.strictEqual(
			transformedCode,
			`import { rpc } from "seamlessrpc/client"
export const bar = /* @__PURE__ */ rpc("foo.server/bar")
export const hello = /* @__PURE__ */ rpc("foo.server/hello")
`,
		)
	})

	it("rejects default exports", () => {
		const plugin = rpc({
			rootDir: "src",
		})

		plugin.configResolved.call(configResolvedCtx, {
			root,
			mode: "development",
		} as ResolvedConfig)

		const code = `
		export default async function foo() {
			return "bar"
		}
	`

		assert.throws(() => plugin.transform(code, `${root}/src/foo.server.ts`), {
			message: "Default exports are not allowed.",
		})
	})

	it("rejects export all declarations", () => {
		const plugin = rpc({
			rootDir: "src",
		})

		plugin.configResolved.call(configResolvedCtx, {
			root,
			mode: "development",
		} as ResolvedConfig)

		const code = `export * from "./other"`

		assert.throws(() => plugin.transform(code, `${root}/src/foo.server.ts`), {
			message: "All exports must be procedure declarations.",
		})
	})

	it("rejects indirect exports", () => {
		const plugin = rpc({ rootDir: "src" })
		plugin.configResolved.call(configResolvedCtx, {
			root,
			mode: "development",
		} as ResolvedConfig)

		const code = `
		async function foo() {
			return "bar"
		}
		export { foo }
	`

		assert.throws(() => plugin.transform(code, `${root}/src/foo.server.ts`), {
			message: "All exports must be procedure declarations.",
		})
	})

	it("rejects non-function named exports", () => {
		const plugin = rpc({
			rootDir: "src",
		})

		plugin.configResolved.call(configResolvedCtx, {
			root,
			mode: "development",
		} as ResolvedConfig)

		const code = `export const foo = "bar"`

		assert.throws(() => plugin.transform(code, `${root}/src/foo.server.ts`), {
			message: "All exports must be procedure declarations.",
		})
	})

	it("rejects non-async function exports", () => {
		const plugin = rpc({
			rootDir: "src",
		})

		plugin.configResolved.call(configResolvedCtx, {
			root,
			mode: "development",
		} as ResolvedConfig)

		const code = `
		export function foo() {
			return "bar"
		}
	`

		assert.throws(() => plugin.transform(code, `${root}/src/foo.server.ts`), {
			message: "All exports must be procedure declarations.",
		})
	})

	it("rejects async generator function exports", () => {
		const plugin = rpc({ rootDir: "src" })
		plugin.configResolved.call(configResolvedCtx, {
			root,
			mode: "development",
		} as ResolvedConfig)

		const code = `
		export async function* foo() {
			yield "bar"
		}
	`

		assert.throws(() => plugin.transform(code, `${root}/src/foo.server.ts`), {
			message: "All exports must be procedure declarations.",
		})
	})

	it("transforms a file with no procedures", () => {
		const plugin = rpc({
			rootDir: "src",
		})

		plugin.configResolved.call(configResolvedCtx, {
			root,
			mode: "development",
		} as ResolvedConfig)

		const code = ``

		const transformedCode = plugin.transform(code, `${root}/src/foo.server.ts`)

		assert.strictEqual(transformedCode, `export {}`)
	})
})

it("avoids client import collisions and escapes paths", () => {
	const plugin = rpc()
	plugin.configResolved.call(configResolvedCtx, {
		root,
		mode: "development",
	} as ResolvedConfig)
	const code = plugin.transform(
		"export const rpc = mutation(() => 1), _rpc = mutation(() => 2)",
		`${root}/src/a"b.server.ts`,
	)!
	assert.match(code, /import \{ rpc as __rpc \}/)
	assert(code.includes(JSON.stringify('a"b.server/rpc')))
})

it("selects QUERY only for opted-in reads and recognizes guarded builders", () => {
	for (const useQueryMethod of [true, false]) {
		const plugin = rpc({ useQueryMethod })
		plugin.configResolved.call(configResolvedCtx, {
			root,
			mode: "development",
		} as ResolvedConfig)
		const id = `${root}/src/file.server.ts`
		for (const builder of [
			"query",
			"protectedQuery",
			"mutation",
			"protectedMutation",
		]) {
			const code = plugin.transform(
				`export const call=${builder}(handler)`,
				id,
			)!
			assert.strictEqual(
				code.includes("query:true"),
				useQueryMethod && builder.toLowerCase().endsWith("query"),
			)
		}
		assert.throws(() =>
			plugin.transform("export const old = procedure(handler)", id),
		)
	}
})

import assert from "node:assert/strict"
import { once } from "node:events"
import { mkdtemp, readFile, rm } from "node:fs/promises"
import {
	createServer,
	type IncomingMessage,
	type ServerResponse,
} from "node:http"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Readable } from "node:stream"
import type { ReadableStream as NodeReadableStream } from "node:stream/web"
import { it } from "node:test"
import { setTimeout as delay } from "node:timers/promises"
import { pathToFileURL } from "node:url"

import { Elysia } from "elysia"
import { Hono } from "hono"
import { createRpc as elysiaRpc } from "seamlessrpc/elysia"
import { createRpc as honoRpc } from "seamlessrpc/hono"
import { rpc } from "seamlessrpc/vite"
import { build } from "vite"

import type * as entry from "./entry.ts"
import { lifecycle } from "./fixtures/lifecycle.ts"

type Client = typeof entry

async function serve(
	req: IncomingMessage,
	res: ServerResponse,
	dispatch: (request: Request) => Response | Promise<Response>,
) {
	const signal = new AbortController()
	res.on("close", () => {
		signal.abort()
	})
	const chunks = []
	for await (const chunk of req) chunks.push(chunk)
	const response = await dispatch(
		new Request(`http://localhost${req.url ?? "/"}`, {
			method: req.method,
			headers: Object.entries(req.headersDistinct).flatMap(([key, values]) =>
				(values ?? []).map((value): [string, string] => [key, value]),
			),
			body: Buffer.concat(chunks),
			signal: signal.signal,
		}),
	)
	res.writeHead(response.status, Object.fromEntries(response.headers))
	if (response.body === null) return res.end()
	const body = Readable.fromWeb(response.body as NodeReadableStream<Uint8Array>)
	res.on("close", () => body.destroy())
	body.on("error", (error) => res.destroy(error))
	body.pipe(res)
}

for (const framework of ["hono", "elysia"]) {
	it(
		`${framework} serves a production Vite client over HTTP`,
		{ timeout: 30000 },
		async (t) => {
			const root = import.meta.dirname
			const diagnostics: Array<unknown> = []
			const options = {
				files: { rootDir: join(root, "fixtures"), logProcedures: false },
				onDiagnostic: (error: unknown) => diagnostics.push(error),
			}
			const methods = new Map<string | undefined, string | undefined>()
			const useQueryMethod = !process.argv.includes("--post")
			let app: { fetch: (request: Request) => Response | Promise<Response> }
			if (framework === "hono") {
				const handler = await honoRpc(options)
				app = new Hono().on(["QUERY", "POST"], "/rpc/:id{.+}", async (ctx) =>
					handler(ctx, ctx.req.param("id")),
				)
			} else {
				const handler = await elysiaRpc(options)
				const elysia = new Elysia()
				app = elysia
				for (const method of ["QUERY", "POST"])
					elysia.route(method, "/rpc/*", async (ctx) =>
						handler(ctx, ctx.params["*"]),
					)
			}
			const server = createServer((req, res) => {
				methods.set(req.url?.split("/").at(-1), req.method)
				serve(req, res, async (request) => app.fetch(request)).catch(
					(err: unknown) =>
						res.destroy(err instanceof Error ? err : new Error(String(err))),
				)
			})
			server.listen(0, "127.0.0.1")
			await once(server, "listening")
			t.after(() => {
				server.close()
				server.closeAllConnections()
			})
			const address = server.address()
			assert(address !== null && typeof address !== "string")
			const url = `http://127.0.0.1:${String(address.port)}/rpc`
			const outDir = await mkdtemp(join(tmpdir(), "seamlessrpc-"))
			t.after(async () => rm(outDir, { recursive: true }))
			await build({
				root,
				configFile: false,
				logLevel: "error",
				plugins: [
					rpc({ rootDir: "fixtures", url, streaming: true, useQueryMethod }),
				],
				build: {
					outDir,
					emptyOutDir: true,
					lib: {
						entry: join(root, "entry.ts"),
						formats: ["es"],
						fileName: () => "client.mjs",
					},
				},
			})
			const forged = await fetch(`${url}/example.server/failure`, {
				method: "QUERY",
				headers: { "Content-Type": "application/json" },
				body: "[]",
			})
			assert.equal(forged.status, 405)
			assert.equal(forged.headers.get("Allow"), "POST")
			assert.equal(
				((await forged.json()) as { code: string }).code,
				"INVALID_REQUEST",
			)
			assert.equal(diagnostics.length, 0)
			methods.clear()
			t.after(() => {
				assert.equal(methods.get("echo"), useQueryMethod ? "QUERY" : "POST")
				assert.equal(
					methods.get("restricted"),
					useQueryMethod ? "QUERY" : "POST",
				)
				assert.equal(methods.get("failure"), "POST")
			})
			const path = join(outDir, "client.mjs")
			assert.doesNotMatch(
				await readFile(path, "utf8"),
				/private diagnostic|private value|example\.server\/echo/,
			)
			if (process.argv.includes("--browser")) {
				const { browserChecks } = await import("./browser.ts")
				return browserChecks(t, url, path)
			}
			const client = (await import(pathToFileURL(path).href)) as Client
			assert.equal(await client.echo("hello"), "hello")
			for (const [call, code, status] of [
				[
					// @ts-expect-error Exercise runtime input validation.
					async () => client.echo(1),
					"VALIDATION",
					400,
				],
				[client.restricted, "UNAUTHORIZED", 401],
				[client.failure, "INTERNAL", 500],
			] as const) {
				await assert.rejects(
					call(),
					(error) =>
						error instanceof client.RpcClientError
						&& error.response.status === status
						&& error.problem?.code === code
						&& !error.message.includes("private"),
				)
			}
			assert(diagnostics[0] instanceof Error)
			assert.equal(diagnostics[0].message, "private diagnostic")
			Object.assign(globalThis, { window: new EventTarget() })
			t.after(() => {
				Reflect.deleteProperty(globalThis, "window")
			})
			if (process.argv.includes("--stress")) {
				const { stress } = await import("./stress.ts")
				return stress(t, client)
			}
			const slow = (await client.numbers()).getReader()
			for (let i = 0; i < 5; i++) {
				await delay(10)
				assert.equal((await slow.read()).value, i)
			}
			assert.equal((await slow.read()).done, true)
			const broken = (await client.broken()).getReader()
			assert.equal((await broken.read()).value, 1)
			await assert.rejects(
				broken.read(),
				(error) =>
					error instanceof client.RpcClientError
					&& error.problem?.code === "INTERNAL"
					&& !error.message.includes("private"),
			)
			for (const disconnect of ["cancel", "abort"]) {
				const controller = new AbortController()
				const stream = await client.withOptions(client.watch, {
					signal: controller.signal,
				})()
				const reader = stream.getReader()
				assert.equal((await reader.read()).value, "ready")
				const cleanup = once(lifecycle, "cleanup")
				if (disconnect === "cancel") await reader.cancel()
				else {
					controller.abort()
					await assert.rejects(reader.read(), { name: "AbortError" })
				}
				await cleanup
			}
			const controller = new AbortController()
			const waiting = once(lifecycle, "waiting")
			const aborted = once(lifecycle, "aborted")
			const pending = client.withOptions(client.waitForAbort, {
				signal: controller.signal,
			})()
			await waiting
			controller.abort()
			await assert.rejects(pending, { name: "AbortError" })
			await aborted
			await assert.rejects(
				client.withOptions(client.waitForAbort, { timeoutMs: 100 })(),
				{ name: "TimeoutError" },
			)
		},
	)
}

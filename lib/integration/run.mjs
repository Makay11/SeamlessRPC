import assert from "node:assert/strict"
import { once } from "node:events"
import { mkdtemp, readFile, rm } from "node:fs/promises"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Readable } from "node:stream"
import { it } from "node:test"
import { setTimeout as delay } from "node:timers/promises"
import { pathToFileURL } from "node:url"
import { Elysia } from "elysia"
import { Hono } from "hono"
import { createRpc as elysiaRpc } from "seamlessrpc/elysia"
import { createRpc as honoRpc } from "seamlessrpc/hono"
import { rpc } from "seamlessrpc/vite"
import { build } from "vite"
import { lifecycle } from "./fixtures/lifecycle.js"

async function serve(req, res, dispatch) {
	const signal = new AbortController()
	res.on("close", () => signal.abort())
	const chunks = []
	for await (const chunk of req) chunks.push(chunk)
	const response = await dispatch(
		new Request("http://localhost" + req.url, {
			method: req.method,
			headers: req.headers,
			body: Buffer.concat(chunks),
			signal: signal.signal,
		}),
	)
	res.writeHead(response.status, Object.fromEntries(response.headers))
	if (!response.body) return res.end()
	const body = Readable.fromWeb(response.body)
	res.on("close", () => body.destroy())
	body.on("error", (error) => res.destroy(error))
	body.pipe(res)
}

for (const framework of ["hono", "elysia"]) {
	it(
		framework + " serves a production Vite client over HTTP",
		{ timeout: 30000 },
		async (t) => {
			const root = import.meta.dirname
			const diagnostics = []
			const options = {
				files: { rootDir: join(root, "fixtures"), logProcedures: false },
				onDiagnostic: (error) => diagnostics.push(error),
			}
			const methods = new Map()
			const useQueryMethod = !process.argv.includes("--post")
			let app
			if (framework === "hono") {
				const handler = await honoRpc(options)
				app = new Hono().on(["QUERY", "POST"], "/rpc/:id{.+}", (ctx) =>
					handler(ctx, ctx.req.param("id")),
				)
			} else {
				const handler = await elysiaRpc(options)
				app = new Elysia()
				for (const method of ["QUERY", "POST"])
					app.route(method, "/rpc/*", (ctx) => handler(ctx, ctx.params["*"]))
			}
			const server = createServer((req, res) => {
				methods.set(req.url.split("/").at(-1), req.method)
				serve(req, res, (request) => app.fetch(request)).catch((err) =>
					res.destroy(err),
				)
			})
			server.listen(0, "127.0.0.1")
			await once(server, "listening")
			t.after(() => {
				server.close()
				server.closeAllConnections()
			})
			const url = "http://127.0.0.1:" + server.address().port + "/rpc"
			const outDir = await mkdtemp(join(tmpdir(), "seamlessrpc-"))
			t.after(() => rm(outDir, { recursive: true }))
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
						entry: join(root, "entry.js"),
						formats: ["es"],
						fileName: () => "client.mjs",
					},
				},
			})
			const forged = await fetch(url + "/example.server/failure", {
				method: "QUERY",
				headers: { "Content-Type": "application/json" },
				body: "[]",
			})
			assert.equal(forged.status, 405)
			assert.equal(forged.headers.get("Allow"), "POST")
			assert.equal((await forged.json()).code, "INVALID_REQUEST")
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
				const { browserChecks } = await import("./browser.mjs")
				return browserChecks(t, url, path)
			}
			const client = await import(pathToFileURL(path).href)
			assert.equal(await client.echo("hello"), "hello")
			for (const [call, code, status] of [
				[() => client.echo(1), "VALIDATION", 400],
				[client.restricted, "UNAUTHORIZED", 401],
				[client.failure, "INTERNAL", 500],
			]) {
				await assert.rejects(
					call(),
					(error) =>
						error instanceof client.RpcClientError
						&& error.response.status === status
						&& error.problem.code === code
						&& !error.message.includes("private"),
				)
			}
			assert.equal(diagnostics[0].message, "private diagnostic")
			globalThis.window = new EventTarget()
			t.after(() => delete globalThis.window)
			if (process.argv.includes("--stress")) {
				const { stress } = await import("./stress.mjs")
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
					&& error.problem.code === "INTERNAL"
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

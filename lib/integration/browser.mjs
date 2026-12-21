import assert from "node:assert/strict"
import { once } from "node:events"
import { chromium } from "playwright-core"
import { lifecycle } from "./fixtures/lifecycle.js"

export async function browserChecks(t, url, path) {
	const browser = await chromium.launch({
		executablePath: process.env.CHROME_PATH ?? "/usr/bin/chromium",
	})
	t.after(() => browser.close())
	const page = await browser.newPage()
	const errors = []
	page.on("pageerror", (error) => errors.push(error))
	const origin = new URL(url).origin
	await page.route(origin + "/", (route) =>
		route.fulfill({
			contentType: "text/html",
			body: "<!doctype html><title>SeamlessRPC</title>",
		}),
	)
	await page.route(origin + "/client.mjs", (route) =>
		route.fulfill({ path, contentType: "text/javascript" }),
	)
	await page.goto(origin)
	const cleanup = once(lifecycle, "cleanup")
	const result = await page.evaluate(async () => {
		const client = await import(new URL("/client.mjs", location.href).href)
		const echo = await client.echo("real browser")
		let code
		try {
			await client.restricted()
		} catch (error) {
			if (!(error instanceof client.RpcClientError)) throw error
			code = error.problem.code
		}
		await client.failure().catch((error) => {
			if (error.problem?.code !== "INTERNAL") throw error
		})
		const values = []
		for await (const value of await client.numbers()) values.push(value)
		const controller = new AbortController()
		const stream = await client.withOptions(client.watch, {
			signal: controller.signal,
		})()
		const reader = stream.getReader()
		const first = await reader.read()
		controller.abort()
		let reason
		try {
			await reader.read()
		} catch (error) {
			reason = error.name
		}
		return { echo, code, values, first, reason }
	})
	assert.deepEqual(result, {
		echo: "real browser",
		code: "UNAUTHORIZED",
		values: [0, 1, 2, 3, 4],
		first: { value: "ready", done: false },
		reason: "AbortError",
	})
	await cleanup
	assert.deepEqual(errors, [])
}

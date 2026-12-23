import assert from "node:assert/strict"
import { once } from "node:events"
import type { TestContext } from "node:test"

import { chromium } from "playwright-core"

import type * as entry from "./entry.ts"
import { lifecycle } from "./fixtures/lifecycle.ts"

type Client = typeof entry

export async function browserChecks(t: TestContext, url: string, path: string) {
	const browser = await chromium.launch({
		executablePath: process.env.CHROME_PATH ?? "/usr/bin/chromium",
	})
	t.after(async () => browser.close())
	const page = await browser.newPage()
	const errors: Array<Error> = []
	page.on("pageerror", (error) => errors.push(error))
	const { origin } = new URL(url)
	await page.route(`${origin}/`, async (route) =>
		route.fulfill({
			contentType: "text/html",
			body: "<!doctype html><title>SeamlessRPC</title>",
		}),
	)
	await page.route(`${origin}/client.mjs`, async (route) =>
		route.fulfill({ path, contentType: "text/javascript" }),
	)
	await page.goto(origin)
	const cleanup = once(lifecycle, "cleanup")
	const result = await page.evaluate(async () => {
		const client = (await import(
			new URL("/client.mjs", location.href).href
		)) as Client
		const echo = await client.echo("real browser")
		let code
		try {
			await client.restricted()
		} catch (error) {
			if (!(error instanceof client.RpcClientError)) throw error
			code = error.problem?.code
		}
		await client.failure().catch((error: unknown) => {
			if (
				!(error instanceof client.RpcClientError)
				|| error.problem?.code !== "INTERNAL"
			)
				throw error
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
			if (!(error instanceof Error)) throw error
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

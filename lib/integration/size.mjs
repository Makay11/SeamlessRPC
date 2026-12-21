import assert from "node:assert/strict"
import { resolve } from "node:path"
import { brotliCompressSync, gzipSync } from "node:zlib"
import { build } from "vite"

// Use a single generated stub to measure the browser's incremental cost.
const query = process.env.USE_QUERY === "1"
const root = resolve(process.argv[2] ?? ".")
for (const configured of process.argv[2] ? [false] : [false, true]) {
	for (const streaming of [false, true]) {
		const { output } = await build({
			root,
			configFile: false,
			logLevel: "error",
			define: {
				__SEAMLESSRPC_URL: JSON.stringify("/rpc"),
				__SEAMLESSRPC_CREDENTIALS: JSON.stringify("same-origin"),
				__SEAMLESSRPC_QUERY: JSON.stringify(query),
				__SEAMLESSRPC_STREAMING: JSON.stringify(streaming),
				// Older revisions use the SSE flag for this comparison.
				__SEAMLESSRPC_SSE: JSON.stringify(streaming),
			},
			plugins: [
				{
					name: "rpc-size",
					resolveId(id) {
						if (id === "virtual:entry") return "\0entry"
						if (id === "virtual:client") return resolve(root, "src/client.ts")
					},
					load(id) {
						if (id !== "\0entry") return
						const setup =
							configured ?
								'import {rpc,configureClient,withOptions} from "virtual:client"; globalThis.configureClient=configureClient; globalThis.withOptions=withOptions;'
							:	'import {rpc} from "virtual:client";'
						return `${setup} globalThis.echo=rpc("example/echo"${query ? ",{query:true}" : ""})`
					},
				},
			],
			build: {
				target: "es2022",
				minify: "oxc",
				write: false,
				rolldownOptions: { input: "virtual:entry" },
			},
		})
		const bytes = Buffer.from(output.map((chunk) => chunk.code).join(""))
		const gzip = gzipSync(bytes, { level: 9 }).length
		console.log({
			query,
			configured,
			streaming,
			minified: bytes.length,
			gzip,
			brotli: brotliCompressSync(bytes).length,
		})
		assert(bytes.length > 0)
		if (configured) continue
		const budget = streaming ? 3300 : 950
		assert(
			gzip <= budget,
			`Gzip bundle of ${gzip} bytes exceeds ${budget} bytes (streaming ${streaming})`,
		)
	}
}

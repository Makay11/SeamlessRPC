import assert from "node:assert/strict"
import { resolve } from "node:path"
import { brotliCompressSync, gzipSync } from "node:zlib"
import { build } from "vite"

// Use a single generated stub to measure the browser's incremental cost.
const root = resolve(process.argv[2] ?? ".")
for (const sse of [false, true]) {
	const { output } = await build({
		root,
		configFile: false,
		logLevel: "error",
		define: {
			__SEAMLESSRPC_URL: JSON.stringify("/rpc"),
			__SEAMLESSRPC_CREDENTIALS: JSON.stringify("same-origin"),
			__SEAMLESSRPC_SSE: JSON.stringify(sse),
		},
		plugins: [
			{
				name: "rpc-size",
				resolveId(id) {
					if (id === "virtual:entry") return "\0entry"
					if (id === "virtual:client") return resolve(root, "src/client.ts")
				},
				load(id) {
					if (id === "\0entry")
						return 'import {rpc} from "virtual:client"; globalThis.echo=rpc("example/echo")'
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
		sse,
		minified: bytes.length,
		gzip,
		brotli: brotliCompressSync(bytes).length,
	})
	assert(bytes.length > 0)
	const budget = sse ? 3300 : 950
	assert(
		gzip <= budget,
		`Gzip bundle of ${gzip} bytes exceeds ${budget} bytes (SSE ${sse})`,
	)
}

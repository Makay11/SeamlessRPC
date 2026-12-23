import { execFileSync } from "node:child_process"
import {
	copyFile,
	mkdtemp,
	readdir,
	readFile,
	rm,
	writeFile,
} from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

const dir = await mkdtemp(join(tmpdir(), "seamlessrpc-consumer-"))
function pnpm(cwd: string, ...args: Array<string>) {
	execFileSync("pnpm", args, {
		cwd,
		stdio: "inherit",
		shell: process.platform === "win32",
	})
}
try {
	pnpm(process.cwd(), "pack", "--pack-destination", dir)
	const [tarball] = await readdir(dir)
	const dependencies: Record<string, string> = {
		seamlessrpc: `file:${tarball}`,
	}
	for (const name of [
		"typescript",
		"@types/node",
		"zod",
		"vite",
		"elysia",
		"hono",
		"vue",
	]) {
		const pkg = JSON.parse(
			await readFile(join("node_modules", name, "package.json"), "utf8"),
		) as { name: string; version: string }
		dependencies[name] =
			pkg.name === name ? pkg.version : `npm:${pkg.name}@${pkg.version}`
	}
	await writeFile(
		join(dir, "package.json"),
		JSON.stringify({
			name: "consumer",
			private: true,
			type: "module",
			dependencies,
		}),
	)
	for (const file of ["public-api.ts", "tsconfig.json", "tsconfig.api.json"])
		await copyFile(join(import.meta.dirname, file), join(dir, file))
	pnpm(dir, "install", "--ignore-scripts")
	pnpm(dir, "exec", "tsc", "-p", "tsconfig.api.json")
	const { exports } = JSON.parse(await readFile("package.json", "utf8")) as {
		exports: Record<string, unknown>
	}
	await writeFile(
		join(dir, "check.mjs"),
		Object.keys(exports)
			.map(
				(key) =>
					`await import(${JSON.stringify(`seamlessrpc${key.slice(1)}`)})`,
			)
			.join("\n"),
	)
	execFileSync(process.execPath, ["check.mjs"], { cwd: dir, stdio: "inherit" })
} finally {
	await rm(dir, { recursive: true, force: true })
}

import assert from "node:assert/strict"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { it } from "node:test"

import { loader } from "./importModule.ts"

it("imports a module whose path contains URL delimiters", async (t) => {
	const folder = await mkdtemp(join(tmpdir(), "rpc #"))
	t.after(async () => rm(folder, { recursive: true }))
	const path = join(folder, "example.mjs")
	await writeFile(path, "export const result = 42")
	assert.equal((await loader.importModule(path))["result"], 42)
})

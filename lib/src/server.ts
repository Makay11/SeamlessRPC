import { resolve } from "node:path"

import { glob } from "tinyglobby"
import type { JsonValue } from "type-fest"

import {
	MethodNotAllowedError,
	ProcedureNotFoundError,
} from "./server/errors.ts"
import { loader } from "./server/importModule.ts"
import { isProcedure, isQuery } from "./server/procedure.ts"
import {
	DEFAULT_EXCLUDE,
	DEFAULT_INCLUDE,
	DEFAULT_ROOT_DIR,
} from "./shared/defaults.ts"
import { getHashedProcedureId, getProcedureId } from "./shared/procedureId.ts"

export * from "./server/errors.ts"
export * from "./server/procedure.ts"
export { useRequestSignal } from "./server/signal.ts"
export * from "./server/state.ts"
export * from "./server/validate.ts"
export * from "./shared/eventStream.ts"

export type Options = {
	rootDir?: string | undefined
	include?: string | Array<string> | undefined
	exclude?: string | Array<string> | undefined
	logProcedures?: boolean | undefined
}

type ReportedRoute = {
	exportName: string
	id: string
	hashedId: string
}

export type Procedure = (
	...args: Array<JsonValue>
) => Promise<JsonValue | ReadableStream<JsonValue> | void> // eslint-disable-line @typescript-eslint/no-invalid-void-type

export async function createRpc({
	rootDir = DEFAULT_ROOT_DIR,
	include = DEFAULT_INCLUDE,
	exclude = DEFAULT_EXCLUDE,
	logProcedures = true,
}: Options = {}) {
	const proceduresMap = new Map<
		string,
		(...args: Array<unknown>) => Promise<unknown>
	>()
	const routesByFile = new Map<string, Array<ReportedRoute>>()

	const paths = await glob(include, {
		cwd: rootDir,
		ignore: exclude,
	})

	await Promise.all(
		paths.map(async (path) => {
			const absolutePath = resolve(rootDir, path)

			const module = await loader.importModule(absolutePath)
			const routes: Array<ReportedRoute> = []

			for (const exportName in module) {
				const procedure = module[exportName]!
				if (!isProcedure(procedure)) {
					throw new Error(
						`Export "${exportName}" in "${path}" is not a procedure.`,
					)
				}

				const id = getProcedureId(path, exportName)
				const hashedId = getHashedProcedureId(path, exportName)

				for (const procedureId of [id, hashedId]) {
					if (proceduresMap.has(procedureId)) {
						throw new Error(`Procedure "${procedureId}" is already defined.`)
					}

					proceduresMap.set(procedureId, procedure)
				}

				if (logProcedures) routes.push({ exportName, id, hashedId })
			}
			if (routes.length > 0) routesByFile.set(path, routes)
		}),
	)

	if (logProcedures) {
		const files = [...routesByFile].sort(([a], [b]) => a.localeCompare(b))
		const lines = ["SeamlessRPC procedures:"]
		for (const [fileIndex, [filePath, routes]] of files.entries()) {
			const lastFile = fileIndex === files.length - 1
			lines.push(`${lastFile ? "└" : "├"} ${filePath}`)
			routes.sort((a, b) => a.exportName.localeCompare(b.exportName))
			const fileIndent = lastFile ? "  " : "│ "
			for (const [index, route] of routes.entries()) {
				const last = index === routes.length - 1
				lines.push(`${fileIndent}${last ? "└" : "├"} ${route.exportName}`)
				const indent = `${fileIndent}${last ? "  " : "│ "}`
				lines.push(`${indent}├ ${route.id}`)
				lines.push(`${indent}└ ${route.hashedId}`)
			}
		}
		if (files.length === 0) lines.push("└ (none)")
		console.log(lines.join("\n")) // eslint-disable-line no-console -- intentional startup report
	}

	return async (
		procedureId: string,
		args: Array<JsonValue>,
		method = "POST",
	) => {
		const procedure = proceduresMap.get(procedureId)

		if (procedure == null) {
			throw new ProcedureNotFoundError()
		}

		if (method !== "POST" && !(method === "QUERY" && isQuery(procedure)))
			throw new MethodNotAllowedError(isQuery(procedure))
		return procedure(...args)
	}
}

import { relative, resolve } from "node:path"

import { createFilter, parseSync, type Plugin } from "vite"

import {
	DEFAULT_EXCLUDE,
	DEFAULT_INCLUDE,
	DEFAULT_ROOT_DIR,
} from "./shared/defaults.ts"
import { getHashedProcedureId, getProcedureId } from "./shared/procedureId.ts"

export type Options = {
	url?: string | undefined
	credentials?: RequestCredentials | undefined
	streaming?: boolean | undefined
	rootDir?: string | undefined
	include?: string | Array<string> | undefined
	exclude?: string | Array<string> | undefined
	hashPaths?: boolean | undefined
}

type CreateExport = (id: string, name: string, binding: string) => string

export function rpc({
	url = "/rpc",
	credentials = "same-origin",
	streaming = false,
	rootDir = DEFAULT_ROOT_DIR,
	include = DEFAULT_INCLUDE,
	exclude = DEFAULT_EXCLUDE,
	hashPaths,
}: Options = {}) {
	let filter: (id: string) => boolean

	let createExport: CreateExport

	return {
		name: "seamlessrpc",

		config(config) {
			config.define = {
				...config.define,
				__SEAMLESSRPC_URL: JSON.stringify(url),
				__SEAMLESSRPC_CREDENTIALS: JSON.stringify(credentials),
				__SEAMLESSRPC_STREAMING: JSON.stringify(streaming),
			}
		},

		configResolved(config) {
			const rootPath = resolve(config.root, rootDir)

			filter = createFilter(include, exclude, {
				resolve: rootPath,
			})

			createExport = createExportFactory(
				rootPath,
				hashPaths ?? config.mode === "production",
			)
		},

		transform(this: unknown, code, id) {
			if (!filter(id)) return

			const { program } = parseSync(id, code)

			const procedures = new Set<string>()

			for (const node of program.body) {
				if (node.type === "ExportDefaultDeclaration") {
					throw new Error(`Default exports are not allowed.`)
				}

				if (node.type === "ExportAllDeclaration") {
					throw new Error(`All exports must be procedure declarations.`)
				}

				if (node.type === "ExportNamedDeclaration") {
					if (node.declaration?.type === "VariableDeclaration") {
						for (const declaration of node.declaration.declarations) {
							if (
								declaration.id.type !== "Identifier"
								|| declaration.init?.type !== "CallExpression"
								|| declaration.init.callee.type !== "Identifier"
								|| (declaration.init.callee.name !== "procedure"
									&& !declaration.init.callee.name.endsWith("Procedure"))
							)
								throw new Error("All exports must be procedure declarations.")
							procedures.add(declaration.id.name)
						}
						continue
					}
					throw new Error(`All exports must be procedure declarations.`)
				}
			}

			if (procedures.size === 0) {
				return "export {}"
			}

			let binding = "rpc"
			while (procedures.has(binding)) binding = `_${binding}`
			const specifier = binding === "rpc" ? "rpc" : `rpc as ${binding}`
			const _import = `import { ${specifier} } from "seamlessrpc/client"`
			const exports: Array<string> = []

			for (const procedure of procedures) {
				exports.push(createExport(id, procedure, binding))
			}

			return `${_import}\n${exports.join("\n")}\n`
		},
	} as const satisfies Plugin
}

function createExportFactory(
	rootPath: string,
	hashPaths: boolean,
): CreateExport {
	const transformer = hashPaths ? getHashedProcedureId : getProcedureId

	return (id, name, binding) => {
		const path = relative(rootPath, id)

		return `export const ${name} = ${binding}(${JSON.stringify(transformer(path, name))})`
	}
}

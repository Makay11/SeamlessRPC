import { pathToFileURL } from "node:url"

async function importModule(path: string) {
	return import(pathToFileURL(path).href) as Promise<Record<string, unknown>>
}

export const loader = { importModule }

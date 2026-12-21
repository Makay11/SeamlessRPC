/* node:coverage disable */

import { pathToFileURL } from "node:url"

export async function importModule(path: string) {
	return import(pathToFileURL(path).href) as Promise<Record<string, unknown>>
}

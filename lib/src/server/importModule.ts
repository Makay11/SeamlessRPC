/* node:coverage disable */

export async function importModule(path: string) {
	return import(path) as Promise<Record<string, unknown>>
}

import { shortHash } from "./shortHash.ts"
import { stripFileExtension } from "./stripFileExtension.ts"

function procedurePath(path: string) {
	return stripFileExtension(path.replace(/\\/g, "/"))
}

export function getProcedureId(relativeFilePath: string, exportName: string) {
	return `${procedurePath(relativeFilePath)}/${exportName}`
}

export function getHashedProcedureId(
	relativeFilePath: string,
	exportName: string,
) {
	return `${shortHash(procedurePath(relativeFilePath))}/${exportName}`
}

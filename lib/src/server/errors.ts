import type { JsonValue } from "type-fest"

import type { RpcProblem } from "../shared/problem.ts"

export class RpcError extends Error {
	readonly code: RpcProblem["code"] = "RPC_ERROR"
	toJSON(): JsonValue {
		return this.message
	}
}

export class InvalidRequestBodyError extends RpcError {
	override readonly code = "INVALID_REQUEST"
	constructor() {
		super("Invalid request body")
	}
}

export class ValidationError extends RpcError {
	override readonly code = "VALIDATION"
	public error

	constructor(error?: JsonValue) {
		super("Validation error")
		this.error = error
	}

	override toJSON() {
		return this.error ?? super.toJSON()
	}
}

export class UnauthorizedError extends RpcError {
	override readonly code = "UNAUTHORIZED"
	constructor() {
		super("Unauthorized")
	}
}

export class ForbiddenError extends RpcError {
	override readonly code = "FORBIDDEN"
	constructor() {
		super("Forbidden")
	}
}

export class ProcedureNotFoundError extends RpcError {
	override readonly code = "NOT_FOUND"
	constructor() {
		super("Procedure not found")
	}
}

export class UnsupportedMediaTypeError extends RpcError {
	override readonly code = "UNSUPPORTED_MEDIA_TYPE"
	constructor() {
		super("Unsupported Media Type")
	}
}
export class MethodNotAllowedError extends RpcError {
	override readonly code = "INVALID_REQUEST"
	readonly allow
	constructor(query: boolean) {
		super("Method Not Allowed")
		this.allow = query ? "POST, QUERY" : "POST"
	}
}
export function getHttpStatusCode(error: RpcError) {
	if (error instanceof MethodNotAllowedError) return 405
	if (error instanceof UnsupportedMediaTypeError) return 415
	if (
		error instanceof InvalidRequestBodyError
		|| error instanceof ValidationError
	) {
		return 400
	}

	if (error instanceof UnauthorizedError) {
		return 401
	}

	if (error instanceof ForbiddenError) {
		return 403
	}

	if (error instanceof ProcedureNotFoundError) {
		return 404
	}

	return 500
}

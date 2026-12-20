import type { StandardSchemaV1 } from "@standard-schema/spec"

import { ValidationError } from "./errors.ts"
import { validate } from "./validate.ts"

const registeredProcedures = new WeakSet()

export function isProcedure(
	value: unknown,
): value is (...args: Array<unknown>) => Promise<unknown> {
	return typeof value === "function" && registeredProcedures.has(value)
}

/** Validate the argument list before calling a procedure handler. */
export function procedure<Result>(
	handler: () => Result | PromiseLike<Result>,
): () => Promise<Result>
export function procedure<
	const Schemas extends ReadonlyArray<StandardSchemaV1>,
	Result,
>(
	schemas: Schemas,
	handler: (
		...args: {
			-readonly [K in keyof Schemas]: StandardSchemaV1.InferOutput<Schemas[K]>
		}
	) => Result | PromiseLike<Result>,
): (
	...args: {
		-readonly [K in keyof Schemas]: StandardSchemaV1.InferInput<Schemas[K]>
	}
) => Promise<Result>
export function procedure<Input, Output, Result>(
	schema: StandardSchemaV1<Input, Output>,
	handler: (arg: Output) => Result | PromiseLike<Result>,
): (arg: Input) => Promise<Result>
export function procedure(
	schemaOrHandler:
		StandardSchemaV1 | ReadonlyArray<StandardSchemaV1> | (() => unknown),
	handler?: (...args: Array<never>) => unknown,
) {
	const wrapped = async (...args: Array<unknown>) => {
		if (typeof schemaOrHandler === "function") {
			if (args.length !== 0) throw new ValidationError("Expected no arguments")
			return schemaOrHandler()
		}
		const schemas: ReadonlyArray<StandardSchemaV1> =
			Array.isArray(schemaOrHandler) ? schemaOrHandler : (
				[schemaOrHandler as StandardSchemaV1]
			)
		if (args.length !== schemas.length)
			throw new ValidationError(`Expected ${String(schemas.length)} arguments`)
		const values = await Promise.all(
			schemas.map(async (schema, index) => validate(args[index], schema)),
		)
		return handler!(...(values as Array<never>))
	}
	registeredProcedures.add(wrapped)
	return wrapped
}

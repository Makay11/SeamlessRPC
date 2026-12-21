import { AsyncLocalStorage } from "node:async_hooks"

import type { StandardSchemaV1 } from "@standard-schema/spec"
import type { JsonValue, Promisable } from "type-fest"

import { ValidationError } from "./errors.ts"
import { validate } from "./validate.ts"

const registeredProcedures = new WeakMap<object, "query" | "mutation">()

type TransportResult =
	// eslint-disable-next-line @typescript-eslint/no-invalid-void-type
	JsonValue | void | ReadableStream<JsonValue> | AsyncIterable<JsonValue>

type ProcedureResult<T> =
	T extends ReadableStream<unknown> ? T
	: T extends AsyncIterable<infer Value> ? ReadableStream<Value>
	: T

function toProcedureResult(value: unknown): unknown {
	if (value instanceof ReadableStream) return value
	if (
		value != null
		&& typeof value === "object"
		&& Symbol.asyncIterator in value
		&& typeof value[Symbol.asyncIterator] === "function"
	) {
		const iterator = (value as AsyncIterable<unknown>)[Symbol.asyncIterator]()
		const inContext = AsyncLocalStorage.snapshot()
		return new ReadableStream<unknown>({
			async pull(controller) {
				const item = await inContext(async () => iterator.next())
				if (item.done === true) controller.close()
				else controller.enqueue(item.value)
			},
			async cancel() {
				await inContext(async () => iterator.return?.())
			},
		})
	}
	return value
}

export function isProcedure(
	value: unknown,
): value is (...args: Array<unknown>) => Promise<unknown> {
	return typeof value === "function" && registeredProcedures.has(value)
}

export type Middleware = () => Promisable<void>

function createProcedure(
	kind: "query" | "mutation",
	middleware: Array<Middleware>,
) {
	/** Validate the argument list before calling a procedure handler. */
	function procedure<Result extends TransportResult>(
		handler: () => Result | PromiseLike<Result>,
	): () => Promise<ProcedureResult<Result>>
	function procedure<
		const Schemas extends ReadonlyArray<StandardSchemaV1>,
		Result extends TransportResult,
	>(
		schemas: Schemas & {
			[K in keyof Schemas]: StandardSchemaV1.InferInput<Schemas[K]> extends (
				JsonValue
			) ?
				unknown
			:	never
		},
		handler: (
			...args: {
				-readonly [K in keyof Schemas]: StandardSchemaV1.InferOutput<Schemas[K]>
			}
		) => Result | PromiseLike<Result>,
	): (
		...args: {
			-readonly [K in keyof Schemas]: StandardSchemaV1.InferInput<Schemas[K]>
		}
	) => Promise<ProcedureResult<Result>>
	function procedure<
		Input extends JsonValue,
		Output,
		Result extends TransportResult,
	>(
		schema: StandardSchemaV1<Input, Output>,
		handler: (arg: Output) => Result | PromiseLike<Result>,
	): (arg: Input) => Promise<ProcedureResult<Result>>
	function procedure(
		schemaOrHandler:
			StandardSchemaV1 | ReadonlyArray<StandardSchemaV1> | (() => unknown),
		handler?: (...args: Array<never>) => unknown,
	) {
		const wrapped = async (...args: Array<unknown>) => {
			for (const guard of middleware) await guard()
			if (handler === undefined) {
				if (args.length !== 0)
					throw new ValidationError("Expected no arguments")
				return toProcedureResult(await (schemaOrHandler as () => unknown)())
			}
			const schemas: ReadonlyArray<StandardSchemaV1> =
				Array.isArray(schemaOrHandler) ? schemaOrHandler : (
					[schemaOrHandler as StandardSchemaV1]
				)
			if (args.length !== schemas.length)
				throw new ValidationError(
					`Expected ${String(schemas.length)} arguments`,
				)
			const values = await Promise.all(
				schemas.map(async (schema, index) => validate(args[index], schema)),
			)
			return toProcedureResult(await handler(...(values as Array<never>)))
		}
		registeredProcedures.set(wrapped, kind)
		return wrapped
	}
	return procedure
}

export function isQuery(value: object) {
	return registeredProcedures.get(value) === "query"
}
export function createQuery(...middleware: Array<Middleware>) {
	return createProcedure("query", middleware)
}
export function createMutation(...middleware: Array<Middleware>) {
	return createProcedure("mutation", middleware)
}
export const query = createQuery()
export const mutation = createMutation()

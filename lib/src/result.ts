import type { JsonValue } from "type-fest"

export type Result<Value extends JsonValue, Error extends JsonValue> =
	Ok<Value> | Err<Error>

export type Ok<Value extends JsonValue> = {
	ok: true
	value: Value
}

export type Err<Error extends JsonValue> = {
	ok: false
	error: Error
}

export type AsyncResult<
	Value extends JsonValue,
	Error extends JsonValue,
> = Promise<Result<Value, Error>>

export type AsyncOk<Value extends JsonValue> = Promise<Ok<Value>>

export type AsyncErr<Error extends JsonValue> = Promise<Err<Error>>

export function ok(): Ok<null>
export function ok<Value extends JsonValue>(value: Value): Ok<Value>
export function ok(value: JsonValue = null): Ok<JsonValue> {
	return {
		ok: true,
		value,
	}
}

export const okConst = <const Value extends JsonValue>(value: Value) =>
	ok(value)

export function err<Error extends JsonValue>(error: Error): Err<Error> {
	return {
		ok: false,
		error,
	}
}

export const errConst = <const Error extends JsonValue>(error: Error) =>
	err(error)

import type { StandardSchemaV1 } from "@standard-schema/spec"

import { ValidationError } from "./errors.ts"

/** Validate an input and return the schema's parsed output. */
export async function validate<Output>(
	value: unknown,
	schema: StandardSchemaV1<unknown, Output>,
): Promise<Output> {
	const result = await schema["~standard"].validate(value)
	if (result.issues != null) {
		throw new ValidationError(
			result.issues.map((issue) => ({
				message: issue.message,
				path: (issue.path ?? []).map((segment) => {
					const key = typeof segment === "object" ? segment.key : segment
					return typeof key === "symbol" ? String(key) : key
				}),
			})),
		)
	}
	return result.value
}

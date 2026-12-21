import { type RpcProblem, withOptions } from "seamlessrpc/client"
import { ok, type Result } from "seamlessrpc/result"
import { createProcedure, procedure } from "seamlessrpc/server"
import { useSubscription } from "seamlessrpc/vue"
import { z } from "zod"

// Both directions matter. A widened input or a lost generic must fail compilation.
type Equal<A, B> =
	0 extends 1 & A ? false
	: [A, B] extends [B, A] ? true
	: false
type Check<T extends true> = T

const guardedProcedure = createProcedure(() => undefined)
const parse = guardedProcedure(
	[z.string().transform(Number), z.boolean()],
	(n, enabled) => (enabled ? n + 1 : 0),
)
const call = withOptions(withOptions(parse, { headers: { tenant: "one" } }), {
	timeoutMs: 1000,
})
const watch = procedure(async function* () {
	yield await Promise.resolve("event" as string)
})
const save = procedure(z.string(), (text): Result<string, null> => ok(text))
export type Contract = [
	Check<Equal<Parameters<typeof call>, [string, boolean]>>,
	Check<Equal<ReturnType<typeof call>, Promise<number>>>,
	Check<Equal<ReturnType<typeof watch>, Promise<ReadableStream<string>>>>,
	Check<Equal<ReturnType<typeof save>, Promise<Result<string, null>>>>,
	Check<
		Equal<
			RpcProblem<{ field: string }>["details"],
			{ field: string } | undefined
		>
	>,
]

export function checkCalls() {
	void save("text")
	void call("42", true)
	// @ts-expect-error The public input type comes from the schema before transformation.
	void call(42, true)
	// @ts-expect-error The second argument is required.
	void call("42")
	// @ts-expect-error Non-JSON outputs are unsupported.
	procedure(() => new Date())
	const messages: Array<string> = []
	useSubscription({
		source: watch,
		onData: (message) => messages.push(message),
	})
	const subscription = useSubscription({
		source: watch,
		onData(message) {
			message.toUpperCase()
		},
	})
	// @ts-expect-error Subscription arguments follow the source.
	void subscription.subscribe("extra")
}

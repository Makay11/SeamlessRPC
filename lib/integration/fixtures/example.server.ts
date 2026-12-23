import {
	eventStream,
	mutation,
	query,
	useRequestSignal,
} from "seamlessrpc/server"
import { z } from "zod"

import { protectedQuery } from "./guards.ts"
import { lifecycle } from "./lifecycle.ts"

export const echo = query(z.string(), (value) => value)
export const restricted = protectedQuery(() => "private value")
export const failure = mutation(() => {
	throw new Error("private diagnostic")
})

export const watch = query(() =>
	eventStream(({ enqueue }) => {
		enqueue("ready")
		return () => {
			lifecycle.emit("cleanup")
		}
	}),
)

export const numbers = query(async function* () {
	for (let i = 0; i < 5; i++) yield await Promise.resolve(i)
})

export const broken = query(async function* () {
	yield await Promise.resolve(1)
	throw new Error("private diagnostic")
})

export const waitForAbort = query(async () => {
	const signal = useRequestSignal()
	lifecycle.emit("waiting")
	await new Promise((resolve) => {
		signal.addEventListener(
			"abort",
			() => {
				resolve(undefined)
			},
			{ once: true },
		)
	})
	lifecycle.emit("aborted")
})

export const burst = query(z.number().int().min(1).max(2048), (count) =>
	eventStream(({ enqueue }) => {
		for (let index = 0; index < count; index++) enqueue(index)
		return () => {
			lifecycle.emit("cleanup")
		}
	}),
)

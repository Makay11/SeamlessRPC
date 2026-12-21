import { eventStream, procedure, useRequestSignal } from "seamlessrpc/server"
import { z } from "zod"

import { protectedProcedure } from "./guards.js"
import { lifecycle } from "./lifecycle.js"

export const echo = procedure(z.string(), (value) => value)
export const restricted = protectedProcedure(() => "private value")
export const failure = procedure(() => {
	throw new Error("private diagnostic")
})

export const watch = procedure(() =>
	eventStream(({ enqueue }) => {
		enqueue("ready")
		return () => {
			lifecycle.emit("cleanup")
		}
	}),
)

export const numbers = procedure(async function* () {
	for (let i = 0; i < 5; i++) yield await Promise.resolve(i)
})

export const broken = procedure(async function* () {
	yield await Promise.resolve(1)
	throw new Error("private diagnostic")
})

export const waitForAbort = procedure(async () => {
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

export const burst = procedure(z.number().int().min(1).max(2048), (count) =>
	eventStream(({ enqueue }) => {
		for (let index = 0; index < count; index++) enqueue(index)
		return () => {
			lifecycle.emit("cleanup")
		}
	}),
)

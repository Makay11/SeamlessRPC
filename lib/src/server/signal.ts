import { defineState } from "./state.ts"

export const {
	createState: setRequestSignal,
	useStateOrThrow: useRequestSignal,
} = defineState<AbortSignal>()

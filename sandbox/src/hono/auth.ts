import { useContext as useHonoContext } from "seamlessrpc/hono"
import { defineState, UnauthorizedError } from "seamlessrpc/server"
import { z } from "zod"
import { deleteCookie, getSignedCookie, setSignedCookie } from "hono/cookie"

export const UserSchema = z.object({
	id: z.uuid(),
	username: z.string().min(1).max(32),
})

export type User = z.output<typeof UserSchema>

const {
	createState: createUser,
	clearState: clearUser,
	useState: _useUser,
} = defineState<User>()

// not a real secret
const SECRET: string = "43c79fc7-348c-4617-99ca-6167c01e8313"

export async function login(username: string) {
	const user: User = {
		id: crypto.randomUUID(),
		username,
	}

	await setSignedCookie(
		useHonoContext(),
		"user_hono",
		JSON.stringify(user),
		SECRET,
		{ httpOnly: true, sameSite: "Strict", path: "/" },
	)

	return createUser(user)
}

export function logout() {
	deleteCookie(useHonoContext(), "user_hono", { path: "/" })

	clearUser()
}

export async function useUser() {
	const user = _useUser()

	if (user != null) {
		return user
	}

	const cookie = await getSignedCookie(useHonoContext(), SECRET, "user_hono")

	if (!cookie) {
		return null
	}

	try {
		const user = UserSchema.parse(
			typeof cookie === "string" ? JSON.parse(cookie) : cookie,
		)

		return createUser(user)
	} catch {
		return null
	}
}

export async function useUserOrThrow() {
	const user = await useUser()

	if (user == null) {
		throw new UnauthorizedError()
	}

	return user
}

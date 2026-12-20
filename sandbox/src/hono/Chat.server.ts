import EventEmitter from "node:events"

import { eventStream, procedure } from "seamlessrpc/server"
import { z } from "zod"

import {
	login as _login,
	logout as _logout,
	UserSchema,
	useUser,
	useUserOrThrow,
} from "./auth"

export const getUser = procedure(async () => {
	return useUser()
})

export const login = procedure(UserSchema.shape.username, async (username) => {
	return _login(username)
})

export const logout = procedure(() => {
	_logout()
})

export type Message = {
	id: string
	text: string
	senderId: string
	createdAt: string
}

const messages: Message[] = []

export const getMessages = procedure(async () => {
	await useUserOrThrow()

	return messages
})

const events = new EventEmitter<{
	MESSAGE_CREATED: [message: Message]
}>()

export const createMessage = procedure(
	z.string().min(1).max(256),
	async (text) => {
		const user = await useUserOrThrow()

		const message: Message = {
			id: crypto.randomUUID(),
			text,
			senderId: user.id,
			createdAt: new Date().toISOString(),
		}

		messages.push(message)

		events.emit("MESSAGE_CREATED", message)

		return message
	},
)

export const useMessageCreatedEvents = procedure(async () => {
	const user = await useUserOrThrow()

	return eventStream<Message>(({ enqueue }) => {
		console.log(`User "${user.username}" subscribed`)
		events.on("MESSAGE_CREATED", enqueue)

		return () => {
			console.log(`User "${user.username}" unsubscribed`)
			events.off("MESSAGE_CREATED", enqueue)
		}
	})
})

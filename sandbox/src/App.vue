<script setup lang="ts">
import HonoChat from "./hono/Chat.vue"
import ElysiaChat from "./elysia/Chat.vue"
</script>

<template>
	<main class="chats">
		<section>
			<h2>Hono</h2>
			<HonoChat />
		</section>
		<section>
			<h2>Elysia</h2>
			<ElysiaChat />
		</section>
	</main>
</template>

<style scoped>
.chats {
	display: grid;
	grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
	gap: 2rem;
}
</style>

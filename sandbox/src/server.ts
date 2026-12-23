import { serve } from "@hono/node-server"
import { Hono } from "hono"
import { cors } from "hono/cors"
import { Elysia } from "elysia"
import { createRpc as createElysiaRpc } from "seamlessrpc/elysia"
import { createRpc as createHonoRpc } from "seamlessrpc/hono"

const app = new Hono()
app.use(
	cors({
		origin: "http://localhost:5173",
		credentials: true,
		allowMethods: ["POST", "QUERY"],
	}),
)

const honoRpc = await createHonoRpc({
	files: { include: "hono/**/*.server.ts" },
})
app.on(["POST", "QUERY"], "/rpc/hono/:id{.+}", (ctx) =>
	honoRpc(ctx, `hono/${ctx.req.param("id")}`),
)

const elysiaRpc = await createElysiaRpc({
	files: { include: "elysia/**/*.server.ts" },
})
const elysia = new Elysia()
for (const method of ["POST", "QUERY"])
	elysia.route(method, "/rpc/elysia/*", (ctx) =>
		elysiaRpc(ctx, `elysia/${ctx.params["*"]}`),
	)
app.on(["POST", "QUERY"], "/rpc/elysia/*", (ctx) => elysia.fetch(ctx.req.raw))

serve({ fetch: app.fetch, port: 3000 }, (info) => {
	console.log(`Server is running on http://localhost:${info.port}`)
})

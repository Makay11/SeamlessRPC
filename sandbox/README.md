# SeamlessRPC chat sandbox

Compare [Hono][] and [Elysia][] in two [Vue][] chat panels. Each adapter has its own login cookie, in-memory messages, and subscription events.

## Run locally

Use [Node.js][] 26+ and [pnpm][] 12. The sandbox links to the local library, so build it first. From the repository root, run

```sh
pnpm install
pnpm build
```

Run `pnpm dev` from the repository root or the sandbox directory to start the RPC server on port 3000 and [Vite][] together. Open [localhost:5173](http://localhost:5173). The server allows that exact origin.

## 📡 Try subscriptions

Open the app in two tabs. Send a message in the [Hono][] panel and check that it appears in the same panel in the other tab. The [Elysia][] chat should stay unchanged. Restarting the server clears the messages.

Compare the [Hono procedures](src/hono/Chat.server.ts) and [Elysia procedures](src/elysia/Chat.server.ts). The [server](src/server.ts) mounts both adapters, and the [Vite config](vite.config.ts) enables HTTP QUERY and streaming.

Run `pnpm validate` (types and formatting) and `pnpm build` in `sandbox/` to check the app after changes.

[Vite]: https://vite.dev/
[Node.js]: https://nodejs.org/
[Hono]: https://hono.dev/
[Vue]: https://vuejs.org/
[Elysia]: https://elysiajs.com/
[pnpm]: https://pnpm.io/installation

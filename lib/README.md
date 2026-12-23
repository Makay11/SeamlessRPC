# 🌐 SeamlessRPC

Write a server function, import it in the browser, and call it with full [TypeScript][] support. SeamlessRPC turns the import into an HTTP call and keeps the implementation on the server.

Powered by [Vite][] and inspired by [Telefunc](https://telefunc.com/) and [tRPC](https://trpc.io/). Previously known as [@makay/rpc](https://github.com/Makay11/rpc).

<div align="center">

[✨ Features](#-features) · [🔧 Setup](#-installation-and-setup) · [🚀 Usage](#-usage) · [Queries and mutations](#queries-and-mutations) · [Client settings](#runtime-client-settings) · [Middleware](#procedure-middleware)

[📝 Validation](#-input-validation) · [🚨 Errors](#-errors) · [📦 Request state](#-async-server-state) · [👍 Results](#-results) · [📡 Subscriptions](#-subscriptions)

[🔌 Adapters](#-adapters) · [Security](#security-and-deployment) · [Migration](#migrating-from-v1-to-v2) · [🧑🏻‍💻 Contributing](#-contributing) · [📄 License](#-license)

</div>

## ✨ Features

- 📂 Keep server functions next to your components (or don't 🤷).
- ✅ Validate inputs with [Zod][] or any [Standard Schema](https://standardschema.dev/) library.
- 📡 Stream live updates with [subscriptions](#-subscriptions). Only ship the streaming code when you need it.
- 🔌 Mount procedures in [Hono][] or [Elysia][] and use them from any client framework. [Vue][] gets a [subscription composable](#-vue) too.

## 🔧 Installation and setup

Use [Node.js][] 26 or newer and [Vite][] 8. This example requires [Hono][] 5.

Start in a [Vite][] project with `"type": "module"` in `package.json` for the server's top-level `await`. For a different server framework, see the [Elysia adapter](#-elysia).

1. Install SeamlessRPC, [Hono][], and [Zod][]. The example uses [@hono/node-server][] to serve requests.

   ```sh
   pnpm add seamlessrpc hono@5 @hono/node-server zod
   pnpm add -D vite@8
   ```

2. Set up the [Vite][] plugin:

   ```ts
   // vite.config.ts
   import { rpc } from "seamlessrpc/vite"
   import { defineConfig } from "vite"

   export default defineConfig({
     plugins: [
       rpc({
         url: "http://localhost:3000/rpc",
         credentials: "include",
       }),
     ],
   })
   ```

3. Mount the RPC handler on a POST route.

   ```ts
   // src/server.ts
   import { serve } from "@hono/node-server"
   import { Hono } from "hono"
   import { cors } from "hono/cors"
   import { createRpc } from "seamlessrpc/hono"

   const app = new Hono()

   app.use(
     cors({
       origin: "http://localhost:5173",
       credentials: true,
     }),
   )

   const rpc = await createRpc()

   app.post("/rpc/:id{.+}", (ctx) => {
     return rpc(ctx, ctx.req.param("id"))
   })

   serve({ fetch: app.fetch, port: 3000 })
   ```

## 🚀 Usage

By default, [Vite][] and the server look for `*.server.ts` and `*.server.js` under `src/`. Export named procedures and types from these files. Keep runtime helpers in separate modules. Anyone who can reach the server can call these procedures, so [check access](#security-and-deployment) before exposing real data.

```ts
// src/components/Todos.server.ts
import { mutation, query } from "seamlessrpc/server"
import { z } from "zod"

export type Todo = {
  id: string
  text: string
}

const todos: Todo[] = []

export const getTodos = query(() => {
  return todos
})

export const createTodo = mutation(z.string(), (text) => {
  const todo = {
    id: crypto.randomUUID(),
    text,
  }

  todos.push(todo)

  return todo
})
```

Import the procedures in the browser entry point referenced by `index.html`.

```ts
// src/main.ts
import { createTodo, getTodos, type Todo } from "./components/Todos.server"

await createTodo("New Todo")
const todos: Todo[] = await getTodos()
console.log(todos)
```

[Node.js runs TypeScript directly](https://nodejs.org/api/typescript.html) when types can be stripped. Include file extensions in relative server imports (for example, `./auth.ts`).

Run `node --watch src/server.ts` and `pnpm exec vite --port 5173 --strictPort` in separate terminals. Open http://localhost:5173 and check the browser console. Reload a few times and watch the list grow! Restarting the server clears the in-memory list.

## Queries and mutations

Use `query` for safe, idempotent reads and `mutation` for writes, login, logout, and any operation that cannot safely be repeated. Both support the same validation, guards, and streaming results. Replace existing `procedure` calls according to their behavior.

Both use POST by default. To send reads using HTTP QUERY, enable `rpc({ useQueryMethod: true })` in [Vite][] and mount the adapter on both methods. For [Hono][] use `app.on(["POST", "QUERY"], path, handler)`. For [Elysia][] register `app.post(path, handler)` and `app.route("QUERY", path, handler)`. Allow QUERY in cross-origin preflight responses and verify that proxies and your HTTP server support it. There is no automatic retry with POST.

[Vite][] recognizes the local names `query`, `mutation`, and builder names ending in `Query` or `Mutation`. Use the matching suffix for guarded builders. The server independently checks the registered kind before guards or handlers run. A QUERY targeting a mutation returns HTTP 405 with `Allow: POST`. Continue to authorize every call regardless of HTTP method.

## Runtime client settings

Call `configureClient` once during browser startup. Each call replaces the previous runtime settings. Omitted values fall back to the [Vite][] plugin settings or browser defaults. Import the procedure from its server file as usual.

```ts
import { configureClient, withOptions } from "seamlessrpc/client"
import { getTodos } from "./components/Todos.server"

configureClient({
  url: "/rpc",
  headers: { "X-App": "todos" },
  fetch: window.fetch.bind(window),
  onRequest(init) {
    const headers = new Headers(init.headers)
    // Read the current token on every call.
    const token = getAccessToken()
    if (token) headers.set("Authorization", `Bearer ${token}`)
    init.headers = headers
  },
  onResponse(response) {
    console.log(response.status)
  },
})

const controller = new AbortController()
const load = withOptions(getTodos, {
  signal: controller.signal,
  timeoutMs: 5000,
  headers: { "X-App": "dashboard" },
})
const pending = load()
// Call controller.abort() when the user leaves this view.
const todos = await pending
```

Supply your application's `getAccessToken` or omit the token hook when using cookies. Per-call headers override defaults regardless of casing. The request hook runs after header merging. Preserve `init.signal` in custom fetch implementations and leave the response body available for the RPC client. Both hooks can be asynchronous. The response hook runs for success and error responses.

Applying `withOptions` again preserves earlier settings. The last timeout and header values win, and aborting any supplied signal cancels the call. `isRpcClient(fn)` identifies a generated procedure or a configured copy.

Set `timeoutMs` globally or per call. A timeout applies to the whole fetch, including stream consumption. Leave it unset for long-lived subscriptions. An abort normally rejects with `AbortError` and a timeout with `TimeoutError`. Aborting a request cannot undo a mutation. Server handlers can pass `useRequestSignal()` from `seamlessrpc/server` to downstream operations that support cancellation. Disconnect detection depends on the HTTP host forwarding cancellation to the incoming request.

## Procedure middleware

Use `createQuery` or `createMutation` to run a sequence of synchronous or asynchronous checks before argument validation. Throw to stop execution. Use request-scoped state to share the authenticated user with the handler. Keep the builder in a separate module outside the procedure discovery patterns.

```ts
// src/auth.ts
import { createQuery, UnauthorizedError } from "seamlessrpc/server"
import { useUser } from "./session"

export const protectedQuery = createQuery(async () => {
  if (!(await useUser())) throw new UnauthorizedError()
})
```

```ts
// src/account.server.ts
import { protectedQuery } from "./auth"
import { useUser } from "./session"

export const profile = protectedQuery(async () => {
  const user = await useUser()
  return { name: user!.name }
})
```

Use a local builder identifier ending in `Query` or `Mutation`, such as `protectedQuery`, so [Vite][] recognizes the export. Discovery verifies the registered procedure at runtime. Check permissions that depend on the validated arguments inside the handler.

## 📝 Input validation

Declare each exported procedure with `query`, `mutation`, or a builder returned by `createQuery` or `createMutation`. For a procedure with one argument, pass a [Standard Schema](https://standardschema.dev/) schema. For multiple arguments, pass an array of schemas in argument order. Validation runs before the handler, which receives the parsed output, including transformations and defaults. Client types use the schemas' input types.

Procedure arguments, return values, and stream elements must be JSON-compatible. For example, send dates as ISO strings and convert them back on the client. A schema may transform a JSON input into a richer value for the handler. Procedures can also return `void` for a response without a body.

```ts
import { mutation, query } from "seamlessrpc/server"
import { z } from "zod"

export const createTodo = mutation(
  z.string().trim().min(1).max(256),
  async (text) => {
    // text is the validated, transformed output.
  },
)

export const getTodos = query(async () => {
  // Requests containing arguments are rejected.
})

export const updateTodo = mutation(
  [z.string(), z.string().min(1)],
  async (id, text) => {
    // Both arguments are validated.
  },
)
```

Validation failures throw `ValidationError` with JSON-compatible issue messages and paths. For validation outside procedures, `validate(value, schema)` returns the parsed output and supports asynchronous schemas.

## 🚨 Errors

The default [Hono][] and [Elysia][] adapters send JSON problems with a machine-readable `code`, a public `message`, and optional JSON `details`. The client exposes the parsed problem on `RpcClientError.problem` and retains the original HTTP response. Stream failures after connection use the same format in a JSONL error frame. The HTTP status of an established stream remains 200.

| Code                     | HTTP status | Meaning                                            |
| ------------------------ | ----------- | -------------------------------------------------- |
| `INVALID_REQUEST`        | 400 or 405  | Invalid argument array or disallowed HTTP method   |
| `VALIDATION`             | 400         | Validation failure with optional details           |
| `UNAUTHORIZED`           | 401         | Authentication required                            |
| `FORBIDDEN`              | 403         | Access denied                                      |
| `NOT_FOUND`              | 404         | Unknown procedure                                  |
| `UNSUPPORTED_MEDIA_TYPE` | 415         | Expected JSON                                      |
| `RPC_ERROR`              | 500         | Explicit public RPC error                          |
| `INTERNAL`               | 500         | Unexpected exception with a generic client message |

```ts
import { RpcClientError } from "seamlessrpc/client"

try {
  await createTodo(text)
} catch (error) {
  if (error instanceof RpcClientError && error.problem?.code === "VALIDATION") {
    showValidationIssues(error.problem.details)
  } else {
    throw error
  }
}
```

Custom responses, proxy failures, and errors handled by a framework before the RPC adapter runs may lack a problem. Narrow `details` before using it. The client exports `RpcProblem<Details>` for validated payloads. Keep expected business outcomes in `Result` when callers should handle them as return values.

Both adapters accept `onDiagnostic(error)` for private reporting of unexpected failures. The default is `console.error`. A custom `onError(ctx, error)` takes responsibility for the complete HTTP response and reporting before streaming begins.

## 📦 Async server state

Use `defineState` to share values across functions during one request. It uses [Node.js][] [AsyncLocalStorage](https://nodejs.org/api/async_context.html#class-asynclocalstorage). Define the state once at module scope and initialize it during the request.

```typescript
// src/components/Example.server.ts
import { defineState, query } from "seamlessrpc/server"

export type User = {
  id: number
  name: string
}

const { createState, replaceState, clearState, useState, useStateOrThrow } =
  defineState<User>()

export const example = query(() => {
  createState({ id: 1, name: "John Doe" })
  replaceState({ id: 2, name: "Jane Doe" })
  return useStateOrThrow()
})
```

`createState` throws if a value already exists. `replaceState` works with or without an existing value. After `clearState()`, `useState()` returns `undefined` and `useStateOrThrow()` throws.

Take a look at [sandbox/src/hono/auth.ts](https://github.com/Makay11/SeamlessRPC/blob/main/sandbox/src/hono/auth.ts) and [sandbox/src/hono/Chat.server.ts](https://github.com/Makay11/SeamlessRPC/blob/main/sandbox/src/hono/Chat.server.ts) for a full example of using async server state to implement basic authentication.

## 👍 Results

Results allow you to send fully typed serializable success or failure values back to the client.
Result values and errors must be JSON-compatible values.

You can create results using the `ok` and `err` functions.

```typescript
import { ok, err } from "seamlessrpc/result"

const successResult = ok("success")
// Ok<string> -> { ok: true, value: "success" }

const emptySuccessResult = ok()
// Ok<null> -> { ok: true, value: null }, equivalent to ok(null)

const errorResult = err("failure")
// Err<string> -> { ok: false, error: "failure" }
```

For stronger typing you can use the `okConst` and `errConst` convenience functions.

```typescript
import { okConst, errConst } from "seamlessrpc/result"

// same as `ok("success" as const)`
const constSuccessResult = okConst("success")
// Ok<"success"> -> { ok: true, value: "success" }

// same as `err("failure" as const)`
const constErrorResult = errConst("failure")
// Err<"failure"> -> { ok: false, error: "failure" }
```

Here's a full example:

```typescript
import { ok, errConst } from "seamlessrpc/result"
import { query } from "seamlessrpc/server"

export const example = query(() => {
  if (someCondition) {
    return errConst("some_error")
  }

  return ok("success")
})

const result = await example()
// Err<"some_error"> | Ok<string>

if (result.ok) {
  // result: Ok<string>
  console.log(result.value) // "success"
} else {
  // result: Err<"some_error">
  console.error(result.error) // "some_error"
}
```

Take a look at [lib/src/result.ts](https://github.com/Makay11/SeamlessRPC/blob/main/lib/src/result.ts) for all the type definitions, including some helper types not mentioned here.

## 📡 Subscriptions

Enable `streaming: true` alongside the existing options in your [Vite][] `rpc` plugin. This adds [JSON Lines][] (JSONL) support to the browser bundle.

Return a `ReadableStream` from a procedure. Use `eventStream` to register a listener and return a cleanup function that removes it.

By default, `eventStream` and the browser client each buffer up to 1,024 unread events per subscription. Overflow errors the stream, discards pending events, and runs cleanup. Pass a positive integer as the second argument to `eventStream(setup, maxBufferedEvents)` to change the server limit. Limit individual message sizes separately. The client does not reconnect automatically.

Both adapters send `application/x-ndjson` with one UTF-8 JSON array per line. The first line `[2]` opens the subscription immediately. Each `[0, value]` carries one JSON value, including arrays and null. A terminal `[1, problem]` reports a typed error. Normal completion closes the response. The client accepts LF and CRLF and rejects malformed frames.

When migrating from SSE, replace `sse: true` with `streaming: true` and deploy client and server together. The wire formats are incompatible.

Procedures can also return an async iterable, such as an async generator. SeamlessRPC converts it to a `ReadableStream`; cancelling the stream calls the iterator's `return` method so generator cleanup runs. Clients receive a `ReadableStream` in both cases.

```ts
import { query } from "seamlessrpc/server"

export const numbers = query(async function* () {
  yield 1
  yield 2
})
```

```typescript
// src/components/OnlineChat.server.ts
import { EventEmitter } from "node:events"

import { eventStream, query } from "seamlessrpc/server"
import { z } from "zod"

export type Message = {
  id: string
  topic: string
  text: string
}

// example event source
const events = new EventEmitter<{
  MESSAGE_CREATED: [message: Message]
}>()

setInterval(() => {
  events.emit("MESSAGE_CREATED", {
    id: crypto.randomUUID(),
    topic: "general",
    text: "Hello, world!",
  })
}, 1000)

export const useMessageCreatedEvents = query(z.string(), async (topic) => {
  // TODO check user auth

  return eventStream<Message>(({ enqueue }) => {
    console.log(`User subscribed`)
    events.on("MESSAGE_CREATED", onMessage)

    function onMessage(message: Message) {
      if (message.topic === topic) {
        enqueue(message)
      }
    }

    // return a cleanup function
    return () => {
      console.log(`User unsubscribed`)
      events.off("MESSAGE_CREATED", onMessage)
    }
  })
})
```

In your client code you can just read the [ReadableStream](https://developer.mozilla.org/en-US/docs/Web/API/ReadableStream) and handle the events as they come in. If you are using [Vue](https://vuejs.org), SeamlessRPC provides a `useSubscription` helper function; check the [Vue section](#-vue) below.

## Security and deployment

- Treat every discovered export as a public endpoint. Restrict `files.include` to intended paths and keep secrets and helper modules outside them. Inspect the built browser bundle for server imports. Both readable and hashed procedure IDs work on the server. Anyone can call an endpoint without your UI.
- Authenticate the request and verify access to the specific resource on every read, write, and subscription. Derive identity from a verified session or token. Keep user-specific values in request state. Recheck permissions or end long-lived streams when access expires.
- Use HTTPS and short-lived credentials. For cookie sessions, use `Secure`, `HttpOnly`, and an appropriate `SameSite` policy. Check the browser origin against an explicit allowlist and validate CSRF tokens on state-changing requests. Configure credentialed CORS only for trusted origins. Require JSON even when using a custom adapter.
- Set body size limits before framework parsing and bound schema lengths, array sizes, and nesting. Apply per-user and per-IP rate limits, cap concurrent streams, and set idle deadlines. The event queue limit counts events. Enforce byte limits separately.
- Only put public information in `RpcError`, validation messages, and details. Redact secrets and personal data in diagnostic logs. Disable route logging with `files.logProcedures: false` if paths are sensitive.
- Forward disconnects to the request signal, cancel the response body when a connection closes, and release subscription resources in cleanup callbacks. Test this through the production proxy with response buffering disabled.

## 🔌 Adapters

### <img src="icons/logos--elysia.svg" alt="" height="18"> [Elysia][]

Install [Elysia][] and mount the RPC handler on a POST route. The adapter uses the parsed request body and reads JSON itself if [Elysia][] skipped parsing.

```ts
import { Elysia } from "elysia"
import { createRpc } from "seamlessrpc/elysia"

const rpc = await createRpc()
const app = new Elysia().post("/rpc/*", async (ctx) =>
  rpc(ctx, ctx.params["*"]),
)
```

The adapter accepts `files`, `onRequest`, `onDiagnostic`, and `onError` options like the [Hono][] adapter. `useContext()` from `seamlessrpc/elysia` accesses the current [Elysia][] context within a procedure. It supports ordinary responses and JSONL streams.

### <img src="icons/logos--hono.svg" alt="" height="18"> [Hono][]

Send POST requests with `Content-Type: application/json`. Parameters such as `charset=utf-8` are accepted. Missing or unsupported media types return HTTP 415. During streaming, [Hono][] sends errors in the same JSON format as [Elysia][].

See the [Hono setup](#-installation-and-setup) for the route and server configuration.

### Shared server options

Both adapters accept these `createRpc` options.

- `onRequest(ctx)` initializes request state before the procedure runs.
- `onDiagnostic(error)` reports unexpected exceptions privately.
- `onError(ctx, error)` overrides [HTTP error handling](#-errors).
- `files` controls discovery with `rootDir`, `include`, and `exclude`. Keep these settings aligned with the [Vite][] plugin. Set `files.logProcedures` to `false` to hide the startup report.

The startup report groups procedures by file and shows their readable and hashed IDs:

```text
SeamlessRPC procedures:
└ components/OnlineChat.server.ts
  └ login
    ├ components/OnlineChat.server/login
    └ cIv_hSnbI9YhnDU9/login
```

These are RPC procedure IDs. The HTTP route and method are configured separately by the application.

```typescript
// src/server.ts
import { createRpc } from "seamlessrpc/hono"

const rpc = await createRpc({
  async onRequest(ctx) {
    // Initialize request state here.
  },

  onDiagnostic(error) {
    console.error(error)
  },

  files: {
    rootDir: "src",
    include: ["./**/*.server.ts"],
    exclude: ["./**/*.server.test.ts"],
  },
})
```

### <img src="icons/logos--vue.svg" alt="" height="18"> [Vue][]

Pass a generated procedure directly as `source` to abort pending network requests on unmount or unsubscribe. For custom sources, the helper cancels the stream as soon as the source resolves.

Pass procedure arguments to `subscribe`. The helper awaits each `onData` callback in order. If it rejects, the helper cancels the subscription and calls `onError`. Unmounting automatically unsubscribes.

```ts
// <script setup lang="ts">
import { onMounted } from "vue"
import { useSubscription } from "seamlessrpc/vue"
import { useMessageCreatedEvents } from "./OnlineChat.server"

const { subscribe, unsubscribe, isSubscribed, isSubscribing } = useSubscription(
  {
    source: useMessageCreatedEvents,
    onData(message) {
      console.log(message)
    },
    onClose() {
      console.log("closed")
    },
    onError(error) {
      console.error(error)
    },
  },
)

onMounted(() => {
  subscribe("general").catch(console.error)
})
```

Take a look at [sandbox/src/hono/Chat.vue](https://github.com/Makay11/SeamlessRPC/blob/main/sandbox/src/hono/Chat.vue) for a more advanced example.

## Migrating from v1 to v2

1. Upgrade to [Node.js][] 26+, [Vite][] 8, and SeamlessRPC 2. [Hono][] users must upgrade to [Hono][] 5. Install your schema provider directly. The `seamlessrpc/zod` entry point and `zv` helper have been removed.
2. Convert plain exported functions in matched server files into named procedure declarations. Move other runtime exports to separate modules. Use a single schema for one argument or an ordered tuple for multiple arguments. Keep the existing file paths and export names so browser imports stay the same.

   Before upgrading, a v1 server file might contain this function.

   ```ts
   import { z, zv } from "seamlessrpc/zod"

   export async function greet(name: string) {
     zv(name, z.string().min(1))
     return `Hello ${name}`
   }
   ```

   The v2 equivalent validates the input before invoking the handler.

   ```ts
   import { query } from "seamlessrpc/server"
   import { z } from "zod"

   export const greet = query(z.string().min(1), (name) => `Hello ${name}`)
   ```

3. Use `query(() => ...)` for zero arguments. Extra or missing arguments now fail validation. For checks outside procedures use `await validate(value, schema)` and consume the parsed value. Convert dates and other rich values to JSON-compatible data before returning them, including in `Result` values and streams.
4. Update custom HTTP callers to POST a JSON array with `Content-Type: application/json`. Replace assumptions about string errors with checks on `RpcClientError.problem?.code`. Validation data moves to `problem.details`. Migrate logging-only error handlers to `onDiagnostic`.
5. Check slow consumers against the new 1,024-event queue limit. Release subscriptions on cancellation. Review the procedure list at startup and configure `files.logProcedures` if needed.
6. Rebuild and deploy client and server together. Smoke-test authentication, invalid arguments, and subscription cleanup before switching traffic.

## 🧑🏻‍💻 Contributing

Found a bug or have an idea? [Open an issue](https://github.com/Makay11/SeamlessRPC/issues) or send a pull request!

For development, use [Node.js][] 26 or newer and [pnpm][] 12. From the repository root, run `pnpm install`, then `pnpm build` to build the library and sandbox in dependency order. Run `pnpm validate` to validate both packages. The sandbox requires the compiled library.

### Release checks

Run `pnpm build` first in `lib`. It compiles the library, runs validation and type contracts, tests both adapters over HTTP, and checks package contents. `pnpm integration` runs only the HTTP tests. CI also runs `pnpm integration --post`, checks bundle sizes with both POST and QUERY, and runs the browser, consumer, and stress checks separately. None of these commands publish a package.

| Command            | What it checks                                                                                                                                                                 |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `pnpm test:api`    | Type inference and rejected calls against the compiled declarations                                                                                                            |
| `pnpm integration` | [Vite][] production bundles and both adapters over loopback HTTP                                                                                                               |
| `pnpm browser`     | The same bundles in headless [Chromium][]. Set `CHROME_PATH` to an existing [Chrome][] or [Chromium][] executable if it differs from `/usr/bin/chromium`.                      |
| `pnpm consumer`    | Packs a local tarball, installs it in a temporary project, compiles the type contracts, and imports every public entry point. Requires registry access or cached dependencies. |
| `pnpm stress`      | Four rounds of 32 concurrent streams per adapter. Checks delivery, cancellation, overflow, and cleanup. Reports heap usage after garbage collection for comparison.            |
| `pnpm size`        | Minified, [gzip][], and [Brotli][] bytes for one browser stub, with and without streaming                                                                                      |

The size check uses [Vite][] with [Oxc][] and an ES2022 target. It also reports the cost of retaining both `configureClient` and `withOptions` in the current checkout. It fails above 950 [gzip][] bytes for a single ordinary stub or 3,300 [gzip][] bytes with streaming. To compare single stubs from another revision using the same build settings, run `pnpm size /path/to/other/lib` after installing that revision's dependencies. These measurements exclude [Vue][], server adapters, and application code.

## 📄 License

[MPL-2.0](https://www.mozilla.org/en-US/MPL/2.0/)

[Vite]: https://vite.dev/
[TypeScript]: https://www.typescriptlang.org/
[Node.js]: https://nodejs.org/
[Hono]: https://hono.dev/
[Vue]: https://vuejs.org/
[Elysia]: https://elysiajs.com/
[Zod]: https://zod.dev/
[pnpm]: https://pnpm.io/installation
[Oxc]: https://oxc.rs/
[Chromium]: https://www.chromium.org/
[Chrome]: https://www.google.com/chrome/
[Brotli]: https://github.com/google/brotli
[gzip]: https://www.gnu.org/software/gzip/
[JSON Lines]: https://jsonlines.org/
[@hono/node-server]: https://github.com/honojs/node-server

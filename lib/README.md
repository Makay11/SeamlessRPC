# 🌐 SeamlessRPC

An RPC library for quick development of seamless full-stack applications.

Powered by a [Vite](https://vitejs.dev/) plugin and inspired by [Telefunc](https://telefunc.com/), [tRPC](https://trpc.io/) and other similar libraries.

Previously known as [@makay/rpc](https://github.com/Makay11/rpc).

---

<div align="center">

[✨ Features](#-features)
[🔧 Installation and setup](#-installation-and-setup)
[🚀 Usage](#-usage)
[Migrating to v2](#migrating-from-v1-to-v2)
[Security](#security-and-deployment)
[Client settings](#runtime-client-settings)
[Middleware](#procedure-middleware)

[📝 Input validation](#-input-validation)
[🚨 Errors](#-errors)
[📦 Async server state](#-async-server-state)
[👍 Results](#-results)
[📡 Subscriptions](#-subscriptions)

[🔌 Adapters](#-adapters)
[<img src="icons/logos--hono.svg" alt="" height="14"> Hono](#-hono)
[<img src="icons/logos--vue.svg" alt="" height="14"> Vue](#-vue)

[🧑🏻‍💻 Contributing](#-contributing)
[📄 License](#-license)

</div>

---

## ✨ Features:

- 🎉 End-to-end TypeScript
- 🚫 Zero boilerplate
- 📡 Optional JSON Lines support for real-time [subscriptions](#-subscriptions)
- 🪶 Extremely small client bundle size addition
- 🔗 Directly import and call tailored server functions from client code
- 📄 Co-locate client and server files (or don't 🤷)
- 📦 Front-end and back-end framework agnostic
- 📦 Validation library agnostic
- ✅ Validate procedure inputs at runtime
- 🧰 Includes utilities for [async server state](https://github.com/Makay11/SeamlessRPC/blob/main/lib/src/server/state.ts) and [results](https://github.com/Makay11/SeamlessRPC/blob/main/lib/src/result.ts)
- 🪝 Use the [composables](https://vuejs.org/guide/reusability/composables)/[hooks](https://react.dev/reference/react/hooks) pattern in server code
- 🔌 Includes adapters for popular libraries like [Hono](https://hono.dev/), [Vue](https://vuejs.org/)

## 🔧 Installation and setup

Use Node.js 26 or newer and Vite 8. The Hono adapter requires Hono 5.

1. Install the library and dependencies for this Hono and Zod example.

   ```sh
   pnpm add seamlessrpc hono@5 @hono/node-server zod
   pnpm add -D vite@8 tsx
   ```

2. Set up the Vite plugin:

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

   You can run both `vite` to start a dev server or `vite build` to build for production.

3. Set up the RPC server (example using the included [Hono](https://hono.dev/) adapter):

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

   serve(
     {
       fetch: app.fetch,
       port: 3000,
     },
     (info) => {
       console.log(`Server is running on http://localhost:${info.port}`)
     },
   )
   ```

   You can run the above file with `pnpm exec tsx src/server.ts`.

   You can also run `pnpm exec tsx watch src/server.ts` to auto-reload during development.

## Migrating from v1 to v2

1. Upgrade to Node.js 26+, Vite 8, and SeamlessRPC 2. Hono users must upgrade to Hono 5. Install your schema provider directly. The `seamlessrpc/zod` entry point and `zv` helper have been removed.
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

## Queries and mutations

Use `query` for safe, idempotent reads and `mutation` for writes, login, logout, and any operation that cannot safely be repeated. Both support the same validation, guards, and streaming results. Replace existing `procedure` calls according to their behavior.

Both use POST by default. To send reads using HTTP QUERY, enable `rpc({ useQueryMethod: true })` in Vite and mount the adapter on both methods. For Hono use `app.on(["POST", "QUERY"], path, handler)`. For Elysia register `app.post(path, handler)` and `app.route("QUERY", path, handler)`. Allow QUERY in cross-origin preflight responses and verify that proxies and your HTTP server support it. There is no automatic retry with POST.

Vite recognizes the local names `query`, `mutation`, and builder names ending in `Query` or `Mutation`. Use the matching suffix for guarded builders. The server independently checks the registered kind before guards or handlers run. A QUERY targeting a mutation returns HTTP 405 with `Allow: POST`. Continue to authorize every call regardless of HTTP method.

## 🚀 Usage

Create client and server files and seamlessly import server types and functions from client code with full TypeScript support!

```ts
// src/components/Todos.ts
import { createTodo, getTodos, type Todo } from "./Todos.server"

let todos: Todo[] = []

async function main() {
  todos = await getTodos()

  console.log(todos)

  const newTodo = await createTodo("New Todo")

  console.log(newTodo)
}

main()
```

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

Serve the above `src/components/Todos.ts` through Vite and you should see the array of todos printed to your browser console. Reload the page a bunch of times and you should see the array grow since the state is persisted in the server!

In a real scenario you would store your data in a database rather than in the server memory, of course. The snippets above are merely illustrative.

## Runtime client settings

Call `configureClient` once during browser startup. Each call replaces the previous runtime settings. Omitted values fall back to the Vite plugin settings or browser defaults. Import the procedure from its server file as usual.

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

Use a local builder identifier ending in `Query` or `Mutation`, such as `protectedQuery`, so Vite recognizes the export. Discovery verifies the registered procedure at runtime. Check permissions that depend on the validated arguments inside the handler.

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

The default Hono and Elysia adapters send JSON problems with a machine-readable `code`, a public `message`, and optional JSON `details`. The client exposes the parsed problem on `RpcClientError.problem` and retains the original HTTP response. Stream failures after connection use the same format in a JSONL error frame. The HTTP status of an established stream remains 200.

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

SeamlessRPC provides a way to store temporary server state tied to a request. The state is stored within the server process using [AsyncLocalStorage](https://nodejs.org/docs/latest-v24.x/api/async_context.html#class-asynclocalstorage).

The state can be accessed from any function in a way that resembles the [composables](https://vuejs.org/guide/reusability/composables)/[hooks](https://react.dev/reference/react/hooks) pattern.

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
  // throws if state has already been created
  let user = createState({
    id: 1,
    name: "John Doe",
  })

  // creates or replaces existing state
  user = replaceState({
    id: 2,
    name: "Jane Doe",
  })

  // clears state if it exists
  clearState()

  // returns undefined if state has not been created
  const maybeUser = useState()

  // throws if state has not been created
  user = useStateOrThrow()
})
```

Take a look at [sandbox/src/server/auth.ts](https://github.com/Makay11/SeamlessRPC/blob/main/sandbox/src/server/auth.ts) and [sandbox/src/components/OnlineChat.server.ts](https://github.com/Makay11/SeamlessRPC/blob/main/sandbox/src/components/OnlineChat.server.ts) for a full example of using async server state to implement basic authentication.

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

Subscriptions allow clients to receive real-time updates from the server via JSON Lines (JSONL).

Client support needs to be explicitly enabled because it increases the client bundle size by a small amount.

```typescript
// vite.config.ts
import { rpc } from "seamlessrpc/vite"

export default defineConfig({
  plugins: [
    rpc({
      streaming: true,
    }),
  ],
})
```

Then you can just return a [ReadableStream](https://developer.mozilla.org/en-US/docs/Web/API/ReadableStream) from your exposed server functions. These functions can still receive inputs and throw errors as usual. For convenience, SeamlessRPC provides a helper function `eventStream` that makes it easier to set up and clean up an event stream.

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

Take a look at [sandbox/src/components/OnlineChat.vue](https://github.com/Makay11/SeamlessRPC/blob/main/sandbox/src/components/OnlineChat.vue) and [sandbox/src/components/OnlineChat.server.ts](https://github.com/Makay11/SeamlessRPC/blob/main/sandbox/src/components/OnlineChat.server.ts) for a more advanced example.

## Security and deployment

- Treat every discovered export as a public endpoint. Restrict `files.include` to intended paths and keep secrets and helper modules outside them. Inspect the built browser bundle for server imports. Both readable and hashed procedure IDs work on the server. Anyone can call an endpoint without your UI.
- Authenticate the request and verify access to the specific resource on every read, write, and subscription. Derive identity from a verified session or token. Keep user-specific values in request state. Recheck permissions or end long-lived streams when access expires.
- Use HTTPS and short-lived credentials. For cookie sessions, use `Secure`, `HttpOnly`, and an appropriate `SameSite` policy. Check the browser origin against an explicit allowlist and validate CSRF tokens on state-changing requests. Configure credentialed CORS only for trusted origins. Require JSON even when using a custom adapter.
- Set body size limits before framework parsing and bound schema lengths, array sizes, and nesting. Apply per-user and per-IP rate limits, cap concurrent streams, and set idle deadlines. The event queue limit counts events. Enforce byte limits separately.
- Only put public information in `RpcError`, validation messages, and details. Redact secrets and personal data in diagnostic logs. Disable route logging with `files.logProcedures: false` if paths are sensitive.
- Forward disconnects to the request signal, cancel the response body when a connection closes, and release subscription resources in cleanup callbacks. Test this through the production proxy with response buffering disabled.

## 🔌 Adapters

### Elysia

Install Elysia and mount the RPC handler on a POST route. The adapter uses the parsed request body and reads JSON itself if Elysia skipped parsing.

```ts
import { Elysia } from "elysia"
import { createRpc } from "seamlessrpc/elysia"

const rpc = await createRpc()
const app = new Elysia().post("/rpc/*", async (ctx) =>
  rpc(ctx, ctx.params["*"]),
)
```

The adapter accepts `files`, `onRequest`, `onDiagnostic`, and `onError` options like the Hono adapter. `useContext()` from `seamlessrpc/elysia` accesses the current Elysia context within a procedure. It supports ordinary responses and JSONL streams.

### <img src="icons/logos--hono.svg" alt="" height="18"> Hono

Send POST requests with `Content-Type: application/json`. Parameters such as `charset=utf-8` are accepted. Missing or unsupported media types return HTTP 415. During streaming, Hono sends errors in the same JSON format as Elysia.

The Hono adapter allows you to use SeamlessRPC with a [Hono](https://honojs.dev) back-end.

```typescript
// src/server.ts
import { serve } from "@hono/node-server"
import { Hono } from "hono"
import { createRpc } from "seamlessrpc/hono"

const app = new Hono()

const rpc = await createRpc()

app.post("/rpc/:id{.+}", (ctx) => {
  return rpc(ctx, ctx.req.param("id"))
})

serve(
  {
    fetch: app.fetch,
    port: 3000,
  },
  (info) => {
    console.log(`Server is running on http://localhost:${info.port}`)
  },
)
```

The `createRpc` function accepts an optional object with the following optional properties:

- `onDiagnostic` receives unexpected exceptions for private reporting
- `onRequest`: an async function that is called before each RPC request
- `onError`: an async function that is called when an error occurs during an RPC request
- `files`: an object with the following optional properties:
  - `rootDir`: the root directory of the RPC files
  - `include`: file patterns to include
  - `exclude`: file patterns to exclude
  - `logProcedures`: whether to log discovered procedures at startup (default: `true`)

The startup report groups procedures by file and shows their readable and hashed IDs:

```text
SeamlessRPC procedures:
└ components/OnlineChat.server.ts
  └ login
    ├ components/OnlineChat.server/login
    └ cIv_hSnbI9YhnDU9/login
```

To disable the report:

```typescript
const rpc = await createRpc({
  files: {
    logProcedures: false,
  },
})
```

These are RPC procedure IDs. The HTTP route and method are configured separately by the application.

```typescript
// src/server.ts
import { createRpc } from "seamlessrpc/hono"

const rpc = await createRpc({
  async onRequest(ctx) {
    // do something before each request
    // like initializing async server state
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

Check the [Errors section](#-errors) above for more information regarding the default error handling behavior.

### <img src="icons/logos--vue.svg" alt="" height="18"> Vue

Pass a generated procedure directly as `source` to abort pending network requests on unmount or unsubscribe. For custom sources, the helper cancels the stream as soon as the source resolves.

SeamlessRPC includes a `useSubscription` helper function that makes it easier to handle subscriptions in [Vue](https://vuejs.org) applications. The function takes an object with the following properties:

- `source`: an async function that resolves with a [ReadableStream](https://developer.mozilla.org/en-US/docs/Web/API/ReadableStream)
- `onData` runs sequentially for each message. A rejected promise cancels the subscription and calls `onError`.
- `onClose`: an optional callback function that will be called when the subscription is closed
- `onError`: an optional callback function that will be called if the subscription is closed with an error

```typescript
// script setup (or wrapped in a composable)
import { useSubscription } from "seamlessrpc/vue"

import { useMessageCreatedEvents } from "./OnlineChat.server"

const { isSubscribed, isSubscribing, subscribe, unsubscribe } = useSubscription(
  {
    source: async () => useMessageCreatedEvents("general"), // topic: "general"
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
  subscribe().catch(console.error)
})

onBeforeUnmount(() => {
  unsubscribe().catch(console.error)
})
```

Take a look at [sandbox/src/components/OnlineChat.vue](https://github.com/Makay11/SeamlessRPC/blob/main/sandbox/src/components/OnlineChat.vue) for a more advanced example.

## 🧑🏻‍💻 Contributing

Contributions, issues, suggestions, ideas and discussions are all welcome!

This is a very young library and a lot can still change.

For development, use Node.js 26 or newer and pnpm 12. Node.js 26 no longer
bundles Corepack, so install pnpm separately using the [pnpm installation
instructions](https://pnpm.io/installation). Run `pnpm install` in both the
`lib` and `sandbox` directories, then run `pnpm validate` in `lib` to check
the library. Build the library before running checks that use its package exports.

### Release checks

Run `pnpm build` first in `lib`. It compiles the library, runs validation and type contracts, tests both adapters over HTTP, and checks package contents. The following commands rerun specific checks or extend the build. None publish a package.

| Command            | What it checks                                                                                                                                                                 |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `pnpm test:api`    | Type inference and rejected calls against the compiled declarations                                                                                                            |
| `pnpm integration` | Vite production bundles and both adapters over loopback HTTP                                                                                                                   |
| `pnpm browser`     | The same bundles in headless Chromium. Set `CHROME_PATH` to an existing Chrome or Chromium executable if it differs from `/usr/bin/chromium`.                                  |
| `pnpm consumer`    | Packs a local tarball, installs it in a temporary project, compiles the type contracts, and imports every public entry point. Requires registry access or cached dependencies. |
| `pnpm stress`      | Four rounds of 32 concurrent streams per adapter. Checks delivery, cancellation, overflow, and cleanup. Reports heap usage after garbage collection for comparison.            |
| `pnpm size`        | Minified, gzip, and Brotli bytes for one browser stub, with and without streaming                                                                                              |

The size check uses Vite with Oxc and an ES2022 target. It also reports the cost of retaining both `configureClient` and `withOptions` in the current checkout. It fails above 950 gzip bytes for a single ordinary stub or 3,300 gzip bytes with streaming. To compare single stubs from another revision using the same build settings, run `pnpm size /path/to/other/lib` after installing that revision's dependencies. These measurements exclude Vue, server adapters, and application code.

## 📄 License

[MPL-2.0](https://www.mozilla.org/en-US/MPL/2.0/)

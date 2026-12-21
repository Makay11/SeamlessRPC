# Changelog

## v2.0.0 (unreleased)

### 💥 Breaking Changes

- Replace SSE with JSON Lines for subscriptions and rename the Vite option from `sse` to `streaming`. Upgrade the client and server together.
- Require Hono 5 for the Hono adapter
- Require application/json on both adapters and return structured HTTP and JSONL errors
- Limit eventStream and browser subscription queues to 1,024 unread events by default
- Require Node.js 26 or newer
- Require Vite 8 for the Vite plugin
- Restrict result values and errors to JSON-compatible types to prevent serialization surprises
- Remove the Zod adapter in favor of Standard Schema validation
- Declare RPC exports with `query` or `mutation` and use `createQuery` or `createMutation` for guarded builders

### 🚀 Features

- Add runtime client configuration, per-call timeouts and cancellation, and request signals
- Optionally send reads with HTTP QUERY using the Vite option `useQueryMethod`
- Compose procedure guards with guarded builders and report private failures with onDiagnostic
- Add an Elysia adapter with request context and JSONL support
- Accept async iterables from procedures as JSONL streams
- Allow `ok()` as shorthand for `ok(null)`
- Add Standard Schema validation with support for parsed output and asynchronous schemas
- Add a procedure wrapper that validates arguments using one schema or an array of schemas before invoking the handler
- Log discovered RPC procedures and their readable and hashed IDs at startup; disable with `logProcedures: false`

### Performance

- Reduce the browser subscription bundle by decoding JSON Lines incrementally

### Fixes

- Preserve headers, timeout settings, and abort signals when composing client options
- Cancel pending Vue RPC subscriptions and handle asynchronous data callbacks in order

### 🏡 Chores

- Update dependencies
- Add CI and automated dependency update checks

## v1.1.0 (2025-07-18)

### 🚀 Features

- Add support for Vite 7
- Add support for Zod 4

### 🏡 Chores

- Update dependencies

## v1.0.2 (2025-06-20)

### 🏡 Chores

- Update dependencies

## v1.0.1 (2025-06-10)

### 🏡 Chores

- Update dependencies
- Fix typo in README

## v1.0.0 (2025-01-16)

### 🚀 Features

- Initial release (forked from [@makay/rpc](https://github.com/Makay11/rpc))

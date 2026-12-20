# Changelog

## v2.0.0 (unreleased)

### 💥 Breaking Changes

- Require Node.js 26 or newer
- Require Vite 8 for the Vite plugin
- Restrict result values and errors to JSON-compatible types to prevent serialization surprises

### 🚀 Features

- Add support for Hono 5
- Allow `ok()` as shorthand for `ok(null)`
- Log discovered RPC procedures and their readable and hashed IDs at startup; disable with `logProcedures: false`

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

---
name: golang-expert
description: >-
  Router skill for Go Backend & Microservices Squad. Pure Domain Skill Plugin for idiomatic Go backend services, net/http/Chi/Gin/Fiber APIs, goroutine/context concurrency, gRPC/Protobuf, pgx/sqlc/GORM databases, table-driven testing, and slog observability.
  Loads deep domain guides lazily from references/ on demand to keep context lean.
---

# golang-expert

Consolidated domain router for **Go Backend & Microservices Squad** (Pure Domain Skill Plugin — executed by primary agent or core `implementer`/`implementer-pro`).

**MANDATORY**: Before writing code or giving domain advice, read the matching reference file(s) below (and use bundled helper scripts where listed):

| Topic | Reference File | Helper Scripts | Summary |
|---|---|---|---|
| `golang-backend-development` | `references/golang-backend-development.md` | — | Complete guide for Go backend development including concurrency patterns, web servers, database integration, m |
| `golang-code-style` | `references/golang-code-style.md` | — | Golang code style conventions — line length and breaking, variable declarations, control flow clarity, when co |
| `golang-concurrency` | `references/golang-concurrency.md` | — | Golang concurrency design — goroutine lifecycle and leak prevention, channels and `select`, channel ownership  |
| `golang-context` | `references/golang-context.md` | — | Idiomatic context.Context usage in Golang — propagation through API boundaries, cancellation, timeouts and dea |
| `golang-database` | `references/golang-database.md` | — | Comprehensive guide for Go database access — parameterized queries, struct scanning, NULLable columns, transac |
| `golang-design-patterns` | `references/golang-design-patterns.md` | — | Idiomatic Golang design patterns — functional options, constructor APIs, `init()` and global-state avoidance,  |
| `golang-error-handling` | `references/golang-error-handling.md` | — | Idiomatic Golang error handling — creation, wrapping with %w, errors.Is/As, errors.Join, custom error types, s |
| `golang-grpc` | `references/golang-grpc.md` | — | Provides gRPC usage guidelines, protobuf organization, and production-ready patterns for Golang microservices. |
| `golang-http-frameworks` | `references/golang-http-frameworks.md` | — | Go HTTP API development with net/http, Chi, Gin, Echo, and Fiber frameworks |
| `golang-performance` | `references/golang-performance.md` | — | Golang performance optimization patterns and methodology - if X bottleneck, then apply Y. Covers allocation re |
| `golang-samber-slog` | `references/golang-samber-slog.md` | — | Structured logging extensions for Golang using samber/slog-**** packages — multi-handler pipelines (slog-multi |
| `golang-security` | `references/golang-security.md` | — | Security best practices and vulnerability prevention for Golang — injection (SQL, command, XSS), cryptography, |
| `golang-testing` | `references/golang-testing.md` | — | Production-ready Golang tests — table-driven tests, testify suites and mocks, parallel tests, fuzzing, fixture |

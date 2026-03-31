# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
# Install dependencies
pnpm install

# Build all packages
pnpm build

# Run all tests
pnpm test

# Run tests for a single package
cd packages/<name> && pnpm test
# or
pnpm --filter @ark/<name> test

# Type check
pnpm typecheck

# Lint
pnpm lint
```

Requirements: Node >=20.0.0, pnpm >=9.0.0.

## Architecture

Ark is a **CLI composition framework** — it lets you wire multiple "leaf" CLIs into a "composed" CLI via a YAML wiring plan, with optional AI assistance and pipeline orchestration.

### Package Layout

```
packages/
  core/          # Zod schemas, template engine, descriptor loader, I/O utils
  ai-bridge/     # Anthropic Claude API abstraction (@anthropic-ai/sdk)
  runtime/       # Pipeline execution engine (reads wiring plans, runs steps)
  composer/      # AI-assisted composition: generates wiring plans, scaffolds packages
  cli-weather/   # Leaf CLI: fetches weather from wttr.in
  cli-report/    # Leaf CLI: AI report generation via Claude
  cli-content/   # Leaf CLI: AI content generation
  cli-xhs/       # Leaf CLI: Xiaohongshu browser automation (Playwright)
  cli-xhs-scheduler/ # Leaf CLI: XHS post scheduling
  cli-weather-report/  # Composed CLI example (weather + report)
tools/
  ark-cli/       # Meta CLI (`ark` binary): compose, run, list, describe, validate, lineage, wrap
```

### Data Flow

1. **Descriptor** (`ark-descriptor.yaml`) — defines a CLI's functional interface (inputs, outputs, modes, commands, env) and lineage (leaf vs composed, parent references)
2. **Wiring Plan** (`ark-wiring.yaml`) — defines the pipeline: ordered steps, data bindings, conditions, error policy, auto-mode AI prompts
3. **Runtime** reads both files, executes steps via child processes (`execa`), resolves template expressions, and manages `PipelineContext`
4. **Composer** uses Claude to generate wiring plans from compose requests, then scaffolds new package directories

### Key Files

| File | Purpose |
|------|---------|
| `packages/core/src/schemas.ts` | Zod schemas for all data types (CliDescriptor, WiringPlan, Functional, Lineage) |
| `packages/core/src/template-engine.ts` | `{{ ctx.x }}`, `{{ ctx.a \| default: 'v' }}`, `{{ cond ? a : b }}` interpolation |
| `packages/runtime/src/pipeline-runner.ts` | Main execution orchestrator — reads plan, manages context, runs steps |
| `packages/runtime/src/builtin-steps.ts` | Built-in step types: `humanReview`, `log`, `conditional`, `parallel-map`, `branch` |
| `packages/runtime/src/dag.ts` | DAG builder and topological sort — infers deps from `ctx.bindings.*` references |
| `packages/runtime/src/scheduler.ts` | Concurrent step scheduler — respects concurrency limit and `parallelBehavior` |
| `packages/runtime/src/display.ts` | Terminal progress display with step timings |
| `packages/composer/src/composer.ts` | Composition orchestrator: AI plan generation → human review → scaffolding |
| `packages/cli-weather-report/ark-wiring.yaml` | Reference example of a complete wiring plan |
| `tools/ark-cli/src/commands/wrap.ts` | `ark wrap` scaffolder: create + append modes |
| `tools/ark-cli/src/commands/wrap-help-parser.ts` | Parses `--help` output to extract flags |
| `tools/ark-cli/src/commands/wrap-ai-fill.ts` | Calls Claude to fill types/mapping from help text |
| `examples/` | Runnable YAML examples for sequential, DAG, branch, parallel-map, streaming |

### Descriptor Format

```yaml
apiVersion: ark/v1
kind: CliDescriptor
functional:
  id: "@ark/cli-name"
  version: "0.1.0"
  entrypoint: "dist/index.js"
  modes: [auto, manual]
  inputs: [{ id: name, type: string, required: true }]
  outputs: [{ id: result, type: string }]
  commands: [{ name: run, description: "...", options: [...] }]
  env: [{ name: ANTHROPIC_API_KEY, required: true }]
lineage:
  kind: leaf            # or "composed"
  createdAt: ISO8601
  parents?: [{ id, version, descriptorHash }]   # composed only
```

### Wiring Plan Format

```yaml
apiVersion: ark/v1
kind: WiringPlan
pipeline:
  topology: sequential   # or "dag" for parallel execution; "mode" is deprecated alias
  lifecycle: finite      # or "streaming" (requires streaming: config block)
  concurrency: 4         # max parallel steps (dag topology only)
steps:
  - id: step-id
    uses: "@ark/cli-name"           # or "builtin/humanReview"
    command: run
    condition: "{{ ctx.mode == 'manual' }}"
    dependsOn: [other-step-id]      # explicit dep edges (dag topology)
    inputs:
      city: "{{ ctx.flags.city | default: 'London' }}"
    outputs:
      bind:
        weather-data: rawWeather    # binds step output key to pipeline context
errorPolicy:
  onStepFailure: abort              # or "continue" / "retry"
  retryPolicy:
    maxAttempts: 3
    backoffMs: 2000
    jitter: true
  parallelBehavior: failFast        # or "waitAll"
autoMode:
  decisionStep:
    before: step-id
    prompt: "AI decision prompt..."
    outputBindings: { key: contextKey }
streaming:                          # only when lifecycle: streaming
  intervalMs: 5000
  until: "{{ ctx.bindings.done == true }}"
  stopOn: [{ signal: SIGINT }]
  restartOnFailure: false
flags:                              # top-level CLI flags forwarded via ctx.flags
  - name: city
    type: string
    required: false
    default: London
```

### Template Engine

- `{{ ctx.flags.name }}` — access pipeline context flags
- `{{ ctx.bindings.myKey }}` — access pipeline bindings (output of previous steps)
- `{{ ctx.x | default: 'fallback' }}` — with default
- `{{ ctx.mode == 'manual' ? ctx.a : ctx.b }}` — ternary
- A template string with a single `{{ }}` preserves the original type; multiple interpolations coerce to string

### Built-in Step Types

| Step `uses` | Required inputs | What it does |
|---|---|---|
| `builtin/human-review` | `payload` | Pauses for human approve/edit/reject |
| `builtin/log` | `message` | Writes to stdout |
| `builtin/conditional` | `condition`, `value` | Pass-through or skip |
| `builtin/parallel-map` | `items`, `step`, `inputKey?`, `concurrency?` | Fan-out across array items |
| `builtin/branch` | `routes[]` (condition+next), `default?` | Jump to first matching step id |

DAG topology auto-infers step dependencies from `ctx.bindings.*` references in step inputs, so explicit `dependsOn` is only needed for non-binding dependencies.

### Adding a New Leaf CLI

#### Option A: `ark wrap` (recommended for wrapping existing CLIs)

```bash
# Create package for first command
ark wrap --id @ark/cli-foo --cli foo --subcommand "bar baz" --out packages/cli-foo --ai

# Append more commands to same package
ark wrap --cli foo --subcommand "bar qux" --add-to packages/cli-foo --ai
```

`--ai` calls Claude to fill in `types.ts` fields and `index.ts` flag/output mapping from the help text. Without `--ai`, those sections are TODO placeholders.

After generation:
1. Run the CLI manually to see its actual JSON output shape
2. Verify/fix `XxxOutput` fields in `types.ts` to match real output
3. `pnpm --filter @ark/cli-foo build`

Note: Generated `tsconfig.json` automatically sets `exactOptionalPropertyTypes: false` and computes the correct `extends` path relative to the package location.

#### Option B: Manual

1. Create `packages/cli-<name>/` with `package.json`, `tsconfig.json`, `ark-descriptor.yaml`, `src/index.ts`
2. Set `lineage.kind: leaf` in the descriptor
3. Add to `pnpm-workspace.yaml` (already covered by `packages/*` glob)
4. Extend `tsconfig.base.json` in the package's tsconfig

#### Leaf CLI I/O Protocol

Leaf CLIs communicate with the runtime via:
- **Input**: `ARK_INPUT_PAYLOAD` env var (JSON) — read with `readInputPayload<T>()` from `@ark/core`
- **Output**: `writeOutput(obj)` from `@ark/core` — writes JSON to stdout

`index.ts` does not know about `ctx` — it only reads `input` and calls the CLI binary.

### Adding a New Composed CLI

Use the composer: `ark compose --request <request-file>` or run `@ark/composer` programmatically. The composer calls Claude to generate the wiring plan, prompts for human review, then scaffolds the package.

### Running Examples

```bash
# Run a wiring plan directly with node
node examples/run.mjs examples/ch5-1-sequential.yaml

# Or with the ark CLI
ark run --wiring examples/ch5-2-dag.yaml --cli @ark/examples
```

### Pipeline Topology Notes

- **`sequential`** — steps run in YAML order; `condition` on a step can skip it; `branch` step jumps forward
- **`dag`** — steps run concurrently when their deps are satisfied; deps auto-inferred from `ctx.bindings.*` refs
- **`streaming`** — set `lifecycle: streaming` and provide a `streaming:` block; pipeline loops until `until` condition or stop signal
- `pipeline.mode` is a deprecated alias for `pipeline.topology`; prefer `topology`

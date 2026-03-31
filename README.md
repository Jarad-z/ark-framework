# Ark

A **CLI composition framework** — wire multiple leaf CLIs into a composed pipeline via YAML, with optional AI assistance.

## What it does

Ark lets you:
- **Wrap** any existing CLI tool into an Ark-compatible leaf package (`ark wrap`)
- **Compose** multiple leaf CLIs into a pipeline via a YAML wiring plan
- **Run** pipelines with sequential, DAG (parallel), streaming, and branching topologies
- **Generate** wiring plans automatically using Claude AI (`ark compose`)

## Requirements

- Node >= 20.0.0
- pnpm >= 9.0.0
- `ANTHROPIC_API_KEY` env var (for AI features)

## Install

```bash
pnpm install
pnpm build
```

## Quick Start

```bash
# Run a wiring plan directly
node examples/run.mjs examples/ch5-1-sequential.yaml

# Use the ark CLI
ark run --wiring packages/cli-weather-report/ark-wiring.yaml --cli @ark/cli-weather-report

# Wrap a third-party CLI into an Ark package
ark wrap --id @ark/cli-gh --cli gh --subcommand "pr list" --out packages/cli-gh --ai
```

## Package Layout

```
packages/
  core/              # Zod schemas, template engine, descriptor loader, I/O utils
  ai-bridge/         # Anthropic Claude API abstraction
  runtime/           # Pipeline execution engine
  composer/          # AI-assisted wiring plan generation and scaffolding
  cli-weather/       # Example leaf CLI: fetch weather
  cli-report/        # Example leaf CLI: AI report generation
  cli-content/       # Example leaf CLI: AI content generation
  cli-weather-report/ # Example composed CLI: weather + report pipeline
tools/
  ark-cli/           # ark binary: run, compose, wrap, list, describe, validate, lineage
examples/            # Runnable YAML pipeline examples
```

## Wiring Plan Example

```yaml
apiVersion: ark/v1
kind: WiringPlan
pipeline:
  topology: dag
  concurrency: 4
steps:
  - id: get-weather
    uses: "@ark/cli-weather"
    command: run
    inputs:
      city: "{{ ctx.flags.city | default: 'London' }}"
    outputs:
      bind:
        weather: rawWeather
  - id: write-report
    uses: "@ark/cli-report"
    command: run
    inputs:
      data: "{{ ctx.bindings.weather }}"
flags:
  - name: city
    type: string
    required: false
```

## ark wrap

Scaffold an Ark adapter package for any existing CLI:

```bash
# With AI (fills types and mappings automatically)
ark wrap --id @ark/cli-gh --cli gh --subcommand "pr list" --out packages/cli-gh --ai

# Add more commands to the same package
ark wrap --cli gh --subcommand "issue list" --add-to packages/cli-gh --ai
```

## Documentation

See [`docs/guide.md`](docs/guide.md) for the full reference guide.

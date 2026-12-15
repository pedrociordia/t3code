<p align="center">
  <img src="./assets/prod/logo.svg" width="96" height="96" alt="PolarDex logo" />
</p>

<h1 align="center">PolarDex</h1>

<p align="center">The office where your coding agents work.</p>

PolarDex runs the coding agents on your machine in one app. A coordinator hands out the work, each department has a director, and the workers under it do the job. You see who is working, on what, and who needs you.

It works with Claude Code, Codex, OpenCode, Grok Build, Antigravity, Kiro, Pi, Muse Code, fx, and any [ACP](./docs/user/providers-acp.md) agent that is set up on your computer. PolarDex does not resell tokens: it uses the agents you are already signed in to.

## The office

- **Departments.** Twelve come ready to use. Each one has its own instructions, recommended skills, and color. You can edit them or add your own.
- **Directors.** A director plans and reviews. When one of its workers stops, the director hears about it and decides what comes next.
- **New chats.** Start one in a department, as a director, as the coordinator, or on its own.
- **Outside agents.** Other assistants can read and steer the office over [MCP](./docs/user/outside-agents.md), with the permissions you grant.

## Build it

You need the tools in [Development](./docs/operations/00_development.md). Then build the Mac app:

```bash
node scripts/build-desktop-artifact.ts --platform mac --target dir --arch arm64
```

To work on the code, run `vp i` once and then `vp run dev`.

## Documentation

[All docs](./docs/README.md) has the full list. Commands, folders, and packages keep the `t3` names they had before the fork, so existing data and integrations keep working.

## License and origin

PolarDex is an unofficial fork of [T3 Code](https://github.com/pingdotgg/t3code). T3 Tools, Inc. does not make, support, or endorse it. The source code is [MIT licensed](./LICENSE), and [TRADEMARK.md](./TRADEMARK.md) covers the original name and logo.

Pokémon names and characters belong to their owners. PolarDex is not affiliated with them.

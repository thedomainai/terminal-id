# Terminal ID - VSCode/Cursor Extension

## Overview

This extension provides unique terminal identification for agent monitoring systems. It enables external applications to focus specific terminals based on session IDs.

## Architecture

```
┌─────────────────┐     WebSocket      ┌──────────────────┐
│  Agent Monitor  │ ◄────────────────► │   Terminal ID    │
│   (Backend)     │    Port 3002       │   (Extension)    │
└─────────────────┘                    └──────────────────┘
                                              │
                                              ▼
                                       ┌──────────────────┐
                                       │  VSCode/Cursor   │
                                       │   Terminals      │
                                       └──────────────────┘
```

## WebSocket API

### Port
Default: `3002` (configurable via `terminal-id.serverPort`)

### Messages

#### Register Session
```json
{
  "type": "register",
  "sessionId": "c2791d464429ded82ce77328986a8d38",
  "cwd": "/path/to/project"
}
```

#### Focus Terminal
```json
{
  "type": "focus",
  "sessionId": "c2791d464429ded82ce77328986a8d38"
}
```

#### List Terminals
```json
{
  "type": "list"
}
```

## Development

```bash
npm install
npm run compile
# Press F5 in VSCode to launch extension development host
```

## Git Workflow

Follow Conventional Commits format:
- `feat`: New feature
- `fix`: Bug fix
- `docs`: Documentation
- `refactor`: Code refactoring

All commits in English with Co-Authored-By attribution.

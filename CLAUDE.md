# CLAUDE.md

This file provides guidance to Claude Code when working with this repository.

## Project Overview

HW-Info - MCP (Model Context Protocol) server for system monitoring and process management. Provides 8 tools for system info, CPU, memory, disk, processes, ports, kill process, and network info.

## Commands

```bash
# Install dependencies
pnpm install

# Build TypeScript
pnpm build

# Run the MCP server
pnpm start

# Development mode (watch)
pnpm dev

# Run tests
./test.sh
```

## Architecture

```
src/
├── index.ts              # Entry point - McpServer setup (8 tools)
└── tools/
    ├── system.ts         # system_info, cpu_usage, memory_usage, disk_usage
    ├── processes.ts      # processes, ports, kill_process
    └── network.ts        # network_info
```

## Tools (8)

1. **system_info** - OS, hostname, kernel, uptime
2. **cpu_usage** - Model, cores, physicalCores, temperature, threads
3. **memory_usage** - Total, available, active, wired, compressed, swap
4. **disk_usage** - Filesystem stats, allDisks option
5. **processes** - List with state, threads, filter, sort
6. **ports** - Listening ports with connections count
7. **kill_process** - Kill by PID/name, returns processInfo, childrenKilled, graceful
8. **network_info** - Interfaces, gateway, DNS, publicIP

## Platform-specific implementations

- **macOS**: vm_stat, lsof, sysctl, netstat
- **Linux**: /proc/meminfo, /proc/net/dev, ss, ip route
- **Windows**: wmic, netstat, tasklist, taskkill

## Security

- `kill_process` sanitizes process names to prevent command injection
- Only alphanumeric, dots, dashes, underscores allowed in process names
- PIDs validated as numbers by Zod schema

#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";

import {
  systemInfoSchema,
  systemInfoTool,
  cpuUsageSchema,
  cpuUsageTool,
  memoryUsageSchema,
  memoryUsageTool,
  diskUsageSchema,
  diskUsageTool,
} from "./tools/system.js";

import {
  processListSchema,
  processListTool,
  portsSchema,
  portsTool,
  killProcessSchema,
  killProcessTool,
} from "./tools/processes.js";

import {
  networkInfoSchema,
  networkInfoTool,
} from "./tools/network.js";

const server = new McpServer({
  name: "hw-info",
  version: "1.0.0",
});

// Tool: system_info
server.tool(
  "system_info",
  "Get system information: hostname, platform, architecture, OS version, and uptime.",
  systemInfoSchema.shape,
  async () => {
    const result = await systemInfoTool();
    return {
      content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
    };
  }
);

// Tool: cpu_usage
server.tool(
  "cpu_usage",
  "Get CPU usage information: model, cores, speed, and current usage percentage. Set perCore=true to see usage per core.",
  cpuUsageSchema.shape,
  async (args) => {
    const result = await cpuUsageTool(cpuUsageSchema.parse(args));
    return {
      content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
    };
  }
);

// Tool: memory_usage
server.tool(
  "memory_usage",
  "Get memory usage: total, free, used, and percentage. Unit can be bytes, kb, mb, or gb.",
  memoryUsageSchema.shape,
  async (args) => {
    const result = await memoryUsageTool(memoryUsageSchema.parse(args));
    return {
      content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
    };
  }
);

// Tool: disk_usage
server.tool(
  "disk_usage",
  "Get disk usage for a path: filesystem, size, used, available, and percentage. Set allDisks=true to list all mounted filesystems.",
  diskUsageSchema.shape,
  async (args) => {
    const result = await diskUsageTool(diskUsageSchema.parse(args));
    return {
      content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
    };
  }
);

// Tool: processes
server.tool(
  "processes",
  "List running processes with CPU and memory usage. Filter by name, sort by cpu/memory/pid/name, limit results.",
  processListSchema.shape,
  async (args) => {
    const result = await processListTool(processListSchema.parse(args));
    return {
      content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
    };
  }
);

// Tool: ports
server.tool(
  "ports",
  "List open ports and listening services. Filter by specific port or state (listen/established/all).",
  portsSchema.shape,
  async (args) => {
    const result = await portsTool(portsSchema.parse(args));
    return {
      content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
    };
  }
);

// Tool: kill_process
server.tool(
  "kill_process",
  "Kill a process by PID or name. Supports SIGTERM, SIGKILL, SIGINT signals. Use force=true for Windows /F flag. Returns process info, children killed, and whether termination was graceful.",
  killProcessSchema.shape,
  async (args) => {
    const result = await killProcessTool(killProcessSchema.parse(args));
    return {
      content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
    };
  }
);

// Tool: network_info
server.tool(
  "network_info",
  "Get network information: interfaces (name, IP, MAC, status, traffic), default gateway, DNS servers. Set includePublicIP=true to fetch public IP.",
  networkInfoSchema.shape,
  async (args) => {
    const result = await networkInfoTool(networkInfoSchema.parse(args));
    return {
      content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
    };
  }
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("Sysinfo MCP Server running on stdio");
}

main().catch((error) => {
  console.error("Fatal error:", error);
  process.exit(1);
});

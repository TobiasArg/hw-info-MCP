import { z } from "zod";
import { execSync } from "child_process";
import * as os from "os";

// Schemas
export const processListSchema = z.object({
  filter: z.string().optional(),
  limit: z.number().optional().default(50),
  sortBy: z.enum(["cpu", "memory", "pid", "name"]).optional().default("cpu"),
});

export const portsSchema = z.object({
  port: z.number().optional(),
  state: z.enum(["listen", "established", "all"]).optional().default("listen"),
});

export const killProcessSchema = z.object({
  pid: z.number().optional(),
  name: z.string().optional(),
  signal: z.enum(["SIGTERM", "SIGKILL", "SIGINT"]).optional().default("SIGTERM"),
  force: z.boolean().optional().default(false),
});

// Types
interface ProcessInfo {
  pid: number;
  name: string;
  cpu: number;
  memory: number;
  user: string;
  command: string;
  state: string;
  threads: number;
}

interface PortInfo {
  protocol: string;
  localAddress: string;
  localPort: number;
  foreignAddress: string;
  foreignPort: number | string;
  state: string;
  pid: number | null;
  process: string | null;
  connections: number;
}

interface KillResult {
  success: boolean;
  message: string;
  killed: { pid: number; name: string }[];
  processInfo?: {
    pid: number;
    name: string;
    user: string;
    cpu: number;
    memory: number;
    startTime?: string;
  };
  childrenKilled: { pid: number; name: string }[];
  graceful: boolean;
}

// Helper to decode process state
function decodeProcessState(state: string): string {
  const firstChar = state.charAt(0).toUpperCase();
  const stateMap: Record<string, string> = {
    'R': 'running',
    'S': 'sleeping',
    'D': 'disk_sleep',
    'Z': 'zombie',
    'T': 'stopped',
    'I': 'idle',
    'U': 'uninterruptible',
    'W': 'waiting',
  };
  return stateMap[firstChar] || state;
}

// Tools
export async function processListTool(args: z.infer<typeof processListSchema>): Promise<ProcessInfo[]> {
  const platform = os.platform();

  try {
    let processes: ProcessInfo[] = [];

    if (platform === "win32") {
      const output = execSync(
        'tasklist /fo csv /nh',
        { encoding: "utf-8", maxBuffer: 10 * 1024 * 1024 }
      );

      processes = output
        .trim()
        .split("\n")
        .filter(line => line.trim())
        .map(line => {
          const parts = line.split('","').map(p => p.replace(/"/g, ''));
          return {
            pid: parseInt(parts[1]) || 0,
            name: parts[0] || "unknown",
            cpu: 0,
            memory: parseInt(parts[4]?.replace(/[^0-9]/g, '')) || 0,
            user: "N/A",
            command: parts[0] || "",
            state: "running",
            threads: 0,
          };
        });
    } else {
      // Use ps with state and threads info
      // macOS and Linux have slightly different ps formats
      const psCommand = platform === "darwin"
        ? "ps -axo user,pid,stat,%cpu,%mem,command"
        : "ps -eo user,pid,stat,%cpu,%mem,nlwp,comm,args --sort=-%cpu";

      const output = execSync(
        psCommand,
        { encoding: "utf-8", maxBuffer: 10 * 1024 * 1024 }
      );

      const lines = output.trim().split("\n").slice(1);

      processes = lines.map(line => {
        const parts = line.trim().split(/\s+/);

        if (platform === "darwin") {
          // macOS: user, pid, stat, %cpu, %mem, command...
          const state = parts[2] || "?";
          const command = parts.slice(5).join(" ");
          return {
            pid: parseInt(parts[1]) || 0,
            name: parts[5]?.split("/").pop() || "unknown",
            cpu: parseFloat(parts[3]) || 0,
            memory: parseFloat(parts[4]) || 0,
            user: parts[0] || "unknown",
            command: command,
            state: decodeProcessState(state),
            threads: 0, // macOS doesn't easily expose thread count in ps
          };
        } else {
          // Linux: user, pid, stat, %cpu, %mem, nlwp, comm, args...
          const state = parts[2] || "?";
          const command = parts.slice(7).join(" ");
          return {
            pid: parseInt(parts[1]) || 0,
            name: parts[6] || "unknown",
            cpu: parseFloat(parts[3]) || 0,
            memory: parseFloat(parts[4]) || 0,
            user: parts[0] || "unknown",
            command: command,
            state: decodeProcessState(state),
            threads: parseInt(parts[5]) || 0,
          };
        }
      });
    }

    // Filter by name if provided
    if (args.filter) {
      const filterLower = args.filter.toLowerCase();
      processes = processes.filter(p =>
        p.name.toLowerCase().includes(filterLower) ||
        p.command.toLowerCase().includes(filterLower)
      );
    }

    // Sort
    switch (args.sortBy) {
      case "cpu":
        processes.sort((a, b) => b.cpu - a.cpu);
        break;
      case "memory":
        processes.sort((a, b) => b.memory - a.memory);
        break;
      case "pid":
        processes.sort((a, b) => a.pid - b.pid);
        break;
      case "name":
        processes.sort((a, b) => a.name.localeCompare(b.name));
        break;
    }

    return processes.slice(0, args.limit);
  } catch (error) {
    throw new Error(`Failed to list processes: ${error}`);
  }
}

export async function portsTool(args: z.infer<typeof portsSchema>): Promise<PortInfo[]> {
  const platform = os.platform();

  try {
    let ports: PortInfo[] = [];
    const connectionCounts: Map<number, number> = new Map();

    // First, get connection counts for each port
    try {
      if (platform === "darwin") {
        const connOutput = execSync("netstat -an -p tcp 2>/dev/null | grep ESTABLISHED", { encoding: "utf-8" });
        connOutput.split("\n").forEach(line => {
          const parts = line.trim().split(/\s+/);
          if (parts[3]) {
            const localParts = parts[3].split(".");
            const port = parseInt(localParts[localParts.length - 1]);
            if (port) {
              connectionCounts.set(port, (connectionCounts.get(port) || 0) + 1);
            }
          }
        });
      } else if (platform === "linux") {
        const connOutput = execSync("ss -tn state established 2>/dev/null || netstat -tn 2>/dev/null | grep ESTABLISHED", { encoding: "utf-8" });
        connOutput.split("\n").forEach(line => {
          const parts = line.trim().split(/\s+/);
          const localAddr = parts[3] || parts[2];
          if (localAddr) {
            const port = parseInt(localAddr.split(":").pop() || "0");
            if (port) {
              connectionCounts.set(port, (connectionCounts.get(port) || 0) + 1);
            }
          }
        });
      } else if (platform === "win32") {
        const connOutput = execSync("netstat -an | findstr ESTABLISHED", { encoding: "utf-8" });
        connOutput.split("\n").forEach(line => {
          const parts = line.trim().split(/\s+/);
          if (parts[1]) {
            const port = parseInt(parts[1].split(":").pop() || "0");
            if (port) {
              connectionCounts.set(port, (connectionCounts.get(port) || 0) + 1);
            }
          }
        });
      }
    } catch {
      // Connection counting failed, continue without it
    }

    if (platform === "win32") {
      const output = execSync("netstat -ano", { encoding: "utf-8" });
      const lines = output.trim().split("\n").slice(4);

      ports = lines
        .filter(line => line.trim())
        .map(line => {
          const parts = line.trim().split(/\s+/);
          const local = parts[1]?.split(":") || [];
          const foreign = parts[2]?.split(":") || [];
          const localPort = parseInt(local[local.length - 1]) || 0;

          return {
            protocol: parts[0]?.toLowerCase() || "tcp",
            localAddress: local.slice(0, -1).join(":") || "*",
            localPort,
            foreignAddress: foreign.slice(0, -1).join(":") || "*",
            foreignPort: parseInt(foreign[foreign.length - 1]) || "*",
            state: parts[3] || "UNKNOWN",
            pid: parseInt(parts[4]) || null,
            process: null,
            connections: connectionCounts.get(localPort) || 0,
          };
        });
    } else if (platform === "darwin") {
      // macOS: use lsof for better results
      const output = execSync(
        "lsof -iTCP -sTCP:LISTEN -P -n 2>/dev/null || netstat -an -p tcp",
        { encoding: "utf-8" }
      );

      if (output.includes("COMMAND")) {
        // lsof output
        const lines = output.trim().split("\n").slice(1);
        ports = lines.map(line => {
          const parts = line.split(/\s+/);
          const namePort = parts[8]?.split(":") || [];
          const localPort = parseInt(namePort[namePort.length - 1]) || 0;

          return {
            protocol: "tcp",
            localAddress: namePort.slice(0, -1).join(":") || "*",
            localPort,
            foreignAddress: "*",
            foreignPort: "*",
            state: "LISTEN",
            pid: parseInt(parts[1]) || null,
            process: parts[0] || null,
            connections: connectionCounts.get(localPort) || 0,
          };
        });
      } else {
        // netstat fallback
        const lines = output.trim().split("\n").slice(2);
        ports = lines
          .filter(line => line.includes("LISTEN") || args.state === "all")
          .map(line => {
            const parts = line.split(/\s+/);
            const local = parts[3]?.split(".") || [];
            const localPort = parseInt(local[local.length - 1]) || 0;

            return {
              protocol: parts[0] || "tcp",
              localAddress: local.slice(0, -1).join(".") || "*",
              localPort,
              foreignAddress: "*",
              foreignPort: "*",
              state: parts[5] || "UNKNOWN",
              pid: null,
              process: null,
              connections: connectionCounts.get(localPort) || 0,
            };
          });
      }
    } else {
      // Linux
      const output = execSync(
        "ss -tulnp 2>/dev/null || netstat -tulnp 2>/dev/null || netstat -tuln",
        { encoding: "utf-8" }
      );

      const lines = output.trim().split("\n").slice(1);

      ports = lines
        .filter(line => line.trim())
        .map(line => {
          const parts = line.split(/\s+/);
          const local = parts[4]?.split(":") || [];
          const localPort = parseInt(local[local.length - 1]) || 0;
          const pidMatch = line.match(/pid=(\d+)/);
          const procMatch = line.match(/users:\(\("([^"]+)"/);

          return {
            protocol: parts[0]?.toLowerCase() || "tcp",
            localAddress: local.slice(0, -1).join(":") || "*",
            localPort,
            foreignAddress: "*",
            foreignPort: "*",
            state: parts[1] || "LISTEN",
            pid: pidMatch ? parseInt(pidMatch[1]) : null,
            process: procMatch ? procMatch[1] : null,
            connections: connectionCounts.get(localPort) || 0,
          };
        });
    }

    // Filter by specific port
    if (args.port) {
      ports = ports.filter(p => p.localPort === args.port);
    }

    // Filter by state
    if (args.state !== "all") {
      const stateUpper = args.state.toUpperCase();
      ports = ports.filter(p => p.state.toUpperCase().includes(stateUpper));
    }

    return ports;
  } catch (error) {
    throw new Error(`Failed to get ports: ${error}`);
  }
}

// Sanitize process name to prevent command injection
function sanitizeProcessName(name: string): string {
  // Only allow alphanumeric, dots, dashes, underscores
  if (!/^[\w.\-]+$/.test(name)) {
    throw new Error("Invalid process name: only alphanumeric characters, dots, dashes, and underscores are allowed");
  }
  return name;
}

// Get basic process info quickly
function getProcessInfoFast(pid: number, platform: string): KillResult["processInfo"] | undefined {
  try {
    if (platform === "win32") {
      const output = execSync(`tasklist /fi "PID eq ${pid}" /fo csv /nh`, { encoding: "utf-8", timeout: 2000 });
      const parts = output.split('","').map(p => p.replace(/"/g, ''));
      return { pid, name: parts[0] || "unknown", user: "N/A", cpu: 0, memory: 0 };
    } else {
      const output = execSync(`ps -p ${pid} -o user=,comm= 2>/dev/null`, { encoding: "utf-8", timeout: 1000 });
      const parts = output.trim().split(/\s+/);
      return { pid, name: parts[1] || "unknown", user: parts[0] || "unknown", cpu: 0, memory: 0 };
    }
  } catch {
    return undefined;
  }
}

// Find the root/main parent process for a given process name
function findMainProcess(name: string, platform: string): number | null {
  try {
    if (platform === "win32") {
      return null; // Windows handles this differently with /T flag
    }
    // Get all PIDs matching the name, sorted by start time (oldest first = main process)
    const output = execSync(
      `pgrep -x ${name} 2>/dev/null | head -1`,
      { encoding: "utf-8", timeout: 1000 }
    );
    const pid = parseInt(output.trim());
    return isNaN(pid) ? null : pid;
  } catch {
    return null;
  }
}

// Count child processes (fast, no details)
function countChildProcesses(pid: number, platform: string): number {
  try {
    if (platform === "win32") {
      return 0;
    }
    const output = execSync(`pgrep -P ${pid} 2>/dev/null | wc -l`, { encoding: "utf-8", timeout: 1000 });
    return parseInt(output.trim()) || 0;
  } catch {
    return 0;
  }
}

export async function killProcessTool(args: z.infer<typeof killProcessSchema>): Promise<KillResult> {
  if (!args.pid && !args.name) {
    throw new Error("Must provide either pid or name to kill a process");
  }

  const platform = os.platform();
  const killed: { pid: number; name: string }[] = [];
  const childrenKilled: { pid: number; name: string }[] = [];
  let processInfo: KillResult["processInfo"] | undefined;
  const graceful = args.signal !== "SIGKILL" && !args.force;

  try {
    if (args.pid) {
      // Get basic process info (fast)
      processInfo = getProcessInfoFast(args.pid, platform);
      const childCount = countChildProcesses(args.pid, platform);

      if (platform === "win32") {
        // /T flag kills process tree
        execSync(`taskkill ${args.force ? "/F" : ""} /T /PID ${args.pid}`, { encoding: "utf-8", timeout: 5000 });
      } else {
        const signal = args.signal === "SIGKILL" ? "-9" : args.signal === "SIGINT" ? "-2" : "-15";
        // Kill the main process - children will receive signal or be orphaned
        execSync(`kill ${signal} ${args.pid}`, { encoding: "utf-8", timeout: 2000 });
      }

      killed.push({ pid: args.pid, name: processInfo?.name || "unknown" });
      if (childCount > 0) {
        childrenKilled.push({ pid: 0, name: `~${childCount} child processes` });
      }

    } else if (args.name) {
      const safeName = sanitizeProcessName(args.name);

      if (platform === "win32") {
        execSync(`taskkill ${args.force ? "/F" : ""} /T /IM ${safeName}`, { encoding: "utf-8", timeout: 5000 });
        killed.push({ pid: 0, name: safeName });
      } else {
        // Find main process (oldest/parent) and kill it
        const mainPid = findMainProcess(safeName, platform);

        if (!mainPid) {
          // Fallback: use pkill to kill all matching processes at once
          try {
            const signal = args.signal === "SIGKILL" ? "-9" : args.signal === "SIGINT" ? "-2" : "-15";
            execSync(`pkill ${signal} -x ${safeName} 2>/dev/null`, { encoding: "utf-8", timeout: 2000 });
            killed.push({ pid: 0, name: safeName });
          } catch {
            return {
              success: false,
              message: `No processes found matching "${safeName}"`,
              killed: [],
              childrenKilled: [],
              graceful,
            };
          }
        } else {
          // Kill the main process
          processInfo = getProcessInfoFast(mainPid, platform);
          const childCount = countChildProcesses(mainPid, platform);

          const signal = args.signal === "SIGKILL" ? "-9" : args.signal === "SIGINT" ? "-2" : "-15";
          execSync(`kill ${signal} ${mainPid}`, { encoding: "utf-8", timeout: 2000 });

          killed.push({ pid: mainPid, name: safeName });
          if (childCount > 0) {
            childrenKilled.push({ pid: 0, name: `~${childCount} child processes` });
          }
        }
      }
    }

    return {
      success: true,
      message: `Successfully sent ${args.signal} to ${killed.length} process(es)`,
      killed,
      processInfo,
      childrenKilled,
      graceful,
    };
  } catch (error) {
    return {
      success: false,
      message: `Failed to kill process: ${error}`,
      killed,
      processInfo,
      childrenKilled,
      graceful,
    };
  }
}

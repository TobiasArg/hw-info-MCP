import { z } from "zod";
import * as os from "os";
import { execSync } from "child_process";

// Schemas
export const systemInfoSchema = z.object({});

export const cpuUsageSchema = z.object({
  perCore: z.boolean().optional().default(false),
});

export const memoryUsageSchema = z.object({
  unit: z.enum(["bytes", "kb", "mb", "gb"]).optional().default("mb"),
});

export const diskUsageSchema = z.object({
  path: z.string().optional().default("/"),
  allDisks: z.boolean().optional().default(false),
});

// Types
type MemoryUnit = "bytes" | "kb" | "mb" | "gb";

interface SystemInfo {
  hostname: string;
  platform: string;
  arch: string;
  osType: string;
  osRelease: string;
  kernel: string;
  uptime: string;
  userInfo: {
    username: string;
    homedir: string;
    shell: string | null;
  };
}

interface CpuInfo {
  model: string;
  cores: number;
  physicalCores: number;
  speed: number;
  usage: number | number[];
  temperature?: number | string;
  threads: number;
}

interface MemoryInfo {
  total: number;
  free: number;
  used: number;
  usedPercent: number;
  unit: string;
  // Extended info
  active?: number;
  inactive?: number;
  wired?: number;
  compressed?: number;
  cached?: number;
  buffers?: number;
  available?: number;
  swap?: {
    total: number;
    used: number;
    free: number;
  };
}

interface DiskInfo {
  filesystem: string;
  size: string;
  used: string;
  available: string;
  usedPercent: string;
  mountpoint: string;
}

// Helpers
function formatUptime(seconds: number): string {
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);

  const parts = [];
  if (days > 0) parts.push(`${days}d`);
  if (hours > 0) parts.push(`${hours}h`);
  if (minutes > 0) parts.push(`${minutes}m`);

  return parts.join(" ") || "< 1m";
}

function convertBytes(bytes: number, unit: MemoryUnit): number {
  switch (unit) {
    case "kb": return Math.round(bytes / 1024);
    case "mb": return Math.round(bytes / 1024 / 1024);
    case "gb": return Math.round((bytes / 1024 / 1024 / 1024) * 100) / 100;
    default: return bytes;
  }
}

function getCpuUsage(): Promise<number[]> {
  return new Promise((resolve) => {
    const cpus1 = os.cpus();

    setTimeout(() => {
      const cpus2 = os.cpus();
      const usage = cpus2.map((cpu, i) => {
        const cpu1 = cpus1[i];
        const total1 = Object.values(cpu1.times).reduce((a, b) => a + b, 0);
        const total2 = Object.values(cpu.times).reduce((a, b) => a + b, 0);
        const idle1 = cpu1.times.idle;
        const idle2 = cpu.times.idle;

        const totalDiff = total2 - total1;
        const idleDiff = idle2 - idle1;

        return Math.round((1 - idleDiff / totalDiff) * 100);
      });
      resolve(usage);
    }, 100);
  });
}

// Tools
export async function systemInfoTool(): Promise<SystemInfo> {
  const user = os.userInfo();
  const platform = os.platform();

  let kernel = os.release();
  try {
    if (platform === "darwin" || platform === "linux") {
      kernel = execSync("uname -r", { encoding: "utf-8" }).trim();
    } else if (platform === "win32") {
      const ver = execSync("ver", { encoding: "utf-8" }).trim();
      kernel = ver || os.release();
    }
  } catch {
    kernel = os.release();
  }

  return {
    hostname: os.hostname(),
    platform: os.platform(),
    arch: os.arch(),
    osType: os.type(),
    osRelease: os.release(),
    kernel,
    uptime: formatUptime(os.uptime()),
    userInfo: {
      username: user.username,
      homedir: user.homedir,
      shell: user.shell,
    },
  };
}

export async function cpuUsageTool(args: z.infer<typeof cpuUsageSchema>): Promise<CpuInfo> {
  const cpus = os.cpus();
  const usage = await getCpuUsage();
  const platform = os.platform();

  // Get physical cores
  let physicalCores = cpus.length;
  try {
    if (platform === "darwin") {
      physicalCores = parseInt(execSync("sysctl -n hw.physicalcpu", { encoding: "utf-8" }).trim()) || cpus.length;
    } else if (platform === "linux") {
      const cpuInfo = execSync("lscpu 2>/dev/null || cat /proc/cpuinfo", { encoding: "utf-8" });
      const match = cpuInfo.match(/Core\(s\) per socket:\s*(\d+)/);
      const socketsMatch = cpuInfo.match(/Socket\(s\):\s*(\d+)/);
      if (match && socketsMatch) {
        physicalCores = parseInt(match[1]) * parseInt(socketsMatch[1]);
      }
    }
  } catch {
    physicalCores = cpus.length;
  }

  // Get temperature
  let temperature: number | string | undefined;
  try {
    if (platform === "darwin") {
      // macOS: try powermetrics (requires sudo) or osx-cpu-temp if available
      try {
        const temp = execSync("which osx-cpu-temp >/dev/null 2>&1 && osx-cpu-temp 2>/dev/null || echo ''", { encoding: "utf-8" }).trim();
        if (temp) {
          temperature = parseFloat(temp) || temp;
        } else {
          temperature = "N/A (requires osx-cpu-temp)";
        }
      } catch {
        temperature = "N/A";
      }
    } else if (platform === "linux") {
      // Linux: read from thermal zone or sensors
      try {
        const temp = execSync("cat /sys/class/thermal/thermal_zone0/temp 2>/dev/null || sensors 2>/dev/null | grep -m1 'Core 0' | awk '{print $3}'", { encoding: "utf-8" }).trim();
        if (temp && !isNaN(parseInt(temp))) {
          temperature = parseInt(temp) > 1000 ? parseInt(temp) / 1000 : parseFloat(temp);
        }
      } catch {
        temperature = "N/A";
      }
    } else if (platform === "win32") {
      try {
        const temp = execSync("wmic /namespace:\\\\root\\wmi PATH MSAcpi_ThermalZoneTemperature get CurrentTemperature /value 2>nul", { encoding: "utf-8" });
        const match = temp.match(/CurrentTemperature=(\d+)/);
        if (match) {
          temperature = (parseInt(match[1]) - 2732) / 10; // Convert from decikelvin
        }
      } catch {
        temperature = "N/A";
      }
    }
  } catch {
    temperature = "N/A";
  }

  // Get total threads
  let threads = 0;
  try {
    if (platform === "darwin") {
      const psOutput = execSync("ps -A -o nlwp= 2>/dev/null | awk '{s+=$1} END {print s}' || echo 0", { encoding: "utf-8" }).trim();
      threads = parseInt(psOutput) || 0;
      if (threads === 0) {
        // Fallback: count from ps
        threads = parseInt(execSync("ps -M | wc -l", { encoding: "utf-8" }).trim()) || 0;
      }
    } else if (platform === "linux") {
      const stat = execSync("cat /proc/stat | grep processes || ps -eo nlwp | tail -n +2 | awk '{s+=$1} END {print s}'", { encoding: "utf-8" }).trim();
      const match = stat.match(/processes\s+(\d+)/);
      threads = match ? parseInt(match[1]) : parseInt(stat) || 0;
    } else if (platform === "win32") {
      const threadCount = execSync("wmic process get ThreadCount /value 2>nul | find /c /v \"\"", { encoding: "utf-8" }).trim();
      threads = parseInt(threadCount) || 0;
    }
  } catch {
    threads = 0;
  }

  return {
    model: cpus[0]?.model || "Unknown",
    cores: cpus.length,
    physicalCores,
    speed: cpus[0]?.speed || 0,
    usage: args.perCore ? usage : Math.round(usage.reduce((a, b) => a + b, 0) / usage.length),
    temperature,
    threads,
  };
}

export async function memoryUsageTool(args: z.infer<typeof memoryUsageSchema>): Promise<MemoryInfo> {
  const total = os.totalmem();
  const free = os.freemem();
  const used = total - free;
  const platform = os.platform();

  const result: MemoryInfo = {
    total: convertBytes(total, args.unit),
    free: convertBytes(free, args.unit),
    used: convertBytes(used, args.unit),
    usedPercent: Math.round((used / total) * 100),
    unit: args.unit.toUpperCase(),
  };

  try {
    if (platform === "darwin") {
      // macOS: use vm_stat for detailed memory info
      const vmStat = execSync("vm_stat", { encoding: "utf-8" });
      const pageSize = 16384; // Apple Silicon uses 16KB pages

      const parseVmStat = (key: string): number => {
        const match = vmStat.match(new RegExp(`${key}:\\s+(\\d+)`));
        return match ? parseInt(match[1]) * pageSize : 0;
      };

      result.active = convertBytes(parseVmStat("Pages active"), args.unit);
      result.inactive = convertBytes(parseVmStat("Pages inactive"), args.unit);
      result.wired = convertBytes(parseVmStat("Pages wired down"), args.unit);
      result.compressed = convertBytes(parseVmStat("Pages occupied by compressor"), args.unit);
      result.cached = convertBytes(parseVmStat("File-backed pages"), args.unit);

      // Available = free + inactive + cached (memory that can be reclaimed)
      const availableBytes = os.freemem() + parseVmStat("Pages inactive") + parseVmStat("File-backed pages");
      result.available = convertBytes(availableBytes, args.unit);

      // Swap info from sysctl
      try {
        const swapUsage = execSync("sysctl -n vm.swapusage", { encoding: "utf-8" });
        const swapMatch = swapUsage.match(/total = ([\d.]+)M\s+used = ([\d.]+)M\s+free = ([\d.]+)M/);
        if (swapMatch) {
          result.swap = {
            total: convertBytes(parseFloat(swapMatch[1]) * 1024 * 1024, args.unit),
            used: convertBytes(parseFloat(swapMatch[2]) * 1024 * 1024, args.unit),
            free: convertBytes(parseFloat(swapMatch[3]) * 1024 * 1024, args.unit),
          };
        }
      } catch {
        // Swap info not available
      }

    } else if (platform === "linux") {
      // Linux: parse /proc/meminfo
      const meminfo = execSync("cat /proc/meminfo", { encoding: "utf-8" });

      const parseMeminfo = (key: string): number => {
        const match = meminfo.match(new RegExp(`${key}:\\s+(\\d+)\\s+kB`));
        return match ? parseInt(match[1]) * 1024 : 0;
      };

      result.available = convertBytes(parseMeminfo("MemAvailable"), args.unit);
      result.buffers = convertBytes(parseMeminfo("Buffers"), args.unit);
      result.cached = convertBytes(parseMeminfo("Cached"), args.unit);
      result.active = convertBytes(parseMeminfo("Active"), args.unit);
      result.inactive = convertBytes(parseMeminfo("Inactive"), args.unit);

      const swapTotal = parseMeminfo("SwapTotal");
      const swapFree = parseMeminfo("SwapFree");
      if (swapTotal > 0) {
        result.swap = {
          total: convertBytes(swapTotal, args.unit),
          used: convertBytes(swapTotal - swapFree, args.unit),
          free: convertBytes(swapFree, args.unit),
        };
      }

    } else if (platform === "win32") {
      // Windows: use wmic for memory info
      try {
        const wmicMem = execSync("wmic OS get FreePhysicalMemory,TotalVisibleMemorySize /value", { encoding: "utf-8" });
        const wmicPageFile = execSync("wmic pagefile get AllocatedBaseSize,CurrentUsage /value", { encoding: "utf-8" });

        const availMatch = wmicMem.match(/FreePhysicalMemory=(\d+)/);
        if (availMatch) {
          result.available = convertBytes(parseInt(availMatch[1]) * 1024, args.unit);
        }

        const pageAllocMatch = wmicPageFile.match(/AllocatedBaseSize=(\d+)/);
        const pageUsageMatch = wmicPageFile.match(/CurrentUsage=(\d+)/);
        if (pageAllocMatch && pageUsageMatch) {
          const pageTotal = parseInt(pageAllocMatch[1]) * 1024 * 1024;
          const pageUsed = parseInt(pageUsageMatch[1]) * 1024 * 1024;
          result.swap = {
            total: convertBytes(pageTotal, args.unit),
            used: convertBytes(pageUsed, args.unit),
            free: convertBytes(pageTotal - pageUsed, args.unit),
          };
        }
      } catch {
        // Windows extended info not available
      }
    }
  } catch {
    // Extended info not available, return basic info
  }

  return result;
}

export async function diskUsageTool(args: z.infer<typeof diskUsageSchema>): Promise<DiskInfo[]> {
  const platform = os.platform();

  try {
    if (platform === "win32") {
      const output = execSync("wmic logicaldisk get size,freespace,caption", { encoding: "utf-8" });
      const lines = output.trim().split("\n").slice(1);

      return lines
        .filter(line => line.trim())
        .map(line => {
          const parts = line.trim().split(/\s+/);
          const caption = parts[0];
          const freeSpace = parseInt(parts[1]) || 0;
          const size = parseInt(parts[2]) || 0;
          const used = size - freeSpace;
          const usedPercent = size > 0 ? Math.round((used / size) * 100) : 0;

          return {
            filesystem: caption,
            size: `${Math.round(size / 1024 / 1024 / 1024)}G`,
            used: `${Math.round(used / 1024 / 1024 / 1024)}G`,
            available: `${Math.round(freeSpace / 1024 / 1024 / 1024)}G`,
            usedPercent: `${usedPercent}%`,
            mountpoint: caption,
          };
        });
    } else {
      // Unix: use df with -h for human readable
      // If allDisks, show all mounted filesystems; otherwise just the specified path
      const dfCommand = args.allDisks
        ? "df -Ph 2>/dev/null | grep -v '^Filesystem' | grep -E '^/dev/'"
        : `df -Ph "${args.path}" 2>/dev/null`;

      const output = execSync(dfCommand, { encoding: "utf-8" });
      const lines = output.trim().split("\n");

      // Skip header line only if it exists (single path query includes it)
      const dataLines = args.allDisks ? lines : lines.slice(1);

      return dataLines
        .filter(line => line.trim() && line.startsWith("/dev/"))
        .map(line => {
          // df -P ensures POSIX output format with predictable columns
          const parts = line.split(/\s+/);
          return {
            filesystem: parts[0],
            size: parts[1],
            used: parts[2],
            available: parts[3],
            usedPercent: parts[4],
            mountpoint: parts.slice(5).join(" "),
          };
        });
    }
  } catch (error) {
    throw new Error(`Failed to get disk usage: ${error}`);
  }
}


////////////asad////////////////

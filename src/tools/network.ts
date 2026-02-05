import { z } from "zod";
import { execSync } from "child_process";
import * as os from "os";

// Schema
export const networkInfoSchema = z.object({
  includePublicIP: z.boolean().optional().default(false),
});

// Types
interface NetworkInterface {
  name: string;
  ip: string;
  mac: string;
  status: "up" | "down";
  type: "ethernet" | "wifi" | "loopback" | "virtual" | "unknown";
  bytesIn?: number;
  bytesOut?: number;
}

interface NetworkInfo {
  interfaces: NetworkInterface[];
  defaultGateway: string | null;
  dns: string[];
  publicIP?: string;
}

// Helpers
function getInterfaceType(name: string): NetworkInterface["type"] {
  const lowerName = name.toLowerCase();
  if (lowerName === "lo" || lowerName === "lo0" || lowerName.includes("loopback")) {
    return "loopback";
  }
  if (lowerName.startsWith("en") || lowerName.startsWith("eth")) {
    return "ethernet";
  }
  if (lowerName.includes("wlan") || lowerName.includes("wifi") || lowerName.includes("wi-fi")) {
    return "wifi";
  }
  if (lowerName.startsWith("veth") || lowerName.startsWith("docker") || lowerName.startsWith("br-") || lowerName.includes("virtual")) {
    return "virtual";
  }
  return "unknown";
}

function formatBytes(bytes: number): number {
  return Math.round(bytes / 1024 / 1024); // Return in MB
}

export async function networkInfoTool(args: z.infer<typeof networkInfoSchema>): Promise<NetworkInfo> {
  const platform = os.platform();
  const interfaces: NetworkInterface[] = [];
  let defaultGateway: string | null = null;
  let dns: string[] = [];
  let publicIP: string | undefined;

  // Get interfaces from Node.js os module
  const nodeInterfaces = os.networkInterfaces();

  for (const [name, addrs] of Object.entries(nodeInterfaces)) {
    if (!addrs) continue;

    // Find IPv4 address
    const ipv4 = addrs.find(a => a.family === "IPv4");
    if (!ipv4) continue;

    const iface: NetworkInterface = {
      name,
      ip: ipv4.address,
      mac: ipv4.mac || "00:00:00:00:00:00",
      status: "up", // If it's in os.networkInterfaces(), it's up
      type: getInterfaceType(name),
    };

    interfaces.push(iface);
  }

  // Get traffic stats and additional info based on platform
  try {
    if (platform === "darwin") {
      // macOS: Get traffic stats from netstat
      const netstatOutput = execSync("netstat -ib", { encoding: "utf-8" });
      const lines = netstatOutput.trim().split("\n").slice(1);

      for (const line of lines) {
        const parts = line.split(/\s+/);
        const ifaceName = parts[0];
        const iface = interfaces.find(i => i.name === ifaceName);
        if (iface && parts.length >= 10) {
          iface.bytesIn = formatBytes(parseInt(parts[6]) || 0);
          iface.bytesOut = formatBytes(parseInt(parts[9]) || 0);
        }
      }

      // Get default gateway
      try {
        const routeOutput = execSync("route -n get default 2>/dev/null | grep gateway", { encoding: "utf-8" });
        const match = routeOutput.match(/gateway:\s*(\S+)/);
        if (match) {
          defaultGateway = match[1];
        }
      } catch {
        // No default route
      }

      // Get DNS servers
      try {
        const scutilOutput = execSync("scutil --dns 2>/dev/null | grep 'nameserver\\[' | head -5", { encoding: "utf-8" });
        dns = scutilOutput.match(/nameserver\[\d+\]\s*:\s*(\S+)/g)?.map(m => m.split(":")[1]?.trim()).filter(Boolean) as string[] || [];
      } catch {
        // Try resolv.conf fallback
        try {
          const resolvConf = execSync("cat /etc/resolv.conf 2>/dev/null | grep nameserver", { encoding: "utf-8" });
          dns = resolvConf.match(/nameserver\s+(\S+)/g)?.map(m => m.split(/\s+/)[1]).filter(Boolean) || [];
        } catch {
          // No DNS info
        }
      }

    } else if (platform === "linux") {
      // Linux: Get traffic stats from /proc/net/dev or ip
      try {
        const procNetDev = execSync("cat /proc/net/dev", { encoding: "utf-8" });
        const lines = procNetDev.trim().split("\n").slice(2);

        for (const line of lines) {
          const parts = line.trim().split(/[\s:]+/);
          const ifaceName = parts[0];
          const iface = interfaces.find(i => i.name === ifaceName);
          if (iface) {
            iface.bytesIn = formatBytes(parseInt(parts[1]) || 0);
            iface.bytesOut = formatBytes(parseInt(parts[9]) || 0);
          }
        }
      } catch {
        // Stats not available
      }

      // Get default gateway
      try {
        const routeOutput = execSync("ip route | grep default", { encoding: "utf-8" });
        const match = routeOutput.match(/default via (\S+)/);
        if (match) {
          defaultGateway = match[1];
        }
      } catch {
        try {
          const routeOutput = execSync("route -n | grep '^0.0.0.0'", { encoding: "utf-8" });
          const parts = routeOutput.trim().split(/\s+/);
          defaultGateway = parts[1] || null;
        } catch {
          // No default route
        }
      }

      // Get DNS servers
      try {
        // Try systemd-resolve first
        const resolveOutput = execSync("resolvectl status 2>/dev/null | grep 'DNS Servers' | head -1", { encoding: "utf-8" });
        const match = resolveOutput.match(/DNS Servers:\s*(.+)/);
        if (match) {
          dns = match[1].split(/\s+/).filter(Boolean);
        }
      } catch {
        try {
          const resolvConf = execSync("cat /etc/resolv.conf 2>/dev/null | grep nameserver", { encoding: "utf-8" });
          dns = resolvConf.match(/nameserver\s+(\S+)/g)?.map(m => m.split(/\s+/)[1]).filter(Boolean) || [];
        } catch {
          // No DNS info
        }
      }

    } else if (platform === "win32") {
      // Windows
      try {
        // Get traffic stats
        const netstatOutput = execSync("netstat -e", { encoding: "utf-8" });
        const bytesMatch = netstatOutput.match(/Bytes\s+(\d+)\s+(\d+)/);
        if (bytesMatch && interfaces.length > 0) {
          // Apply to first non-loopback interface
          const mainIface = interfaces.find(i => i.type !== "loopback");
          if (mainIface) {
            mainIface.bytesIn = formatBytes(parseInt(bytesMatch[1]) || 0);
            mainIface.bytesOut = formatBytes(parseInt(bytesMatch[2]) || 0);
          }
        }
      } catch {
        // Stats not available
      }

      // Get default gateway
      try {
        const ipconfigOutput = execSync("ipconfig | findstr /i \"Default Gateway\"", { encoding: "utf-8" });
        const match = ipconfigOutput.match(/Default Gateway[.\s]*:\s*(\S+)/);
        if (match && match[1] !== "") {
          defaultGateway = match[1];
        }
      } catch {
        // No default route
      }

      // Get DNS servers
      try {
        const dnsOutput = execSync("ipconfig /all | findstr /i \"DNS Servers\"", { encoding: "utf-8" });
        const matches = dnsOutput.match(/DNS Servers[.\s]*:\s*(\S+)/g);
        if (matches) {
          dns = matches.map(m => m.split(":")[1]?.trim()).filter(Boolean);
        }
      } catch {
        // No DNS info
      }
    }

    // Get public IP if requested
    if (args.includePublicIP) {
      try {
        // Use a simple HTTP request to get public IP
        // Try multiple services in case one is down
        const services = [
          "curl -s --max-time 3 https://api.ipify.org 2>/dev/null",
          "curl -s --max-time 3 https://icanhazip.com 2>/dev/null",
          "curl -s --max-time 3 https://ifconfig.me 2>/dev/null",
        ];

        for (const cmd of services) {
          try {
            const ip = execSync(cmd, { encoding: "utf-8" }).trim();
            if (ip && /^\d+\.\d+\.\d+\.\d+$/.test(ip)) {
              publicIP = ip;
              break;
            }
          } catch {
            continue;
          }
        }

        if (!publicIP) {
          publicIP = "Unable to determine";
        }
      } catch {
        publicIP = "Unable to determine";
      }
    }

  } catch (error) {
    // Continue with basic info
  }

  return {
    interfaces,
    defaultGateway,
    dns,
    ...(args.includePublicIP ? { publicIP } : {}),
  };
}

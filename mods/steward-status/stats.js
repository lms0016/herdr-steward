// CPU, RAM and GPU load of the machine Herdr runs on. No "herdr" or "gpui-*"
// imports, so Node can load this file directly in tests.

// One pwsh run reads everything, printed as one JSON line. The processor
// counter is the one Task Manager shows (% Processor Utility); nvidia-smi is
// skipped when the machine has no NVIDIA driver. The first run after boot can
// take tens of seconds while Windows loads the performance counter classes.
export const STATS_SCRIPT = [
  "$ErrorActionPreference = 'Stop'",
  "$os = Get-CimInstance Win32_OperatingSystem -Property FreePhysicalMemory,TotalVisibleMemorySize",
  "$cpu = (Get-CimInstance Win32_PerfFormattedData_Counters_ProcessorInformation -Filter \"Name='_Total'\" -Property PercentProcessorUtility).PercentProcessorUtility",
  "$gpu = $null",
  "if (Get-Command nvidia-smi -ErrorAction SilentlyContinue) { $gpu = nvidia-smi --query-gpu=utilization.gpu,memory.used,memory.total --format=csv,noheader,nounits | Select-Object -First 1 }",
  "@{ cpu = $cpu; free_kb = $os.FreePhysicalMemory; total_kb = $os.TotalVisibleMemorySize; gpu = $gpu } | ConvertTo-Json -Compress",
].join("; ");

// The macOS reading, printed in the same JSON shape. CPU is the second `top` sample (the first
// one covers the time since boot). Used memory is what Activity Monitor calls Memory Used:
// app memory (anonymous minus purgeable) plus wired plus compressed. No GPU counters.
export const MAC_STATS_SCRIPT = [
  "total=$(sysctl -n hw.memsize) || exit 1",
  "cpu=$(top -l 2 -n 0 -s 1 | awk '/^CPU usage/ { idle = $7 } END { sub(\"%\", \"\", idle); print 100 - idle }')",
  "vm_stat | awk -v total=\"$total\" -v cpu=\"$cpu\" '" +
    "/page size of/ { ps = $8 } /^Anonymous pages/ { anon = $3 } /^Pages purgeable/ { purge = $3 } " +
    "/^Pages wired down/ { wired = $4 } /^Pages occupied by compressor/ { comp = $5 } " +
    "END { used = (anon - purge + wired + comp) * ps; " +
    "printf \"{\\\"cpu\\\":%s,\\\"free_kb\\\":%d,\\\"total_kb\\\":%d,\\\"gpu\\\":null}\\n\", cpu, (total - used) / 1024, total / 1024 }'",
].join("\n");

// How to take one reading on this platform, or null where there is none (Linux for now).
// The first Windows run after boot loads the counter classes and can take ~40 s.
export function statsCommand(platform) {
  if (platform === "windows") return { cmd: "pwsh", args: ["-NoProfile", "-NonInteractive", "-Command", STATS_SCRIPT], timeout: 60000 };
  if (platform === "macos") return { cmd: "/bin/sh", args: ["-c", MAC_STATS_SCRIPT], timeout: 30000 };
  return null;
}

const num = (v) => (typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN);
const pct = (v) => Math.max(0, Math.min(100, Math.round(v)));

// The script's JSON -> { cpu, ram: {used, total}, gpu: {util, used, total} | null }
// with percentages 0..100 and sizes in GiB, or null when it cannot be read.
export function parseStats(stdout) {
  let o;
  try {
    o = JSON.parse(stdout);
  } catch {
    return null;
  }
  const cpu = num(o?.cpu);
  const free = num(o?.free_kb);
  const total = num(o?.total_kb);
  if (![cpu, free, total].every(Number.isFinite) || total <= 0) return null;
  const KB_PER_GIB = 1024 * 1024;
  let gpu = null;
  if (typeof o.gpu === "string") {
    // "9, 3478, 4096": utilization %, memory used MiB, memory total MiB
    const [util, used, all] = o.gpu.split(",").map(num);
    if ([util, used, all].every(Number.isFinite) && all > 0) {
      gpu = { util: pct(util), used: used / 1024, total: all / 1024 };
    }
  }
  return {
    cpu: pct(cpu),
    ram: { used: (total - free) / KB_PER_GIB, total: total / KB_PER_GIB },
    gpu,
  };
}

// Labels for the status line, e.g. "CPU 13%", "RAM 26.1/47.9G".
export function statsLabels(s) {
  const gb = (used, total) => `${used.toFixed(1)}/${total.toFixed(1)}G`;
  const out = [
    { key: "cpu", text: `CPU ${s.cpu}%`, load: s.cpu },
    { key: "ram", text: `RAM ${gb(s.ram.used, s.ram.total)}`, load: (100 * s.ram.used) / s.ram.total },
  ];
  if (s.gpu) {
    out.push({ key: "gpu", text: `GPU ${s.gpu.util}%`, load: s.gpu.util });
    out.push({ key: "vram", text: `VRAM ${gb(s.gpu.used, s.gpu.total)}`, load: (100 * s.gpu.used) / s.gpu.total });
  }
  return out;
}

// How loud a value should look: "high" from 90%, "warm" from 70%.
export function loadLevel(load) {
  if (load >= 90) return "high";
  if (load >= 70) return "warm";
  return "normal";
}

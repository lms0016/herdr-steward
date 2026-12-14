// Pure decisions for snip: file names, quoting, which terminal, which program, what happened.

const pad = (n) => String(n).padStart(2, "0");

/** "YYYY-MM-DD-HHMMSS.png" in local time. */
export function shotName(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}-` +
    `${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}.png`;
}

/** Quote a path the way a file dropped on a terminal would be, so it stays one argument. */
export function quotePath(path, platform) {
  if (platform === "windows") return /[\s&()^;,']/.test(path) ? `"${path}"` : path;
  if (/^[\w.\/@%+=:,~-]+$/.test(path)) return path;
  return `'${path.replace(/'/g, `'\\''`)}'`;
}

/** The terminal to paste into, and the machine it lives on (null: this one). */
export function targetOf(focused, spaces) {
  if (!focused?.terminal) return { error: "no-terminal" };
  const machine = spaces.find((s) => s.id === focused.space)?.machine ?? null;
  return { terminal: focused.terminal, machine };
}

/** The address `hc put` takes for a terminal on another machine: `machine/t7`. */
export function putAddress({ terminal, machine }) {
  return terminal.includes("/") ? terminal : `${machine}/${terminal}`;
}

/** Where `hc put --json` says the file landed, or null if it did not. */
export function landedPath(stdout) {
  try {
    const path = JSON.parse(stdout)?.path;
    return typeof path === "string" && path ? path : null;
  } catch {
    return null;
  }
}

/** How to quote a path on the machine it names: a drive or UNC path is Windows. */
export function pathPlatform(path) {
  return /^([A-Za-z]:[\\/]|\\\\)/.test(path) ? "windows" : "unix";
}

// A pwsh single-quoted string; pwsh also closes strings on the typographic quotes.
const psQuote = (s) => `'${String(s).replace(/['‘’‚‛]/g, (c) => c + c)}'`;

/**
 * Windows: the Snipping Tool boxes, then puts the picture on the clipboard.
 * Measured on Windows 11 (Snipping Tool 11.2610, 2026-12-08, normal and elevated):
 * - the box is a window of a SnippingTool process; a fresh SnippingTool process
 *   only hands the request to one already running, so watch windows, not ids;
 * - Esc closes the window and leaves the clipboard alone, the process stays;
 * - after a box the picture reaches the clipboard up to ~1 s after the window closes.
 * So: a new image on the clipboard is the shot; no window for 2 s after one was
 * shown is a cancel. Either way exit 0, and only a shot leaves `file` behind.
 * The text the clipboard held is put back, as on macOS, where nothing touches it.
 * No double quotes: the script travels as one command-line argument.
 *
 * Speed: the box is asked for first and the clipboard set up while it opens
 * (~0.5 s), since loading Forms and compiling the P/Invoke take ~0.4 s in
 * Windows PowerShell 5.1 (pwsh 7 took 1.4-1.9 s for the same, 2026-12-08).
 * If that setup were ever slower than opening the box and boxing, the shot
 * would read as a cancel: nothing pasted, the file not written.
 */
function snippingToolScript(file) {
  return [
    "[Console]::OutputEncoding = [Text.Encoding]::UTF8",
    "$ErrorActionPreference = 'Stop'",
    "try {",
    "  $t = [Diagnostics.Stopwatch]::StartNew()",
    "  Start-Process 'ms-screenclip:'",
    "  Add-Type -AssemblyName System.Windows.Forms",
    "  $u = Add-Type -MemberDefinition ('[DllImport({0}user32.dll{0})] public static extern uint GetClipboardSequenceNumber();' -f [char]34) -Name SnipClip -Namespace HerdrSteward -PassThru",
    "  $cb = [Windows.Forms.Clipboard]",
    "  $seq = $u::GetClipboardSequenceNumber()",
    "  $text = $null; try { if ($cb::ContainsText()) { $text = $cb::GetText() } } catch {}",
    "  $shown = $false; $hiddenAt = $null; $img = $null",
    "  while ($t.Elapsed.TotalSeconds -lt 120) {",
    "    $now = $u::GetClipboardSequenceNumber()",
    "    if ($now -ne $seq) {",
    "      try { if ($cb::ContainsImage()) { $img = $cb::GetImage() }; $seq = $now } catch {}",
    "      if ($img) { break }",
    "    }",
    "    $open = @(Get-Process SnippingTool -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 }).Count -gt 0",
    "    if ($open) { $shown = $true; $hiddenAt = $null }",
    "    elseif ($shown -and $null -eq $hiddenAt) { $hiddenAt = $t.ElapsedMilliseconds }",
    "    if ($null -ne $hiddenAt -and $t.ElapsedMilliseconds - $hiddenAt -gt 2000) { break }",
    "    Start-Sleep -Milliseconds 100",
    "  }",
    "  if (-not $img) { exit 0 }",
    `  $img.Save(${psQuote(file)}, [Drawing.Imaging.ImageFormat]::Png)`,
    "  if ($text) { foreach ($i in 1..5) { try { $cb::SetText($text); break } catch { Start-Sleep -Milliseconds 100 } } }",
    "  exit 0",
    "} catch { [Console]::Error.WriteLine($_.Exception.Message); exit 2 }",
  ].join("\n");
}

/** The program that lets the person box part of the screen and saves it to `file`. */
export function captureCommand(platform, file) {
  if (platform === "macos") return { command: "screencapture", args: ["-i", "-s", file] };
  if (platform === "windows") {
    return { command: "powershell.exe", args: ["-NoProfile", "-NonInteractive", "-Command", snippingToolScript(file)] };
  }
  return null;
}

/**
 * What the capture amounted to. Esc made screencapture exit 1 once and 0 once
 * (measured in Herdr, 2026-12-07), so no file after 0 or 1 is a quiet cancel.
 * Missing Screen Recording permission may look the same; the README covers it.
 */
export function outcome({ code, hasFile }) {
  if (hasFile) return "ok";
  if (code === 0 || code === 1) return "none";
  return "fail";
}

/**
 * The text to put back on the clipboard after borrowing it for a paste, or null:
 * nothing borrowed, nothing textual to give back, or the person copied something since.
 */
export function giveBack(borrowed, current) {
  if (!borrowed || borrowed.before === undefined || borrowed.before === null) return null;
  return current === borrowed.text ? borrowed.before : null;
}

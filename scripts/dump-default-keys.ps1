# Regenerates mods\steward-settings\default-keys.windows.json: Herdr's default key bindings on Windows
# (macOS: dump-default-keys.sh).
# Run it after every Herdr upgrade and commit the result.
#
# How: in an empty temporary home (no keys.json) Herdr's keys() returns its defaults.
# A throwaway mod throws them as an error from init(), and `herdr-app check` prints it.
# ctrl-alt-shift-escape (app.reset) is left out: it is built in and cannot be rebound.

$ErrorActionPreference = "Stop"

$RepoDir = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$Target = Join-Path $RepoDir "mods\steward-settings\default-keys.windows.json"
$TempHome = Join-Path ([IO.Path]::GetTempPath()) ("herdr-default-keys-" + [Guid]::NewGuid().ToString("N"))
$ModDir = Join-Path $TempHome "mods\dump"
$PreviousHome = $env:HERDR_APP_HOME

try {
    New-Item -ItemType Directory -Force $ModDir | Out-Null
    Set-Content -Path (Join-Path $ModDir "mod.json") -Value '{ "place": "none" }' -Encoding utf8NoBOM
    Set-Content -Path (Join-Path $ModDir "main.js") -Encoding utf8NoBOM -Value @'
import { View, div } from "gpui-kit";
import { keys, updates } from "herdr";
export default class Dump extends View {
  init() { throw new Error("KEYS" + JSON.stringify({ herdr: updates().app.version, keys: keys() }) + "KEYS"); }
  render() { return div(); }
}
'@

    $env:HERDR_APP_HOME = $TempHome
    $output = (& herdr-app check $ModDir 2>&1 | Out-String)
    $match = [regex]::Match($output, 'KEYS(\{.*?\})KEYS', 'Singleline')
    if (-not $match.Success) { throw "herdr-app check did not print the key list:`n$output" }

    # The version comes from the same updates() the Keys page compares against.
    $dump = $match.Groups[1].Value | ConvertFrom-Json
    $version = $dump.herdr
    if (-not $version) { throw "no Herdr version in the dump" }
    $keys = @($dump.keys | Where-Object { $_.keys -ne "ctrl-alt-shift-escape" })

    # Write through node so the JSON matches what the mod's serializer produces.
    $payload = [ordered]@{ herdr = $version; platform = "windows"; keys = $keys } | ConvertTo-Json -Depth 10 -Compress
    $payload | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>require('fs').writeFileSync(process.argv[1],JSON.stringify(JSON.parse(s),null,2)+'\n'))" $Target
    if ($LASTEXITCODE -ne 0) { throw "writing $Target failed" }
    Write-Host "Wrote $($keys.Count) default keys for Herdr $version to $Target"
}
finally {
    $env:HERDR_APP_HOME = $PreviousHome
    if (Test-Path $TempHome) { Remove-Item -Recurse -Force $TempHome }
}

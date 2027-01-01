# One-command installer for blood-blender (Antigravity plugin + side-pane Studio UI + blender.exe)
# Usage:
#   irm https://raw.githubusercontent.com/PRIYAGDEV/blood-blender/main/install.ps1 | iex

$ErrorActionPreference = "Stop"

$repo = "PRIYAGDEV/blood-blender"
$branch = "main"
$rawBase = "https://raw.githubusercontent.com/$repo/$branch"
$releaseUrl = "https://github.com/$repo/releases/latest/download/blender.exe"

$pluginDir = Join-Path $env:USERPROFILE ".gemini\config\plugins\blood-blender"
$binDir = Join-Path $pluginDir "bin"
$mcpDir = Join-Path $pluginDir "mcp-app"
$distDir = Join-Path $mcpDir "dist"
$skillDir = Join-Path $pluginDir "skills\blood-blender"
$assetsDir = Join-Path $pluginDir "assets"

Write-Host "Installing blood-blender plugin into $pluginDir ..." -ForegroundColor Cyan

# Require Node.js for the MCP App stdio bridge.
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    throw "Node.js is required for the Blood Blender MCP App server. Install Node.js 18+ and re-run."
}
if (-not (Get-Command npm -ErrorAction SilentlyContinue)) {
    throw "npm is required to install MCP App runtime dependencies. Install Node.js 18+ and re-run."
}

New-Item -ItemType Directory -Force -Path $binDir, $distDir, $skillDir, $assetsDir | Out-Null

# Download prebuilt blender.exe from the latest GitHub Release.
$binPath = Join-Path $binDir "blender.exe"
Write-Host "Downloading blender.exe from latest release..."
Invoke-WebRequest -Uri $releaseUrl -OutFile $binPath -UseBasicParsing

# Download plugin metadata, skill, logo, and MCP App server + bundled UI.
$files = @(
    @{ url = "$rawBase/plugin/plugin.json"; dst = (Join-Path $pluginDir "plugin.json") }
    @{ url = "$rawBase/plugin/mcp_config.json"; dst = (Join-Path $pluginDir "mcp_config.json") }
    @{ url = "$rawBase/plugin/skills/blood-blender/SKILL.md"; dst = (Join-Path $skillDir "SKILL.md") }
    @{ url = "$rawBase/plugin/assets/logo.svg"; dst = (Join-Path $assetsDir "logo.svg") }
    @{ url = "$rawBase/mcp-app/server.mjs"; dst = (Join-Path $mcpDir "server.mjs") }
    @{ url = "$rawBase/mcp-app/package.json"; dst = (Join-Path $mcpDir "package.json") }
    @{ url = "$rawBase/mcp-app/package-lock.json"; dst = (Join-Path $mcpDir "package-lock.json") }
    @{ url = "$rawBase/mcp-app/dist/viewport.html"; dst = (Join-Path $distDir "viewport.html") }
)

Write-Host "Downloading plugin and side-pane UI files..."
foreach ($f in $files) {
    Invoke-WebRequest -Uri $f.url -OutFile $f.dst -UseBasicParsing
}

# Install runtime dependencies for the MCP server (no devDependencies needed).
Write-Host "Installing MCP server runtime dependencies..."
Push-Location $mcpDir
try {
    npm ci --omit=dev --no-audit --no-fund
    if ($LASTEXITCODE -ne 0) {
        npm install --omit=dev --no-audit --no-fund
    }
    if ($LASTEXITCODE -ne 0) {
        throw "npm install failed with exit code $LASTEXITCODE"
    }
} finally {
    Pop-Location
}

Write-Host ""
Write-Host "Installed blood-blender!" -ForegroundColor Green
Write-Host "  Plugin:  $pluginDir"
Write-Host "  Binary:  $binPath"
Write-Host "  Command: /blood-blender (restart Antigravity if it doesn't appear in autocomplete right away)"
Write-Host "  Panel:   Side pane '+' menu -> Blood Blender"

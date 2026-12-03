param([string]$DataDirectory = (Join-Path $PSScriptRoot 'data'), [int]$Port = 4317, [switch]$NoBrowser)
$ErrorActionPreference = 'Stop'
$secondBrainRoot = $PSScriptRoot
Set-Location -LiteralPath $secondBrainRoot
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw '请先安装 Node.js 22 或更高版本。' }
if (-not (Test-Path -LiteralPath (Join-Path $secondBrainRoot 'node_modules'))) { & npm.cmd ci; if ($LASTEXITCODE -ne 0) { throw '依赖安装失败。' } }
if (-not (Test-Path -LiteralPath (Join-Path $secondBrainRoot 'dist\index.html'))) { & npm.cmd run build; if ($LASTEXITCODE -ne 0) { throw '构建失败。' } }
$secondBrainData = [IO.Path]::GetFullPath($DataDirectory)
$env:SECOND_BRAIN_DATA_DIR = $secondBrainData
$env:PORT = [string]$Port
$secondBrainUrl = "http://127.0.0.1:$Port"
$secondBrainReady = $false
try { $secondBrainInfo = Invoke-RestMethod "$secondBrainUrl/api/info" -TimeoutSec 2; $secondBrainReady = $secondBrainInfo.appId -eq 'course-second-brain' -and [IO.Path]::GetFullPath($secondBrainInfo.directory) -eq $secondBrainData } catch { }
if (-not $secondBrainReady) {
  $secondBrainNode = (Get-Command node).Source
  $secondBrainServer = Join-Path $secondBrainRoot 'server\index.ts'
  Start-Process -FilePath $secondBrainNode -ArgumentList @('--import','tsx',('"' + $secondBrainServer + '"'),'--production') -WorkingDirectory $secondBrainRoot -WindowStyle Hidden -RedirectStandardOutput (Join-Path $secondBrainRoot "server-$Port.stdout.log") -RedirectStandardError (Join-Path $secondBrainRoot "server-$Port.stderr.log") | Out-Null
  for ($secondBrainAttempt = 0; $secondBrainAttempt -lt 30; $secondBrainAttempt++) {
    Start-Sleep -Milliseconds 500
    try { $secondBrainInfo = Invoke-RestMethod "$secondBrainUrl/api/info" -TimeoutSec 1; if ($secondBrainInfo.appId -eq 'course-second-brain' -and [IO.Path]::GetFullPath($secondBrainInfo.directory) -eq $secondBrainData) { $secondBrainReady = $true; break } } catch { }
  }
}
if (-not $secondBrainReady) { throw '服务未能启动，请查看对应端口的 server-*.stderr.log；也可运行 npm run start 查看原因。' }
Write-Host "知序已启动：$secondBrainUrl"
if (-not $NoBrowser) { Start-Process $secondBrainUrl }

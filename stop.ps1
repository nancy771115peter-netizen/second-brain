param([string]$DataDirectory = (Join-Path $PSScriptRoot 'data'), [int]$Port = 4317)
$ErrorActionPreference = 'Stop'
$secondBrainUrl = "http://127.0.0.1:$Port"
$secondBrainInfo = Invoke-RestMethod "$secondBrainUrl/api/info" -TimeoutSec 3
$secondBrainExpectedData = $DataDirectory
if ($secondBrainInfo.appId -ne 'course-second-brain' -or [IO.Path]::GetFullPath($secondBrainInfo.directory) -ne [IO.Path]::GetFullPath($secondBrainExpectedData)) { throw '运行中的服务与当前项目不一致，未停止任何进程。' }
Invoke-RestMethod "$secondBrainUrl/api/shutdown" -Method Post -ContentType 'application/json' -Body '{}' | Out-Null
for ($secondBrainAttempt = 0; $secondBrainAttempt -lt 20; $secondBrainAttempt++) {
  Start-Sleep -Milliseconds 250
  try { Invoke-RestMethod "$secondBrainUrl/api/info" -TimeoutSec 1 | Out-Null } catch { Write-Host '本机服务已停止。已写入磁盘的知识会保留。'; return }
}
throw '服务仍在退出，请检查运行中的请求后重试。'

# Starts the local print inbox server with an OpenAI key that is typed hidden and kept only in this window.
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot

Write-Host ''
Write-Host 'Paste your OpenAI secret key (starts with sk-) and press Enter.' -ForegroundColor Cyan
Write-Host 'Tip: paste with a right mouse click if Ctrl+V does not work. Only * will show.'
$secure = Read-Host -AsSecureString -Prompt 'OpenAI key'
$key = [Net.NetworkCredential]::new('', $secure).Password.Trim()

if (-not $key.StartsWith('sk-') -or $key.Length -lt 40) {
  Write-Host ''
  Write-Host ("This does not look like an OpenAI secret key ({0} characters, starts with sk-: {1})." -f $key.Length, $key.StartsWith('sk-')) -ForegroundColor Red
  Write-Host 'Create one at platform.openai.com > API keys > Create new secret key, copy it, and run this script again.'
  exit 1
}

Write-Host 'Checking the key with OpenAI (no messages are sent)...'
try {
  Invoke-RestMethod -Uri 'https://api.openai.com/v1/models' -Headers @{ Authorization = "Bearer $key" } -TimeoutSec 20 | Out-Null
  Write-Host 'Key accepted.' -ForegroundColor Green
} catch {
  $code = $_.Exception.Response.StatusCode.value__
  if ($code -eq 401) { Write-Host 'OpenAI rejected this key (401). Create a new secret key and try again.' -ForegroundColor Red }
  else { Write-Host "Could not verify the key (status: $code). Check your internet connection." -ForegroundColor Red }
  exit 1
}

$env:OPENAI_API_KEY = $key
Remove-Variable key, secure

$server = Start-Process -FilePath 'node' -ArgumentList 'server.mjs' -NoNewWindow -PassThru
Start-Sleep -Seconds 2
Start-Process 'http://127.0.0.1:4178'
Write-Host ''
Write-Host 'Server is running at http://127.0.0.1:4178 . Keep this window open; press Ctrl+C to stop.' -ForegroundColor Green
Wait-Process -Id $server.Id

# 클립보드에 복사한 API 키를 읽어 분야 목록을 저장하고, 키는 바로 지운다.
param([switch]$Collect)
Set-Location (Split-Path $PSScriptRoot -Parent)
Write-Host 'GenRank 키 발급 페이지에서 키를 [복사]한 뒤, 이 창에서 Enter만 누르세요.'
[void](Read-Host)
$key = "$(Get-Clipboard -Raw)".Trim()
if ($key -notmatch '^grk_\S+$') {
  Write-Host '클립보드에 키(grk_로 시작)가 없어요. 키를 복사한 뒤 다시 실행해 주세요.'
  return
}
$env:GENRANK_API_KEY = $key
try {
  if ($Collect) { node scripts/collect.mjs } else { node scripts/collect.mjs --list }
} finally {
  Remove-Item Env:GENRANK_API_KEY
  Set-Clipboard -Value ' '
}

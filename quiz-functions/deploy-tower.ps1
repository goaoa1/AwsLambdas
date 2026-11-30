# 시련의 탑 서버 배포 (2026-11-30 — 게임 Docs/퀴즈맵_전투_개편_계획.md §133-1): 첫 돌파 보상 · 계정 기록(TowerBest)
#   StartBattle(TowerFloor → BattleSession.Tower) · FinishBattle(첫 돌파 보상 · TowerBest) · GetBattleRecords(Tower { Best, Floors, Rewards })
#   & C:\Users\inchul\Documents\layers\quiz-functions\deploy-tower.ps1            (SSO 로그인 — 브라우저에서 승인)
#   & C:\Users\inchul\Documents\layers\quiz-functions\deploy-tower.ps1 -Remote    (기기 코드 — 다른 기기(폰)에서 주소를 열어 승인)
param([switch]$Remote, [switch]$SkipLogin)
Set-Location -LiteralPath $PSScriptRoot
if (-not $SkipLogin) {
  if ($Remote) { aws sso login --profile inchul --use-device-code --no-browser } else { aws sso login --profile inchul }
  if ($LASTEXITCODE -ne 0) { Write-Host 'SSO login did not finish - nothing was deployed.'; exit 1 }
}
node build-battle.mjs
if ($LASTEXITCODE -ne 0) { Write-Host 'Build failed - nothing was deployed.'; exit 1 }
node deploy-battle.mjs --only StartBattle,FinishBattle,GetBattleRecords

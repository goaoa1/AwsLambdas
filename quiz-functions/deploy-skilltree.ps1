# 플레이어 스킬 트리 배포 (2026-11-30 — 게임 Docs/스킬_트리_계획.md, 전투 일지 §134): 레벨 · 경험치 · 스킬 트리
#   1) GetSkillTree / LearnSkillNode / ResetSkillTree + 길 (deploy-skilltree.mjs)
#   2) FinishBattle 만 (판 끝 경험치) — deploy-battle.mjs --only FinishBattle
#   & C:\Users\inchul\Documents\layers\quiz-functions\deploy-skilltree.ps1             (SSO 로그인 — 브라우저에서 승인)
#   & C:\Users\inchul\Documents\layers\quiz-functions\deploy-skilltree.ps1 -SkipLogin  (이미 로그인됨)
param([switch]$SkipLogin)
Set-Location -LiteralPath $PSScriptRoot
if (-not $SkipLogin) {
  aws sso login --profile inchul
  if ($LASTEXITCODE -ne 0) { Write-Host 'SSO login did not finish - nothing was deployed.'; exit 1 }
}
node build-skilltree.mjs
if ($LASTEXITCODE -ne 0) { Write-Host 'Skill tree build failed - nothing was deployed.'; exit 1 }
node build-battle.mjs
if ($LASTEXITCODE -ne 0) { Write-Host 'Battle build failed - nothing was deployed.'; exit 1 }
node deploy-skilltree.mjs
if ($LASTEXITCODE -ne 0) { Write-Host 'Skill tree deploy failed - FinishBattle was not touched.'; exit 1 }
node deploy-battle.mjs --only FinishBattle

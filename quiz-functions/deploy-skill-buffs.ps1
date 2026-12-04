# Ally buff skills deploy (game repo Docs/퀴즈맵_전투_개편_계획.md §161, 2026-12-03 — user: "아군 버프 기술 추가"):
#   gearCatalog.ts SKILL_IDS now also has 'rally' (투지) and 'shield' (수호막), so EquipGear accepts them and GetGear lists them.
#   Only the gear Lambdas are rebuilt and redeployed (GetGear / EquipGear / LevelSkill / BuyGear + routes + device guard, deploy-gear.mjs).
#   FinishBattle is NOT touched (battle rewards do not read SKILL_IDS).
#   AWS SSO login (approve in the browser), then build + deploy if the login worked.
#   & C:\Users\inchul\Documents\layers\quiz-functions\deploy-skill-buffs.ps1
Set-Location -LiteralPath $PSScriptRoot
aws sso login --profile inchul
if ($LASTEXITCODE -ne 0) { Write-Host 'SSO login did not finish - nothing was deployed.'; exit 1 }
node build-gear.mjs
if ($LASTEXITCODE -ne 0) { Write-Host 'Gear build failed - nothing was deployed.'; exit 1 }
node deploy-gear.mjs
if ($LASTEXITCODE -ne 0) { Write-Host 'Gear deploy failed.'; exit 1 }
Write-Host 'Gear Lambdas deployed with rally + shield.'

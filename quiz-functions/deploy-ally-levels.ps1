# Ally levels (game repo Docs/퀴즈맵_전투_개편_계획.md §162, 2026-12-03 — user: "아군 캐릭터들에도 레벨이랑 스탯 개념 넣자" -> "동료마다 경험치")
# + ally buff skills (§161 — rally / shield in gearCatalog.ts SKILL_IDS; same gear Lambdas, so this script replaces deploy-skill-buffs.ps1):
#   allyLevel.ts (new): PlayerResources.AllyXp { Char_00N: xp }, levels 1-30 on the player XP curve.
#   finishBattle.ts: the request's Party -> each brought ally gains this battle's XP (trusted battles only) -> Summary.Allies;
#     the ally share of the damage check grows with the brought allies' top level (allyDamageMul).
#   gearStore.ts: every gear answer (GetGear / EquipGear / LevelSkill / BuyGear) carries Allies { Level, Xp, Into, Need } + AllyMaxLevel.
#   AWS SSO login (approve in the browser), then build + deploy if the login worked.
#   & C:\Users\inchul\Documents\layers\quiz-functions\deploy-ally-levels.ps1
Set-Location -LiteralPath $PSScriptRoot
aws sso login --profile inchul
if ($LASTEXITCODE -ne 0) { Write-Host 'SSO login did not finish - nothing was deployed.'; exit 1 }
node build-gear.mjs
if ($LASTEXITCODE -ne 0) { Write-Host 'Gear build failed - nothing was deployed.'; exit 1 }
node deploy-gear.mjs
if ($LASTEXITCODE -ne 0) { Write-Host 'Gear deploy failed.'; exit 1 }
node build-battle.mjs
if ($LASTEXITCODE -ne 0) { Write-Host 'Battle build failed - FinishBattle was not deployed (the gear Lambdas are live).'; exit 1 }
node deploy-battle.mjs --only FinishBattle
if ($LASTEXITCODE -ne 0) { Write-Host 'FinishBattle deploy failed (the gear Lambdas are live).'; exit 1 }
Write-Host 'Deployed: gear Lambdas (rally + shield, ally levels) and FinishBattle (ally XP).'

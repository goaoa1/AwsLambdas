# Career 'skill' tab server deploy (2026-11-28 — game repo Docs/시스템_정리_콘텐츠_아이디어.md, '실력이 보이는 숫자'):
#   store the time of each correct answer per question (PlayerQuestionStats T_ / N_) and return it from GET /get-question-stats.
#   AWS SSO login (approve in the browser), then build + deploy if the login worked.
#   1) ProcessQuestionAnswer + GetQuestionStats code (deploy-skill-stats.mjs, device guard re-wrapped)
#   2) FinishBattle only (battle answers carry Ms too)
#   & C:\Users\inchul\Documents\layers\quiz-functions\deploy-skill-stats.ps1
Set-Location -LiteralPath $PSScriptRoot
aws sso login --profile inchul
if ($LASTEXITCODE -ne 0) { Write-Host 'SSO login did not finish - nothing was deployed.'; exit 1 }
node build-question-stats.mjs
if ($LASTEXITCODE -ne 0) { Write-Host 'Question-stats build failed - nothing was deployed.'; exit 1 }
node build-battle.mjs
if ($LASTEXITCODE -ne 0) { Write-Host 'Battle build failed - nothing was deployed.'; exit 1 }
node deploy-skill-stats.mjs
if ($LASTEXITCODE -ne 0) { Write-Host 'Stats deploy failed - FinishBattle was not touched.'; exit 1 }
node deploy-battle.mjs --only FinishBattle
if ($LASTEXITCODE -ne 0) { Write-Host 'FinishBattle deploy failed.'; exit 1 }
Write-Host 'Done - ProcessQuestionAnswer, GetQuestionStats, FinishBattle store answer times.'

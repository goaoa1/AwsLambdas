// ========================================
// deploy-skill-stats.mjs - 커리어 '실력' 탭 서버 (2026-11-28, 게임 저장소 Docs/시스템_정리_콘텐츠_아이디어.md '실력이 보이는 숫자')
//   맞힌 답의 시간(PlayerQuestionStats T_<문제ID> 합 ms · N_<문제ID> 수)을 쌓고 GET /get-question-stats 가 돌려준다 — 코드만 갱신.
//   테이블 · 역할 · 길은 그대로 (2026-11-09 deploy-question-stats.mjs 가 만든 것 — 같은 테이블에 속성만 더함, 권한 바뀜 없음)
//   먼저:  node build-question-stats.mjs   (dist-question-stats/processQuestionAnswer.zip · getQuestionStats.zip)
//   실행:  node deploy-skill-stats.mjs [--dry]
//   1. ProcessQuestionAnswer · GetQuestionStats 코드 갱신
//   2. 기기 검사 다시 끼우기 (wrap-device-guard.mjs --only ProcessQuestionAnswer,GetQuestionStats)
//   전투 판 끝(FinishBattle)은 build-battle.mjs 뒤 deploy-battle.mjs --only FinishBattle — 한 번에: deploy-skill-stats.ps1
// ========================================
import { execSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const PROFILE = 'inchul';
const REGION = 'ap-northeast-2';
const DRY = process.argv.includes('--dry');
const UPDATED = [
  { zip: 'processQuestionAnswer', fn: 'ProcessQuestionAnswer' },
  { zip: 'getQuestionStats', fn: 'GetQuestionStats' },
];

function aws(args, { json = true } = {}) {
  const cmd = `aws ${args} --profile ${PROFILE} --region ${REGION}${json ? ' --output json' : ''}`;
  console.log(`$ ${cmd}`);
  if (DRY) return null;
  const out = execSync(cmd, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  return json && out.trim() ? JSON.parse(out) : out;
}
function fileb(zip) {
  const p = resolve('dist-question-stats', `${zip}.zip`);
  if (!existsSync(p)) throw new Error(`${p} 가 없습니다. 먼저 node build-question-stats.mjs 를 실행하세요.`);
  return `fileb://${p.replace(/\\/g, '/')}`;
}

for (const { zip, fn } of UPDATED) {
  aws(`lambda update-function-code --function-name ${fn} --zip-file ${fileb(zip)}`);
  aws(`lambda wait function-updated-v2 --function-name ${fn}`, { json: false });
}
const all = UPDATED.map((r) => r.fn).join(',');
if (DRY) console.log(`(dry) node wrap-device-guard.mjs --only ${all}`);
else execSync(`node wrap-device-guard.mjs --only ${all}`, { stdio: 'inherit' });
console.log(DRY ? 'dry run done' : `완료 — ${all} (맞힌 답 시간 T_ · N_)`);

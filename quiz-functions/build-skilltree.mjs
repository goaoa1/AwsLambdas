// ========================================
// build-skilltree.mjs - 플레이어 스킬 트리 Lambda 묶기 (2026-11-30 — 게임 저장소 Docs/스킬_트리_계획.md, 전투 일지 §134)
//   node build-skilltree.mjs → dist-skilltree/<name>.zip
//   (FinishBattle 의 경험치는 build-battle.mjs 가 묶는다 — playerLevel.ts · skillTreeStore.ts 를 같이 넣음)
// ========================================
import { build } from 'esbuild';
import { execSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

export const SKILL_TREE_FUNCTIONS = ['getSkillTree', 'learnSkillNode', 'resetSkillTree'];
const outRoot = 'dist-skilltree';
rmSync(outRoot, { recursive: true, force: true });
mkdirSync(outRoot, { recursive: true });

for (const name of SKILL_TREE_FUNCTIONS) {
  const dir = join(outRoot, name);
  mkdirSync(dir, { recursive: true });
  await build({
    entryPoints: [`${name}.ts`],
    bundle: true,
    platform: 'node',
    target: 'node20',
    format: 'esm',
    outfile: join(dir, 'index.mjs'),
    external: ['quiz-utils/*', '@aws-sdk/*', '@aws-lambda-powertools/*', '@middy/*'],
    logLevel: 'warning',
  });
  execSync(`C:/Windows/System32/tar.exe -a -c -f ${name}.zip -C ${name} index.mjs`, { cwd: outRoot, stdio: 'inherit' });
  console.log(`built ${outRoot}/${name}.zip`);
}
console.log('done');

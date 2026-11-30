// ========================================
// playerLevel.ts - 플레이어(계정) 레벨 · 경험치 · 스킬 포인트 (2026-11-30 — 게임 저장소 Docs/스킬_트리_계획.md, 전투 일지 §134)
//   보관: PlayerResources.PlayerXp (쌓인 경험치 하나 — 레벨 · 포인트는 여기서 셈한다)
//   경험치는 finish-battle 이 믿을 수 있는 판에만 준다. 숫자는 이 파일만 고친다(다시 배포).
// ========================================

export const MAX_LEVEL = 30;
export const BONUS_POINT_LEVELS = [10, 20, 30]; // 이 레벨에 오르면 포인트 하나 더
export const TOWER_XP_PER_FLOOR = 30; // 시련의 탑 첫 돌파: 층 × 30

/** 지금 레벨에서 다음 레벨까지 (Lv1 → 2: 100 · Lv10 → 11: 460) */
export function xpToNext(level: number): number {
  return 60 + 40 * level;
}

export interface LevelInfo {
  Level: number;
  Xp: number; // 쌓인 경험치
  Into: number; // 이 레벨에서 모은 것
  Need: number; // 이 레벨에서 다음까지 (최대 레벨이면 0)
  Points: number; // 받은 스킬 포인트 모두
}

/** 레벨 업마다 1 + BONUS_POINT_LEVELS 마다 1 */
export function pointsForLevel(level: number): number {
  const lv = Math.max(1, Math.min(MAX_LEVEL, Math.floor(level)));
  return lv - 1 + BONUS_POINT_LEVELS.filter((b) => lv >= b).length;
}

export function levelInfo(xpRaw: number): LevelInfo {
  const xp = Math.max(0, Math.floor(Number(xpRaw) || 0));
  let level = 1;
  let left = xp;
  while (level < MAX_LEVEL && left >= xpToNext(level)) {
    left -= xpToNext(level);
    level++;
  }
  const need = level >= MAX_LEVEL ? 0 : xpToNext(level);
  return { Level: level, Xp: xp, Into: level >= MAX_LEVEL ? 0 : left, Need: need, Points: pointsForLevel(level) };
}

/** 판 하나의 경험치: (10 + 맞힌 답(최대 60) + 잡은 마물(최대 40)) × (의뢰 완료 1.5) — 믿을 수 없는 판은 0 */
export function battleXp(win: boolean, corrects: number, kills: number, trusted: boolean): number {
  if (!trusted) return 0;
  const base = 10 + Math.min(60, Math.max(0, corrects)) + Math.min(40, Math.max(0, kills));
  return Math.round(base * (win ? 1.5 : 1));
}

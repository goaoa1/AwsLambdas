// ========================================
// towerRules.ts - 시련의 탑 서버 규칙 (2026-11-30 — 게임 저장소 Docs/강한_스테이지_계획.md · Docs/퀴즈맵_전투_개편_계획.md §133-1)
//   사용자: "더 강한 힘이 필요한 스테이지들을 만들자" → "ㄱㄱ" → 첫 돌파 보상 · 계정 기록: "배포"
//   층의 마물 세기(체력 · 빠르기 · 정예)는 기기가 정한다(게임 Content/Battle/Data/stages.json) — 서버는 층 번호 · 가장 높이 깬 층 · 첫 돌파 보상만 본다.
//   입장(start-battle { TowerFloor })은 '깬 층 + 1' 까지만 받아 BattleSession.Tower 에 적고, 끝(finish-battle)은 그 층으로만 셈한다(기기가 끝에서 말하는 층은 믿지 않음).
//   보관: PlayerResources.TowerBest (가장 높이 깬 층, 없으면 0) · TowerBestAt.
//   첫 돌파 보상 = TowerBest 를 넘을 때 한 번 — 층은 차례로만 열리니 층마다 한 번. 숫자는 이 파일만 고친다(다시 배포).
// ========================================

export const TOWER_FLOORS = 15; // 게임 stages.json 의 층 수와 같게

export interface TowerReward {
  Credits: number;
  Items?: Record<string, number>; // 물약(itemCatalog) · 장비(gearCatalog) 아이디 → 수
}

// [층] = 처음 깰 때 한 번. 보스 층(5 · 10 · 15)은 장비 — 이미 MAX_GEAR_COUNT 개 가졌으면 그 대신 크레딧 GEAR_FULL_CREDITS
//   5 층 참나무 지팡이(+20%) · 10 층 별빛 지팡이(+35%, 상점에 없음) · 15 층 공명 목걸이(상점에 없음) — 지팡이 위력은 탑 창의 '내 힘'에 바로 든다
export const TOWER_REWARDS: Record<number, TowerReward> = {
  1: { Credits: 20 },
  2: { Credits: 25, Items: { Item_StaminaS: 1 } },
  3: { Credits: 30 },
  4: { Credits: 35, Items: { Item_StaminaS: 1 } },
  5: { Credits: 60, Items: { Gear_W_Oak: 1 } },
  6: { Credits: 45, Items: { Item_StaminaL: 1 } },
  7: { Credits: 50 },
  8: { Credits: 55, Items: { Item_StaminaL: 1 } },
  9: { Credits: 60 },
  10: { Credits: 120, Items: { Gear_W_Star: 1 } },
  11: { Credits: 70, Items: { Item_StaminaL: 1 } },
  12: { Credits: 75 },
  13: { Credits: 80, Items: { Item_StaminaFull: 1 } },
  14: { Credits: 85 },
  15: { Credits: 200, Items: { Gear_C_Pendant: 1 } },
};
export const GEAR_FULL_CREDITS = 100;
// 첫 돌파로 셀 판: 의뢰 완료 · 믿을 수 있는 판(Suspicious 아님)에 더해 보스를 쓰러뜨렸고(탑 층은 늘 보스를 잡아야 이긴다) 서버가 다시 매긴 맞힌 수가 이만큼은
export const TOWER_MIN_CORRECTS = 5;

/** 요청의 층 번호 (1 ~ TOWER_FLOORS 정수만, 아니면 undefined = 탑이 아닌 판) */
export function parseTowerFloor(v: unknown): number | undefined {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : typeof v === 'number' ? v : NaN;
  return Number.isInteger(n) && n >= 1 && n <= TOWER_FLOORS ? n : undefined;
}

/** 열린 층인가 — 깬 층 + 1 까지 */
export function towerOpen(floor: number, best: number): boolean {
  return floor >= 1 && floor <= TOWER_FLOORS && floor <= Math.max(0, best) + 1;
}

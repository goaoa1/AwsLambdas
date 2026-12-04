// ========================================
// allyLevel.ts - 동료 레벨 · 경험치 (2026-12-03 — 게임 저장소 Docs/퀴즈맵_전투_개편_계획.md §162)
//   사용자: "아군 캐릭터들에도 레벨이랑 스탯 개념 넣자" → 오르는 방식 "동료마다 경험치"
//   보관: PlayerResources.AllyXp { Char_001: 쌓인 경험치 } — 데려간 판(finish-battle 의 Party)에서만, 믿을 수 있는 판이면 그 판의 플레이어 경험치만큼
//   레벨 → 능력치(공격 · 체력 · 방어)는 게임 데이터(waves.json ally_levels)가 정한다. 서버는 레벨만 셈하고, 피해 검증의 동료 몫을 레벨만큼 넓힌다
//   숫자는 이 파일만 고친다(다시 배포 — 게임 waves.json ally_levels.xp 도 같은 곡선으로)
// ========================================
import { DynamoDBClient, UpdateItemCommand } from '@aws-sdk/client-dynamodb';
import { marshall, unmarshall } from '@aws-sdk/util-dynamodb';

export const ALLY_IDS = ['Char_001', 'Char_002', 'Char_003', 'Char_004'] as const;   // 서윤 · 설아 · 다온 · 페니
export const ALLY_MAX_LEVEL = 30;
// 피해 검증(battleRules.suspicious): 동료 공격은 레벨마다 waves.json ally_levels.growth.*.atk 만큼 는다 (가장 큰 값 0.05 — 넉넉히 0.06).
//   게임 데이터의 atk 를 이보다 크게 올리면 여기도 올려 다시 배포한다
export const ALLY_POWER_PER_LEVEL_CAP = 0.06;

const PLAYER_TABLE = 'PlayerResources';
const client = new DynamoDBClient({ region: process.env.REGION || process.env.AWS_REGION });

export function isAllyId(v: unknown): v is string {
  return typeof v === 'string' && (ALLY_IDS as readonly string[]).includes(v);
}

/** 지금 레벨에서 다음 레벨까지 (플레이어 레벨과 같은 곡선 — Lv1 → 2: 100 · Lv10 → 11: 460) */
export function allyXpToNext(level: number): number {
  return 60 + 40 * level;
}

export interface AllyLevelInfo {
  Level: number;
  Xp: number; // 쌓인 경험치
  Into: number; // 이 레벨에서 모은 것
  Need: number; // 이 레벨에서 다음까지 (최대 레벨이면 0)
}

export function allyLevelInfo(xpRaw: unknown): AllyLevelInfo {
  const xp = Math.max(0, Math.floor(Number(xpRaw) || 0));
  let level = 1;
  let left = xp;
  while (level < ALLY_MAX_LEVEL && left >= allyXpToNext(level)) {
    left -= allyXpToNext(level);
    level++;
  }
  const max = level >= ALLY_MAX_LEVEL;
  return { Level: level, Xp: xp, Into: max ? 0 : left, Need: max ? 0 : allyXpToNext(level) };
}

/** 저장된 맵 → 아는 동료만 (없으면 0) */
export function cleanAllyXp(raw: unknown): Record<string, number> {
  const m = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const out: Record<string, number> = {};
  for (const id of ALLY_IDS) out[id] = Math.max(0, Math.floor(Number(m[id]) || 0));
  return out;
}

/** 클라이언트용 { Char_001: { Level, Xp, Into, Need }, … } (get-gear 의 Allies) */
export function toClientAllies(xp: Record<string, number>): Record<string, AllyLevelInfo> {
  const out: Record<string, AllyLevelInfo> = {};
  for (const id of ALLY_IDS) out[id] = allyLevelInfo(xp[id] ?? 0);
  return out;
}

/** finish-battle 의 Party: 아는 동료만 · 겹치지 않게 · 넷까지 (모르는 값은 버린다 — 판 끝은 막지 않는다) */
export function parseParty(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return [...new Set(v.filter(isAllyId))].slice(0, ALLY_IDS.length);
}

/** 피해 검증의 동료 몫 배수: 데려간 동료 중 가장 높은 레벨만큼 (아무도 없으면 1) */
export function allyDamageMul(levels: number[]): number {
  let top = 1;
  for (const l of levels) top = Math.max(top, Math.max(1, Math.min(ALLY_MAX_LEVEL, Math.floor(Number(l)) || 1)));
  return 1 + ALLY_POWER_PER_LEVEL_CAP * (top - 1);
}

export interface AllyXpGain {
  CharacterId: string;
  Gained: number;
  Xp: number;
  Level: number;
  LevelBefore: number;
  LevelUp: boolean;
  Into: number;
  Need: number;
}

/**
 * 데려간 동료마다 경험치 더하기.
 *   1) AllyXp 맵이 없으면 빈 맵으로 (if_not_exists — 몇 번이고 안전)
 *   2) 동료마다 AllyXp.<id> = if_not_exists(AllyXp.<id>, 0) + g (한 번의 UpdateItem — 동시에 두 판이 끝나도 둘 다 더해진다)
 *   gained 0 이거나 동료가 없으면 아무것도 쓰지 않는다
 */
export async function addAllyXp(playerId: string, party: string[], gained: number): Promise<AllyXpGain[]> {
  const g = Math.max(0, Math.floor(gained));
  const ids = parseParty(party);
  if (g <= 0 || ids.length === 0) return [];
  await client.send(
    new UpdateItemCommand({
      TableName: PLAYER_TABLE,
      Key: marshall({ PlayerID: playerId }),
      UpdateExpression: 'SET AllyXp = if_not_exists(AllyXp, :empty)',
      ConditionExpression: 'attribute_exists(PlayerID)',
      ExpressionAttributeValues: marshall({ ':empty': {} }),
    })
  );
  const names: Record<string, string> = {};
  const sets: string[] = [];
  ids.forEach((id, i) => {
    names[`#a${i}`] = id;
    sets.push(`AllyXp.#a${i} = if_not_exists(AllyXp.#a${i}, :zero) + :g`);
  });
  const r = await client.send(
    new UpdateItemCommand({
      TableName: PLAYER_TABLE,
      Key: marshall({ PlayerID: playerId }),
      UpdateExpression: `SET ${sets.join(', ')}`,
      ConditionExpression: 'attribute_exists(PlayerID)',
      ExpressionAttributeNames: names,
      ExpressionAttributeValues: marshall({ ':zero': 0, ':g': g }),
      ReturnValues: 'UPDATED_NEW',
    })
  );
  const after = cleanAllyXp(r.Attributes ? unmarshall(r.Attributes).AllyXp : undefined);
  return ids.map((id) => {
    const now = allyLevelInfo(after[id]);
    const before = allyLevelInfo(Math.max(0, after[id] - g));
    return {
      CharacterId: id,
      Gained: g,
      Xp: now.Xp,
      Level: now.Level,
      LevelBefore: before.Level,
      LevelUp: now.Level > before.Level,
      Into: now.Into,
      Need: now.Need,
    };
  });
}

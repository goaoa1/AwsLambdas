// ========================================
// gearStore.ts - 장비 · 스킬 레벨 읽기/쓰기 (장비 · 스킬 G1, 2026-11-25)
//   PlayerResources: Items(개수 — 장비 · 스킬 책), EquippedGear { "Char_001#Weapon": ItemId }, SkillLevels { Char_001: 2 }, Credits
//   EquippedGear · SkillLevels 는 맵 통째로 바꾼다 — 조건 '읽은 값 그대로'(동시에 두 번 바꿀 때 하나가 덮어쓰지 않게)
//   SkillLoadout { Char_001: ["barrage", …] } — 공격 스킬 셋 (2026-11-27, 게임 Docs §88). 없는 캐릭터는 DEFAULT_SKILLS 로 돌려준다
//   AllyXp { Char_001: 쌓인 경험치 } — 동료 레벨 (2026-12-03, 게임 Docs §162 — allyLevel.ts). 읽기만 (쓰는 곳은 finish-battle) → 응답 Allies
//   GearLevels { Gear_W_Oak: 3 } — 무기 강화 단계 (2026-12-04, 게임 Docs/장비_스킬_계획.md §11 — upgradeGear.ts 가 쓴다).
//     응답의 장비마다 Level · Stats(강화 반영 — 전투가 그대로 쓴다) · BaseStats(강화 전), 위에 Stones · StonesToUpgrade · MaxUpgrade …
// ========================================
import { DynamoDBClient, GetItemCommand, UpdateItemCommand } from '@aws-sdk/client-dynamodb';
import { marshall, unmarshall } from '@aws-sdk/util-dynamodb';
import {
  BOOK_ID,
  BOOKS_TO_LEVEL,
  CHARACTERS,
  DEFAULT_SKILLS,
  GEAR,
  MAX_GEAR_COUNT,
  MAX_SKILL_LEVEL,
  MAX_SKILLS,
  LEGACY_FILL_SKILLS,
  LEGACY_MAX_SKILLS,
  MAX_UPGRADE,
  SKILL_IDS,
  SLOTS,
  STONE_ID,
  STONES_TO_UPGRADE,
  UPGRADABLE_SLOTS,
  UPGRADE_POWER_PER_LEVEL,
  isSkillId,
  upgradeLevel,
  upgradedStats,
  type GearSlot,
} from './gearCatalog';
import { ALLY_MAX_LEVEL, cleanAllyXp, toClientAllies } from './allyLevel';

export const PLAYER_TABLE = 'PlayerResources';
const client = new DynamoDBClient({ region: process.env.REGION || process.env.AWS_REGION });

export interface PlayerGearRow {
  Exists: boolean;
  Items: Record<string, number>;
  Credits: number;
  Equipped: Record<string, string>; // "Char_001#Weapon" → ItemId (원본 맵 그대로)
  bHasEquipped: boolean; // EquippedGear 속성이 있었나 (조건식용)
  SkillLevels: Record<string, number>;
  bHasSkillLevels: boolean;
  SkillLoadout: Record<string, string[]>; // 캐릭터 → 장착한 공격 스킬 (저장된 것만 — 없으면 DEFAULT_SKILLS)
  Rev: number | undefined; // GearRev — 장착 · 스킬 레벨을 바꿀 때마다 +1 (조건식으로 겹친 쓰기를 막는다)
  AllyXp: Record<string, number>; // 동료 경험치 (§162 — 아는 동료 넷, 없으면 0)
  GearLevels: Record<string, number>; // 무기 강화 단계 (2026-12-04 — 없으면 0)
}

export async function readPlayerGear(playerId: string): Promise<PlayerGearRow> {
  const r = await client.send(
    new GetItemCommand({
      TableName: PLAYER_TABLE,
      Key: marshall({ PlayerID: playerId }),
      ProjectionExpression: 'PlayerID, #items, Credits, EquippedGear, SkillLevels, SkillLoadout, SkillLoadoutCap, GearRev, AllyXp, GearLevels',
      ExpressionAttributeNames: { '#items': 'Items' }, // Items 는 DynamoDB 예약어
      ConsistentRead: true,
    })
  );
  const p = r.Item ? unmarshall(r.Item) : {};
  const items: Record<string, number> = {};
  for (const [k, v] of Object.entries((p.Items as Record<string, unknown>) ?? {})) items[k] = Number(v) || 0;
  const equipped: Record<string, string> = {};
  for (const [k, v] of Object.entries((p.EquippedGear as Record<string, unknown>) ?? {})) if (typeof v === 'string' && v) equipped[k] = v;
  const levels: Record<string, number> = {};
  for (const [k, v] of Object.entries((p.SkillLevels as Record<string, unknown>) ?? {})) levels[k] = Math.max(1, Math.min(MAX_SKILL_LEVEL, Number(v) || 1));
  const loadout: Record<string, string[]> = {};
  for (const [k, v] of Object.entries((p.SkillLoadout as Record<string, unknown>) ?? {})) {
    if (!Array.isArray(v)) continue;
    const ids = [...new Set(v.map((x) => String(x)).filter(isSkillId))].slice(0, MAX_SKILLS);
    // 2026-12-09 (게임 §198): 예전 한도(3)로 꽉 채워 저장한 셋 — SkillLoadoutCap 이 없으면 기본 셋의 나머지로 새 한도까지 채운다.
    //   새로 저장하면(equip-gear) SkillLoadoutCap = MAX_SKILLS 가 붙어 그 뒤로는 저장한 그대로
    const savedCap = Number(p.SkillLoadoutCap) || LEGACY_MAX_SKILLS;
    if (savedCap < MAX_SKILLS && ids.length >= savedCap) {
      for (const d of LEGACY_FILL_SKILLS[k] ?? DEFAULT_SKILLS[k] ?? []) {
        if (ids.length >= MAX_SKILLS) break;
        if (!ids.includes(d)) ids.push(d);
      }
    }
    loadout[k] = ids;
  }
  const gearLevels: Record<string, number> = {};
  for (const [k, v] of Object.entries((p.GearLevels as Record<string, unknown>) ?? {})) gearLevels[k] = Math.max(0, Math.floor(Number(v) || 0));
  return {
    Exists: !!r.Item,
    Items: items,
    Credits: Number(p.Credits) || 0,
    Equipped: equipped,
    bHasEquipped: p.EquippedGear !== undefined,
    SkillLevels: levels,
    bHasSkillLevels: p.SkillLevels !== undefined,
    SkillLoadout: loadout,
    Rev: p.GearRev === undefined ? undefined : Number(p.GearRev) || 0,
    AllyXp: cleanAllyXp(p.AllyXp),
    GearLevels: gearLevels,
  };
}

/** GearLevels 맵이 없으면 빈 맵을 만든다 (플레이어 줄이 있을 때만 — GearLevels.#id 를 쓰려면 맵이 먼저 있어야 한다) */
export async function ensureGearLevelsMap(playerId: string) {
  try {
    await client.send(
      new UpdateItemCommand({
        TableName: PLAYER_TABLE,
        Key: marshall({ PlayerID: playerId }),
        UpdateExpression: 'SET GearLevels = if_not_exists(GearLevels, :empty)',
        ConditionExpression: 'attribute_exists(PlayerID)',
        ExpressionAttributeValues: marshall({ ':empty': {} }),
      })
    );
  } catch (e) {
    if ((e as { name?: string }).name !== 'ConditionalCheckFailedException') throw e;
  }
}

/** 그 장비를 지금 끼고 있는 캐릭터 수 (except = 이 칸은 빼고 센다 — 같은 칸을 바꿔 낄 때) */
export function wearingCount(equipped: Record<string, string>, itemId: string, exceptKey?: string): number {
  let n = 0;
  for (const [k, v] of Object.entries(equipped)) if (v === itemId && k !== exceptKey) n++;
  return n;
}

export const skillLevelOf = (row: PlayerGearRow, characterId: string) => row.SkillLevels[characterId] ?? 1;

/** GearRev 조건: 읽은 뒤 장착 · 스킬 레벨이 바뀌지 않았어야 한다. names/values 에 넣을 것과 다음 값 */
export function revGuard(row: PlayerGearRow) {
  return row.Rev === undefined
    ? { cond: 'attribute_not_exists(GearRev)', values: { ':rev1': 1 } as Record<string, unknown> }
    : { cond: 'GearRev = :rev', values: { ':rev': row.Rev, ':rev1': row.Rev + 1 } as Record<string, unknown> };
}

/** 클라이언트용: 장비 정의 · 가진 수 · 캐릭터마다 칸 셋 · 스킬 레벨 · 책 */
export function toClientGear(row: PlayerGearRow) {
  const equipped: Record<string, Record<GearSlot, string>> = {};
  for (const c of CHARACTERS) {
    const slots = {} as Record<GearSlot, string>;
    for (const s of SLOTS) slots[s] = row.Equipped[`${c}#${s}`] ?? '';
    equipped[c] = slots;
  }
  const levels: Record<string, number> = {};
  for (const c of CHARACTERS) levels[c] = row.SkillLevels[c] ?? 1;
  const loadout: Record<string, string[]> = {};
  for (const c of CHARACTERS) loadout[c] = row.SkillLoadout[c] ?? DEFAULT_SKILLS[c] ?? [];
  return {
    Gear: GEAR.map((g) => {
      const level = upgradeLevel(row.GearLevels, g.ItemId);
      return {
        ItemId: g.ItemId,
        Slot: g.Slot,
        Rarity: g.Rarity,
        Name: g.Name,
        Desc: g.Desc, // 강화 전 설명 (강화 단계 · 능력은 Level · Stats 로 — 기기가 글로 만든다)
        Stats: upgradedStats(g, level), // 강화 반영 — 전투가 그대로 쓴다 (예전 앱도)
        BaseStats: g.Stats,
        Price: g.Price,
        Level: level,
        Count: row.Items[g.ItemId] ?? 0,
        Wearing: wearingCount(row.Equipped, g.ItemId),
      };
    }),
    Equipped: equipped,
    SkillLevels: levels,
    Books: row.Items[BOOK_ID] ?? 0,
    BookId: BOOK_ID,
    BooksToLevel: BOOKS_TO_LEVEL,
    MaxSkillLevel: MAX_SKILL_LEVEL,
    MaxGearCount: MAX_GEAR_COUNT,
    SkillLoadout: loadout,
    MaxSkills: MAX_SKILLS,
    SkillIds: SKILL_IDS,
    Credits: row.Credits,
    // 동료 레벨 (2026-12-03 §162): { Char_001: { Level, Xp, Into, Need } } — 능력치는 게임 데이터(waves.json ally_levels)
    Allies: toClientAllies(row.AllyXp),
    AllyMaxLevel: ALLY_MAX_LEVEL,
    // 무기 강화 (2026-12-04): 강화석 수 · [단계] = 그 단계로 올리는 강화석 · 가장 높은 단계 · 단계마다 위력 · 강화할 수 있는 칸
    Stones: row.Items[STONE_ID] ?? 0,
    StoneId: STONE_ID,
    StonesToUpgrade: STONES_TO_UPGRADE,
    MaxUpgrade: MAX_UPGRADE,
    UpgradePower: UPGRADE_POWER_PER_LEVEL,
    UpgradeSlots: UPGRADABLE_SLOTS,
  };
}

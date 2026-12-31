// ========================================
// gearCatalog.ts - 전투 장비 · 스킬 책 (장비 · 스킬 G1, 2026-11-25 — 게임 저장소 Docs/장비_스킬_계획.md). 숫자는 이 파일만 고친다.
//   사용자: "캐릭터 장비 시스템 구축 / 캐릭터 스킬 시스템 구축 / 둘 다 하자"
//     장비 = 무기 · 방어구 · 장신구 3칸(캐릭터마다), 얻기 = 전투 보상 + 상점(크레딧), 강화 없음(자리만) → 2026-12-04 무기 강화(강화석, 아래 STONE_ID)
//     스킬 = 캐릭터마다 자기 스킬 레벨업(1 ~ 5), 올리는 것 = 전투 보상 '스킬 책'
//   보관: PlayerResources.Items(물약과 같은 맵 — 개수), EquippedGear { "Char_001#Weapon": ItemId }, SkillLevels { Char_001: 2 }
//   능력은 전투(기기)가 쓴다: Power = 주문 위력(한 발 × (1 + Power)), Hp = 체력 +, Guard = 받는 피해 × (1 − Guard),
//   Recite = 암송 시간 +초, Mana = 마력 × (1 + Mana), Resonance = 공명 게이지 × (1 + Resonance)
// ========================================

export type GearSlot = 'Weapon' | 'Armor' | 'Accessory';
export type GearRarity = 'Common' | 'Rare' | 'Epic'; // 일반 · 고급 · 희귀

export interface GearStats {
  Power?: number;
  Hp?: number;
  Guard?: number;
  Recite?: number;
  Mana?: number;
  Resonance?: number;
}

export interface GearDef {
  ItemId: string;
  Slot: GearSlot;
  Rarity: GearRarity;
  Name: string;
  Desc: string;
  Stats: GearStats;
  Price: number; // 크레딧. 0 이면 상점에서 팔지 않음 (전투에서만)
  Level: number; // 강화 자리 — 목록에서는 늘 0. 플레이어의 단계는 PlayerResources.GearLevels (무기 강화 2026-12-04, 아래 STONE_ID)
}

// 'Player' = 전투의 플레이어 아바타 (2026-11-27 — 게임 Docs/퀴즈맵_전투_개편_계획.md §89, 사용자: "플레이어 아바타를 … 숄더뷰로" · "메뉴에서 캐릭터 고르는 부분을 없앤다"):
//   나도 장비 칸 셋 · 스킬 셋을 가진다 (넷은 동료 — 장비만 쓴다)
export const CHARACTERS = ['Player', 'Char_001', 'Char_002', 'Char_003', 'Char_004'];
export const SLOTS: GearSlot[] = ['Weapon', 'Armor', 'Accessory'];
export const MAX_GEAR_COUNT = 5; // 장비 하나를 가질 수 있는 수 (캐릭터 수만큼 — 나 + 넷이 같은 것을 낄 수 있게, §89 에서 4 → 5)

export const BOOK_ID = 'Book_Skill';
export const BOOK_NAME = '스킬 책';
export const MAX_BOOK_COUNT = 99;
export const MAX_SKILL_LEVEL = 5;
// [레벨] = 그 레벨로 올리는 데 드는 스킬 책 (Lv2 1 · Lv3 2 · Lv4 3 · Lv5 4, 모두 10권)
export const BOOKS_TO_LEVEL = [0, 0, 1, 2, 3, 4];

// 공격 스킬 셋 (2026-11-27 — 게임 저장소 Docs/퀴즈맵_전투_개편_계획.md §88, 사용자: "모으기 기능을 없애고 스킬 버튼을 만들자 … 스킬은 최대 3개까지 장착할 수 있다"
//   · 고른 것: 새 공격 스킬 여섯 · 서버에 저장 · 레벨은 지금 없앰). 스킬의 숫자(마력 · 세기)는 게임 waves.json skills — 서버는 아이디와 장착 수만 본다.
//   보관: PlayerResources.SkillLoadout { Char_001: ["barrage", "lance", "chain"] } (차례 = 전투 단추 차례). 없는 캐릭터는 DEFAULT_SKILLS
// 2026-12-03 (게임 Docs §161 — 사용자: "아군 버프 기술 추가"): rally 투지 · shield 수호막 (버프 — 숫자는 waves.json skills)
// 2026-12-30 (게임 Docs §321 — 사용자: "플레이어 스킬 종류 더 많이 만들자"): 새 스킬 열아홉 (불 · 얼음 · 번개 · 빛 · 어둠 · 속성을 다루는 것).
//   같은 날 오후 (게임 Docs §322 — 사용자: "스킬 항목 별로 2개씩 더 만들자"): 항목마다 둘씩 열둘 더 — 모두 서른아홉
//   같은 날 밤 (게임 Docs §329 — 사용자: "장판 계열 스킬을 추가하자"): 속성마다 장판 하나씩 다섯 더 — 모두 마흔넷
//   게임 skills.json 에 스킬을 더하면 여기에도 — 모르는 아이디가 든 셋은 equip-gear 가 통째로 거절하고, 읽을 때는 그 아이디만 빠진다
export const SKILL_IDS = [
  'blast', 'chain', 'lance', 'barrage', 'meteor', 'frost', 'rally', 'shield',
  'lava', 'firewall', 'wisps', 'breath', 'volcano', 'wildfire',
  'blizzard', 'icetrap', 'icewave', 'snowball', 'snowman', 'iceroad',
  'thunder', 'pylon', 'orbs', 'rod', 'net', 'sparkfield',
  'pillar', 'sanctuary', 'disc', 'stars', 'swords', 'veil',
  'blackhole', 'brand', 'swamp', 'drain', 'shadow', 'curse',
  'prism', 'tornado', 'detonate', 'imbue', 'rainbow', 'echo',
];
// 2026-12-09 (게임 §198 — 사용자: "플레이어 들고 가는 스킬 수 늘려야 함. 여섯 종 정도"): 3 → 6 — 전투 카드는 세 장씩 쪽을 넘긴다.
//   예전 한도로 저장된 셋은 gearStore 가 읽을 때 기본 셋의 나머지로 채운다 (LEGACY_MAX_SKILLS · SkillLoadoutCap)
export const MAX_SKILLS = 6;
export const LEGACY_MAX_SKILLS = 3;
// 고른 적이 없을 때 (게임 skills.json skill_loadout.default 와 같게)
export const DEFAULT_SKILLS: Record<string, string[]> = {
  Player: ['blast', 'firewall', 'chain', 'frost', 'lance', 'shield'], // 2026-12-30 (게임 §329 · 규칙 스킬-34): 유성우 → 불의 벽 — 동료가 쓸 내 장판을 처음부터 하나
  Char_001: ['barrage', 'lance', 'chain'],
  Char_002: ['meteor', 'blast', 'frost'],
  Char_003: ['blast', 'lance', 'barrage'],
  Char_004: ['chain', 'frost', 'lance'],
};
// 예전 한도(셋)로 저장한 묶음을 여섯으로 채울 때 쓰는 것 — 그때의 기본 셋 그대로 (2026-12-31).
//   새 기본(불의 벽)으로 채우면 그 스킬을 모르는 예전 앱(폰 빌드 94 까지)에서 빈 칸이 되고, 늘 쓰던 유성우가 사라진다
export const LEGACY_FILL_SKILLS: Record<string, string[]> = {
  Player: ['blast', 'chain', 'frost', 'lance', 'meteor', 'shield'],
};

export const GEAR: GearDef[] = [
  { ItemId: 'Gear_W_Branch', Slot: 'Weapon', Rarity: 'Common', Name: '나뭇가지 지팡이', Desc: '주문 위력 +10%', Stats: { Power: 0.1 }, Price: 120, Level: 0 },
  { ItemId: 'Gear_W_Oak', Slot: 'Weapon', Rarity: 'Rare', Name: '참나무 지팡이', Desc: '주문 위력 +20%', Stats: { Power: 0.2 }, Price: 300, Level: 0 },
  { ItemId: 'Gear_W_Star', Slot: 'Weapon', Rarity: 'Epic', Name: '별빛 지팡이', Desc: '주문 위력 +35%', Stats: { Power: 0.35 }, Price: 0, Level: 0 },
  { ItemId: 'Gear_A_Cloak', Slot: 'Armor', Rarity: 'Common', Name: '누빈 망토', Desc: '체력 +20', Stats: { Hp: 20 }, Price: 100, Level: 0 },
  { ItemId: 'Gear_A_Robe', Slot: 'Armor', Rarity: 'Rare', Name: '견습생 로브', Desc: '체력 +35, 받는 피해 −10%', Stats: { Hp: 35, Guard: 0.1 }, Price: 280, Level: 0 },
  { ItemId: 'Gear_A_Silver', Slot: 'Armor', Rarity: 'Epic', Name: '은실 로브', Desc: '체력 +50, 받는 피해 −20%', Stats: { Hp: 50, Guard: 0.2 }, Price: 0, Level: 0 },
  { ItemId: 'Gear_C_Bell', Slot: 'Accessory', Rarity: 'Common', Name: '박자 방울', Desc: '암송 시간 +0.5초', Stats: { Recite: 0.5 }, Price: 150, Level: 0 },
  { ItemId: 'Gear_C_Ring', Slot: 'Accessory', Rarity: 'Rare', Name: '마력 반지', Desc: '마력 +25%', Stats: { Mana: 0.25 }, Price: 260, Level: 0 },
  { ItemId: 'Gear_C_Pendant', Slot: 'Accessory', Rarity: 'Epic', Name: '공명 목걸이', Desc: '공명이 30% 빨리 찬다', Stats: { Resonance: 0.3 }, Price: 0, Level: 0 },
];

// 전투 보상 (finish-battle — 의뢰 완료 · 믿을 수 있는 판만). 난이도 → 스킬 책 · 장비 확률
//   2026-11-27 (Docs §88 — 스킬 레벨을 없앰): 스킬 책은 나오지 않는다. 되살리면 BookChance 0.4 · 0.7 · 1 · 1, veryhard ExtraBookChance 0.5
export const REWARD_BY_DIFFICULTY: Record<string, { BookChance: number; ExtraBookChance: number; GearChance: number }> = {
  easy: { BookChance: 0, ExtraBookChance: 0, GearChance: 0.08 },
  normal: { BookChance: 0, ExtraBookChance: 0, GearChance: 0.15 },
  hard: { BookChance: 0, ExtraBookChance: 0, GearChance: 0.25 },
  veryhard: { BookChance: 0, ExtraBookChance: 0, GearChance: 0.4 },
};
export const BOSS_GEAR_BONUS = 0.1; // 보스를 쓰러뜨렸으면 장비 확률 +10%p

// 무기 강화 (2026-12-04 — 게임 저장소 Docs/장비_스킬_계획.md §11 · Docs/퀴즈맵_전투_개편_계획.md §171,
//   사용자: "무기 강화 기능 필요." → 재료 "강화석으로"). 늘 성공 — 실패 · 단계 떨어짐 없음.
//   강화는 무기 종류마다(계정) +0 → +MAX_UPGRADE — 같은 무기를 낀 캐릭터 모두에게. 단계마다 Power + UPGRADE_POWER_PER_LEVEL
//   보관: PlayerResources.GearLevels { Gear_W_Oak: 3 }, 강화석은 Items[STONE_ID] (물약 · 장비와 같은 개수 맵 — 99 까지)
//   얻기: 전투 의뢰 완료(믿을 수 있는 판)마다 STONES_BY_DIFFICULTY, 나올 장비를 이미 다 가졌으면 STONES_FOR_FULL_GEAR 더 (예전 스킬 책 자리)
export const STONE_ID = 'Mat_EnhanceStone';
export const STONE_NAME = '강화석';
export const UPGRADABLE_SLOTS: GearSlot[] = ['Weapon'];
export const MAX_UPGRADE = 10;
export const UPGRADE_POWER_PER_LEVEL = 0.03; // +3%p 씩 (참나무 지팡이 +20% → +10 이면 +50%)
// [단계] = 그 단계로 올리는 데 드는 강화석 (+1 1 · +2 1 · +3 2 · +4 2 · +5 3 · +6 3 · +7 4 · +8 4 · +9 5 · +10 5 — 모두 30)
export const STONES_TO_UPGRADE = [0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5];
export const STONES_BY_DIFFICULTY: Record<string, number> = { easy: 1, normal: 2, hard: 3, veryhard: 4 };
export const STONES_FOR_FULL_GEAR = 2;

export function canUpgrade(g: GearDef | undefined): boolean {
  return !!g && UPGRADABLE_SLOTS.includes(g.Slot);
}
/** 저장된 단계 (0 ~ MAX_UPGRADE, 강화할 수 없는 장비는 늘 0) */
export function upgradeLevel(levels: Record<string, number>, itemId: string): number {
  if (!canUpgrade(findGear(itemId))) return 0;
  return Math.max(0, Math.min(MAX_UPGRADE, Math.floor(Number(levels[itemId]) || 0)));
}
/** 지금 단계에서 한 단계 올리는 데 드는 강화석 (가장 높으면 −1) */
export function stonesToUpgrade(level: number): number {
  return level >= MAX_UPGRADE ? -1 : STONES_TO_UPGRADE[level + 1] ?? level + 1;
}
/** 그 단계의 능력 (무기: Power + 단계 × UPGRADE_POWER_PER_LEVEL, 소수 둘째 자리까지) */
export function upgradedStats(g: GearDef, level: number): GearStats {
  if (!canUpgrade(g) || level <= 0) return { ...g.Stats };
  return { ...g.Stats, Power: Math.round(((g.Stats.Power ?? 0) + level * UPGRADE_POWER_PER_LEVEL) * 100) / 100 };
}
// 권(단)에 따라 나오는 등급의 비율 — 단 = 10 + QuizID
export function rarityWeights(volume: number): Record<GearRarity, number> {
  if (volume >= 17) return { Common: 0.4, Rare: 0.4, Epic: 0.2 };
  if (volume >= 14) return { Common: 0.7, Rare: 0.3, Epic: 0 };
  return { Common: 1, Rare: 0, Epic: 0 };
}

export function findGear(id: string | undefined): GearDef | undefined {
  return id ? GEAR.find((g) => g.ItemId === id) : undefined;
}
export function isCharacter(id: unknown): id is string {
  return typeof id === 'string' && CHARACTERS.includes(id);
}
export function isSkillId(id: unknown): id is string {
  return typeof id === 'string' && SKILL_IDS.includes(id);
}
export function isSlot(s: unknown): s is GearSlot {
  return typeof s === 'string' && (SLOTS as string[]).includes(s);
}
export const gearKey = (characterId: string, slot: GearSlot) => `${characterId}#${slot}`;
export const ITEM_DISPLAY_NAME = (id: string) => (id === BOOK_ID ? BOOK_NAME : id === STONE_ID ? STONE_NAME : findGear(id)?.Name ?? id);

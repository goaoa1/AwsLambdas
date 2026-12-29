// ========================================
// skillTreeCatalog.ts - 플레이어 스킬 트리 노드 표 (2026-11-30 — 게임 저장소 Docs/스킬_트리_계획.md, 전투 일지 §134)
//   사용자: "플레이어의 스킬 트리를 만든다. 전투형 지원형으로 나눠서. 스킬 포인트는 레벨 업 할 때마다." → "계정 레벨 + 두 갈래 트리로 만들자"
//   서버는 노드 아이디 · 갈래 · 단 · 최대 단계만 본다(찍을 수 있나). 효과의 숫자 · 이름 · 설명은 게임 Content/Battle/Data/skilltree.json — 아이디를 같게.
//   단은 그 갈래에 이미 쓴 포인트로 열린다(TIER_POINTS). 숫자는 이 파일만 고친다(다시 배포).
//   2026-12-08 (게임 Docs/스킬_레벨_동료_트리_계획.md · 전투 일지 §193 — 사용자: "스킬 레벨 다시 살리고, 동료 캐릭터 스킬도 커스터마이즈 할 수 있게 스킬 트리 시스템 추가"):
//     갈래 skill = 내 스킬 레벨(노드 한 단계 = 그 스킬 Lv +1, 같은 계정 포인트) · 동료 기술 칸 ALLY_TECH_NODES(동료마다 따로, 포인트 = 그 동료 레벨 − 1)
// ========================================

export type SkillBranch = 'combat' | 'support' | 'skill';

export interface SkillNodeDef {
  Id: string;
  Branch: SkillBranch;
  Tier: number; // 1 ~ 4
  Max: number; // 최대 단계
}

// [단] = 그 갈래에 먼저 써 둔 포인트 (1 단 0 · 2 단 3 · 3 단 7 · 4 단 12)
export const TIER_POINTS = [0, 0, 3, 7, 12];

export const SKILL_NODES: SkillNodeDef[] = [
  // 전투형 — 내 주문을 세게, 빠르게
  { Id: 'c_power', Branch: 'combat', Tier: 1, Max: 5 },
  { Id: 'c_recite', Branch: 'combat', Tier: 1, Max: 3 },
  { Id: 'c_resonance', Branch: 'combat', Tier: 2, Max: 3 },
  { Id: 'c_boss', Branch: 'combat', Tier: 2, Max: 3 },
  { Id: 'c_pierce', Branch: 'combat', Tier: 3, Max: 3 },
  { Id: 'c_focus', Branch: 'combat', Tier: 3, Max: 3 },
  { Id: 'c_recite_mul', Branch: 'combat', Tier: 4, Max: 2 },
  { Id: 'c_chain', Branch: 'combat', Tier: 4, Max: 1 },
  // 지원형 — 파티를 튼튼하게, 오래
  { Id: 's_hp', Branch: 'support', Tier: 1, Max: 5 },
  { Id: 's_ally_power', Branch: 'support', Tier: 1, Max: 5 },
  { Id: 's_guard', Branch: 'support', Tier: 2, Max: 3 },
  { Id: 's_mana', Branch: 'support', Tier: 2, Max: 3 },
  { Id: 's_ally_hp', Branch: 'support', Tier: 3, Max: 3 },
  { Id: 's_evade', Branch: 'support', Tier: 3, Max: 3 },
  { Id: 's_heal', Branch: 'support', Tier: 4, Max: 2 },
  { Id: 's_revive', Branch: 'support', Tier: 4, Max: 1 },
  // 스킬 — 내 공격 · 버프 스킬의 레벨 (2026-12-08). 한 단계 = Lv +1 (Lv1 → 5). 효과(피해 배 · 레벨 줄)는 게임 skills.json skill_levels · skills.<키>.levels
  { Id: 'k_blast', Branch: 'skill', Tier: 1, Max: 4 },
  { Id: 'k_chain', Branch: 'skill', Tier: 1, Max: 4 },
  { Id: 'k_lance', Branch: 'skill', Tier: 1, Max: 4 },
  { Id: 'k_barrage', Branch: 'skill', Tier: 1, Max: 4 },
  { Id: 'k_meteor', Branch: 'skill', Tier: 1, Max: 4 },
  { Id: 'k_frost', Branch: 'skill', Tier: 1, Max: 4 },
  { Id: 'k_rally', Branch: 'skill', Tier: 1, Max: 4 },
  { Id: 'k_shield', Branch: 'skill', Tier: 1, Max: 4 },
];

/** 내 스킬 레벨 노드 중 가장 높은 단계 (피해 검증 — battleRules.skillDamageMul) */
export function topSkillRank(tree: Record<string, number>): number {
  let top = 0;
  for (const def of SKILL_NODES) {
    if (def.Branch === 'skill') top = Math.max(top, Math.min(def.Max, Math.floor(Number(tree[def.Id]) || 0)));
  }
  return top;
}

// ---- 동료 기술 트리 (2026-12-08) ----
//   칸 아이디는 동료 모두 같다(t1 ~ t4 = 평타 넷 · ult = 필살기). 어느 동작이 어느 칸인지 · 이름 · 효과는 게임 skills.json techs — 서버는 칸과 단계만.
export interface AllyTechNodeDef {
  Id: string;
  Max: number;
}
export const ALLY_TECH_NODES: AllyTechNodeDef[] = [
  { Id: 't1', Max: 4 },
  { Id: 't2', Max: 4 },
  { Id: 't3', Max: 4 },
  { Id: 't4', Max: 4 },
  { Id: 'ult', Max: 4 },
];

export function findAllyTechNode(id: unknown): AllyTechNodeDef | undefined {
  return typeof id === 'string' ? ALLY_TECH_NODES.find((n) => n.Id === id) : undefined;
}

/** 동료 하나의 포인트 = 레벨 업마다 1 (Lv1 = 0) */
export function allyTreePoints(level: number): number {
  return Math.max(0, Math.floor(Number(level) || 1) - 1);
}

/** 동료 하나의 저장된 칸 맵 → 아는 칸만 (0 · 최대 넘음 정리) */
export function cleanAllyTechTree(raw: unknown): Record<string, number> {
  const m = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(m)) {
    const def = findAllyTechNode(k);
    const n = Math.floor(Number(v) || 0);
    if (def && n > 0) out[k] = Math.min(def.Max, n);
  }
  return out;
}

export function allyTechSpent(tree: Record<string, number>): number {
  let n = 0;
  for (const v of Object.values(tree)) n += Math.max(0, Math.floor(Number(v) || 0));
  return n;
}

export function findSkillNode(id: unknown): SkillNodeDef | undefined {
  return typeof id === 'string' ? SKILL_NODES.find((n) => n.Id === id) : undefined;
}

/** 저장된 맵을 표에 맞게 (모르는 노드 · 0 · 최대 넘음 정리) */
export function cleanTree(raw: Record<string, unknown> | undefined): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw ?? {})) {
    const def = findSkillNode(k);
    const n = Math.floor(Number(v) || 0);
    if (def && n > 0) out[k] = Math.min(def.Max, n);
  }
  return out;
}

export function spentIn(tree: Record<string, number>, branch?: SkillBranch): number {
  let n = 0;
  for (const [k, v] of Object.entries(tree)) {
    const def = findSkillNode(k);
    if (def && (!branch || def.Branch === branch)) n += v;
  }
  return n;
}

/** 한 단계 더 찍을 수 있나 — 이유(없으면 undefined): MaxRank · TierLocked · NoPoints */
export function learnBlock(tree: Record<string, number>, def: SkillNodeDef, unspent: number): string | undefined {
  if ((tree[def.Id] ?? 0) >= def.Max) return 'MaxRank';
  if (spentIn(tree, def.Branch) < (TIER_POINTS[def.Tier] ?? 0)) return 'TierLocked';
  if (unspent < 1) return 'NoPoints';
  return undefined;
}

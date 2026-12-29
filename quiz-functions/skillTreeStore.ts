// ========================================
// skillTreeStore.ts - 플레이어 레벨 · 스킬 트리 읽기/쓰기 (2026-11-30 — 게임 저장소 Docs/스킬_트리_계획.md, 전투 일지 §134)
//   PlayerResources: PlayerXp (숫자) · SkillTree { 노드: 단계 } · SkillTreeRev (트리를 바꿀 때마다 +1 — 동시에 두 번 찍어도 하나가 덮어쓰지 않게)
//   경험치는 ADD 라 겹쳐도 안전하다. 트리는 맵을 통째로 바꾼다(조건: 읽은 SkillTreeRev 그대로).
//   2026-12-08 (게임 Docs/스킬_레벨_동료_트리_계획.md · 전투 일지 §193): 동료 기술 트리 AllySkillTree { Char_001: { t1: 2 } } · AllySkillTreeRev (같은 방식).
//     동료 포인트 = 그 동료 레벨(AllyXp → allyLevel.ts) − 1 — 그래서 읽을 때 AllyXp 도 같이
// ========================================
import { DynamoDBClient, GetItemCommand, UpdateItemCommand } from '@aws-sdk/client-dynamodb';
import { marshall, unmarshall } from '@aws-sdk/util-dynamodb';
import { MAX_LEVEL, levelInfo, type LevelInfo } from './playerLevel';
import { ALLY_IDS, allyLevelInfo, cleanAllyXp, isAllyId } from './allyLevel';
import {
  ALLY_TECH_NODES,
  SKILL_NODES,
  TIER_POINTS,
  allyTechSpent,
  allyTreePoints,
  cleanAllyTechTree,
  cleanTree,
  findAllyTechNode,
  findSkillNode,
  learnBlock,
  spentIn,
} from './skillTreeCatalog';

export const PLAYER_TABLE = 'PlayerResources';
const client = new DynamoDBClient({ region: process.env.REGION || process.env.AWS_REGION });

export interface SkillTreeRow {
  Exists: boolean;
  Xp: number;
  Tree: Record<string, number>;
  Rev: number | undefined;
  AllyXp: Record<string, number>; // 동료 경험치 (레벨 → 기술 포인트)
  AllyTree: Record<string, Record<string, number>>; // 동료 기술 트리 { Char_001: { t1: 2 } } — 아는 동료만, 빈 것은 뺀다
  AllyRev: number | undefined;
}

/** 저장된 동료 트리 맵 → 아는 동료 · 아는 칸만 (빈 동료는 뺀다) */
function cleanAllyTrees(raw: unknown): Record<string, Record<string, number>> {
  const m = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const out: Record<string, Record<string, number>> = {};
  for (const id of ALLY_IDS) {
    const t = cleanAllyTechTree(m[id]);
    if (Object.keys(t).length > 0) out[id] = t;
  }
  return out;
}

export async function readSkillTree(playerId: string): Promise<SkillTreeRow> {
  const r = await client.send(
    new GetItemCommand({
      TableName: PLAYER_TABLE,
      Key: marshall({ PlayerID: playerId }),
      ProjectionExpression: 'PlayerID, PlayerXp, SkillTree, SkillTreeRev, AllyXp, AllySkillTree, AllySkillTreeRev',
      ConsistentRead: true,
    })
  );
  const p = r.Item ? unmarshall(r.Item) : {};
  return {
    Exists: !!r.Item,
    Xp: Math.max(0, Math.floor(Number(p.PlayerXp) || 0)),
    Tree: cleanTree(p.SkillTree as Record<string, unknown> | undefined),
    Rev: p.SkillTreeRev === undefined ? undefined : Number(p.SkillTreeRev) || 0,
    AllyXp: cleanAllyXp(p.AllyXp),
    AllyTree: cleanAllyTrees(p.AllySkillTree),
    AllyRev: p.AllySkillTreeRev === undefined ? undefined : Number(p.AllySkillTreeRev) || 0,
  };
}

/** 동료 하나의 트리 (클라이언트용) */
function allyTreeInfo(row: SkillTreeRow, id: string) {
  const level = allyLevelInfo(row.AllyXp[id] ?? 0).Level;
  const points = allyTreePoints(level);
  const tree = row.AllyTree[id] ?? {};
  const spent = allyTechSpent(tree);
  return { Level: level, Points: points, Spent: spent, Unspent: Math.max(0, points - spent), Tree: tree };
}

/** 클라이언트용: 레벨 · 경험치 · 포인트 · 찍은 것 · 노드 표 */
export function toClientSkillTree(row: SkillTreeRow) {
  const info: LevelInfo = levelInfo(row.Xp);
  const spent = spentIn(row.Tree);
  return {
    Level: info.Level,
    MaxLevel: MAX_LEVEL,
    Xp: info.Xp,
    XpInto: info.Into,
    XpNeed: info.Need,
    Points: info.Points,
    Spent: spent,
    Unspent: Math.max(0, info.Points - spent),
    Tree: row.Tree,
    Nodes: SKILL_NODES,
    TierPoints: TIER_POINTS,
    // 동료 기술 트리 (2026-12-08): { Char_001: { Level, Points, Spent, Unspent, Tree } } · 칸 표
    Allies: Object.fromEntries(ALLY_IDS.map((id) => [id, allyTreeInfo(row, id)])),
    AllyNodes: ALLY_TECH_NODES,
  };
}

function revGuard(row: SkillTreeRow) {
  return row.Rev === undefined
    ? { cond: 'attribute_not_exists(SkillTreeRev)', values: { ':rev1': 1 } as Record<string, unknown> }
    : { cond: 'SkillTreeRev = :rev', values: { ':rev': row.Rev, ':rev1': row.Rev + 1 } as Record<string, unknown> };
}

async function writeTree(playerId: string, row: SkillTreeRow, next: Record<string, number>) {
  const g = revGuard(row);
  await client.send(
    new UpdateItemCommand({
      TableName: PLAYER_TABLE,
      Key: marshall({ PlayerID: playerId }),
      UpdateExpression: 'SET SkillTree = :t, SkillTreeRev = :rev1, UpdatedAt = :now',
      ConditionExpression: `attribute_exists(PlayerID) AND ${g.cond}`,
      ExpressionAttributeValues: marshall({ ':t': next, ':now': new Date().toISOString(), ...g.values }),
    })
  );
}

export type LearnResult = { ok: true; row: SkillTreeRow; rank: number } | { ok: false; reason: string; row?: SkillTreeRow };

function allyRevGuard(row: SkillTreeRow) {
  return row.AllyRev === undefined
    ? { cond: 'attribute_not_exists(AllySkillTreeRev)', values: { ':rev1': 1 } as Record<string, unknown> }
    : { cond: 'AllySkillTreeRev = :rev', values: { ':rev': row.AllyRev, ':rev1': row.AllyRev + 1 } as Record<string, unknown> };
}

async function writeAllyTrees(playerId: string, row: SkillTreeRow, next: Record<string, Record<string, number>>) {
  const g = allyRevGuard(row);
  await client.send(
    new UpdateItemCommand({
      TableName: PLAYER_TABLE,
      Key: marshall({ PlayerID: playerId }),
      UpdateExpression: 'SET AllySkillTree = :t, AllySkillTreeRev = :rev1, UpdatedAt = :now',
      ConditionExpression: `attribute_exists(PlayerID) AND ${g.cond}`,
      ExpressionAttributeValues: marshall({ ':t': next, ':now': new Date().toISOString(), ...g.values }),
    })
  );
}

/** 동료 기술 칸 한 단계 (2026-12-08): 아는 동료 · 아는 칸 · 최대 · 그 동료의 남은 포인트(레벨 − 1 − 쓴 것) */
export async function learnAllyNode(playerId: string, characterId: string, nodeId: string): Promise<LearnResult> {
  if (!isAllyId(characterId)) return { ok: false, reason: 'UnknownCharacter' };
  const def = findAllyTechNode(nodeId);
  if (!def) return { ok: false, reason: 'UnknownNode' };
  const row = await readSkillTree(playerId);
  if (!row.Exists) return { ok: false, reason: 'NoPlayer' };
  const info = allyTreeInfo(row, characterId);
  if ((info.Tree[def.Id] ?? 0) >= def.Max) return { ok: false, reason: 'MaxRank', row };
  if (info.Unspent < 1) return { ok: false, reason: 'NoPoints', row };
  const rank = (info.Tree[def.Id] ?? 0) + 1;
  const next = { ...row.AllyTree, [characterId]: { ...info.Tree, [def.Id]: rank } };
  try {
    await writeAllyTrees(playerId, row, next);
  } catch (e) {
    if ((e as { name?: string }).name === 'ConditionalCheckFailedException') return { ok: false, reason: 'Conflict' };
    throw e;
  }
  return { ok: true, row: { ...row, AllyTree: next, AllyRev: (row.AllyRev ?? 0) + 1 }, rank };
}

/** 동료 하나의 기술 트리를 모두 되돌리기 (언제든 무료 — 계정 트리와 같게) */
export async function resetAllyTree(
  playerId: string,
  characterId: string
): Promise<{ ok: true; row: SkillTreeRow; refunded: number } | { ok: false; reason: string }> {
  if (!isAllyId(characterId)) return { ok: false, reason: 'UnknownCharacter' };
  const row = await readSkillTree(playerId);
  if (!row.Exists) return { ok: false, reason: 'NoPlayer' };
  const refunded = allyTechSpent(row.AllyTree[characterId] ?? {});
  if (refunded === 0) return { ok: true, row, refunded: 0 };
  const next = { ...row.AllyTree };
  delete next[characterId];
  try {
    await writeAllyTrees(playerId, row, next);
  } catch (e) {
    if ((e as { name?: string }).name === 'ConditionalCheckFailedException') return { ok: false, reason: 'Conflict' };
    throw e;
  }
  return { ok: true, row: { ...row, AllyTree: next, AllyRev: (row.AllyRev ?? 0) + 1 }, refunded };
}

/** 노드 한 단계 (서버가 남은 포인트 · 열린 단 · 최대를 본다) */
export async function learnNode(playerId: string, nodeId: string): Promise<LearnResult> {
  const def = findSkillNode(nodeId);
  if (!def) return { ok: false, reason: 'UnknownNode' };
  const row = await readSkillTree(playerId);
  if (!row.Exists) return { ok: false, reason: 'NoPlayer' };
  const info = levelInfo(row.Xp);
  const block = learnBlock(row.Tree, def, info.Points - spentIn(row.Tree));
  if (block) return { ok: false, reason: block, row };
  const next = { ...row.Tree, [def.Id]: (row.Tree[def.Id] ?? 0) + 1 };
  try {
    await writeTree(playerId, row, next);
  } catch (e) {
    if ((e as { name?: string }).name === 'ConditionalCheckFailedException') return { ok: false, reason: 'Conflict' };
    throw e;
  }
  return { ok: true, row: { ...row, Tree: next, Rev: (row.Rev ?? 0) + 1 }, rank: next[def.Id] };
}

/** 모두 되돌리기 (언제든 무료 — 2026-11-30 계획 §2-3) */
export async function resetTree(playerId: string): Promise<{ ok: true; row: SkillTreeRow; refunded: number } | { ok: false; reason: string }> {
  const row = await readSkillTree(playerId);
  if (!row.Exists) return { ok: false, reason: 'NoPlayer' };
  const refunded = spentIn(row.Tree);
  if (refunded === 0) return { ok: true, row, refunded: 0 };
  try {
    await writeTree(playerId, row, {});
  } catch (e) {
    if ((e as { name?: string }).name === 'ConditionalCheckFailedException') return { ok: false, reason: 'Conflict' };
    throw e;
  }
  return { ok: true, row: { ...row, Tree: {}, Rev: (row.Rev ?? 0) + 1 }, refunded };
}

export interface XpGain {
  Gained: number;
  Xp: number;
  Level: number;
  LevelBefore: number;
  LevelUp: boolean;
  XpInto: number;
  XpNeed: number;
  Points: number; // 받은 스킬 포인트 모두
  PointsGained: number; // 이번에 늘어난 포인트
}

/** 경험치 더하기 (ADD — 겹쳐도 안전). gained 0 이면 읽기만 */
export async function addXp(playerId: string, gained: number): Promise<XpGain> {
  const g = Math.max(0, Math.floor(gained));
  let after = 0;
  if (g > 0) {
    const r = await client.send(
      new UpdateItemCommand({
        TableName: PLAYER_TABLE,
        Key: marshall({ PlayerID: playerId }),
        UpdateExpression: 'ADD PlayerXp :g',
        ConditionExpression: 'attribute_exists(PlayerID)',
        ExpressionAttributeValues: marshall({ ':g': g }),
        ReturnValues: 'UPDATED_NEW',
      })
    );
    after = Number(r.Attributes ? unmarshall(r.Attributes).PlayerXp : g) || g;
  } else {
    after = (await readSkillTree(playerId)).Xp;
  }
  const now = levelInfo(after);
  const before = levelInfo(after - g);
  return {
    Gained: g,
    Xp: now.Xp,
    Level: now.Level,
    LevelBefore: before.Level,
    LevelUp: now.Level > before.Level,
    XpInto: now.Into,
    XpNeed: now.Need,
    Points: now.Points,
    PointsGained: now.Points - before.Points,
  };
}

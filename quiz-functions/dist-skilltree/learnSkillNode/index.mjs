// learnSkillNode.ts
import { createErrorResponse, createSuccessResponse } from "quiz-utils/idempotencyUtils";

// friendStore.ts
import { BatchGetItemCommand, GetItemCommand as GetItemCommand2, QueryCommand } from "@aws-sdk/client-dynamodb";
import { marshall as marshall2, unmarshall as unmarshall2 } from "@aws-sdk/util-dynamodb";

// profileStore.ts
import {
  DynamoDBClient,
  GetItemCommand,
  TransactWriteItemsCommand,
  TransactionCanceledException
} from "@aws-sdk/client-dynamodb";
import { marshall, unmarshall } from "@aws-sdk/util-dynamodb";
var dynamoDBClient = new DynamoDBClient({ region: process.env.REGION });

// friendStore.ts
function getUserId(event) {
  return event.requestContext?.authorizer?.claims?.sub;
}
function parseBody(body) {
  try {
    return JSON.parse(body || "{}");
  } catch {
    return void 0;
  }
}

// skillTreeStore.ts
import { DynamoDBClient as DynamoDBClient3, GetItemCommand as GetItemCommand3, UpdateItemCommand as UpdateItemCommand2 } from "@aws-sdk/client-dynamodb";
import { marshall as marshall4, unmarshall as unmarshall4 } from "@aws-sdk/util-dynamodb";

// playerLevel.ts
var MAX_LEVEL = 30;
var BONUS_POINT_LEVELS = [10, 20, 30];
function xpToNext(level) {
  return 60 + 40 * level;
}
function pointsForLevel(level) {
  const lv = Math.max(1, Math.min(MAX_LEVEL, Math.floor(level)));
  return lv - 1 + BONUS_POINT_LEVELS.filter((b) => lv >= b).length;
}
function levelInfo(xpRaw) {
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

// allyLevel.ts
import { DynamoDBClient as DynamoDBClient2, UpdateItemCommand } from "@aws-sdk/client-dynamodb";
import { marshall as marshall3, unmarshall as unmarshall3 } from "@aws-sdk/util-dynamodb";
var ALLY_IDS = ["Char_001", "Char_002", "Char_003", "Char_004"];
var ALLY_MAX_LEVEL = 30;
var client = new DynamoDBClient2({ region: process.env.REGION || process.env.AWS_REGION });
function isAllyId(v) {
  return typeof v === "string" && ALLY_IDS.includes(v);
}
function allyXpToNext(level) {
  return 60 + 40 * level;
}
function allyLevelInfo(xpRaw) {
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
function cleanAllyXp(raw) {
  const m = raw && typeof raw === "object" ? raw : {};
  const out = {};
  for (const id of ALLY_IDS) out[id] = Math.max(0, Math.floor(Number(m[id]) || 0));
  return out;
}

// skillTreeCatalog.ts
var TIER_POINTS = [0, 0, 3, 7, 12];
var SKILL_NODES = [
  // 전투형 — 내 주문을 세게, 빠르게
  { Id: "c_power", Branch: "combat", Tier: 1, Max: 5 },
  { Id: "c_recite", Branch: "combat", Tier: 1, Max: 3 },
  { Id: "c_resonance", Branch: "combat", Tier: 2, Max: 3 },
  { Id: "c_boss", Branch: "combat", Tier: 2, Max: 3 },
  { Id: "c_pierce", Branch: "combat", Tier: 3, Max: 3 },
  { Id: "c_focus", Branch: "combat", Tier: 3, Max: 3 },
  { Id: "c_recite_mul", Branch: "combat", Tier: 4, Max: 2 },
  { Id: "c_chain", Branch: "combat", Tier: 4, Max: 1 },
  // 지원형 — 파티를 튼튼하게, 오래
  { Id: "s_hp", Branch: "support", Tier: 1, Max: 5 },
  { Id: "s_ally_power", Branch: "support", Tier: 1, Max: 5 },
  { Id: "s_guard", Branch: "support", Tier: 2, Max: 3 },
  { Id: "s_mana", Branch: "support", Tier: 2, Max: 3 },
  { Id: "s_ally_hp", Branch: "support", Tier: 3, Max: 3 },
  { Id: "s_evade", Branch: "support", Tier: 3, Max: 3 },
  { Id: "s_heal", Branch: "support", Tier: 4, Max: 2 },
  { Id: "s_revive", Branch: "support", Tier: 4, Max: 1 },
  // 스킬 — 내 공격 · 버프 스킬의 레벨 (2026-12-08). 한 단계 = Lv +1 (Lv1 → 5). 효과(피해 배 · 레벨 줄)는 게임 skills.json skill_levels · skills.<키>.levels
  { Id: "k_blast", Branch: "skill", Tier: 1, Max: 4 },
  { Id: "k_chain", Branch: "skill", Tier: 1, Max: 4 },
  { Id: "k_lance", Branch: "skill", Tier: 1, Max: 4 },
  { Id: "k_barrage", Branch: "skill", Tier: 1, Max: 4 },
  { Id: "k_meteor", Branch: "skill", Tier: 1, Max: 4 },
  { Id: "k_frost", Branch: "skill", Tier: 1, Max: 4 },
  { Id: "k_rally", Branch: "skill", Tier: 1, Max: 4 },
  { Id: "k_shield", Branch: "skill", Tier: 1, Max: 4 }
];
var ALLY_TECH_NODES = [
  { Id: "t1", Max: 4 },
  { Id: "t2", Max: 4 },
  { Id: "t3", Max: 4 },
  { Id: "t4", Max: 4 },
  { Id: "ult", Max: 4 }
];
function findAllyTechNode(id) {
  return typeof id === "string" ? ALLY_TECH_NODES.find((n) => n.Id === id) : void 0;
}
function allyTreePoints(level) {
  return Math.max(0, Math.floor(Number(level) || 1) - 1);
}
function cleanAllyTechTree(raw) {
  const m = raw && typeof raw === "object" ? raw : {};
  const out = {};
  for (const [k, v] of Object.entries(m)) {
    const def = findAllyTechNode(k);
    const n = Math.floor(Number(v) || 0);
    if (def && n > 0) out[k] = Math.min(def.Max, n);
  }
  return out;
}
function allyTechSpent(tree) {
  let n = 0;
  for (const v of Object.values(tree)) n += Math.max(0, Math.floor(Number(v) || 0));
  return n;
}
function findSkillNode(id) {
  return typeof id === "string" ? SKILL_NODES.find((n) => n.Id === id) : void 0;
}
function cleanTree(raw) {
  const out = {};
  for (const [k, v] of Object.entries(raw ?? {})) {
    const def = findSkillNode(k);
    const n = Math.floor(Number(v) || 0);
    if (def && n > 0) out[k] = Math.min(def.Max, n);
  }
  return out;
}
function spentIn(tree, branch) {
  let n = 0;
  for (const [k, v] of Object.entries(tree)) {
    const def = findSkillNode(k);
    if (def && (!branch || def.Branch === branch)) n += v;
  }
  return n;
}
function learnBlock(tree, def, unspent) {
  if ((tree[def.Id] ?? 0) >= def.Max) return "MaxRank";
  if (spentIn(tree, def.Branch) < (TIER_POINTS[def.Tier] ?? 0)) return "TierLocked";
  if (unspent < 1) return "NoPoints";
  return void 0;
}

// skillTreeStore.ts
var PLAYER_TABLE = "PlayerResources";
var client2 = new DynamoDBClient3({ region: process.env.REGION || process.env.AWS_REGION });
function cleanAllyTrees(raw) {
  const m = raw && typeof raw === "object" ? raw : {};
  const out = {};
  for (const id of ALLY_IDS) {
    const t = cleanAllyTechTree(m[id]);
    if (Object.keys(t).length > 0) out[id] = t;
  }
  return out;
}
async function readSkillTree(playerId) {
  const r = await client2.send(
    new GetItemCommand3({
      TableName: PLAYER_TABLE,
      Key: marshall4({ PlayerID: playerId }),
      ProjectionExpression: "PlayerID, PlayerXp, SkillTree, SkillTreeRev, AllyXp, AllySkillTree, AllySkillTreeRev",
      ConsistentRead: true
    })
  );
  const p = r.Item ? unmarshall4(r.Item) : {};
  return {
    Exists: !!r.Item,
    Xp: Math.max(0, Math.floor(Number(p.PlayerXp) || 0)),
    Tree: cleanTree(p.SkillTree),
    Rev: p.SkillTreeRev === void 0 ? void 0 : Number(p.SkillTreeRev) || 0,
    AllyXp: cleanAllyXp(p.AllyXp),
    AllyTree: cleanAllyTrees(p.AllySkillTree),
    AllyRev: p.AllySkillTreeRev === void 0 ? void 0 : Number(p.AllySkillTreeRev) || 0
  };
}
function allyTreeInfo(row, id) {
  const level = allyLevelInfo(row.AllyXp[id] ?? 0).Level;
  const points = allyTreePoints(level);
  const tree = row.AllyTree[id] ?? {};
  const spent = allyTechSpent(tree);
  return { Level: level, Points: points, Spent: spent, Unspent: Math.max(0, points - spent), Tree: tree };
}
function toClientSkillTree(row) {
  const info = levelInfo(row.Xp);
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
    AllyNodes: ALLY_TECH_NODES
  };
}
function revGuard(row) {
  return row.Rev === void 0 ? { cond: "attribute_not_exists(SkillTreeRev)", values: { ":rev1": 1 } } : { cond: "SkillTreeRev = :rev", values: { ":rev": row.Rev, ":rev1": row.Rev + 1 } };
}
async function writeTree(playerId, row, next) {
  const g = revGuard(row);
  await client2.send(
    new UpdateItemCommand2({
      TableName: PLAYER_TABLE,
      Key: marshall4({ PlayerID: playerId }),
      UpdateExpression: "SET SkillTree = :t, SkillTreeRev = :rev1, UpdatedAt = :now",
      ConditionExpression: `attribute_exists(PlayerID) AND ${g.cond}`,
      ExpressionAttributeValues: marshall4({ ":t": next, ":now": (/* @__PURE__ */ new Date()).toISOString(), ...g.values })
    })
  );
}
function allyRevGuard(row) {
  return row.AllyRev === void 0 ? { cond: "attribute_not_exists(AllySkillTreeRev)", values: { ":rev1": 1 } } : { cond: "AllySkillTreeRev = :rev", values: { ":rev": row.AllyRev, ":rev1": row.AllyRev + 1 } };
}
async function writeAllyTrees(playerId, row, next) {
  const g = allyRevGuard(row);
  await client2.send(
    new UpdateItemCommand2({
      TableName: PLAYER_TABLE,
      Key: marshall4({ PlayerID: playerId }),
      UpdateExpression: "SET AllySkillTree = :t, AllySkillTreeRev = :rev1, UpdatedAt = :now",
      ConditionExpression: `attribute_exists(PlayerID) AND ${g.cond}`,
      ExpressionAttributeValues: marshall4({ ":t": next, ":now": (/* @__PURE__ */ new Date()).toISOString(), ...g.values })
    })
  );
}
async function learnAllyNode(playerId, characterId, nodeId) {
  if (!isAllyId(characterId)) return { ok: false, reason: "UnknownCharacter" };
  const def = findAllyTechNode(nodeId);
  if (!def) return { ok: false, reason: "UnknownNode" };
  const row = await readSkillTree(playerId);
  if (!row.Exists) return { ok: false, reason: "NoPlayer" };
  const info = allyTreeInfo(row, characterId);
  if ((info.Tree[def.Id] ?? 0) >= def.Max) return { ok: false, reason: "MaxRank", row };
  if (info.Unspent < 1) return { ok: false, reason: "NoPoints", row };
  const rank = (info.Tree[def.Id] ?? 0) + 1;
  const next = { ...row.AllyTree, [characterId]: { ...info.Tree, [def.Id]: rank } };
  try {
    await writeAllyTrees(playerId, row, next);
  } catch (e) {
    if (e.name === "ConditionalCheckFailedException") return { ok: false, reason: "Conflict" };
    throw e;
  }
  return { ok: true, row: { ...row, AllyTree: next, AllyRev: (row.AllyRev ?? 0) + 1 }, rank };
}
async function learnNode(playerId, nodeId) {
  const def = findSkillNode(nodeId);
  if (!def) return { ok: false, reason: "UnknownNode" };
  const row = await readSkillTree(playerId);
  if (!row.Exists) return { ok: false, reason: "NoPlayer" };
  const info = levelInfo(row.Xp);
  const block = learnBlock(row.Tree, def, info.Points - spentIn(row.Tree));
  if (block) return { ok: false, reason: block, row };
  const next = { ...row.Tree, [def.Id]: (row.Tree[def.Id] ?? 0) + 1 };
  try {
    await writeTree(playerId, row, next);
  } catch (e) {
    if (e.name === "ConditionalCheckFailedException") return { ok: false, reason: "Conflict" };
    throw e;
  }
  return { ok: true, row: { ...row, Tree: next, Rev: (row.Rev ?? 0) + 1 }, rank: next[def.Id] };
}

// learnSkillNode.ts
var handler = async (event) => {
  const me = getUserId(event);
  if (!me) return createErrorResponse(401, "Unauthorized");
  const body = parseBody(event.body);
  const nodeId = String(body?.NodeId ?? "").trim();
  const characterId = String(body?.CharacterId ?? "").trim();
  const who = characterId ? `${characterId}.${nodeId}` : nodeId;
  try {
    const r = characterId ? await learnAllyNode(me, characterId, nodeId) : await learnNode(me, nodeId);
    if (!r.ok) {
      const code = r.reason === "UnknownNode" || r.reason === "UnknownCharacter" ? 400 : r.reason === "NoPlayer" ? 404 : 409;
      console.log(`[LearnSkillNode] ${me} ${who} refused: ${r.reason}`);
      return createErrorResponse(code, "Cannot learn", { Reason: r.reason, ...r.row ? toClientSkillTree(r.row) : {} });
    }
    console.log(`[LearnSkillNode] ${me} ${who} -> ${r.rank}`);
    return createSuccessResponse({ Learned: { NodeId: nodeId, Rank: r.rank, ...characterId ? { CharacterId: characterId } : {} }, ...toClientSkillTree(r.row) });
  } catch (e) {
    console.error("[LearnSkillNode]", e);
    return createErrorResponse(500, "Failed to learn");
  }
};
export {
  handler
};

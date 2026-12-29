// startBattle.ts
import { randomUUID } from "node:crypto";
import { DynamoDBClient as DynamoDBClient2, GetItemCommand, UpdateItemCommand as UpdateItemCommand2 } from "@aws-sdk/client-dynamodb";
import { marshall as marshall2, unmarshall as unmarshall2 } from "@aws-sdk/util-dynamodb";
import { createErrorResponse, createSuccessResponse } from "quiz-utils/idempotencyUtils";

// giftRules.ts
var MAX_STAMINA = 10;
var REGEN_INTERVAL_MS = 10 * 60 * 1e3;
function effectiveStamina(stored, lastUpdateAt, nowMs = Date.now()) {
  if (stored >= MAX_STAMINA || lastUpdateAt == null) return { stamina: Math.min(stored, MAX_STAMINA), clock: lastUpdateAt };
  const regen = Math.floor((nowMs - lastUpdateAt) / REGEN_INTERVAL_MS);
  if (regen <= 0) return { stamina: stored, clock: lastUpdateAt };
  const stamina = Math.min(stored + regen, MAX_STAMINA);
  return { stamina, clock: stamina >= MAX_STAMINA ? void 0 : lastUpdateAt + regen * REGEN_INTERVAL_MS };
}

// difficulty.ts
var DIFFICULTIES = {
  easy: { base: 200, timeScale: 1 },
  normal: { base: 300, timeScale: 1 },
  hard: { base: 400, timeScale: 2 },
  veryhard: { base: 500, timeScale: 3 }
};
function parseDifficulty(v) {
  return typeof v === "string" && Object.prototype.hasOwnProperty.call(DIFFICULTIES, v) ? v : void 0;
}

// towerRules.ts
var TOWER_FLOORS = 15;
function parseTowerFloor(v) {
  const n = typeof v === "string" && v.trim() !== "" ? Number(v) : typeof v === "number" ? v : NaN;
  return Number.isInteger(n) && n >= 1 && n <= TOWER_FLOORS ? n : void 0;
}
function towerOpen(floor, best) {
  return floor >= 1 && floor <= TOWER_FLOORS && floor <= Math.max(0, best) + 1;
}

// allyLevel.ts
import { DynamoDBClient, UpdateItemCommand } from "@aws-sdk/client-dynamodb";
import { marshall, unmarshall } from "@aws-sdk/util-dynamodb";
var client = new DynamoDBClient({ region: process.env.REGION || process.env.AWS_REGION });

// battleRules.ts
var BATTLE_STAMINA_COST = 1;
var STORY_STAGES = {
  // 2026-12-28 (게임 전투 일지 §310 — 사용자: "모든 몬스터 체력 2배, 등장 수 절반"): 막대도 절반 (waves.json tune.kills 0.5, 올림). 7 · 8화의 두 판을 더함
  p1_dike: { kills: 5, boss: false, minSeconds: 10 },
  // 1화 북쪽 둑
  p1_gate: { kills: 6, boss: false, minSeconds: 12 },
  // 4화 북문 앞
  p1_field: { kills: 6, boss: false, minSeconds: 12 },
  // 5화 북쪽 들판
  p1_bats: { kills: 6, boss: false, minSeconds: 12 },
  // 7화 잠 깬 박쥐 떼
  p1_festival: { kills: 7, boss: true, minSeconds: 14 }
  // 8화 축제 밤의 북문 (끝에 골렘)
};
function parseStoryStage(v) {
  return typeof v === "string" && Object.prototype.hasOwnProperty.call(STORY_STAGES, v) ? v : void 0;
}
function parseStartRequest(body) {
  const b = body ?? {};
  const quizId = typeof b.QuizID === "string" ? b.QuizID : typeof b.QuizID === "number" ? String(b.QuizID) : "";
  if (!/^[1-9]$/.test(quizId)) return "Bad QuizID";
  const requestId = typeof b.RequestId === "string" ? b.RequestId : "";
  if (!/^[A-Za-z0-9-]{8,64}$/.test(requestId)) return "Bad RequestId";
  const towerFloor = parseTowerFloor(b.TowerFloor);
  const storyStage = towerFloor ? void 0 : parseStoryStage(b.StoryStage);
  return { quizId, difficulty: parseDifficulty(b.Difficulty) ?? "easy", requestId, ...towerFloor ? { towerFloor } : {}, ...storyStage ? { storyStage } : {} };
}
function planStamina(stored, lastUpdateAt, nowMs, cost = BATTLE_STAMINA_COST) {
  const eff = stored >= MAX_STAMINA ? { stamina: stored, clock: void 0 } : effectiveStamina(stored, lastUpdateAt, nowMs);
  const before = eff.stamina;
  if (before < cost) {
    const clock2 = eff.clock;
    return { ok: false, before, after: before, clock: clock2, nextAt: clock2 !== void 0 ? clock2 + REGEN_INTERVAL_MS : void 0 };
  }
  const after = before - cost;
  if (after >= MAX_STAMINA) return { ok: true, before, after };
  const clock = before >= MAX_STAMINA || eff.clock === void 0 ? nowMs : eff.clock;
  return { ok: true, before, after, clock, nextAt: clock + REGEN_INTERVAL_MS };
}

// startBattle.ts
var dynamoDBClient = new DynamoDBClient2({ region: process.env.REGION });
var PLAYER_TABLE = "PlayerResources";
var TRIES = 4;
function getUserId(event) {
  return event.requestContext?.authorizer?.claims?.sub;
}
function isConditionFailure(e) {
  return e?.name === "ConditionalCheckFailedException";
}
function publicBattle(b) {
  return {
    BattleId: b.BattleId,
    QuizID: b.QuizID,
    Difficulty: b.Difficulty,
    CharacterId: b.CharacterId ?? null,
    StartedAt: b.StartedAt,
    StartedAtMs: b.StartedAtMs,
    Cost: b.Cost,
    Tower: b.Tower ?? null,
    Story: b.Story ?? null
    // 이야기 판 (2026-12-01) — 기기 로그로 서버가 받았는지 본다
  };
}
var handler = async (event) => {
  const me = getUserId(event);
  if (!me) return createErrorResponse(401, "Unauthorized");
  let body;
  try {
    body = JSON.parse(event.body || "{}");
  } catch {
    return createErrorResponse(400, "Bad JSON", { Reason: "BadRequest" });
  }
  const req = parseStartRequest(body);
  if (typeof req === "string") return createErrorResponse(400, req, { Reason: "BadRequest" });
  try {
    for (let attempt = 0; attempt < TRIES; attempt++) {
      const res = await dynamoDBClient.send(
        new GetItemCommand({
          TableName: PLAYER_TABLE,
          Key: marshall2({ PlayerID: me }),
          ProjectionExpression: "PlayerID, Stamina, LastStaminaUpdateAt, SelectedCharacterId, BattleSession, TowerBest",
          ConsistentRead: true
        })
      );
      if (!res.Item) return createErrorResponse(404, "Player not found", { Reason: "NoPlayer" });
      const player = unmarshall2(res.Item);
      const towerBest = Math.max(0, Math.floor(Number(player.TowerBest) || 0));
      const nowMs = Date.now();
      const stored = player.Stamina === void 0 ? MAX_STAMINA : Number(player.Stamina);
      const lastClock = player.LastStaminaUpdateAt === void 0 ? void 0 : Number(player.LastStaminaUpdateAt);
      const prev = player.BattleSession;
      if (prev && prev.RequestId === req.requestId) {
        const plan2 = planStamina(stored, lastClock, nowMs, 0);
        console.log(`[StartBattle] ${me} replay ${prev.BattleId} (request ${req.requestId}) stamina ${plan2.before}`);
        return createSuccessResponse({
          Battle: publicBattle(prev),
          Stamina: plan2.before,
          MaxStamina: MAX_STAMINA,
          LastStaminaUpdateAt: plan2.clock ?? null,
          NextStaminaAt: plan2.clock !== void 0 ? plan2.clock + REGEN_INTERVAL_MS : null,
          Replayed: true,
          TowerBest: towerBest
        });
      }
      const plan = planStamina(stored, lastClock, nowMs, BATTLE_STAMINA_COST);
      if (!plan.ok) {
        console.log(`[StartBattle] ${me} no stamina (${plan.before})`);
        return createErrorResponse(409, "Insufficient stamina", {
          Reason: "NoStamina",
          Stamina: plan.before,
          MaxStamina: MAX_STAMINA,
          NextStaminaAt: plan.nextAt ?? null
        });
      }
      const now = new Date(nowMs).toISOString();
      const tower = req.towerFloor !== void 0 && towerOpen(req.towerFloor, towerBest) ? req.towerFloor : void 0;
      if (req.towerFloor !== void 0 && tower === void 0) {
        console.log(`[StartBattle] ${me} tower floor ${req.towerFloor} not open (best ${towerBest}) - plain battle`);
      }
      const battle = {
        BattleId: randomUUID(),
        RequestId: req.requestId,
        QuizID: req.quizId,
        Difficulty: req.difficulty,
        ...player.SelectedCharacterId ? { CharacterId: player.SelectedCharacterId } : {},
        StartedAt: now,
        StartedAtMs: nowMs,
        Status: "Active",
        Cost: BATTLE_STAMINA_COST,
        ...tower !== void 0 ? { Tower: tower } : {},
        ...req.storyStage !== void 0 ? { Story: req.storyStage } : {}
        // 이야기 판 (2026-12-01 게임 §146-1)
      };
      const values = { ":s": plan.after, ":now": now, ":b": battle };
      const conds = ["attribute_exists(PlayerID)"];
      if (player.Stamina === void 0) conds.push("attribute_not_exists(Stamina)");
      else {
        conds.push("Stamina = :old");
        values[":old"] = player.Stamina;
      }
      if (player.LastStaminaUpdateAt === void 0) conds.push("attribute_not_exists(LastStaminaUpdateAt)");
      else {
        conds.push("LastStaminaUpdateAt = :oldClock");
        values[":oldClock"] = player.LastStaminaUpdateAt;
      }
      let update = "SET Stamina = :s, UpdatedAt = :now, BattleSession = :b";
      if (plan.clock !== void 0) {
        update += ", LastStaminaUpdateAt = :clock";
        values[":clock"] = plan.clock;
      } else {
        update += " REMOVE LastStaminaUpdateAt";
      }
      try {
        await dynamoDBClient.send(
          new UpdateItemCommand2({
            TableName: PLAYER_TABLE,
            Key: marshall2({ PlayerID: me }),
            UpdateExpression: update,
            ConditionExpression: conds.join(" AND "),
            ExpressionAttributeValues: marshall2(values, { removeUndefinedValues: true })
          })
        );
      } catch (e) {
        if (!isConditionFailure(e)) throw e;
        console.log(`[StartBattle] ${me} stamina changed while starting - retry ${attempt + 1}`);
        continue;
      }
      console.log(
        `[StartBattle] ${me} battle ${battle.BattleId} quiz ${battle.QuizID} ${battle.Difficulty} char ${battle.CharacterId ?? "-"} stamina ${plan.before} -> ${plan.after} tower ${battle.Tower ?? "-"} (best ${towerBest}) story ${battle.Story ?? "-"}`
      );
      return createSuccessResponse({
        Battle: publicBattle(battle),
        Stamina: plan.after,
        MaxStamina: MAX_STAMINA,
        LastStaminaUpdateAt: plan.clock ?? null,
        NextStaminaAt: plan.nextAt ?? null,
        Replayed: false,
        TowerBest: towerBest
      });
    }
    return createErrorResponse(409, "Busy", { Reason: "Busy" });
  } catch (e) {
    console.error("[StartBattle] error", e);
    return createErrorResponse(500, "Battle start error", { Reason: "ServerError" });
  }
};
export {
  handler
};

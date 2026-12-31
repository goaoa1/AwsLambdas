// finishBattle.ts
import { DynamoDBClient as DynamoDBClient9, GetItemCommand as GetItemCommand7, UpdateItemCommand as UpdateItemCommand9 } from "@aws-sdk/client-dynamodb";
import { marshall as marshall8, unmarshall as unmarshall7 } from "@aws-sdk/util-dynamodb";
import { createErrorResponse, createSuccessResponse } from "quiz-utils/idempotencyUtils";
import { gradeUserAnswer } from "quiz-utils/gradingManager";
import { getQuizData } from "quiz-utils/quizManager";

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
function questionSetId(quizId, difficulty) {
  const n = Number(quizId);
  if (!difficulty || !Number.isInteger(n) || n < 1 || n > 9) return quizId;
  return String(DIFFICULTIES[difficulty].base + 10 + n);
}

// questionStats.ts
import { DynamoDBClient, GetItemCommand, UpdateItemCommand } from "@aws-sdk/client-dynamodb";
var QUESTION_STATS_TABLE = "PlayerQuestionStats";
var ddb = new DynamoDBClient({ region: process.env.REGION });
var key = (questionId) => String(questionId).replace(/[^0-9A-Za-z_]/g, "_");
function timedMs(correct, ms) {
  if (!correct || typeof ms !== "number" || !Number.isFinite(ms)) return void 0;
  if (ms < 150 || ms > 6e4) return void 0;
  return Math.round(Math.min(ms, 2e4));
}
async function addCounts(playerId, counts) {
  const ids = Object.keys(counts);
  for (let i = 0; i < ids.length; i += 40) {
    const names = {};
    const values = { ":now": { S: (/* @__PURE__ */ new Date()).toISOString() } };
    const parts = [];
    ids.slice(i, i + 40).forEach((id, j) => {
      const q = key(id);
      names[`#a${j}`] = `A_${q}`;
      names[`#c${j}`] = `C_${q}`;
      values[`:a${j}`] = { N: String(counts[id].A) };
      values[`:c${j}`] = { N: String(counts[id].C) };
      parts.push(`#a${j} :a${j}`, `#c${j} :c${j}`);
      const n = counts[id].N ?? 0;
      if (n > 0) {
        names[`#t${j}`] = `T_${q}`;
        names[`#n${j}`] = `N_${q}`;
        values[`:t${j}`] = { N: String(Math.round(counts[id].T ?? 0)) };
        values[`:n${j}`] = { N: String(n) };
        parts.push(`#t${j} :t${j}`, `#n${j} :n${j}`);
      }
    });
    await ddb.send(
      new UpdateItemCommand({
        TableName: QUESTION_STATS_TABLE,
        Key: { PlayerID: { S: playerId } },
        UpdateExpression: `SET UpdatedAt = :now ADD ${parts.join(", ")}`,
        ExpressionAttributeNames: names,
        ExpressionAttributeValues: values
      })
    );
  }
}
async function readStats(playerId) {
  const res = await ddb.send(
    new GetItemCommand({ TableName: QUESTION_STATS_TABLE, Key: { PlayerID: { S: playerId } }, ConsistentRead: true })
  );
  const out = {};
  for (const [name, value] of Object.entries(res.Item || {})) {
    const m = /^([ACTN])_(.+)$/.exec(name);
    if (!m || value.N === void 0) continue;
    const row = out[m[2]] ??= { A: 0, C: 0 };
    row[m[1]] = Number(value.N);
  }
  return out;
}

// achievementStats.ts
import { DynamoDBClient as DynamoDBClient2, GetItemCommand as GetItemCommand2, UpdateItemCommand as UpdateItemCommand2 } from "@aws-sdk/client-dynamodb";
import { marshall, unmarshall } from "@aws-sdk/util-dynamodb";
var STATS_TABLE = "PlayerStats";
var client = new DynamoDBClient2({ region: process.env.REGION || process.env.AWS_REGION });
function battleStatUpdate(b) {
  const adds = [];
  const values = {};
  const add = (field, key2, value) => {
    adds.push(`${field} ${key2}`);
    values[key2] = value;
  };
  if (b.Corrects > 0) add("CorrectAnswers", ":correct", b.Corrects);
  if (b.Kills > 0) add("BattleKills", ":kills", b.Kills);
  if (b.Recites > 0) add("BattleRecites", ":recites", b.Recites);
  if (b.Interrupts > 0) add("BossInterrupts", ":breaks", b.Interrupts);
  if (b.Dodged > 0) add("BattleDodges", ":dodged", b.Dodged);
  if (b.Win) {
    if (b.QuizDone) {
      add("QuizzesCompleted", ":one", 1);
      if (b.QuizID) add("ClearedQuizIds", ":quiz", /* @__PURE__ */ new Set([String(b.QuizID)]));
      if (b.Wrong === 0) adds.push("PerfectQuizzes :one");
    }
    if (b.CharacterId) add("CharactersPlayed", ":char", /* @__PURE__ */ new Set([b.CharacterId]));
  }
  return adds.length ? { adds, values } : null;
}
async function addFinishedBattle(b) {
  const u = battleStatUpdate(b);
  if (!u) return false;
  await client.send(
    new UpdateItemCommand2({
      TableName: STATS_TABLE,
      Key: marshall({ PlayerID: b.PlayerID }),
      UpdateExpression: `ADD ${u.adds.join(", ")}`,
      ExpressionAttributeValues: marshall(u.values, { convertClassInstanceToMap: false })
    })
  );
  return true;
}

// quizMilk.ts
import { DynamoDBClient as DynamoDBClient3, GetItemCommand as GetItemCommand3, UpdateItemCommand as UpdateItemCommand3 } from "@aws-sdk/client-dynamodb";
import { marshall as marshall2, unmarshall as unmarshall2 } from "@aws-sdk/util-dynamodb";
var client2 = new DynamoDBClient3({ region: process.env.REGION || process.env.AWS_REGION });
var PLAYER_TABLE = "PlayerResources";
var QUIZ_MILK_PER_QUIZ = 1;
var QUIZ_MILK_DAILY_CAP = 5;
function kstDay(now = Date.now()) {
  return new Date(now + 9 * 3600 * 1e3).toISOString().slice(0, 10);
}
var isConditional = (e) => e?.name === "ConditionalCheckFailedException";
function toGrant(attrs, gift, day) {
  const a = attrs ? unmarshall2(attrs) : {};
  const total = Number(a.QuizMilk);
  const today = a.QuizMilkDay === day ? Number(a.QuizMilkToday) : 0;
  return {
    gift,
    total: Number.isFinite(total) && total > 0 ? Math.floor(total) : 0,
    today: Number.isFinite(today) && today > 0 ? Math.floor(today) : 0,
    cap: QUIZ_MILK_DAILY_CAP
  };
}
async function grantQuizMilk(playerId, n = QUIZ_MILK_PER_QUIZ, now = Date.now()) {
  const day = kstDay(now);
  const Key = marshall2({ PlayerID: playerId });
  try {
    const r2 = await client2.send(
      new UpdateItemCommand3({
        TableName: PLAYER_TABLE,
        Key,
        UpdateExpression: "ADD QuizMilk :n, QuizMilkToday :n",
        ConditionExpression: "attribute_exists(PlayerID) AND QuizMilkDay = :day AND QuizMilkToday < :cap",
        ExpressionAttributeValues: marshall2({ ":n": n, ":day": day, ":cap": QUIZ_MILK_DAILY_CAP }),
        ReturnValues: "ALL_NEW"
      })
    );
    return toGrant(r2.Attributes, n, day);
  } catch (e) {
    if (!isConditional(e)) throw e;
  }
  try {
    const r2 = await client2.send(
      new UpdateItemCommand3({
        TableName: PLAYER_TABLE,
        Key,
        UpdateExpression: "SET QuizMilkDay = :day, QuizMilkToday = :n ADD QuizMilk :n",
        ConditionExpression: "attribute_exists(PlayerID) AND (attribute_not_exists(QuizMilkDay) OR QuizMilkDay <> :day)",
        ExpressionAttributeValues: marshall2({ ":n": n, ":day": day }),
        ReturnValues: "ALL_NEW"
      })
    );
    return toGrant(r2.Attributes, n, day);
  } catch (e) {
    if (!isConditional(e)) throw e;
  }
  const r = await client2.send(
    new GetItemCommand3({
      TableName: PLAYER_TABLE,
      Key,
      ProjectionExpression: "QuizMilk, QuizMilkDay, QuizMilkToday"
    })
  );
  return toGrant(r.Item, 0, day);
}

// gearRewards.ts
import { DynamoDBClient as DynamoDBClient5, UpdateItemCommand as UpdateItemCommand5 } from "@aws-sdk/client-dynamodb";
import { marshall as marshall4 } from "@aws-sdk/util-dynamodb";

// gearCatalog.ts
var MAX_GEAR_COUNT = 5;
var BOOK_ID = "Book_Skill";
var BOOK_NAME = "\uC2A4\uD0AC \uCC45";
var MAX_BOOK_COUNT = 99;
var GEAR = [
  { ItemId: "Gear_W_Branch", Slot: "Weapon", Rarity: "Common", Name: "\uB098\uBB47\uAC00\uC9C0 \uC9C0\uD321\uC774", Desc: "\uC8FC\uBB38 \uC704\uB825 +10%", Stats: { Power: 0.1 }, Price: 120, Level: 0 },
  { ItemId: "Gear_W_Oak", Slot: "Weapon", Rarity: "Rare", Name: "\uCC38\uB098\uBB34 \uC9C0\uD321\uC774", Desc: "\uC8FC\uBB38 \uC704\uB825 +20%", Stats: { Power: 0.2 }, Price: 300, Level: 0 },
  { ItemId: "Gear_W_Star", Slot: "Weapon", Rarity: "Epic", Name: "\uBCC4\uBE5B \uC9C0\uD321\uC774", Desc: "\uC8FC\uBB38 \uC704\uB825 +35%", Stats: { Power: 0.35 }, Price: 0, Level: 0 },
  { ItemId: "Gear_A_Cloak", Slot: "Armor", Rarity: "Common", Name: "\uB204\uBE48 \uB9DD\uD1A0", Desc: "\uCCB4\uB825 +20", Stats: { Hp: 20 }, Price: 100, Level: 0 },
  { ItemId: "Gear_A_Robe", Slot: "Armor", Rarity: "Rare", Name: "\uACAC\uC2B5\uC0DD \uB85C\uBE0C", Desc: "\uCCB4\uB825 +35, \uBC1B\uB294 \uD53C\uD574 \u221210%", Stats: { Hp: 35, Guard: 0.1 }, Price: 280, Level: 0 },
  { ItemId: "Gear_A_Silver", Slot: "Armor", Rarity: "Epic", Name: "\uC740\uC2E4 \uB85C\uBE0C", Desc: "\uCCB4\uB825 +50, \uBC1B\uB294 \uD53C\uD574 \u221220%", Stats: { Hp: 50, Guard: 0.2 }, Price: 0, Level: 0 },
  { ItemId: "Gear_C_Bell", Slot: "Accessory", Rarity: "Common", Name: "\uBC15\uC790 \uBC29\uC6B8", Desc: "\uC554\uC1A1 \uC2DC\uAC04 +0.5\uCD08", Stats: { Recite: 0.5 }, Price: 150, Level: 0 },
  { ItemId: "Gear_C_Ring", Slot: "Accessory", Rarity: "Rare", Name: "\uB9C8\uB825 \uBC18\uC9C0", Desc: "\uB9C8\uB825 +25%", Stats: { Mana: 0.25 }, Price: 260, Level: 0 },
  { ItemId: "Gear_C_Pendant", Slot: "Accessory", Rarity: "Epic", Name: "\uACF5\uBA85 \uBAA9\uAC78\uC774", Desc: "\uACF5\uBA85\uC774 30% \uBE68\uB9AC \uCC2C\uB2E4", Stats: { Resonance: 0.3 }, Price: 0, Level: 0 }
];
var REWARD_BY_DIFFICULTY = {
  easy: { BookChance: 0, ExtraBookChance: 0, GearChance: 0.08 },
  normal: { BookChance: 0, ExtraBookChance: 0, GearChance: 0.15 },
  hard: { BookChance: 0, ExtraBookChance: 0, GearChance: 0.25 },
  veryhard: { BookChance: 0, ExtraBookChance: 0, GearChance: 0.4 }
};
var BOSS_GEAR_BONUS = 0.1;
var STONE_ID = "Mat_EnhanceStone";
var STONE_NAME = "\uAC15\uD654\uC11D";
var STONES_BY_DIFFICULTY = { easy: 1, normal: 2, hard: 3, veryhard: 4 };
var STONES_FOR_FULL_GEAR = 2;
function rarityWeights(volume) {
  if (volume >= 17) return { Common: 0.4, Rare: 0.4, Epic: 0.2 };
  if (volume >= 14) return { Common: 0.7, Rare: 0.3, Epic: 0 };
  return { Common: 1, Rare: 0, Epic: 0 };
}
function findGear(id) {
  return id ? GEAR.find((g) => g.ItemId === id) : void 0;
}

// itemCatalog.ts
var MAX_ITEM_COUNT = 99;
var ITEMS = [
  { ItemId: "Item_StaminaS", Name: "\uC791\uC740 \uBB3C\uC57D", Desc: "\uC2A4\uD0DC\uBBF8\uB098 +1", Stamina: 1, Price: 30 },
  { ItemId: "Item_StaminaL", Name: "\uD070 \uBB3C\uC57D", Desc: "\uC2A4\uD0DC\uBBF8\uB098 +3", Stamina: 3, Price: 80 },
  { ItemId: "Item_StaminaFull", Name: "\uAC00\uB4DD \uCC44\uC6B0\uAE30", Desc: "\uC2A4\uD0DC\uBBF8\uB098\uB97C 10\uAE4C\uC9C0", Stamina: "Full", Price: 200 }
];
function findItem(id) {
  return id ? ITEMS.find((i) => i.ItemId === id) : void 0;
}

// inventoryStore.ts
import { DynamoDBClient as DynamoDBClient4, GetItemCommand as GetItemCommand4, UpdateItemCommand as UpdateItemCommand4 } from "@aws-sdk/client-dynamodb";
import { marshall as marshall3, unmarshall as unmarshall3 } from "@aws-sdk/util-dynamodb";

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

// inventoryStore.ts
var PLAYER_TABLE2 = "PlayerResources";
var client3 = new DynamoDBClient4({ region: process.env.REGION || process.env.AWS_REGION });
async function readPlayerItems(playerId, nowMs = Date.now()) {
  const r = await client3.send(
    new GetItemCommand4({
      TableName: PLAYER_TABLE2,
      Key: marshall3({ PlayerID: playerId }),
      ProjectionExpression: "PlayerID, #items, Credits, Stamina, LastStaminaUpdateAt",
      ExpressionAttributeNames: { "#items": "Items" }
      // Items 는 DynamoDB 예약어
    })
  );
  const p = r.Item ? unmarshall3(r.Item) : {};
  const stored = Number(p.Stamina) || 0;
  const eff = effectiveStamina(stored, p.LastStaminaUpdateAt, nowMs);
  const items = {};
  for (const [k, v] of Object.entries(p.Items ?? {})) items[k] = Number(v) || 0;
  return { Items: items, Credits: Number(p.Credits) || 0, StoredStamina: stored, Stamina: eff.stamina, Clock: eff.clock, Exists: !!r.Item };
}
async function ensureItemsMap(playerId) {
  try {
    await client3.send(
      new UpdateItemCommand4({
        TableName: PLAYER_TABLE2,
        Key: marshall3({ PlayerID: playerId }),
        UpdateExpression: "SET #items = if_not_exists(#items, :empty)",
        ConditionExpression: "attribute_exists(PlayerID)",
        ExpressionAttributeNames: { "#items": "Items" },
        ExpressionAttributeValues: marshall3({ ":empty": {} })
      })
    );
  } catch (e) {
    if (e.name !== "ConditionalCheckFailedException") throw e;
  }
}
function grantItemsExpression(grants, current, prefix = "g") {
  const sets = [];
  const conds = [];
  const names = { "#items": "Items" };
  const values = {};
  const granted = {};
  let i = 0;
  for (const [itemId, n] of Object.entries(grants)) {
    if (!n || n <= 0) continue;
    const cur = current[itemId] ?? 0;
    const next = Math.min(MAX_ITEM_COUNT, cur + n);
    granted[itemId] = next - cur;
    names[`#${prefix}${i}`] = itemId;
    values[`:${prefix}${i}`] = next;
    sets.push(`#items.#${prefix}${i} = :${prefix}${i}`);
    values[`:${prefix}c${i}`] = cur;
    conds.push(`(attribute_not_exists(#items.#${prefix}${i}) OR #items.#${prefix}${i} = :${prefix}c${i})`);
    i++;
  }
  if (!sets.length) delete names["#items"];
  return { sets, conds, names, values, granted };
}

// gearRewards.ts
var client4 = new DynamoDBClient5({ region: process.env.REGION || process.env.AWS_REGION });
function rollBattleRewards(difficulty, quizId, bossDown, current, rnd = Math.random) {
  const cfg = REWARD_BY_DIFFICULTY[difficulty] ?? REWARD_BY_DIFFICULTY.normal;
  let books = 0;
  let stones = STONES_BY_DIFFICULTY[difficulty] ?? STONES_BY_DIFFICULTY.normal;
  if (rnd() < cfg.BookChance) books++;
  if (cfg.ExtraBookChance > 0 && rnd() < cfg.ExtraBookChance) books++;
  let gearId;
  if (rnd() < Math.min(1, cfg.GearChance + (bossDown ? BOSS_GEAR_BONUS : 0))) {
    const volume = 10 + (Number(quizId) || 1);
    const w = rarityWeights(volume);
    let r = rnd();
    let rarity = "Common";
    for (const k of ["Common", "Rare", "Epic"]) {
      if (r < w[k]) {
        rarity = k;
        break;
      }
      r -= w[k];
    }
    const notFull = (id) => (current[id] ?? 0) < MAX_GEAR_COUNT;
    let pool = GEAR.filter((g) => g.Rarity === rarity && notFull(g.ItemId));
    if (!pool.length) pool = GEAR.filter((g) => w[g.Rarity] > 0 && notFull(g.ItemId));
    if (pool.length) gearId = pool[Math.min(pool.length - 1, Math.floor(rnd() * pool.length))].ItemId;
    else stones += STONES_FOR_FULL_GEAR;
  }
  const grants = {};
  const lines = [];
  if (gearId) {
    const g = GEAR.find((x) => x.ItemId === gearId);
    grants[gearId] = 1;
    lines.push({ ItemId: gearId, Name: g.Name, Kind: "Gear", Count: 1, Slot: g.Slot, Rarity: g.Rarity });
  }
  const bookRoom = Math.max(0, MAX_BOOK_COUNT - (current[BOOK_ID] ?? 0));
  const bookGrant = Math.min(books, bookRoom);
  if (bookGrant > 0) {
    grants[BOOK_ID] = bookGrant;
    lines.push({ ItemId: BOOK_ID, Name: BOOK_NAME, Kind: "Book", Count: bookGrant });
  }
  const stoneGrant = Math.min(stones, Math.max(0, MAX_ITEM_COUNT - (current[STONE_ID] ?? 0)));
  if (stoneGrant > 0) {
    grants[STONE_ID] = stoneGrant;
    lines.push({ ItemId: STONE_ID, Name: STONE_NAME, Kind: "Stone", Count: stoneGrant });
  }
  return { grants, lines };
}
async function grantBattleRewards(playerId, difficulty, quizId, bossDown) {
  await ensureItemsMap(playerId);
  for (let attempt = 0; attempt < 3; attempt++) {
    const row = await readPlayerItems(playerId);
    const { grants, lines } = rollBattleRewards(difficulty, quizId, bossDown, row.Items);
    if (!lines.length) return [];
    const ex = grantItemsExpression(grants, row.Items, "r");
    if (!ex.sets.length) return [];
    try {
      await client4.send(
        new UpdateItemCommand5({
          TableName: PLAYER_TABLE2,
          Key: marshall4({ PlayerID: playerId }),
          UpdateExpression: `SET ${ex.sets.join(", ")}`,
          ConditionExpression: ex.conds.join(" AND "),
          ExpressionAttributeNames: ex.names,
          ExpressionAttributeValues: marshall4(ex.values)
        })
      );
      return lines;
    } catch (e) {
      if (e.name !== "ConditionalCheckFailedException") throw e;
    }
  }
  return [];
}

// towerStore.ts
import { DynamoDBClient as DynamoDBClient6, GetItemCommand as GetItemCommand5, UpdateItemCommand as UpdateItemCommand6 } from "@aws-sdk/client-dynamodb";
import { marshall as marshall5, unmarshall as unmarshall4 } from "@aws-sdk/util-dynamodb";

// towerRules.ts
var TOWER_FLOORS = 15;
var TOWER_REWARDS = {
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
  15: { Credits: 200, Items: { Gear_C_Pendant: 1 } }
};
var GEAR_FULL_CREDITS = 100;
var TOWER_MIN_CORRECTS = 5;
function towerOpen(floor, best) {
  return floor >= 1 && floor <= TOWER_FLOORS && floor <= Math.max(0, best) + 1;
}

// towerStore.ts
var client5 = new DynamoDBClient6({ region: process.env.REGION || process.env.AWS_REGION });
function itemName(id) {
  return findGear(id)?.Name ?? findItem(id)?.Name ?? id;
}
async function readTowerRow(playerId) {
  const r = await client5.send(
    new GetItemCommand5({
      TableName: PLAYER_TABLE2,
      Key: marshall5({ PlayerID: playerId }),
      ProjectionExpression: "PlayerID, #items, TowerBest",
      ExpressionAttributeNames: { "#items": "Items" },
      // Items 는 DynamoDB 예약어
      ConsistentRead: true
    })
  );
  const p = r.Item ? unmarshall4(r.Item) : {};
  const items = {};
  for (const [k, v] of Object.entries(p.Items ?? {})) items[k] = Number(v) || 0;
  return { items, best: Math.max(0, Math.floor(Number(p.TowerBest) || 0)), hasBest: p.TowerBest !== void 0 };
}
async function towerStatus(playerId, floor) {
  const row = await readTowerRow(playerId);
  return { Floor: floor, Best: row.best, NewBest: false, Credits: 0, Rewards: [], Floors: TOWER_FLOORS };
}
async function grantTowerClear(playerId, floor, nowIso) {
  await ensureItemsMap(playerId);
  for (let attempt = 0; attempt < 3; attempt++) {
    const row2 = await readTowerRow(playerId);
    if (floor <= row2.best || !towerOpen(floor, row2.best)) {
      return { Floor: floor, Best: row2.best, NewBest: false, Credits: 0, Rewards: [], Floors: TOWER_FLOORS };
    }
    const reward = TOWER_REWARDS[floor] ?? { Credits: 0 };
    let credits = reward.Credits;
    const grants = {};
    const lines = [];
    for (const [id, n] of Object.entries(reward.Items ?? {})) {
      if (!n || n <= 0) continue;
      if (findGear(id)) {
        if ((row2.items[id] ?? 0) >= MAX_GEAR_COUNT) {
          credits += GEAR_FULL_CREDITS;
          continue;
        }
        grants[id] = 1;
        lines.push({ ItemId: id, Name: itemName(id), Kind: "Gear", Count: 1 });
      } else {
        grants[id] = n;
        lines.push({ ItemId: id, Name: itemName(id), Kind: "Item", Count: n });
      }
    }
    if (credits > 0) lines.unshift({ ItemId: "Credits", Name: "\uD06C\uB808\uB527", Kind: "Credits", Count: credits });
    const ex = grantItemsExpression(grants, row2.items, "t");
    const sets = [...ex.sets, "TowerBest = :tb", "TowerBestAt = :tat", "UpdatedAt = :tat"];
    const values = { ...ex.values, ":tb": floor, ":tat": nowIso };
    if (credits > 0) {
      sets.push("Credits = if_not_exists(Credits, :tzero) + :tc");
      values[":tzero"] = 0;
      values[":tc"] = credits;
    }
    const conds = ["attribute_exists(PlayerID)", ...ex.conds];
    if (row2.hasBest) {
      conds.push("TowerBest = :tprev");
      values[":tprev"] = row2.best;
    } else {
      conds.push("attribute_not_exists(TowerBest)");
    }
    try {
      await client5.send(
        new UpdateItemCommand6({
          TableName: PLAYER_TABLE2,
          Key: marshall5({ PlayerID: playerId }),
          UpdateExpression: `SET ${sets.join(", ")}`,
          ConditionExpression: conds.join(" AND "),
          ...Object.keys(ex.names).length ? { ExpressionAttributeNames: ex.names } : {},
          ExpressionAttributeValues: marshall5(values)
        })
      );
      return { Floor: floor, Best: floor, NewBest: true, Credits: credits, Rewards: lines, Floors: TOWER_FLOORS };
    } catch (e) {
      if (e.name !== "ConditionalCheckFailedException") throw e;
      console.log(`[Tower] ${playerId} floor ${floor}: record or items changed while granting - retry ${attempt + 1}`);
    }
  }
  const row = await readTowerRow(playerId);
  return { Floor: floor, Best: row.best, NewBest: false, Credits: 0, Rewards: [], Floors: TOWER_FLOORS };
}

// playerLevel.ts
var MAX_LEVEL = 30;
var BONUS_POINT_LEVELS = [10, 20, 30];
var TOWER_XP_PER_FLOOR = 30;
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
function battleXp(win, corrects, kills, trusted) {
  if (!trusted) return 0;
  const base = 10 + Math.min(60, Math.max(0, corrects)) + Math.min(40, Math.max(0, kills));
  return Math.round(base * (win ? 1.5 : 1));
}

// skillTreeStore.ts
import { DynamoDBClient as DynamoDBClient8, GetItemCommand as GetItemCommand6, UpdateItemCommand as UpdateItemCommand8 } from "@aws-sdk/client-dynamodb";
import { marshall as marshall7, unmarshall as unmarshall6 } from "@aws-sdk/util-dynamodb";

// allyLevel.ts
import { DynamoDBClient as DynamoDBClient7, UpdateItemCommand as UpdateItemCommand7 } from "@aws-sdk/client-dynamodb";
import { marshall as marshall6, unmarshall as unmarshall5 } from "@aws-sdk/util-dynamodb";
var ALLY_IDS = ["Char_001", "Char_002", "Char_003", "Char_004"];
var ALLY_MAX_LEVEL = 30;
var ALLY_POWER_PER_LEVEL_CAP = 0.06;
var PLAYER_TABLE3 = "PlayerResources";
var client6 = new DynamoDBClient7({ region: process.env.REGION || process.env.AWS_REGION });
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
function parseParty(v) {
  if (!Array.isArray(v)) return [];
  return [...new Set(v.filter(isAllyId))].slice(0, ALLY_IDS.length);
}
function allyDamageMul(levels) {
  let top = 1;
  for (const l of levels) top = Math.max(top, Math.max(1, Math.min(ALLY_MAX_LEVEL, Math.floor(Number(l)) || 1)));
  return 1 + ALLY_POWER_PER_LEVEL_CAP * (top - 1);
}
async function addAllyXp(playerId, party, gained) {
  const g = Math.max(0, Math.floor(gained));
  const ids = parseParty(party);
  if (g <= 0 || ids.length === 0) return [];
  await client6.send(
    new UpdateItemCommand7({
      TableName: PLAYER_TABLE3,
      Key: marshall6({ PlayerID: playerId }),
      UpdateExpression: "SET AllyXp = if_not_exists(AllyXp, :empty)",
      ConditionExpression: "attribute_exists(PlayerID)",
      ExpressionAttributeValues: marshall6({ ":empty": {} })
    })
  );
  const names = {};
  const sets = [];
  ids.forEach((id, i) => {
    names[`#a${i}`] = id;
    sets.push(`AllyXp.#a${i} = if_not_exists(AllyXp.#a${i}, :zero) + :g`);
  });
  const r = await client6.send(
    new UpdateItemCommand7({
      TableName: PLAYER_TABLE3,
      Key: marshall6({ PlayerID: playerId }),
      UpdateExpression: `SET ${sets.join(", ")}`,
      ConditionExpression: "attribute_exists(PlayerID)",
      ExpressionAttributeNames: names,
      ExpressionAttributeValues: marshall6({ ":zero": 0, ":g": g }),
      ReturnValues: "UPDATED_NEW"
    })
  );
  const after = cleanAllyXp(r.Attributes ? unmarshall5(r.Attributes).AllyXp : void 0);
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
      Need: now.Need
    };
  });
}

// skillTreeCatalog.ts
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
function topSkillRank(tree) {
  let top = 0;
  for (const def of SKILL_NODES) {
    if (def.Branch === "skill") top = Math.max(top, Math.min(def.Max, Math.floor(Number(tree[def.Id]) || 0)));
  }
  return top;
}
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

// skillTreeStore.ts
var PLAYER_TABLE4 = "PlayerResources";
var client7 = new DynamoDBClient8({ region: process.env.REGION || process.env.AWS_REGION });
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
  const r = await client7.send(
    new GetItemCommand6({
      TableName: PLAYER_TABLE4,
      Key: marshall7({ PlayerID: playerId }),
      ProjectionExpression: "PlayerID, PlayerXp, SkillTree, SkillTreeRev, AllyXp, AllySkillTree, AllySkillTreeRev",
      ConsistentRead: true
    })
  );
  const p = r.Item ? unmarshall6(r.Item) : {};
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
async function addXp(playerId, gained) {
  const g = Math.max(0, Math.floor(gained));
  let after = 0;
  if (g > 0) {
    const r = await client7.send(
      new UpdateItemCommand8({
        TableName: PLAYER_TABLE4,
        Key: marshall7({ PlayerID: playerId }),
        UpdateExpression: "ADD PlayerXp :g",
        ConditionExpression: "attribute_exists(PlayerID)",
        ExpressionAttributeValues: marshall7({ ":g": g }),
        ReturnValues: "UPDATED_NEW"
      })
    );
    after = Number(r.Attributes ? unmarshall6(r.Attributes).PlayerXp : g) || g;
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
    PointsGained: now.Points - before.Points
  };
}

// battleRules.ts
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
var MAX_ANSWERS = 600;
var MAX_POOL = 40;
var LEARN_MIN_ANSWERS = 3;
var LEARN_RATE = 0.8;
var DAMAGE_PER_CORRECT_CAP = 2e3;
var ALLY_DAMAGE_PER_SECOND = 60;
var SKILL_POWER_PER_RANK_CAP = 0.15;
function skillDamageMul(tree) {
  return 1 + SKILL_POWER_PER_RANK_CAP * topSkillRank(tree);
}
var WIN_MIN_CORRECTS = 5;
var WIN_MIN_SECONDS = 30;
var BOSS_KILLS = 15;
var AUTO_STEP_SECONDS = 3;
function manaSteps(corrects, seconds) {
  return Math.max(0, corrects) + Math.floor(Math.max(0, seconds) / AUTO_STEP_SECONDS);
}
function rewardDifficulty(difficulty, corrects) {
  return corrects >= WIN_MIN_CORRECTS ? difficulty : "easy";
}
var TOWER_BOSS_KILLS = { 5: 10, 15: 18 };
function bossKillsFor(towerFloor) {
  return towerFloor !== void 0 && TOWER_BOSS_KILLS[towerFloor] || BOSS_KILLS;
}
function difficultySetIds(difficulty) {
  return [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => questionSetId(String(n), difficulty));
}
var num = (v, max = 1e9) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(0, Math.min(max, n)) : 0;
};
var qid = (v) => typeof v === "string" || typeof v === "number" ? String(v) : "";
function parseFinishRequest(body) {
  const b = body ?? {};
  const battleId = typeof b.BattleId === "string" ? b.BattleId : "";
  if (!/^[A-Za-z0-9-]{8,64}$/.test(battleId)) return "Bad BattleId";
  const result = b.Result;
  if (result !== "win" && result !== "retreat") return "Bad Result";
  const st = b.Stats ?? {};
  const stats = {
    Damage: Math.round(num(st.Damage)),
    Kills: Math.round(num(st.Kills, 1e5)),
    Recites: Math.round(num(st.Recites, 1e5)),
    MaxChain: Math.round(num(st.MaxChain, 1e5)),
    BestShot: Math.round(num(st.BestShot)),
    Wrong: Math.round(num(st.Wrong, 1e5)),
    Releases: Math.round(num(st.Releases, 1e5)),
    Level: Math.round(num(st.Level, 1e3)),
    Skills: Math.round(num(st.Skills, 1e5)),
    BossDown: st.BossDown === true,
    Dodged: Math.round(num(st.Dodged, 1e5)),
    Taken: Math.round(num(st.Taken, 1e5)),
    Interrupts: Math.round(num(st.Interrupts, 1e5))
  };
  const rawAnswers = Array.isArray(b.Answers) ? b.Answers : [];
  if (rawAnswers.length > MAX_ANSWERS) return "Too many answers";
  const answers = [];
  for (const r of rawAnswers) {
    const o = r ?? {};
    const q = qid(o.Q);
    if (!/^[0-9A-Za-z_]{1,24}$/.test(q)) continue;
    answers.push({ q, a: String(o.A ?? "").slice(0, 24), ms: Math.round(num(o.Ms, 6e5)) });
  }
  const pool = (Array.isArray(b.Pool) ? b.Pool : []).map(qid).filter((q) => /^[0-9A-Za-z_]{1,24}$/.test(q)).slice(0, MAX_POOL);
  return { battleId, win: result === "win", seconds: num(b.Seconds, 7200), stats, answers, pool, party: parseParty(b.Party) };
}
function suspicious(req, elapsedMs, corrects, opt = {}) {
  const why = [];
  const steps = manaSteps(corrects, req.seconds);
  if ((opt.outside ?? 0) > 0) why.push("answers:outside-set");
  if (req.win) {
    const story = opt.storyStage !== void 0 ? STORY_STAGES[opt.storyStage] : void 0;
    if ((story ? story.boss : true) && !req.stats.BossDown) why.push("win:no-boss");
    if (req.stats.Kills < (story ? story.kills : bossKillsFor(opt.towerFloor))) why.push("win:kills<bar");
    if (steps < WIN_MIN_CORRECTS) why.push("win:corrects");
    if (req.seconds < (story ? story.minSeconds : WIN_MIN_SECONDS)) why.push("win:too-fast");
  }
  if (req.seconds * 1e3 > elapsedMs + 15e3) why.push("seconds>elapsed");
  if (req.answers.length > req.seconds * 3 + 10) why.push("answers>time");
  if (req.stats.Damage > steps * DAMAGE_PER_CORRECT_CAP * Math.max(1, opt.skillMul ?? 1) + req.seconds * ALLY_DAMAGE_PER_SECOND * Math.max(1, opt.allyMul ?? 1)) why.push("damage>corrects");
  if (req.stats.Recites > corrects) why.push("recites>corrects");
  if (req.stats.Interrupts > steps) why.push("interrupts>corrects");
  if (req.stats.Dodged > req.seconds / 2 + 5) why.push("dodged>time");
  if (req.stats.Kills > steps * 8 + 10) why.push("kills>corrects");
  return why;
}
function updateRecord(prev, win, stats, trusted, now) {
  const p = {
    Plays: num(prev?.Plays),
    Wins: num(prev?.Wins),
    BestDamage: num(prev?.BestDamage),
    BestKills: num(prev?.BestKills),
    BestChain: num(prev?.BestChain),
    LastAt: typeof prev?.LastAt === "string" ? prev.LastAt : ""
  };
  const newBest = {
    Damage: trusted && stats.Damage > p.BestDamage,
    Kills: trusted && stats.Kills > p.BestKills,
    Chain: trusted && stats.MaxChain > p.BestChain
  };
  const record = {
    Plays: p.Plays + 1,
    Wins: p.Wins + (win && trusted ? 1 : 0),
    // 의심 판의 '의뢰 완료'는 세지 않는다 (2026-11-30, 게임 §141)
    BestDamage: newBest.Damage ? stats.Damage : p.BestDamage,
    BestKills: newBest.Kills ? stats.Kills : p.BestKills,
    BestChain: newBest.Chain ? stats.MaxChain : p.BestChain,
    LastAt: now
  };
  return { record, newBest };
}
var learned = (a, c) => a >= LEARN_MIN_ANSWERS && c / Math.max(a, 1) >= LEARN_RATE;
function grimoire(pool, after, added) {
  const cells = pool.map((q) => {
    const now = after[q] ?? { A: 0, C: 0 };
    const plus = added[q] ?? { A: 0, C: 0 };
    const was = learned(now.A - plus.A, now.C - plus.C);
    const isNow = learned(now.A, now.C);
    return { Q: q, A: now.A, C: now.C, Learned: isNow, New: isNow && !was };
  });
  return { Cells: cells, Learned: cells.filter((c) => c.Learned).length, Total: cells.length };
}

// finishBattle.ts
var dynamoDBClient = new DynamoDBClient9({ region: process.env.REGION });
var PLAYER_TABLE5 = "PlayerResources";
function getUserId(event) {
  return event.requestContext?.authorizer?.claims?.sub;
}
function isConditionFailure(e) {
  return e?.name === "ConditionalCheckFailedException";
}
async function readPlayer(me) {
  const res = await dynamoDBClient.send(
    new GetItemCommand7({
      TableName: PLAYER_TABLE5,
      Key: marshall8({ PlayerID: me }),
      ProjectionExpression: "PlayerID, BattleSession, BattleRecords, BattleTotals, AllyXp, SkillTree",
      ConsistentRead: true
    })
  );
  return res.Item ? unmarshall7(res.Item) : void 0;
}
async function allowedQuestions(difficulty) {
  try {
    const sets = await Promise.all(difficultySetIds(parseDifficulty(difficulty) ?? "easy").map((id) => getQuizData(id)));
    const ids = /* @__PURE__ */ new Set();
    for (const s of sets) {
      for (const q of s?.QuestionIDs ?? []) ids.add(String(q));
    }
    return ids.size > 0 ? ids : void 0;
  } catch (e) {
    console.error("[FinishBattle] question sets unreadable - set check skipped", e);
    return void 0;
  }
}
async function grimoireFor(me, pool, added) {
  if (pool.length === 0) return null;
  try {
    return grimoire(pool, await readStats(me), added);
  } catch (e) {
    console.error("[FinishBattle] grimoire read failed", e);
    return null;
  }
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
  const req = parseFinishRequest(body);
  if (typeof req === "string") return createErrorResponse(400, req, { Reason: "BadRequest" });
  try {
    const player = await readPlayer(me);
    if (!player) return createErrorResponse(404, "Player not found", { Reason: "NoPlayer" });
    const battle = player.BattleSession;
    if (!battle || battle.BattleId !== req.battleId) {
      console.log(`[FinishBattle] ${me} battle ${req.battleId} not current (${battle?.BattleId ?? "-"})`);
      return createErrorResponse(409, "Not the current battle", { Reason: "NoBattle" });
    }
    if (battle.Status === "Finished") {
      console.log(`[FinishBattle] ${me} replay ${battle.BattleId}`);
      return createSuccessResponse({ ...battle.Summary ?? {}, Grimoire: await grimoireFor(me, req.pool, {}), Replayed: true });
    }
    const ids = [...new Set(req.answers.map((a) => a.q))];
    await Promise.all(ids.map((q) => gradeUserAnswer(q, "").catch(() => void 0)));
    const counts = {};
    let corrects = 0;
    let graded = 0;
    const allowed = await allowedQuestions(battle.Difficulty);
    let outside = 0;
    for (const ans of req.answers) {
      if (allowed && !allowed.has(ans.q)) {
        outside += 1;
        continue;
      }
      let correct = false;
      try {
        correct = !!(await gradeUserAnswer(ans.q, ans.a)).bIsCorrect;
      } catch {
        continue;
      }
      const row = counts[ans.q] ??= { A: 0, C: 0 };
      row.A += 1;
      row.C += correct ? 1 : 0;
      const t2 = timedMs(correct, ans.ms);
      if (t2 !== void 0) {
        row.T = (row.T ?? 0) + t2;
        row.N = (row.N ?? 0) + 1;
      }
      corrects += correct ? 1 : 0;
      graded += 1;
    }
    const nowMs = Date.now();
    const now = new Date(nowMs).toISOString();
    const allyXpBefore = cleanAllyXp(player.AllyXp);
    const allyMul = allyDamageMul(req.party.map((id) => allyLevelInfo(allyXpBefore[id]).Level));
    const skillMul = skillDamageMul(cleanTree(player.SkillTree));
    const why = suspicious(req, nowMs - Number(battle.StartedAtMs || nowMs), corrects, {
      towerFloor: battle.Tower ? Number(battle.Tower) : void 0,
      storyStage: typeof battle.Story === "string" ? battle.Story : void 0,
      // 이야기 판 (2026-12-01 게임 §146-1)
      outside,
      allyMul,
      skillMul
    });
    const key2 = `${battle.QuizID}_${battle.Difficulty}`;
    const records = { ...player.BattleRecords ?? {} };
    const { record, newBest } = updateRecord(records[key2], req.win, req.stats, why.length === 0, now);
    records[key2] = record;
    const t = player.BattleTotals ?? {};
    const trusted = why.length === 0;
    const totals = {
      Plays: Number(t.Plays ?? 0) + 1,
      Wins: Number(t.Wins ?? 0) + (req.win && trusted ? 1 : 0),
      Kills: Number(t.Kills ?? 0) + (trusted ? req.stats.Kills : 0),
      Damage: Number(t.Damage ?? 0) + (trusted ? req.stats.Damage : 0),
      Answers: Number(t.Answers ?? 0) + graded,
      Corrects: Number(t.Corrects ?? 0) + corrects,
      Dodged: Number(t.Dodged ?? 0) + (trusted ? req.stats.Dodged : 0)
    };
    const summary = {
      Result: req.win ? "win" : "retreat",
      Graded: { Answers: graded, Corrects: corrects },
      Record: { Key: key2, ...record },
      NewBest: newBest,
      Milk: null,
      Rewards: [],
      Suspicious: why
    };
    try {
      await dynamoDBClient.send(
        new UpdateItemCommand9({
          TableName: PLAYER_TABLE5,
          Key: marshall8({ PlayerID: me }),
          UpdateExpression: "SET BattleSession.#st = :fin, BattleSession.FinishedAt = :now, BattleSession.Summary = :sum, BattleRecords = :recs, BattleTotals = :tot, UpdatedAt = :now",
          ConditionExpression: "attribute_exists(BattleSession) AND BattleSession.BattleId = :id AND BattleSession.#st = :active",
          ExpressionAttributeNames: { "#st": "Status" },
          ExpressionAttributeValues: marshall8(
            { ":fin": "Finished", ":active": "Active", ":now": now, ":sum": summary, ":recs": records, ":tot": totals, ":id": battle.BattleId },
            { removeUndefinedValues: true }
          )
        })
      );
    } catch (e) {
      if (!isConditionFailure(e)) throw e;
      const again = await readPlayer(me);
      const b2 = again?.BattleSession;
      if (b2 && b2.BattleId === req.battleId && b2.Status === "Finished") {
        return createSuccessResponse({ ...b2.Summary ?? {}, Grimoire: await grimoireFor(me, req.pool, {}), Replayed: true });
      }
      return createErrorResponse(409, "Not the current battle", { Reason: "NoBattle" });
    }
    try {
      if (Object.keys(counts).length > 0) await addCounts(me, counts);
    } catch (e) {
      console.error("[FinishBattle] question stats failed", e);
    }
    let achievementsAdded = false;
    if (why.length === 0) {
      try {
        achievementsAdded = await addFinishedBattle({
          PlayerID: me,
          Win: req.win,
          QuizID: battle.QuizID,
          CharacterId: battle.CharacterId,
          Corrects: corrects,
          Wrong: graded - corrects,
          QuizDone: corrects >= WIN_MIN_CORRECTS,
          Kills: req.stats.Kills,
          Recites: req.stats.Recites,
          Interrupts: req.stats.Interrupts,
          Dodged: req.stats.Dodged
        });
      } catch (e) {
        console.error("[FinishBattle] achievement stats failed", e);
      }
    }
    if (req.win && why.length === 0) {
      try {
        const g = await grantQuizMilk(me);
        summary.Milk = { Gift: g.gift, Today: g.today, Cap: g.cap, Total: g.total };
        await dynamoDBClient.send(
          new UpdateItemCommand9({
            TableName: PLAYER_TABLE5,
            Key: marshall8({ PlayerID: me }),
            UpdateExpression: "SET BattleSession.Summary.Milk = :milk",
            ConditionExpression: "BattleSession.BattleId = :id",
            ExpressionAttributeValues: marshall8({ ":milk": summary.Milk, ":id": battle.BattleId })
          })
        ).catch((e) => console.error("[FinishBattle] milk summary failed", e));
      } catch (e) {
        console.error("[FinishBattle] milk failed", e);
      }
    }
    if (req.win && why.length === 0) {
      try {
        const rewards = await grantBattleRewards(me, rewardDifficulty(String(battle.Difficulty || "normal"), corrects), String(battle.QuizID || "1"), req.stats.BossDown);
        summary.Rewards = rewards;
        if (rewards.length) {
          await dynamoDBClient.send(
            new UpdateItemCommand9({
              TableName: PLAYER_TABLE5,
              Key: marshall8({ PlayerID: me }),
              UpdateExpression: "SET BattleSession.Summary.Rewards = :rw",
              ConditionExpression: "BattleSession.BattleId = :id",
              ExpressionAttributeValues: marshall8({ ":rw": rewards, ":id": battle.BattleId }, { removeUndefinedValues: true })
            })
          ).catch((e) => console.error("[FinishBattle] rewards summary failed", e));
        }
      } catch (e) {
        console.error("[FinishBattle] rewards failed", e);
      }
    }
    if (battle.Tower) {
      try {
        const towerWin = req.win && why.length === 0 && req.stats.BossDown && manaSteps(corrects, req.seconds) >= TOWER_MIN_CORRECTS;
        const tower = towerWin ? await grantTowerClear(me, Number(battle.Tower), now) : await towerStatus(me, Number(battle.Tower));
        summary.Tower = tower;
        await dynamoDBClient.send(
          new UpdateItemCommand9({
            TableName: PLAYER_TABLE5,
            Key: marshall8({ PlayerID: me }),
            UpdateExpression: "SET BattleSession.Summary.Tower = :tw",
            ConditionExpression: "BattleSession.BattleId = :id",
            ExpressionAttributeValues: marshall8({ ":tw": tower, ":id": battle.BattleId }, { removeUndefinedValues: true })
          })
        ).catch((e) => console.error("[FinishBattle] tower summary failed", e));
      } catch (e) {
        console.error("[FinishBattle] tower failed", e);
      }
    }
    const towerForXp = summary.Tower;
    const gained = why.length === 0 ? battleXp(req.win, corrects, req.stats.Kills, true) + (towerForXp?.NewBest ? Number(towerForXp.Floor) * TOWER_XP_PER_FLOOR : 0) : 0;
    if (why.length === 0) {
      try {
        const xp = await addXp(me, gained);
        summary.Xp = xp;
        await dynamoDBClient.send(
          new UpdateItemCommand9({
            TableName: PLAYER_TABLE5,
            Key: marshall8({ PlayerID: me }),
            UpdateExpression: "SET BattleSession.Summary.Xp = :xp",
            ConditionExpression: "BattleSession.BattleId = :id",
            ExpressionAttributeValues: marshall8({ ":xp": xp, ":id": battle.BattleId }, { removeUndefinedValues: true })
          })
        ).catch((e) => console.error("[FinishBattle] xp summary failed", e));
      } catch (e) {
        console.error("[FinishBattle] xp failed", e);
      }
    }
    if (why.length === 0 && gained > 0 && req.party.length > 0) {
      try {
        const allies = await addAllyXp(me, req.party, gained);
        summary.Allies = allies;
        await dynamoDBClient.send(
          new UpdateItemCommand9({
            TableName: PLAYER_TABLE5,
            Key: marshall8({ PlayerID: me }),
            UpdateExpression: "SET BattleSession.Summary.Allies = :al",
            ConditionExpression: "BattleSession.BattleId = :id",
            ExpressionAttributeValues: marshall8({ ":al": allies, ":id": battle.BattleId }, { removeUndefinedValues: true })
          })
        ).catch((e) => console.error("[FinishBattle] ally xp summary failed", e));
      } catch (e) {
        console.error("[FinishBattle] ally xp failed", e);
      }
    }
    const book = await grimoireFor(me, req.pool, counts);
    console.log(
      `[FinishBattle] ${me} ${battle.BattleId} ${key2} ${summary.Result} answers ${graded} corrects ${corrects} damage ${req.stats.Damage} kills ${req.stats.Kills} seconds ${Math.round(req.seconds)} boss ${req.stats.BossDown ? "down" : "-"}${outside ? ` outside ${outside}` : ""}${allowed ? "" : " set-check-skipped"} plays ${record.Plays} wins ${record.Wins} best ${record.BestDamage}${why.length ? " SUSPICIOUS " + why.join(",") : ""} milk ${summary.Milk ? JSON.stringify(summary.Milk) : "-"} rewards ${summary.Rewards.map((r) => `${r.ItemId}x${r.Count}`).join(",") || "-"} book ${book ? `${book.Learned}/${book.Total}` : "-"} achievements ${achievementsAdded ? "added" : "-"} tower ${summary.Tower ? (({ Floor, Best, NewBest, Credits }) => `${Floor} best ${Best}${NewBest ? ` NEW +${Credits}c` : ""}`)(summary.Tower) : "-"} xp ${summary.Xp ? (({ Gained, Level, LevelUp }) => `+${Gained} Lv${Level}${LevelUp ? " UP" : ""}`)(summary.Xp) : "-"} allies ${summary.Allies?.map((a) => `${a.CharacterId}:Lv${a.Level}${a.LevelUp ? "UP" : ""}`).join(",") || "-"}${allyMul > 1 ? ` (ally cap x${allyMul.toFixed(2)})` : ""}${skillMul > 1 ? ` (skill cap x${skillMul.toFixed(2)})` : ""}`
    );
    return createSuccessResponse({ ...summary, Grimoire: book, Replayed: false });
  } catch (e) {
    console.error("[FinishBattle] error", e);
    return createErrorResponse(500, "Battle finish error", { Reason: "ServerError" });
  }
};
export {
  handler
};

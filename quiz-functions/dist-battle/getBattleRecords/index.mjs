// getBattleRecords.ts
import { DynamoDBClient as DynamoDBClient3, GetItemCommand as GetItemCommand3 } from "@aws-sdk/client-dynamodb";
import { marshall as marshall3, unmarshall as unmarshall3 } from "@aws-sdk/util-dynamodb";
import { createErrorResponse, createSuccessResponse } from "quiz-utils/idempotencyUtils";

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

// towerStore.ts
import { DynamoDBClient as DynamoDBClient2, GetItemCommand as GetItemCommand2, UpdateItemCommand as UpdateItemCommand2 } from "@aws-sdk/client-dynamodb";
import { marshall as marshall2, unmarshall as unmarshall2 } from "@aws-sdk/util-dynamodb";

// gearCatalog.ts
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
function findGear(id) {
  return id ? GEAR.find((g) => g.ItemId === id) : void 0;
}

// itemCatalog.ts
var ITEMS = [
  { ItemId: "Item_StaminaS", Name: "\uC791\uC740 \uBB3C\uC57D", Desc: "\uC2A4\uD0DC\uBBF8\uB098 +1", Stamina: 1, Price: 30 },
  { ItemId: "Item_StaminaL", Name: "\uD070 \uBB3C\uC57D", Desc: "\uC2A4\uD0DC\uBBF8\uB098 +3", Stamina: 3, Price: 80 },
  { ItemId: "Item_StaminaFull", Name: "\uAC00\uB4DD \uCC44\uC6B0\uAE30", Desc: "\uC2A4\uD0DC\uBBF8\uB098\uB97C 10\uAE4C\uC9C0", Stamina: "Full", Price: 200 }
];
function findItem(id) {
  return id ? ITEMS.find((i) => i.ItemId === id) : void 0;
}

// inventoryStore.ts
import { DynamoDBClient, GetItemCommand, UpdateItemCommand } from "@aws-sdk/client-dynamodb";
import { marshall, unmarshall } from "@aws-sdk/util-dynamodb";

// giftRules.ts
var REGEN_INTERVAL_MS = 10 * 60 * 1e3;

// inventoryStore.ts
var client = new DynamoDBClient({ region: process.env.REGION || process.env.AWS_REGION });

// towerStore.ts
var client2 = new DynamoDBClient2({ region: process.env.REGION || process.env.AWS_REGION });
function itemName(id) {
  return findGear(id)?.Name ?? findItem(id)?.Name ?? id;
}
function towerRewardTable() {
  const rows = [];
  for (let f = 1; f <= TOWER_FLOORS; f++) {
    const r = TOWER_REWARDS[f] ?? { Credits: 0 };
    rows.push({
      Floor: f,
      Credits: r.Credits,
      Items: Object.entries(r.Items ?? {}).map(([id, n]) => ({ ItemId: id, Name: itemName(id), Kind: findGear(id) ? "Gear" : "Item", Count: n }))
    });
  }
  return rows;
}

// getBattleRecords.ts
var dynamoDBClient = new DynamoDBClient3({ region: process.env.REGION });
var PLAYER_TABLE2 = "PlayerResources";
function getUserId(event) {
  return event.requestContext?.authorizer?.claims?.sub;
}
var handler = async (event) => {
  const me = getUserId(event);
  if (!me) return createErrorResponse(401, "Unauthorized");
  try {
    const res = await dynamoDBClient.send(
      new GetItemCommand3({
        TableName: PLAYER_TABLE2,
        Key: marshall3({ PlayerID: me }),
        ProjectionExpression: "BattleRecords, BattleTotals, TowerBest"
      })
    );
    const item = res.Item ? unmarshall3(res.Item) : {};
    return createSuccessResponse({
      Records: item.BattleRecords ?? {},
      Totals: item.BattleTotals ?? {},
      Tower: { Best: Math.max(0, Math.floor(Number(item.TowerBest) || 0)), Floors: TOWER_FLOORS, Rewards: towerRewardTable() }
    });
  } catch (e) {
    console.error("[GetBattleRecords]", e);
    return createErrorResponse(500, "Failed to load battle records");
  }
};
export {
  handler
};

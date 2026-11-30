// ========================================
// towerStore.ts - 시련의 탑 기록 · 첫 돌파 보상 (2026-11-30 — towerRules.ts 의 규칙, 게임 Docs/퀴즈맵_전투_개편_계획.md §133-1)
//   finish-battle 이 입장 때 적은 층(BattleSession.Tower)으로 부른다: 의뢰 완료 · 믿을 수 있는 판이면 grantTowerClear, 아니면 towerStatus.
//   첫 돌파 = TowerBest < 층 일 때만 — TowerBest · 크레딧 · 아이템을 UpdateItem 하나로(읽은 TowerBest · 아이템 수가 그대로일 때만, 겹치면 다시 읽어 세 번까지).
//   get-battle-records 가 탑 창에 보여 줄 보상 표(towerRewardTable)도 여기서.
// ========================================
import { DynamoDBClient, GetItemCommand, UpdateItemCommand } from '@aws-sdk/client-dynamodb';
import { marshall, unmarshall } from '@aws-sdk/util-dynamodb';
import { findGear, MAX_GEAR_COUNT } from './gearCatalog';
import { findItem } from './itemCatalog';
import { PLAYER_TABLE, ensureItemsMap, grantItemsExpression } from './inventoryStore';
import { GEAR_FULL_CREDITS, TOWER_FLOORS, TOWER_REWARDS, towerOpen } from './towerRules';

const client = new DynamoDBClient({ region: process.env.REGION || process.env.AWS_REGION });

export interface TowerLine {
  ItemId: string; // 'Credits' 이면 크레딧
  Name: string;
  Kind: 'Credits' | 'Item' | 'Gear';
  Count: number;
}

export interface TowerResult {
  Floor: number;     // 이 판의 층 (입장 때 서버가 받은 층)
  Best: number;      // 판 뒤 가장 높이 깬 층
  NewBest: boolean;  // 이 판으로 처음 깼다 (보상을 받았다)
  Credits: number;   // 받은 크레딧
  Rewards: TowerLine[];
  Floors: number;    // 층 수 (TOWER_FLOORS)
}

function itemName(id: string): string {
  return findGear(id)?.Name ?? findItem(id)?.Name ?? id;
}

/** 탑 창의 보상 표 — [{ Floor, Credits, Items: [{ ItemId, Name, Kind, Count }] }] (장비를 다 가졌을 때의 크레딧 대신은 받을 때 정한다) */
export function towerRewardTable() {
  const rows = [];
  for (let f = 1; f <= TOWER_FLOORS; f++) {
    const r = TOWER_REWARDS[f] ?? { Credits: 0 };
    rows.push({
      Floor: f,
      Credits: r.Credits,
      Items: Object.entries(r.Items ?? {}).map(([id, n]) => ({ ItemId: id, Name: itemName(id), Kind: findGear(id) ? 'Gear' : 'Item', Count: n })),
    });
  }
  return rows;
}

async function readTowerRow(playerId: string) {
  const r = await client.send(
    new GetItemCommand({
      TableName: PLAYER_TABLE,
      Key: marshall({ PlayerID: playerId }),
      ProjectionExpression: 'PlayerID, #items, TowerBest',
      ExpressionAttributeNames: { '#items': 'Items' }, // Items 는 DynamoDB 예약어
      ConsistentRead: true,
    })
  );
  const p = r.Item ? unmarshall(r.Item) : {};
  const items: Record<string, number> = {};
  for (const [k, v] of Object.entries((p.Items as Record<string, unknown>) ?? {})) items[k] = Number(v) || 0;
  return { items, best: Math.max(0, Math.floor(Number(p.TowerBest) || 0)), hasBest: p.TowerBest !== undefined };
}

/** 보상 없이 지금 기록만 (졌거나 믿을 수 없는 판) */
export async function towerStatus(playerId: string, floor: number): Promise<TowerResult> {
  const row = await readTowerRow(playerId);
  return { Floor: floor, Best: row.best, NewBest: false, Credits: 0, Rewards: [], Floors: TOWER_FLOORS };
}

/** 이긴 판: 처음 깬 층이면 TowerBest 를 올리고 첫 돌파 보상을 준다 */
export async function grantTowerClear(playerId: string, floor: number, nowIso: string): Promise<TowerResult> {
  await ensureItemsMap(playerId);
  for (let attempt = 0; attempt < 3; attempt++) {
    const row = await readTowerRow(playerId);
    if (floor <= row.best || !towerOpen(floor, row.best)) {
      // 이미 깬 층(다시 깸) — 또는 입장 뒤 기록이 바뀌어 건너뛴 층이 됨(드묾): 기록 · 보상 없음
      return { Floor: floor, Best: row.best, NewBest: false, Credits: 0, Rewards: [], Floors: TOWER_FLOORS };
    }
    const reward = TOWER_REWARDS[floor] ?? { Credits: 0 };
    let credits = reward.Credits;
    const grants: Record<string, number> = {};
    const lines: TowerLine[] = [];
    for (const [id, n] of Object.entries(reward.Items ?? {})) {
      if (!n || n <= 0) continue;
      if (findGear(id)) {
        if ((row.items[id] ?? 0) >= MAX_GEAR_COUNT) {
          credits += GEAR_FULL_CREDITS; // 이미 다 가진 장비 → 크레딧
          continue;
        }
        grants[id] = 1;
        lines.push({ ItemId: id, Name: itemName(id), Kind: 'Gear', Count: 1 });
      } else {
        grants[id] = n;
        lines.push({ ItemId: id, Name: itemName(id), Kind: 'Item', Count: n });
      }
    }
    if (credits > 0) lines.unshift({ ItemId: 'Credits', Name: '크레딧', Kind: 'Credits', Count: credits });

    const ex = grantItemsExpression(grants, row.items, 't');
    const sets = [...ex.sets, 'TowerBest = :tb', 'TowerBestAt = :tat', 'UpdatedAt = :tat'];
    const values: Record<string, unknown> = { ...ex.values, ':tb': floor, ':tat': nowIso };
    if (credits > 0) {
      sets.push('Credits = if_not_exists(Credits, :tzero) + :tc');
      values[':tzero'] = 0;
      values[':tc'] = credits;
    }
    const conds = ['attribute_exists(PlayerID)', ...ex.conds];
    if (row.hasBest) {
      conds.push('TowerBest = :tprev');
      values[':tprev'] = row.best;
    } else {
      conds.push('attribute_not_exists(TowerBest)');
    }
    try {
      await client.send(
        new UpdateItemCommand({
          TableName: PLAYER_TABLE,
          Key: marshall({ PlayerID: playerId }),
          UpdateExpression: `SET ${sets.join(', ')}`,
          ConditionExpression: conds.join(' AND '),
          ...(Object.keys(ex.names).length ? { ExpressionAttributeNames: ex.names } : {}),
          ExpressionAttributeValues: marshall(values),
        })
      );
      return { Floor: floor, Best: floor, NewBest: true, Credits: credits, Rewards: lines, Floors: TOWER_FLOORS };
    } catch (e) {
      if ((e as { name?: string }).name !== 'ConditionalCheckFailedException') throw e;
      console.log(`[Tower] ${playerId} floor ${floor}: record or items changed while granting - retry ${attempt + 1}`);
    }
  }
  const row = await readTowerRow(playerId);
  return { Floor: floor, Best: row.best, NewBest: false, Credits: 0, Rewards: [], Floors: TOWER_FLOORS };
}

/** 가장 높이 깬 층만 (start-battle · get-battle-records 는 자기 GetItem 에서 읽는다 — 여기는 시험용) */
export async function readTowerBest(playerId: string): Promise<number> {
  return (await readTowerRow(playerId)).best;
}

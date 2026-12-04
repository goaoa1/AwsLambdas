// ========================================
// upgradeGear.ts - POST /upgrade-gear { ItemId } (무기 강화, 2026-12-04 — 게임 저장소 Docs/장비_스킬_계획.md §11 · Docs/퀴즈맵_전투_개편_계획.md §171)
//   사용자: "무기 강화 기능 필요." → 재료 "강화석으로". 늘 성공 — 한 단계 올리고 강화석 STONES_TO_UPGRADE[다음 단계]개를 쓴다.
//   단계는 무기 종류마다(계정) — 같은 무기를 낀 캐릭터 모두에게 (gearStore.toClientGear 가 Stats 에 반영).
//   UpdateItem 하나로: Items.강화석 = 남은 수 (조건: 읽은 개수 그대로), GearLevels.#id = 다음 단계 (조건: 읽은 단계 그대로)
//   오류 Reason: UnknownItem / NotUpgradable / NoPlayer / NotOwned / MaxUpgrade / NotEnoughStones / Conflict
// ========================================
import type { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';
import { DynamoDBClient, UpdateItemCommand } from '@aws-sdk/client-dynamodb';
import { marshall } from '@aws-sdk/util-dynamodb';
import { createErrorResponse, createSuccessResponse } from 'quiz-utils/idempotencyUtils';
import { getUserId, parseBody } from './friendStore';
import { STONE_ID, canUpgrade, findGear, stonesToUpgrade, upgradeLevel } from './gearCatalog';
import { PLAYER_TABLE, ensureGearLevelsMap, readPlayerGear, toClientGear } from './gearStore';
import { ensureItemsMap } from './inventoryStore';

const client = new DynamoDBClient({ region: process.env.REGION });

export const handler = async (event: APIGatewayProxyEvent): Promise<APIGatewayProxyResult> => {
  const me = getUserId(event);
  if (!me) return createErrorResponse(401, 'Unauthorized');
  const gear = findGear(parseBody<{ ItemId?: string }>(event.body)?.ItemId);
  if (!gear) return createErrorResponse(400, 'Unknown item', { Reason: 'UnknownItem' });
  if (!canUpgrade(gear)) return createErrorResponse(400, 'Not upgradable', { Reason: 'NotUpgradable' });

  try {
    await ensureItemsMap(me);
    await ensureGearLevelsMap(me);
    const row = await readPlayerGear(me);
    if (!row.Exists) return createErrorResponse(404, 'Player not found', { Reason: 'NoPlayer' });
    if ((row.Items[gear.ItemId] ?? 0) < 1) return createErrorResponse(409, 'Not owned', { Reason: 'NotOwned' });
    const cur = upgradeLevel(row.GearLevels, gear.ItemId);
    const cost = stonesToUpgrade(cur);
    if (cost < 0) return createErrorResponse(409, 'Max level', { Reason: 'MaxUpgrade' });
    const stones = row.Items[STONE_ID] ?? 0;
    if (stones < cost) return createErrorResponse(409, 'Not enough stones', { Reason: 'NotEnoughStones' });
    try {
      await client.send(
        new UpdateItemCommand({
          TableName: PLAYER_TABLE,
          Key: marshall({ PlayerID: me }),
          UpdateExpression: 'SET #items.#stone = :left, GearLevels.#id = :next, UpdatedAt = :now',
          ConditionExpression: '#items.#stone = :stones AND (attribute_not_exists(GearLevels.#id) OR GearLevels.#id = :cur)',
          ExpressionAttributeNames: { '#items': 'Items', '#stone': STONE_ID, '#id': gear.ItemId }, // Items 는 DynamoDB 예약어
          ExpressionAttributeValues: marshall({ ':left': stones - cost, ':next': cur + 1, ':stones': stones, ':cur': cur, ':now': new Date().toISOString() }),
        })
      );
    } catch (e) {
      if ((e as { name?: string }).name === 'ConditionalCheckFailedException') return createErrorResponse(409, 'Try again', { Reason: 'Conflict' });
      throw e;
    }
    console.log(`[UpgradeGear] ${me} ${gear.ItemId} +${cur} -> +${cur + 1} for ${cost} stones (${stones} -> ${stones - cost})`);
    return createSuccessResponse({
      Upgraded: { ItemId: gear.ItemId, Name: gear.Name, Level: cur + 1, Cost: cost },
      ...toClientGear(await readPlayerGear(me)),
    });
  } catch (e) {
    console.error('[UpgradeGear]', e);
    return createErrorResponse(500, 'Failed to upgrade');
  }
};

// ========================================
// getSkillTree.ts - GET /get-skill-tree (플레이어 스킬 트리, 2026-11-30 — 게임 Docs/스킬_트리_계획.md, 전투 일지 §134)
//   응답 Data: { Level, MaxLevel, Xp, XpInto, XpNeed, Points, Spent, Unspent, Tree: { 노드: 단계 }, Nodes: [{ Id, Branch, Tier, Max }], TierPoints }
// ========================================
import type { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';
import { createErrorResponse, createSuccessResponse } from 'quiz-utils/idempotencyUtils';
import { getUserId } from './friendStore';
import { readSkillTree, toClientSkillTree } from './skillTreeStore';

export const handler = async (event: APIGatewayProxyEvent): Promise<APIGatewayProxyResult> => {
  const me = getUserId(event);
  if (!me) return createErrorResponse(401, 'Unauthorized');
  try {
    const row = await readSkillTree(me);
    if (!row.Exists) return createErrorResponse(404, 'Player not found', { Reason: 'NoPlayer' });
    return createSuccessResponse(toClientSkillTree(row));
  } catch (e) {
    console.error('[GetSkillTree]', e);
    return createErrorResponse(500, 'Failed to load skill tree');
  }
};

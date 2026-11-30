// ========================================
// resetSkillTree.ts - POST /reset-skill-tree (플레이어 스킬 트리, 2026-11-30 — 게임 Docs/스킬_트리_계획.md §2-3: 언제든 무료)
//   찍은 노드를 모두 되돌린다 → 200 { Refunded: 돌려받은 포인트, ...get-skill-tree 와 같은 것 } · 409 { Reason: Conflict } · 404 NoPlayer
// ========================================
import type { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';
import { createErrorResponse, createSuccessResponse } from 'quiz-utils/idempotencyUtils';
import { getUserId } from './friendStore';
import { resetTree, toClientSkillTree } from './skillTreeStore';

export const handler = async (event: APIGatewayProxyEvent): Promise<APIGatewayProxyResult> => {
  const me = getUserId(event);
  if (!me) return createErrorResponse(401, 'Unauthorized');
  try {
    const r = await resetTree(me);
    if (!r.ok) return createErrorResponse(r.reason === 'NoPlayer' ? 404 : 409, 'Cannot reset', { Reason: r.reason });
    console.log(`[ResetSkillTree] ${me} refunded ${r.refunded}`);
    return createSuccessResponse({ Refunded: r.refunded, ...toClientSkillTree(r.row) });
  } catch (e) {
    console.error('[ResetSkillTree]', e);
    return createErrorResponse(500, 'Failed to reset');
  }
};

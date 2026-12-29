// ========================================
// resetSkillTree.ts - POST /reset-skill-tree (플레이어 스킬 트리, 2026-11-30 — 게임 Docs/스킬_트리_계획.md §2-3: 언제든 무료)
//   찍은 노드를 모두 되돌린다 → 200 { Refunded: 돌려받은 포인트, ...get-skill-tree 와 같은 것 } · 409 { Reason: Conflict } · 404 NoPlayer
//   2026-12-08 (게임 Docs/스킬_레벨_동료_트리_계획.md · 전투 일지 §193): { CharacterId } 면 그 동료의 기술 트리만 — 400 UnknownCharacter
// ========================================
import type { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';
import { createErrorResponse, createSuccessResponse } from 'quiz-utils/idempotencyUtils';
import { getUserId, parseBody } from './friendStore';
import { resetAllyTree, resetTree, toClientSkillTree } from './skillTreeStore';

export const handler = async (event: APIGatewayProxyEvent): Promise<APIGatewayProxyResult> => {
  const me = getUserId(event);
  if (!me) return createErrorResponse(401, 'Unauthorized');
  const body = parseBody<{ CharacterId?: string }>(event.body);
  const characterId = String(body?.CharacterId ?? '').trim();   // 비면 내 계정 트리
  try {
    const r = characterId ? await resetAllyTree(me, characterId) : await resetTree(me);
    if (!r.ok) {
      const code = r.reason === 'NoPlayer' ? 404 : r.reason === 'UnknownCharacter' ? 400 : 409;
      return createErrorResponse(code, 'Cannot reset', { Reason: r.reason });
    }
    console.log(`[ResetSkillTree] ${me}${characterId ? ` ${characterId}` : ''} refunded ${r.refunded}`);
    return createSuccessResponse({ Refunded: r.refunded, ...(characterId ? { CharacterId: characterId } : {}), ...toClientSkillTree(r.row) });
  } catch (e) {
    console.error('[ResetSkillTree]', e);
    return createErrorResponse(500, 'Failed to reset');
  }
};

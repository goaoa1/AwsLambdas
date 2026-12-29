// ========================================
// learnSkillNode.ts - POST /learn-skill-node { NodeId } (플레이어 스킬 트리, 2026-11-30 — 게임 Docs/스킬_트리_계획.md, 전투 일지 §134)
//   그 노드를 한 단계 올린다(포인트 1). 서버가 본다: 노드가 있나 · 최대 단계 · 그 갈래에 쓴 포인트(단이 열렸나) · 남은 포인트
//   → 200 { Learned: { NodeId, Rank }, ...get-skill-tree 와 같은 것 }
//   → 400 { Reason: UnknownNode } · 409 { Reason: MaxRank | TierLocked | NoPoints | Conflict, ...지금 값 } · 404 NoPlayer
//   2026-12-08 (게임 Docs/스킬_레벨_동료_트리_계획.md · 전투 일지 §193): { NodeId, CharacterId } 면 그 동료의 기술 칸(t1 ~ t4 · ult) — 400 UnknownCharacter 도
// ========================================
import type { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';
import { createErrorResponse, createSuccessResponse } from 'quiz-utils/idempotencyUtils';
import { getUserId, parseBody } from './friendStore';
import { learnAllyNode, learnNode, toClientSkillTree } from './skillTreeStore';

export const handler = async (event: APIGatewayProxyEvent): Promise<APIGatewayProxyResult> => {
  const me = getUserId(event);
  if (!me) return createErrorResponse(401, 'Unauthorized');
  const body = parseBody<{ NodeId?: string; CharacterId?: string }>(event.body);
  const nodeId = String(body?.NodeId ?? '').trim();
  const characterId = String(body?.CharacterId ?? '').trim();   // 비면 내 계정 트리
  const who = characterId ? `${characterId}.${nodeId}` : nodeId;
  try {
    const r = characterId ? await learnAllyNode(me, characterId, nodeId) : await learnNode(me, nodeId);
    if (!r.ok) {
      const code = r.reason === 'UnknownNode' || r.reason === 'UnknownCharacter' ? 400 : r.reason === 'NoPlayer' ? 404 : 409;
      console.log(`[LearnSkillNode] ${me} ${who} refused: ${r.reason}`);
      return createErrorResponse(code, 'Cannot learn', { Reason: r.reason, ...(r.row ? toClientSkillTree(r.row) : {}) });
    }
    console.log(`[LearnSkillNode] ${me} ${who} -> ${r.rank}`);
    return createSuccessResponse({ Learned: { NodeId: nodeId, Rank: r.rank, ...(characterId ? { CharacterId: characterId } : {}) }, ...toClientSkillTree(r.row) });
  } catch (e) {
    console.error('[LearnSkillNode]', e);
    return createErrorResponse(500, 'Failed to learn');
  }
};

// ========================================
// questionStats.ts - 문제별 정답률 (커리어 "정답률" 탭, 2026-11-09) + 답 시간 (커리어 "실력" 탭, 2026-11-28)
//   테이블 PlayerQuestionStats: 플레이어마다 한 줄 { PlayerID, A_<문제ID>: 푼 횟수, C_<문제ID>: 맞힌 횟수, UpdatedAt }
//     + T_<문제ID>: 맞힌 답의 시간 합(ms), N_<문제ID>: 그 수 — 기기가 잰 '식이 뜬 뒤 답까지'(교실 판 AnswerMs · 전투 판 끝 Ms).
//       너무 빠르거나(150 ms 아래) 오래 걸린 답(60 초 넘게 — 자리를 비움)은 빼고, 한 답은 20 초까지만 센다 (평균이 튀지 않게)
//   ProcessQuestionAnswer 가 채점할 때마다 recordAnswer (틀린 뒤 다시 풀기도 한 번씩 센다 — 사용자 결정 "Every answer")
//   GetQuestionStats 가 readStats 로 { "<문제ID>": { A, C } } 를 돌려준다.
// ========================================
import { DynamoDBClient, GetItemCommand, UpdateItemCommand } from '@aws-sdk/client-dynamodb';

export const QUESTION_STATS_TABLE = 'PlayerQuestionStats';
const ddb = new DynamoDBClient({ region: process.env.REGION });

// 속성 이름에 쓸 수 있게 (문제 ID 는 숫자 문자열이지만 혹시 몰라)
const key = (questionId: string) => String(questionId).replace(/[^0-9A-Za-z_]/g, '_');

// 맞힌 답의 시간으로 셀 값 (ms) — 세지 않을 답이면 undefined
export function timedMs(correct: boolean, ms: unknown): number | undefined {
  if (!correct || typeof ms !== 'number' || !Number.isFinite(ms)) return undefined;
  if (ms < 150 || ms > 60000) return undefined;
  return Math.round(Math.min(ms, 20000));
}

export async function recordAnswer(playerId: string, questionId: string, correct: boolean, answerMs?: number): Promise<void> {
  const q = key(questionId);
  const t = timedMs(correct, answerMs);
  const names: Record<string, string> = { '#a': `A_${q}`, '#c': `C_${q}` };
  const values: Record<string, { N: string } | { S: string }> = {
    ':one': { N: '1' },
    ':c': { N: correct ? '1' : '0' },
    ':now': { S: new Date().toISOString() },
  };
  let add = '#a :one, #c :c';
  if (t !== undefined) {
    names['#t'] = `T_${q}`;
    names['#n'] = `N_${q}`;
    values[':t'] = { N: String(t) };
    add += ', #t :t, #n :one';
  }
  await ddb.send(
    new UpdateItemCommand({
      TableName: QUESTION_STATS_TABLE,
      Key: { PlayerID: { S: playerId } },
      UpdateExpression: `SET UpdatedAt = :now ADD ${add}`,
      ExpressionAttributeNames: names,
      ExpressionAttributeValues: values,
    })
  );
}

// 여러 문제를 한 번에 더한다 (예전 로그 되살리기 · 전투 판 끝). counts: { "<문제ID>": { A, C, T?, N? } }
export async function addCounts(playerId: string, counts: Record<string, { A: number; C: number; T?: number; N?: number }>): Promise<void> {
  const ids = Object.keys(counts);
  for (let i = 0; i < ids.length; i += 40) {
    const names: Record<string, string> = {};
    const values: Record<string, { N: string } | { S: string }> = { ':now': { S: new Date().toISOString() } };
    const parts: string[] = [];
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
        UpdateExpression: `SET UpdatedAt = :now ADD ${parts.join(', ')}`,
        ExpressionAttributeNames: names,
        ExpressionAttributeValues: values,
      })
    );
  }
}

export async function readStats(playerId: string): Promise<Record<string, { A: number; C: number; T?: number; N?: number }>> {
  const res = await ddb.send(
    new GetItemCommand({ TableName: QUESTION_STATS_TABLE, Key: { PlayerID: { S: playerId } }, ConsistentRead: true })
  );
  const out: Record<string, { A: number; C: number; T?: number; N?: number }> = {};
  for (const [name, value] of Object.entries(res.Item || {})) {
    const m = /^([ACTN])_(.+)$/.exec(name);
    if (!m || value.N === undefined) continue;
    const row = (out[m[2]] ??= { A: 0, C: 0 });
    row[m[1] as 'A' | 'C' | 'T' | 'N'] = Number(value.N);
  }
  return out;
}

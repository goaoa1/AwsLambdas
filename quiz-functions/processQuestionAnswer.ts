// ========================================
// processQuestionAnswer.ts - POST /process-question-answer { PlayerAnswer }
//   2026-11-08: 저장소에 소스가 없어서 배포된 코드(dist-device/originals/ProcessQuestionAnswer.zip)를 옮겨 왔고,
//   채점 뒤에 캐릭터 스킬 배율(characterSkills.ts)을 적용한다.
//   - 세션의 CharacterId(퀴즈 시작 때 적음)와 Streak(연속 정답 수)로 배율을 정한다.
//   - Result.Score 는 배율 적용 뒤 점수. Result 에 BaseScore / Multiplier / Bonus / SkillId / SkillTriggered / Streak 추가.
//   - 세션에 Streak 와 SkillBonus(이 판 스킬로 더 받은 점수 합)를 저장 → 끝나면 QuizResults 에도 남는다.
//   2026-11-09: 채점마다 PlayerQuestionStats 에 문제별 푼 횟수·맞힌 횟수를 더한다 (questionStats.ts, 빌드·배포는 *-question-stats.mjs)
//   2026-11-16: 콤보 · 피버 · PERFECT (fever.ts). 요청에 Fever: true(새 기기)일 때만 — AnswerMs(문제가 나온 뒤 답까지 기기에서 잰 ms)로 PERFECT.
//     Result 에 Perfect / FeverActive / FeverStarted / FeverEnded / FeverGauge / FeverLeft / PerfectBonus / FeverBonus / Combo 추가,
//     세션에 FeverGauge · FeverLeft · PerfectCount · FeverCount · FeverBonus · MaxCombo. 빌드·배포는 deploy-fever.mjs
//     2026-11-16: 느린 정답(10초 넘음) 규칙 — Result.Slow (fever.ts)
//   2026-11-17: 피버 v2 — 요청 Fever: 2 면 시간 피버(applyFeverV2: 15초, 문제 푸는 동안만 닳음, 피버 중 정답은 게이지를 안 씀).
//     Result · 세션에 FeverMsLeft. Fever: true(폰 빌드 27 까지)는 5문제 피버 그대로.
// ========================================
import type { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';
import { gradeUserAnswer, processQuizStep } from 'quiz-utils/gradingManager';
import { getActiveSession, updateSession, finalizeQuizResult } from 'quiz-utils/sessionManager';
import { applySkill } from './characterSkills';
import { applyFever, applyFeverV2 } from './fever';
import { timeScale } from './difficulty';
import { recordAnswer } from './questionStats';
import { grantQuizMilk } from './quizMilk';
import type { ActiveSession } from 'quiz-utils/sessionManager';

// 캐릭터 스킬로 세션에 더한 필드
type SkillSession = ActiveSession & {
  CharacterId?: string; Streak?: number; SkillBonus?: number; ElapsedTime?: number;
  // 도전과제용 한 판 기록 (QuizResults 에 남는다): 틀린 횟수, 행운 터진 횟수, 집중력 최고 배율 도달 여부
  WrongCount?: number; LuckyHits?: number; FocusMaxHit?: boolean;
  // 콤보 · 피버 (2026-11-16)
  FeverGauge?: number; FeverLeft?: number; PerfectCount?: number; FeverCount?: number; FeverBonus?: number; MaxCombo?: number;
  // 피버 v2 (2026-11-17): 남은 피버 ms
  FeverMsLeft?: number;
  // 난이도 모드 (2026-11-17, difficulty.ts): 단 퀴즈를 어떤 난이도로 시작했는지 · 그 문제 묶음 ID
  Difficulty?: string; QuestionSetID?: string;
};

const json = (statusCode: number, body: unknown): APIGatewayProxyResult => ({
  statusCode,
  headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
  body: JSON.stringify(body),
});

export const handler = async (event: APIGatewayProxyEvent): Promise<APIGatewayProxyResult> => {
  try {
    console.log('[ProcessQuestionAnswer] Lambda invoked');

    const claims = event.requestContext?.authorizer?.claims;
    if (!claims || !claims.sub) {
      return { statusCode: 401, body: JSON.stringify({ Message: 'Unauthorized' }) };
    }
    const playerID = claims.sub as string;

    if (!event.body) {
      return { statusCode: 400, body: JSON.stringify({ Message: 'No request body' }) };
    }
    const body = JSON.parse(event.body);
    const userAnswer = body.PlayerAnswer;
    // 피버: 2 = 시간 피버(v2, 2026-11-17), true = 5문제 피버(v1), 없으면 예전 점수
    const feverMode = body.Fever === 2 ? 2 : body.Fever === true ? 1 : 0;
    // 피버 밖 게이지도 시간에 따라 닳음 (2026-11-18, fever.ts GAUGE_IDLE_DRAIN_PER_SEC) — GaugeDrain: true 를 보내는 새 기기만
    const gaugeDrain = feverMode === 2 && body.GaugeDrain === true;
    const answerMs = typeof body.AnswerMs === 'number' ? body.AnswerMs : undefined;
    if (userAnswer === undefined || userAnswer === null) {
      return { statusCode: 400, body: JSON.stringify({ Message: 'Answer is required' }) };
    }

    const session = (await getActiveSession(playerID)) as SkillSession | null;
    if (!session) {
      return { statusCode: 400, body: JSON.stringify({ Message: 'No active session' }) };
    }

    const currentQuestionIndex = session.CurrentQuestionIndex || 0;
    const questionIDs = session.QuestionIDs || [];
    const retryQuestionIDs = session.RetryQuestionIDs || [];

    // 이미 다 풀었으면 결과만 정리 (예전 동작 그대로)
    if (currentQuestionIndex >= questionIDs.length && retryQuestionIDs.length === 0) {
      const finalResult = (await finalizeQuizResult(session)) as { Status: string; Session: SkillSession };
      return json(200, {
        Success: true,
        Status: 'COMPLETED',
        bIsComplete: true,
        Session: {
          QuizID: finalResult.Session.QuizID,
          Score: finalResult.Session.Score,
          ElapsedTime: finalResult.Session.ElapsedTime,
        },
      });
    }

    const bIsRetryPhase = currentQuestionIndex >= questionIDs.length && retryQuestionIDs.length > 0;
    const currentQuestionID = bIsRetryPhase ? retryQuestionIDs[0] : questionIDs[currentQuestionIndex];

    // 채점 → 캐릭터 스킬 배율
    const gradingResult = await gradeUserAnswer(currentQuestionID, userAnswer);
    const skill = applySkill(session.CharacterId, gradingResult.bIsCorrect, gradingResult.Score, {
      Streak: session.Streak ?? 0,
    });
    // 콤보 · 피버 · PERFECT (새 기기만)
    // 난이도 모드: 어려울수록 답 시간을 나눠 봄 (어려움 ×2, 매우 어려움 ×3) — PERFECT · 느림 · 피버 시간이 같은 규칙 그대로
    const scale = timeScale(session.Difficulty);
    const feverMs = answerMs !== undefined ? Math.round(answerMs / scale) : undefined;
    const fever = feverMode === 2
      ? applyFeverV2(
          !!gradingResult.bIsCorrect,
          skill.BaseScore * skill.Multiplier,
          skill.Score,
          feverMs,
          { FeverGauge: session.FeverGauge ?? 0, FeverMsLeft: session.FeverMsLeft ?? 0 },
          { idleDrain: gaugeDrain }
        )
      : feverMode === 1
      ? applyFever(!!gradingResult.bIsCorrect, skill.BaseScore * skill.Multiplier, skill.Score, feverMs, {
          FeverGauge: session.FeverGauge ?? 0,
          FeverLeft: session.FeverLeft ?? 0,
        })
      : null;
    const feverMsLeft = fever && 'FeverMsLeft' in fever ? fever.FeverMsLeft : undefined;
    const gaugeDrained = gaugeDrain && fever && 'GaugeDrained' in fever ? fever.GaugeDrained : undefined;
    const scoredResult = {
      ...gradingResult,
      Score: fever && gradingResult.bIsCorrect ? fever.Score : skill.Score,
      BaseScore: skill.BaseScore,
      Multiplier: skill.Multiplier,
      Bonus: skill.Bonus,
      SkillId: skill.SkillId,
      SkillTriggered: skill.SkillTriggered,
      Streak: skill.Streak,
      ...(fever
        ? {
            Combo: skill.Streak,
            Perfect: fever.Perfect,
            Slow: fever.Slow,
            FeverActive: fever.FeverActive,
            FeverStarted: fever.FeverStarted,
            FeverEnded: fever.FeverEnded,
            FeverGauge: fever.FeverGauge,
            FeverLeft: fever.FeverLeft,
            PerfectBonus: fever.PerfectBonus,
            FeverBonus: fever.FeverBonus,
            ...(feverMsLeft !== undefined ? { FeverMsLeft: feverMsLeft } : {}),
            ...(gaugeDrained !== undefined ? { GaugeDrained: gaugeDrained } : {}),
          }
        : {}),
    };
    // 연속 정답 수와 스킬 보너스 합을 먼저 세션에 적는다 (processQuizStep 이 세션을 다시 읽어 점수·진행을 더한다)
    await updateSession(playerID, {
      Streak: skill.Streak,
      SkillBonus: (session.SkillBonus ?? 0) + skill.Bonus,
      WrongCount: (session.WrongCount ?? 0) + (gradingResult.bIsCorrect ? 0 : 1),
      LuckyHits: (session.LuckyHits ?? 0) + (skill.SkillId === 'Lucky' && skill.SkillTriggered ? 1 : 0),
      FocusMaxHit: !!session.FocusMaxHit || (skill.SkillId === 'Focus' && skill.SkillTriggered),
      ...(fever
        ? {
            FeverGauge: fever.FeverGauge,
            FeverLeft: fever.FeverLeft,
            ...(feverMsLeft !== undefined ? { FeverMsLeft: feverMsLeft } : {}),
            PerfectCount: (session.PerfectCount ?? 0) + (fever.Perfect ? 1 : 0),
            FeverCount: (session.FeverCount ?? 0) + (fever.FeverStarted ? 1 : 0),
            FeverBonus: (session.FeverBonus ?? 0) + fever.FeverBonus + fever.PerfectBonus,
            MaxCombo: Math.max(session.MaxCombo ?? 0, skill.Streak),
          }
        : {}),
    } as Partial<SkillSession>);
    console.log(
      `[ProcessQuestionAnswer] ${playerID} q=${currentQuestionID} correct=${gradingResult.bIsCorrect} ` +
        `skill=${skill.SkillId} x${skill.Multiplier} ${skill.BaseScore}->${skill.Score} streak=${skill.Streak}` +
        (fever
          ? ` fever(ms=${answerMs}${scale !== 1 ? `/${scale}=${feverMs}` : ''} perfect=${fever.Perfect} slow=${fever.Slow} active=${fever.FeverActive} gauge=${fever.FeverGauge}${gaugeDrained !== undefined ? ` drained=${gaugeDrained}` : ''} left=${fever.FeverLeft}${feverMsLeft !== undefined ? ` msLeft=${feverMsLeft}` : ''} score=${fever.Score})`
          : '')
    );

    // 문제별 정답률 (2026-11-09, 커리어 "정답률" 탭): 답할 때마다 푼 횟수·맞힌 횟수를 센다. 실패해도 채점은 계속
    try {
      await recordAnswer(playerID, String(currentQuestionID), !!gradingResult.bIsCorrect, answerMs);   // 2026-11-28: 맞힌 답의 시간도 (커리어 '실력')
    } catch (e) {
      console.error('[ProcessQuestionAnswer] question stats update failed:', e);
    }

    const processResult = await processQuizStep(scoredResult, playerID);
    const updatedSession = processResult.Session;
    // 판 끝 우유 (quizMilk.ts, 2026-11-18): 끝까지 푼 판마다 바나나우유 1개, 하루 상한까지. 실패해도 판 끝은 그대로 (우유만 빠짐)
    //   MilkGift 0 + QuizMilkToday >= QuizMilkCap = 오늘 몫을 다 받음 (기기가 '오늘 우유는 다 받았어요')
    let milk: { MilkGift: number; QuizMilk: number; QuizMilkToday: number; QuizMilkCap: number } | undefined;
    if (processResult.Status === 'COMPLETED') {
      try {
        const g = await grantQuizMilk(playerID);
        milk = { MilkGift: g.gift, QuizMilk: g.total, QuizMilkToday: g.today, QuizMilkCap: g.cap };
        console.log(`[ProcessQuestionAnswer] ${playerID} quiz milk +${g.gift} (total ${g.total}, today ${g.today}/${g.cap})`);
      } catch (e) {
        console.error('[ProcessQuestionAnswer] quiz milk failed:', e);
      }
    }
    return json(200, {
      Success: true,
      Status: processResult.Status,
      Result: scoredResult,
      Session: {
        QuestionCount: updatedSession.QuestionIDs.length,
        ...updatedSession,
        ...(milk ?? {}),
      },
    });
  } catch (error) {
    console.error('[Lambda Error]:', error);
    return {
      statusCode: 500,
      body: JSON.stringify({ Success: false, Message: (error as Error).message }),
    };
  }
};

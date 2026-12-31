// ========================================
// battleRules.ts - 전투 판(「산술사」) 서버 규칙 (전투 개편 S7, 2026-11-24)
//   게임 문서: TimesTable/Docs/퀴즈맵_전투_개편_계획.md §34 · Docs/전투_모드_안내.md
//   입장(start-battle): 스태미나 1 + 판 번호(BattleId). 판은 PlayerResources.BattleSession 맵 하나에 적는다 —
//     교실 판 세션(ActiveQuizSessions · 이어하기)과 섞지 않는다.
//   전투 계산(마물 · 결계 · 룬)은 기기가 하고, 서버는 끝(S7b)에서 판 번호 · 시간 · 맞힌 수로 낼 수 있는 범위만 본다.
//   스태미나 회복 규칙은 giftRules.ts(= recordPlayerInfo.ts)와 같다 — 저장값에 회복분을 더한 '지금' 값에서 뺀다.
// ========================================
import { effectiveStamina, MAX_STAMINA, REGEN_INTERVAL_MS } from './giftRules';
import { parseDifficulty, questionSetId, type Difficulty } from './difficulty';
import { parseTowerFloor } from './towerRules';
import { parseParty } from './allyLevel';
import { topSkillRank } from './skillTreeCatalog';

export const BATTLE_STAMINA_COST = 1;

export interface BattleStartRequest {
  quizId: string;
  difficulty: Difficulty;
  requestId: string;
  towerFloor?: number; // 시련의 탑 층 (2026-11-30 §133-1) — 없으면 자유 전투
  storyStage?: string; // 새 이야기의 전투 줄 (2026-12-01 게임 §146-1) — STORY_STAGES 에 있는 이름만
}

// 새 이야기의 이야기 판 (2026-12-01, 게임 Docs/퀴즈맵_전투_개편_계획.md §146-1 — 사용자: "1 2 두개하고" = 이야기 판 승리도 보상 받게).
//   게임 Content/Battle/Data/stages.json "story" 와 같은 값 — 게임 데이터를 바꾸면 여기도 바꾸고 다시 배포한다.
//   보스가 없는 판은 처치 막대(kills)를 채우면 의뢰 완료. minSeconds = 막대 × 2 초 (보통 판 15 마리 ↔ 30 초와 같은 비).
//   떼의 at 은 바닥이 아니다 — 전장이 비면 다음 마물이 바로 온다(잘 풀수록 빨라짐): 2026-12-01 PIE 실제 판 p1_dike 9 마리 33 초
export interface StoryStageRule {
  kills: number;
  boss: boolean;
  minSeconds: number;
}
export const STORY_STAGES: Record<string, StoryStageRule> = {
  // 2026-12-28 (게임 전투 일지 §310 — 사용자: "모든 몬스터 체력 2배, 등장 수 절반"): 막대도 절반 (waves.json tune.kills 0.5, 올림). 7 · 8화의 두 판을 더함
  p1_dike: { kills: 5, boss: false, minSeconds: 10 },      // 1화 북쪽 둑
  p1_gate: { kills: 6, boss: false, minSeconds: 12 },      // 4화 북문 앞
  p1_field: { kills: 6, boss: false, minSeconds: 12 },     // 5화 북쪽 들판
  p1_bats: { kills: 6, boss: false, minSeconds: 12 },      // 7화 잠 깬 박쥐 떼
  p1_festival: { kills: 7, boss: true, minSeconds: 14 },   // 8화 축제 밤의 북문 (끝에 골렘)
};
export function parseStoryStage(v: unknown): string | undefined {
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(STORY_STAGES, v) ? v : undefined;
}

// 전투 판은 단 퀴즈(1~9 = 11~19단)만. 난이도가 없거나 모르면 쉬움 (기기 UBattleRoundSubsystem::BeginRound 와 같음)
// RequestId: 기기가 입장 한 번마다 만드는 uuid — 응답을 못 받아 같은 요청을 다시 보내도 스태미나를 두 번 쓰지 않게
export function parseStartRequest(body: unknown): BattleStartRequest | string {
  const b = (body ?? {}) as Record<string, unknown>;
  const quizId = typeof b.QuizID === 'string' ? b.QuizID : typeof b.QuizID === 'number' ? String(b.QuizID) : '';
  if (!/^[1-9]$/.test(quizId)) return 'Bad QuizID';
  const requestId = typeof b.RequestId === 'string' ? b.RequestId : '';
  if (!/^[A-Za-z0-9-]{8,64}$/.test(requestId)) return 'Bad RequestId';
  // 시련의 탑 (2026-11-30): 1 ~ TOWER_FLOORS 정수만 — 열렸는지(깬 층 + 1 까지)는 start-battle 이 기록을 읽고 본다
  const towerFloor = parseTowerFloor(b.TowerFloor);
  // 이야기 판 (2026-12-01): 모르는 이름은 보통 판으로 (탑 층과 함께 오면 탑이 먼저 — 기기는 둘을 같이 보내지 않는다)
  const storyStage = towerFloor ? undefined : parseStoryStage(b.StoryStage);
  return { quizId, difficulty: parseDifficulty(b.Difficulty) ?? 'easy', requestId, ...(towerFloor ? { towerFloor } : {}), ...(storyStage ? { storyStage } : {}) };
}

export interface StaminaPlan {
  ok: boolean;
  before: number; // 회복분을 더한 지금 값
  after: number; // 쓴 뒤 값 (모자라면 before 그대로)
  clock?: number; // 쓴 뒤 회복 시계 (LastStaminaUpdateAt). 없으면 가득 참 → 시계를 지운다
  nextAt?: number; // 다음 1 이 차는 때 (ms)
}

// 지금 스태미나(회복분 포함)에서 cost 를 뺀 값과 새 회복 시계.
//   가득 찬 상태에서 쓰면 지금부터 회복 시계가 돈다. 가득 차지 않았으면 원래 시계(쌓이던 회복)를 그대로 둔다.
//   최대보다 많이 저장돼 있으면(예전 보상 등) 깎아 버리지 않고 그 값에서 뺀다 (교실 판 Stamina - :cost 와 같음).
export function planStamina(stored: number, lastUpdateAt: number | undefined, nowMs: number, cost = BATTLE_STAMINA_COST): StaminaPlan {
  const eff = stored >= MAX_STAMINA ? { stamina: stored, clock: undefined } : effectiveStamina(stored, lastUpdateAt, nowMs);
  const before = eff.stamina;
  if (before < cost) {
    const clock = eff.clock;
    return { ok: false, before, after: before, clock, nextAt: clock !== undefined ? clock + REGEN_INTERVAL_MS : undefined };
  }
  const after = before - cost;
  if (after >= MAX_STAMINA) return { ok: true, before, after };
  const clock = before >= MAX_STAMINA || eff.clock === undefined ? nowMs : eff.clock;
  return { ok: true, before, after, clock, nextAt: clock + REGEN_INTERVAL_MS };
}

// PlayerResources.BattleSession — 판 하나. 끝(S7b)에서 BattleId · Status 를 보고 한 번만 마감한다
export interface BattleSession {
  BattleId: string;
  RequestId: string;
  QuizID: string;
  Difficulty: Difficulty;
  CharacterId?: string;
  StartedAt: string;
  StartedAtMs: number;
  Status: 'Active' | 'Finished';
  Cost: number;
  Tower?: number;                      // 시련의 탑 층 (2026-11-30 — 입장 때 열린 층이었을 때만, 끝은 이 층으로만 셈)
  Story?: string;                      // 이야기 판 (2026-12-01 — 입장 때 받은 이름, 끝은 이 판의 막대 · 보스 규칙으로 셈)
  FinishedAt?: string;
  Summary?: Record<string, unknown>;   // 끝낸 결과 (같은 끝을 다시 받으면 그대로 돌려준다)
}

// ========================================
// 판 끝 (finish-battle, 전투 개편 S7b, 2026-11-24 — 사용자: "이어서 쭉쭉 진행하자")
//   기기가 보낸 답을 서버가 다시 채점해 문제별 정답률에 더하고, 전투 기록(교실 기록과 따로)을 적고, 의뢰를 마치면 우유를 준다.
//   마물 · 결계 · 피해 셈은 기기가 하므로 서버는 '맞힌 수 · 걸린 시간으로 낼 수 있는 범위' 안인지만 본다 — 넘으면 Suspicious(기록은 남기되 최고 기록은 고치지 않음).
// ========================================
export const MAX_ANSWERS = 600;          // 한 판에 받는 답 (3분 + 보스 — 넉넉히)
export const MAX_POOL = 40;              // 마도서 칸 (한 권 · 난이도의 식 묶음)
export const LEARN_MIN_ANSWERS = 3;      // 외운 칸: 세 번 넘게 풀고
export const LEARN_RATE = 0.8;           //   80% 넘게 맞힘
// 맞힌 한 발이 낼 수 있는 가장 큰 피해 (40 × 암송 2 × 공명 2 × 속성 · 날씨 · 장비 + 스킬 몫 — 넉넉히).
//   2026-11-30 (게임 Docs §141 — 사용자: "검증 조이기"): 2000 → 800. CloudWatch 30 일 36 판의 실제 승리 판 최대가 468(동료 몫 포함)
//   2026-12-28 (게임 Docs 전투_시스템_계획 §10 · 전투 일지 §305 — 전투 계획 4 단계 영창): 800 → 2000. 유성우가 보이는 마물마다 800, 관통 창이 460 이 되어
//   맞힌 한 문제(마력 40)가 낼 수 있는 피해가 커졌다. 게임은 이제 몸에 든 만큼만 세므로(넘친 피해는 안 셈) 한 판의 합은 마물들의 체력 합을 넘지 못한다
//   (보통 판 약 4,500 · 탑 10 층 약 23,000 · 15 층 약 55,000) — 강한 지팡이로 탑 위층을 깬 사람이 의심 판이 되지 않게. 올리기(deploy-battle.mjs --only FinishBattle)는 아직
export const DAMAGE_PER_CORRECT_CAP = 2000;
export const ALLY_DAMAGE_PER_SECOND = 60;     // 아군이 초마다 낼 수 있는 피해 (넉넉히)
// 내 스킬 레벨 (2026-12-08 게임 §193 — 스킬 트리 갈래 skill, 노드 한 단계 = Lv +1): 맞힌 한 발 몫(DAMAGE_PER_CORRECT_CAP)을 가장 높은 스킬 단계만큼 넓힌다.
//   게임 skills.json skill_levels.damage 의 Lv5 가 1.55 (단계 4) — 단계마다 0.15 면 1.6 으로 넉넉히. 게임 표를 이보다 크게 올리면 여기도 올려 다시 배포한다
export const SKILL_POWER_PER_RANK_CAP = 0.15;
export function skillDamageMul(tree: Record<string, number>): number {
  return 1 + SKILL_POWER_PER_RANK_CAP * topSkillRank(tree);
}

// 의뢰 완료(win)를 믿는 조건 (2026-11-30, 게임 Docs §141 — 사용자: "검증 조이기"). 하나라도 어기면 의심 판 — 보상 · 경험치 · 최고 기록 없음.
//   모든 판에 보스가 있다(waves.json boss.monster = 두루마리 골렘 — 탑 층은 체력 · 막대만 바꾼다) → 의뢰 완료 = 보스를 쓰러뜨림.
//   보스는 처치 막대가 차야 나온다 = 적힌 수(waves.json boss.kills 30, stages.json floors[].boss.kills 5 층 20 · 15 층 35) × waves.json tune.kills 0.5 (올림).
//   게임 데이터를 바꾸면 여기도 바꾼다. 서버의 막대가 더 낮은 것은 괜찮다(예전 앱의 30 마리도 통과한다) — 더 높으면 이긴 판이 모두 의심 판이 된다
export const WIN_MIN_CORRECTS = 5;     // 다시 매긴 맞힌 수 (시련의 탑 첫 돌파 TOWER_MIN_CORRECTS 와 같은 값). 2026-12-30 부터는 시간이 채운 몫도 센다 — 아래 manaSteps
export const WIN_MIN_SECONDS = 30;     // 막대 × 2 초. 전장이 비면 다음 떼가 바로 오므로 센 사람은 빠르다 (2026-12-28: 60 → 30, 막대가 절반이 되어)
export const BOSS_KILLS = 15;          // 2026-12-28: 30 → 15 (게임 전투 일지 §310)
// 저절로 차는 퀴즈 진행도 (2026-12-30, 게임 전투 일지 §326 — 사용자: "문제 맞추지 않아도 전투 모드 진입할 수 있게 퀴즈 진행도를 자동으로 차오르게 하자. 가만둬도 되지만
//   문제풀면 더 빠르다."): 퀴즈 타임의 다섯 칸이 시간으로도 찬다 (게임 waves.json phases.auto_fill 30 초 = 한 칸 6 초). 그래서 한 판의 마력은 맞힌 수 + 흐른 시간만큼 나온다.
//   AUTO_STEP_SECONDS = 시간이 한 칸을 채우는 가장 짧은 초로 보는 값. 게임 값(6)보다 짧게 두어, 게임에서 auto_fill 을 15 초까지 줄여도 여기를 다시 올리지 않아도 된다.
//   한 문제도 안 푼 판도 믿을 수 있는 판이다(우유 · 경험치 · 장비 · 탑). 문제를 푼 것에 주는 것만 WIN_MIN_CORRECTS 를 그대로 지킨다: 난이도에 따라 커지는 보상(finishBattle.ts
//   rewardDifficulty) · 도전과제의 퀴즈 완주 · 단 정복 · 완벽한 퀴즈(achievementStats.ts)
export const AUTO_STEP_SECONDS = 3;
export function manaSteps(corrects: number, seconds: number): number {
  return Math.max(0, corrects) + Math.floor(Math.max(0, seconds) / AUTO_STEP_SECONDS);
}
// 난이도는 식만 어렵게 하고 마물은 그대로다 — 어려운 난이도를 골라 놓고 풀지 않는 쪽이 이득이 되지 않게, 다섯을 못 맞힌 판의 보상은 쉬움 기준
export function rewardDifficulty(difficulty: string, corrects: number): string {
  return corrects >= WIN_MIN_CORRECTS ? difficulty : 'easy';
}
const TOWER_BOSS_KILLS: Record<number, number> = { 5: 10, 15: 18 };
export function bossKillsFor(towerFloor?: number): number {
  return (towerFloor !== undefined && TOWER_BOSS_KILLS[towerFloor]) || BOSS_KILLS;
}

// 이 판의 난이도에 나올 수 있는 문제 묶음 — 단 아홉의 그 난이도 묶음 모두 (지팡이에 여러 단을 켜면 여러 단의 식이 나온다, 게임 §117).
//   판을 연 단(QuizID)만으로 좁히지 않는다. 난이도는 막는다: '매우 어려움'으로 들어와 쉬움 문제를 풀어 보상을 받지 못하게
export function difficultySetIds(difficulty: Difficulty): string[] {
  return [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => questionSetId(String(n), difficulty));
}

export interface FinishAnswer {
  q: string; // 문제 번호 (교실 판과 같은 번호 — 정답률 표의 칸)
  a: string; // 친 답 (공명 중 한 자리 문제도 기기가 온전한 답으로 보낸다)
  ms: number;
}

export interface FinishStats {
  Damage: number;
  Kills: number;
  Recites: number;
  MaxChain: number;
  BestShot: number;
  Wrong: number;
  Releases: number;
  Level: number;
  Skills: number;
  BossDown: boolean;
  Dodged: number;
  Taken: number;
  Interrupts: number;   // 보스의 두루마리 읽기를 끊은 수 (전투 도전과제 '두루마리 끊기', 2026-11-24)
}

export interface FinishRequest {
  battleId: string;
  win: boolean;
  seconds: number;
  stats: FinishStats;
  answers: FinishAnswer[];
  pool: string[];
  party: string[];   // 데려간 동료 (2026-12-03 게임 §162 — 동료마다 경험치)
}

const num = (v: unknown, max = 1e9) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(0, Math.min(max, n)) : 0;
};
const qid = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? String(v) : '');

export function parseFinishRequest(body: unknown): FinishRequest | string {
  const b = (body ?? {}) as Record<string, unknown>;
  const battleId = typeof b.BattleId === 'string' ? b.BattleId : '';
  if (!/^[A-Za-z0-9-]{8,64}$/.test(battleId)) return 'Bad BattleId';
  const result = b.Result;
  if (result !== 'win' && result !== 'retreat') return 'Bad Result';
  const st = (b.Stats ?? {}) as Record<string, unknown>;
  const stats: FinishStats = {
    Damage: Math.round(num(st.Damage)),
    Kills: Math.round(num(st.Kills, 100000)),
    Recites: Math.round(num(st.Recites, 100000)),
    MaxChain: Math.round(num(st.MaxChain, 100000)),
    BestShot: Math.round(num(st.BestShot)),
    Wrong: Math.round(num(st.Wrong, 100000)),
    Releases: Math.round(num(st.Releases, 100000)),
    Level: Math.round(num(st.Level, 1000)),
    Skills: Math.round(num(st.Skills, 100000)),
    BossDown: st.BossDown === true,
    Dodged: Math.round(num(st.Dodged, 100000)),
    Taken: Math.round(num(st.Taken, 100000)),
    Interrupts: Math.round(num(st.Interrupts, 100000)),
  };
  const rawAnswers = Array.isArray(b.Answers) ? b.Answers : [];
  if (rawAnswers.length > MAX_ANSWERS) return 'Too many answers';
  const answers: FinishAnswer[] = [];
  for (const r of rawAnswers) {
    const o = (r ?? {}) as Record<string, unknown>;
    const q = qid(o.Q);
    if (!/^[0-9A-Za-z_]{1,24}$/.test(q)) continue;
    answers.push({ q, a: String(o.A ?? '').slice(0, 24), ms: Math.round(num(o.Ms, 600000)) });
  }
  const pool = (Array.isArray(b.Pool) ? b.Pool : []).map(qid).filter((q) => /^[0-9A-Za-z_]{1,24}$/.test(q)).slice(0, MAX_POOL);
  return { battleId, win: result === 'win', seconds: num(b.Seconds, 7200), stats, answers, pool, party: parseParty(b.Party) };
}

// 맞힌 수 · 걸린 시간으로 낼 수 있는 범위를 넘는 것 (이유 목록 — 비면 괜찮음)
//   opt.towerFloor: 입장 때 서버가 받은 탑 층(보스 막대), opt.storyStage: 입장 때 받은 이야기 판, opt.outside: 이 판의 문제 묶음 밖의 답 수 (§141)
//   opt.allyMul: 동료 몫 배수 — 데려간 동료의 레벨만큼 (allyLevel.allyDamageMul, 2026-12-03 게임 §162). 없으면 1
//   opt.skillMul: 맞힌 한 발 몫 배수 — 내 스킬 레벨만큼 (skillDamageMul, 2026-12-08 게임 §193). 없으면 1
export function suspicious(
  req: FinishRequest,
  elapsedMs: number,
  corrects: number,
  opt: { towerFloor?: number; storyStage?: string; outside?: number; allyMul?: number; skillMul?: number } = {}
): string[] {
  const why: string[] = [];
  const steps = manaSteps(corrects, req.seconds);   // 맞힌 수 + 시간이 채운 몫 (2026-12-30 게임 §326). 시간은 아래 seconds>elapsed 가 서버 시계로 막는다
  if ((opt.outside ?? 0) > 0) why.push('answers:outside-set');
  if (req.win) {
    // 이야기 판(2026-12-01): 그 판의 막대 · 보스 · 가장 짧은 시간. 나머지(맞힌 수 · 피해 · 시간 범위)는 보통 판과 같다
    const story = opt.storyStage !== undefined ? STORY_STAGES[opt.storyStage] : undefined;
    if ((story ? story.boss : true) && !req.stats.BossDown) why.push('win:no-boss');
    if (req.stats.Kills < (story ? story.kills : bossKillsFor(opt.towerFloor))) why.push('win:kills<bar');
    if (steps < WIN_MIN_CORRECTS) why.push('win:corrects');
    if (req.seconds < (story ? story.minSeconds : WIN_MIN_SECONDS)) why.push('win:too-fast');
  }
  if (req.seconds * 1000 > elapsedMs + 15000) why.push('seconds>elapsed');
  if (req.answers.length > req.seconds * 3 + 10) why.push('answers>time');
  if (req.stats.Damage > steps * DAMAGE_PER_CORRECT_CAP * Math.max(1, opt.skillMul ?? 1) + req.seconds * ALLY_DAMAGE_PER_SECOND * Math.max(1, opt.allyMul ?? 1)) why.push('damage>corrects');
  if (req.stats.Recites > corrects) why.push('recites>corrects');
  // 전투 도전과제(2026-11-24)가 세는 것: 끊기는 내 주문(맞힌 한 발 · 모아 쏜 한 방)으로만, 큰 공격은 2.5초 간격 + 예고라 초당 0.5 를 못 넘고,
  //   마물은 한 발에 터짐 · 번짐으로 여럿 잡힐 수 있어 넉넉히
  if (req.stats.Interrupts > steps) why.push('interrupts>corrects');
  if (req.stats.Dodged > req.seconds / 2 + 5) why.push('dodged>time');
  if (req.stats.Kills > steps * 8 + 10) why.push('kills>corrects');
  return why;
}

// 전투 기록 (PlayerResources.BattleRecords["<권>_<난이도>"]) — 교실 최고 기록과 따로
export interface BattleRecord {
  Plays: number;
  Wins: number;
  BestDamage: number;
  BestKills: number;
  BestChain: number;
  LastAt: string;
}

export interface NewBest {
  Damage: boolean;
  Kills: boolean;
  Chain: boolean;
}

export function updateRecord(prev: Partial<BattleRecord> | undefined, win: boolean, stats: FinishStats, trusted: boolean, now: string) {
  const p: BattleRecord = {
    Plays: num(prev?.Plays),
    Wins: num(prev?.Wins),
    BestDamage: num(prev?.BestDamage),
    BestKills: num(prev?.BestKills),
    BestChain: num(prev?.BestChain),
    LastAt: typeof prev?.LastAt === 'string' ? prev.LastAt : '',
  };
  const newBest: NewBest = {
    Damage: trusted && stats.Damage > p.BestDamage,
    Kills: trusted && stats.Kills > p.BestKills,
    Chain: trusted && stats.MaxChain > p.BestChain,
  };
  const record: BattleRecord = {
    Plays: p.Plays + 1,
    Wins: p.Wins + (win && trusted ? 1 : 0),   // 의심 판의 '의뢰 완료'는 세지 않는다 (2026-11-30, 게임 §141)
    BestDamage: newBest.Damage ? stats.Damage : p.BestDamage,
    BestKills: newBest.Kills ? stats.Kills : p.BestKills,
    BestChain: newBest.Chain ? stats.MaxChain : p.BestChain,
    LastAt: now,
  };
  return { record, newBest };
}

// 마도서 칸 (목업 ⑦ "마도서 13권 아홉 칸 중 일곱 칸 · 새로 외운 식"): 이 판의 묶음(pool)마다 정답률 표에서 외웠는지
//   after = 이번 판을 더한 뒤의 표, added = 이번 판에서 더한 수 — '새로 외운 식' = 이번 판으로 문턱을 넘은 칸
export interface GrimoireCell {
  Q: string;
  A: number;
  C: number;
  Learned: boolean;
  New: boolean;
}

const learned = (a: number, c: number) => a >= LEARN_MIN_ANSWERS && c / Math.max(a, 1) >= LEARN_RATE;

export function grimoire(pool: string[], after: Record<string, { A: number; C: number }>, added: Record<string, { A: number; C: number }>) {
  const cells: GrimoireCell[] = pool.map((q) => {
    const now = after[q] ?? { A: 0, C: 0 };
    const plus = added[q] ?? { A: 0, C: 0 };
    const was = learned(now.A - plus.A, now.C - plus.C);
    const isNow = learned(now.A, now.C);
    return { Q: q, A: now.A, C: now.C, Learned: isNow, New: isNow && !was };
  });
  return { Cells: cells, Learned: cells.filter((c) => c.Learned).length, Total: cells.length };
}

export { MAX_STAMINA, REGEN_INTERVAL_MS };

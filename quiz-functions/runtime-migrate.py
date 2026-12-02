# Node.js 22 → 24 런타임 바꾸기 (2026-12-02, 사용자: "ㄱㄱ") — 함수마다 update-function-configuration → 기다림 → 확인.
#   (2026-12-02 · 위치 Documents/layers/quiz-functions — 함수 목록: aws lambda list-functions --query "Functions[].[Runtime,FunctionName,PackageType]" --output text > list.txt. 기록: TimesTable Docs/AWS_Lambda_런타임_업그레이드.md)
#   python lambda_migrate.py <목록 txt> <결과 json> [--to nodejs24.x] [--only A,B] [--skip A,B]
#   읽기 전용 함수는 빈 이벤트로 한 번 불러 모듈이 뜨는지 본다(로그인 정보가 없어 401 이 정상). 쓰는 함수는 부르지 않는다.
#   되돌리기: --to nodejs22.x --only <함수들>
import json, os, subprocess, sys, time

LIST, OUT = sys.argv[1], sys.argv[2]
arg = lambda k, d: sys.argv[sys.argv.index(k) + 1] if k in sys.argv else d  # noqa: E731
TO = arg('--to', 'nodejs24.x')
ONLY = set(filter(None, arg('--only', '').split(',')))
SKIP = set(filter(None, arg('--skip', '').split(',')))
AWS = ['aws', '--profile', 'inchul', '--region', 'ap-northeast-2']
READONLY = {'GetAchievements', 'GetBattleRecords', 'GetDuel', 'GetFriendProfile', 'GetFriends', 'GetGear', 'GetInventory', 'GetMyProfile',
            'GetQuestionStats', 'GetShop', 'GetSkillTree', 'GetStory', 'RetrieveLeaderboard', 'RetrieveMatchStats', 'RetrievePlayerInfo',
            'ListFleets', 'SearchPlayers', 'CheckDevice'}


def aws(*a, js=True):
    r = subprocess.run(AWS + list(a) + (['--output', 'json'] if js else []), capture_output=True, text=True, encoding='utf-8', errors='replace')
    if r.returncode != 0:
        return {'_error': (r.stderr or r.stdout).strip()[-240:]}
    return json.loads(r.stdout) if js and r.stdout.strip() else {}


names = [l.split()[1] for l in open(LIST, encoding='utf-8') if l.strip()]
if ONLY:
    names = [n for n in names if n in ONLY]
names = [n for n in names if n not in SKIP]
rows = []
for fn in names:
    row = {'fn': fn}
    cur = aws('lambda', 'get-function-configuration', '--function-name', fn)
    row['from'] = cur.get('Runtime')
    if cur.get('Runtime') == TO:
        row['result'] = 'already'
    else:
        u = aws('lambda', 'update-function-configuration', '--function-name', fn, '--runtime', TO)
        if '_error' in u:
            row['result'] = 'update error: ' + u['_error']
            rows.append(row)
            print(fn, row['result'], flush=True)
            continue
        w = aws('lambda', 'wait', 'function-updated-v2', '--function-name', fn, js=False)
        after = aws('lambda', 'get-function-configuration', '--function-name', fn)
        row['to'] = after.get('Runtime')
        row['status'] = after.get('LastUpdateStatus')
        row['result'] = 'ok' if after.get('Runtime') == TO and after.get('LastUpdateStatus') == 'Successful' else 'CHECK ' + str(w.get('_error', ''))[:120]
    if fn in READONLY and TO != 'nodejs22.x':
        out = 'mig_%s.json' % fn
        r = aws('lambda', 'invoke', '--function-name', fn, '--cli-binary-format', 'raw-in-base64-out', '--payload', '{}', out)
        row['invoke'] = {'StatusCode': r.get('StatusCode'), 'FunctionError': r.get('FunctionError'), 'error': r.get('_error')}
        try:
            body = json.load(open(out, encoding='utf-8'))
            row['invoke']['statusCode'] = body.get('statusCode') if isinstance(body, dict) else type(body).__name__
            os.remove(out)
        except Exception as e:  # noqa: BLE001
            row['invoke']['read'] = str(e)[:80]
    rows.append(row)
    print(fn, row.get('from'), '->', row.get('to', row.get('from')), row['result'], row.get('invoke', ''), flush=True)
    time.sleep(0.3)
json.dump(rows, open(OUT, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
bad = [r['fn'] for r in rows if r['result'] not in ('ok', 'already') or (r.get('invoke') and (r['invoke'].get('FunctionError') or r['invoke'].get('error')))]
print('done', len(rows), 'problems', bad)

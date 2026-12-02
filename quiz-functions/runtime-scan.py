# Node.js 22 → 24 사전 점검 (2026-12-02, 읽기만): 함수마다 배포된 코드를 내려받아 콜백 방식 핸들러 흔적을 찾고, 별칭 · 레이어 · 핸들러를 적는다.
#   (2026-12-02 · 위치 Documents/layers/quiz-functions — 함수 목록: aws lambda list-functions --query "Functions[].[Runtime,FunctionName,PackageType]" --output text > list.txt. 기록: TimesTable Docs/AWS_Lambda_런타임_업그레이드.md)
#   python lambda_scan.py <함수 목록 txt (runtime name type)> <내려받을 빈 폴더> <결과 json>
#   내려받은 코드는 실행하지 않는다 — zip 을 풀어 글자만 본다.
import io, json, os, re, subprocess, sys, urllib.request, zipfile

LIST, DL, OUT = sys.argv[1], sys.argv[2], sys.argv[3]
os.makedirs(DL, exist_ok=True)
AWS = ['aws', '--profile', 'inchul', '--region', 'ap-northeast-2', '--output', 'json']


def aws(*a):
    r = subprocess.run(AWS + list(a), capture_output=True, text=True, encoding='utf-8', errors='replace')
    return json.loads(r.stdout) if r.returncode == 0 and r.stdout.strip() else {'_error': r.stderr.strip()[-200:]}


PATS = {
    'callback_param': re.compile(r'(?:exports\.handler|export\s+(?:const|let|var)\s+handler|handler)\s*=\s*(?:async\s*)?(?:function\s*\w*)?\s*\(\s*\w+\s*,\s*\w+\s*,\s*(\w+)\s*\)'),
    'export_fn_3': re.compile(r'export\s+(?:async\s+)?function\s+handler\s*\(\s*\w+\s*,\s*\w+\s*,\s*(\w+)\s*\)'),
    'callback_call': re.compile(r'\bcallback\s*\(\s*(?:null|err|error|new Error|undefined)'),
    'context_old': re.compile(r'\bcontext\.(?:succeed|fail|done)\s*\('),
    'waits_empty': re.compile(r'callbackWaitsForEmptyEventLoop'),
}
rows = []
names = [l.split()[1] for l in open(LIST, encoding='utf-8') if l.startswith('nodejs22.x')]
for fn in names:
    cfg = aws('lambda', 'get-function', '--function-name', fn)
    if '_error' in cfg:
        rows.append({'fn': fn, 'error': cfg['_error']})
        continue
    c = cfg['Configuration']
    row = {'fn': fn, 'handler': c.get('Handler'), 'layers': [l['Arn'].split(':')[-2] + ':' + l['Arn'].split(':')[-1] for l in c.get('Layers', [])],
           'size': c.get('CodeSize'), 'memory': c.get('MemorySize'), 'timeout': c.get('Timeout'), 'arch': c.get('Architectures')}
    al = aws('lambda', 'list-aliases', '--function-name', fn)
    row['aliases'] = [a['Name'] for a in al.get('Aliases', [])]
    try:
        data = urllib.request.urlopen(cfg['Code']['Location'], timeout=60).read()
        z = zipfile.ZipFile(io.BytesIO(data))
        d = os.path.join(DL, fn)
        os.makedirs(d, exist_ok=True)
        files = [n for n in z.namelist() if not n.endswith('/') and 'node_modules/' not in n and n.endswith(('.js', '.mjs', '.cjs'))]
        row['files'] = files[:12]
        hits = {}
        for n in files:
            s = z.read(n).decode('utf-8', 'replace')
            if len(s) > 3_000_000:
                continue
            for k, rx in PATS.items():
                m = rx.findall(s)
                if m:
                    hits.setdefault(k, []).append('%s x%d' % (n, len(m)))
        row['hits'] = hits
        z.extractall(d, members=[n for n in z.namelist() if n in files])
    except Exception as e:  # noqa: BLE001
        row['download_error'] = str(e)[:160]
    rows.append(row)
    print(fn, row.get('handler'), 'aliases', row.get('aliases'), 'hits', sorted(row.get('hits', {}).keys()), flush=True)
json.dump(rows, open(OUT, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print('done', len(rows))

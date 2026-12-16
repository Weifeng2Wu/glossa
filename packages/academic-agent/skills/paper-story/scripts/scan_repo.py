#!/usr/bin/env python3
"""Inventory a research code repository for story material (standard library only).

usage: python scan_repo.py <repo> [--out inventory.md] [--max 40]

Lists docs, LaTeX, configs, result files (with a peek at tables/JSON keys), experiment scripts,
figures and recent git history, skipping data, checkpoints, environments and binaries.
"""
import argparse, collections, csv, json, os, re, subprocess, sys

SKIP_DIRS = {'.git', 'node_modules', '__pycache__', '.venv', 'venv', 'env', '.env', '.idea', '.vscode', 'site-packages',
             'wandb', 'checkpoints', 'ckpt', 'ckpts', 'data', 'datasets', 'cache', '.cache', 'build', 'dist', '.mypy_cache',
             '.pytest_cache', 'mlruns', 'lightning_logs'}
RESULT_DIR = re.compile(r'(result|output|log|run|eval|exp|metric|report|table|bench)', re.I)
SCRIPT_NAME = re.compile(r'(train|eval|test|infer|sweep|ablat|bench|run|experiment|main)', re.I)
SECRETS = re.compile(r'(\.env$|secret|credential|token|\.pem$|\.key$)', re.I)
DOC_EXT, CFG_EXT = {'.md', '.rst', '.txt'}, {'.yaml', '.yml', '.json', '.toml', '.cfg', '.ini'}
RES_EXT, FIG_EXT = {'.csv', '.tsv', '.json', '.jsonl', '.log', '.txt', '.out'}, {'.png', '.pdf', '.svg', '.jpg', '.jpeg'}

def peek(p):
    try:
        if p.endswith(('.csv', '.tsv')):
            with open(p, encoding='utf-8', errors='ignore') as f:
                rows = list(csv.reader(f, delimiter='\t' if p.endswith('.tsv') else ','))[:4]
            return ' / '.join(', '.join(r[:8]) for r in rows)[:300]
        if p.endswith('.json'):
            d = json.load(open(p, encoding='utf-8', errors='ignore'))
            if isinstance(d, dict): return 'keys: ' + ', '.join(list(map(str, d))[:15])
            if isinstance(d, list): return f'list[{len(d)}]' + (': keys ' + ', '.join(list(map(str, d[0]))[:10]) if d and isinstance(d[0], dict) else '')
        if p.endswith(('.log', '.out', '.txt', '.jsonl')):
            with open(p, encoding='utf-8', errors='ignore') as f:
                lines = f.readlines()
            tail = [l.strip() for l in lines[-200:] if re.search(r'(acc|f1|bleu|rouge|em\b|loss|score|auc|map|psnr|ssim|fid|top-?1|reward|success|ppl|wer)', l, re.I)]
            return (' | '.join(tail[-3:]))[:300]
    except Exception as e:
        return f'(unreadable: {type(e).__name__})'
    return ''

def main():
    ap = argparse.ArgumentParser(); ap.add_argument('repo'); ap.add_argument('--out'); ap.add_argument('--max', type=int, default=40)
    a = ap.parse_args(); root = os.path.abspath(a.repo)
    cat = collections.defaultdict(list)
    for d, dirs, files in os.walk(root):
        dirs[:] = [x for x in dirs if x.lower() not in SKIP_DIRS and not x.startswith('.')]
        rel_d = os.path.relpath(d, root)
        for fn in files:
            p = os.path.join(d, fn); rel = os.path.normpath(os.path.join(rel_d, fn)); ext = os.path.splitext(fn)[1].lower()
            try: size = os.path.getsize(p)
            except OSError: continue
            if SECRETS.search(fn): continue
            if fn.lower().startswith('readme') or (ext in DOC_EXT and not RESULT_DIR.search(rel_d) and size < 200_000 and ext != '.txt'):
                cat['docs'].append((rel, size)); continue
            if ext in ('.tex', '.bib'): cat['latex'].append((rel, size)); continue
            if ext in FIG_EXT and size < 30_000_000: cat['figures'].append((rel, size)); continue
            if ext == '.py' or ext == '.sh':
                cat['experiment scripts' if SCRIPT_NAME.search(fn) else 'other code'].append((rel, size))
                continue
            if ext in RES_EXT and (RESULT_DIR.search(rel_d) or RESULT_DIR.search(fn)) and size < 50_000_000:
                cat['results'].append((rel, size)); continue
            if ext in CFG_EXT and size < 200_000 and ('config' in rel.lower() or 'conf' in rel_d.lower() or ext in ('.yaml', '.yml', '.toml')):
                cat['configs'].append((rel, size))
    L = [f'# Repository inventory: {root}', '',
         'Read order: docs → latex → experiment scripts/configs → results → git log. Secrets-like files were skipped.']
    for k in ['docs', 'latex', 'experiment scripts', 'configs', 'results', 'figures', 'other code']:
        items = sorted(cat[k], key=lambda x: (x[0].count(os.sep), x[0]))
        L += ['', f'## {k} ({len(items)})']
        for rel, size in items[:a.max]:
            extra = ''
            if k == 'results': extra = peek(os.path.join(root, rel))
            L.append(f'- `{rel}` ({size // 1024} KB){"  — " + extra if extra else ""}')
        if len(items) > a.max: L.append(f'- … {len(items) - a.max} more')
    try:
        log = subprocess.run(['git', '-C', root, 'log', '--oneline', '-n', '40'], capture_output=True, text=True, timeout=20)
        if log.returncode == 0 and log.stdout.strip():
            L += ['', '## recent commits (look for design decisions and fixes)', '```', log.stdout.strip(), '```']
    except Exception:
        pass
    rep = '\n'.join(L)
    if a.out: open(a.out, 'w', encoding='utf-8').write(rep); print('wrote', a.out)
    else: sys.stdout.reconfigure(encoding='utf-8'); print(rep)

if __name__ == '__main__':
    main()

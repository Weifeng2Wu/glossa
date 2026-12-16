#!/usr/bin/env python3
"""Check a LaTeX paper's story structure and prose against 2026 oral/spotlight papers.

usage: python prose_check.py <main.tex | project-folder> [--venue aaai|acl|cvpr|iclr|icml] [--out report.md]

Reports
  1. structure: abstract / intro / Figure 1 / title / sections vs. the venue's accepted-paper ranges
  2. claims: unscoped "first", SOTA/superlatives/boosters with no number or reference in the sentence
  3. generic prose (layer A): stock openers, inflated words, vague quantifiers, empty significance, ...
Every hit has file:line. Hits are leads for a human/Claude pass, not verdicts.
Standard library only.
"""
import argparse, json, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
NORMS = os.path.join(os.path.dirname(HERE), 'assets', 'norms.json')

# ------------------------------------------------------------------ loading LaTeX
def read(p):
    with open(p, encoding='utf-8', errors='ignore') as f: return f.read()

def strip_comments(s):
    return re.sub(r'(?<!\\)%.*', '', s)

def find_main(path):
    if os.path.isfile(path): return path, os.path.dirname(os.path.abspath(path))
    best, score = None, -1
    for root, dirs, files in os.walk(path):
        dirs[:] = [d for d in dirs if not d.startswith('.') and d not in ('node_modules', '__pycache__')]
        for fn in files:
            if not fn.endswith('.tex'): continue
            p = os.path.join(root, fn); s = read(p)
            if '\\documentclass' in s and '\\begin{document}' in s:
                sc = len(s) + (50000 if re.match(r'(main|paper|ms)', fn, re.I) else 0) - (200000 if 'supp' in fn.lower() or 'rebuttal' in fn.lower() else 0)
                if sc > score: best, score = p, sc
    if not best: sys.exit('no main .tex (with \\documentclass and \\begin{document}) found under ' + path)
    return best, os.path.dirname(best)

def expand(p, base, seen=None, depth=0):
    """Expanded source plus a list of (offset_in_expanded, file, line) anchors for locating text."""
    seen = seen or set()
    if p in seen or depth > 8: return '', []
    seen.add(p)
    out, anchors, pos = [], [], 0
    for ln, line in enumerate(read(p).splitlines(), 1):
        line = strip_comments(line)
        m = re.search(r'\\(input|include|subfile)\s*\{([^}]+)\}', line)
        if m:
            name = m.group(2).strip()
            cand = [os.path.join(base, name), os.path.join(base, name + '.tex')]
            f = next((c for c in cand if os.path.isfile(c)), None)
            if f:
                before = line[:m.start()]
                anchors.append((pos, p, ln)); out.append(before); pos += len(before)
                sub, sub_anchors = expand(f, base, seen, depth + 1)
                anchors += [(pos + o, fp, fl) for o, fp, fl in sub_anchors]
                out.append(sub); pos += len(sub)
                rest = line[m.end():] + '\n'
                anchors.append((pos, p, ln)); out.append(rest); pos += len(rest)
                continue
        anchors.append((pos, p, ln)); out.append(line + '\n'); pos += len(line) + 1
    return ''.join(out), anchors

def locate(anchors, off):
    lo, hi = 0, len(anchors) - 1
    while lo < hi:
        mid = (lo + hi + 1) // 2
        if anchors[mid][0] <= off: lo = mid
        else: hi = mid - 1
    return anchors[lo][1], anchors[lo][2]

def braced(s, i):
    d, j = 0, i
    while j < len(s):
        c = s[j]
        if c == '\\': j += 2; continue
        if c == '{': d += 1
        elif c == '}':
            d -= 1
            if d == 0: return s[i + 1:j]
        j += 1
    return s[i + 1:]

def arg(s, cmd):
    m = re.search(r'\\' + cmd + r'\*?\s*(\[[^\]]*\])?\s*\{', s)
    return braced(s, m.end() - 1) if m else ''

def plain(s):
    s = s.replace('\\\\', ' ').replace('\\%', '%')   # line breaks would swallow the next word; keep percent signs
    s = re.sub(r'\\begin\{(figure|table|wrapfigure|wraptable)\*?\}.*?\\end\{\1\*?\}', ' ', s, flags=re.S)
    s = re.sub(r'\\(cite\w*|ref|cref|Cref|autoref|eqref)\s*(\[[^\]]*\])*\{[^}]*\}', ' REF ', s)
    s = re.sub(r'\$[^$]*\$', ' MATH ', s)
    s = re.sub(r'\\(textbf|textit|emph|underline|textsc|texttt|text)\{([^{}]*)\}', r'\2', s)
    s = re.sub(r'\\[A-Za-z]+\*?(\[[^\]]*\])?', ' ', s)
    s = re.sub(r'[{}~]', ' ', s)
    return re.sub(r'\s+', ' ', s).strip()

def words(s): return re.findall(r"[A-Za-z][A-Za-z'-]*", s)
def sentences(s): return [x for x in re.split(r'(?<=[.!?])\s+(?=[A-Z])', s) if len(words(x)) > 2]

# ------------------------------------------------------------------ patterns
EVIDENCE = re.compile(r'\d|\\(ref|cref|Cref|autoref|eqref)\b|\b(Tab|Table|Fig|Figure|Sec|Section|Theorem|Thm|Appendix|App)\b\.?', re.I)
CLAIMS = [
    ('unscoped "first"', re.compile(r'\b(the first (?!time\b)(to|work|method|approach|framework|attempt|study|benchmark|dataset|model)|we are the first|for the first time)\b', re.I),
     'scope it: "to our knowledge, the first <specific X> that <property> under <condition>", and check related work', False),
    ('SOTA / superlative without evidence', re.compile(r'\b(state-of-the-art|SOTA|(achiev\w+|deliver\w*|obtain\w*|attain\w*|with) (the )?best|best (performance|results?|accuracy)|superior|outperform(s|ing)?|surpass(es|ing)?)\b', re.I),
     'name benchmark, metric and baselines, and point to the table', True),
    ('booster without a number', re.compile(r'\b(significantly|substantially|dramatically|remarkably|drastically|vastly|considerably|greatly)\b', re.I),
     'give the number (or keep "significantly" only for statistical significance)', True),
    ('"new paradigm" / "solve"', re.compile(r'\b(new paradigm|paradigm shift|(fully|completely|effectively|successfully) (solves?|eliminates?|addresses)|solves? (the|this|these|both) (problem|challenge|issue|limitation)s?|eliminates? (the|this|all)|revolutioni[sz]e\w*)\b', re.I),
     'describe what actually changes; "reduces X from a to b"', False),
]
GENERIC = [
    ('stock opener', re.compile(r'\b(in recent years|recent years have (seen|witnessed)|with the (rapid|remarkable) (development|advance\w*|progress|growth)|ha(s|ve) (attracted|gained|received|drawn) (increasing|growing|much|significant|considerable) attention|ha(s|ve) become (increasingly|a) (popular|important|hot)|the advent of)\b', re.I),
     'start from the specific object of study and a fact about it'),
    ('inflated word', re.compile(r'\b(delve[sd]?|delving|pivotal|crucial|paramount|intricate|intricacies|realm|landscape|tapestry|seamless(ly)?|showcas(e|es|ed|ing)|underscore[sd]?|garner(ed|s)?|multifaceted|holistic(ally)?|harness(es|ed|ing)?|unleash\w*|ever-(evolving|growing|increasing)|game-?changer|cutting-edge|meticulous(ly)?|commendable|groundbreaking)\b', re.I),
     'say what depends on it, or name the mechanism, or delete'),
    ('vague quantifier', re.compile(r'\b(various|numerous|a (wide|broad|diverse) (range|variety|array) of|a plethora of|myriad|a multitude of|a large number of)\b', re.I),
     'list or count them ("on 4 QA benchmarks")'),
    ('empty significance', re.compile(r'\b(pav(e|es|ing) the way|open(s|ing)? (up )?new (avenues|possibilities|directions)|broad(er)? implications|shed(s|ding)? (new )?light on|a significant step (forward|towards?)|valuable insights|lays? the foundation)\b', re.I),
     'state a concrete consequence, or cut'),
    ('"extensive experiments"', re.compile(r'\bextensive (experiments|experimental results|evaluations?)\b.{0,60}\b(demonstrate|show|validate|verify|confirm)', re.I),
     'say what was measured and what was found'),
    ('roadmap paragraph', re.compile(r'\b(the )?(rest|remainder) of (this|the) paper (is|are) (organi[sz]ed|structured)|paper is organi[sz]ed as follows\b', re.I),
     'remove: only 1.8% of accepted papers have one'),
]
STACK = re.compile(r'\b(novel|efficient|effective|robust|scalable|simple|powerful|flexible|general|lightweight|accurate|unified|principled|comprehensive|versatile|interpretable)\b(,?\s+(and\s+)?)\b(novel|efficient|effective|robust|scalable|simple|powerful|flexible|general|lightweight|accurate|unified|principled|comprehensive|versatile|interpretable)\b', re.I)
CONNECTOR = re.compile(r'\b(Furthermore|Moreover|Additionally|Notably|Importantly)\b')

# ------------------------------------------------------------------ analysis
def structure(src, body, pre):
    r = {}
    title = arg(pre, 'title') or arg(body, 'title') or arg(body, 'icmltitle')
    tp = plain(title); r['title_words'] = len(words(tp)); r['title'] = tp; r['title_colon'] = ':' in tp
    m = re.search(r'\\begin\{abstract\}(.*?)\\end\{abstract\}', body, re.S)
    ab = plain(m.group(1) if m else arg(body, 'abstract'))
    r['abs_words'] = len(words(ab)); r['abs_sents'] = len(sentences(ab))
    r['abs_numbers'] = bool(re.search(r'\d+(\.\d+)?\s*(%|x\b|×|points?)', ab))
    secs = [(mm.start(), braced(body, mm.end() - 1)) for mm in re.finditer(r'\\section\*?\s*\{', body)]
    r['sections'] = [plain(t) for _, t in secs]
    intro, intro_end, first = '', 0, secs[0][0] if secs else 0
    for i, (st, t) in enumerate(secs):
        if re.search(r'intro', t, re.I) or i == 0:
            intro_end = secs[i + 1][0] if i + 1 < len(secs) else len(body)
            intro = body[st:intro_end]
            if re.search(r'intro', t, re.I): break
    ip = plain(intro)
    paras = [p for p in re.split(r'\n\s*\n', re.sub(r'\\begin\{(figure|table|wrapfigure)\*?\}.*?\\end\{\1\*?\}', '', intro, flags=re.S)) if len(words(plain(p))) > 15]
    r['intro_words'] = len(words(ip)); r['intro_paras'] = len(paras)
    r['intro_contrib_list'] = bool(re.search(r'\\begin\{(itemize|enumerate)\}', intro))
    r['intro_items'] = len(re.findall(r'\\item\b', intro))
    r['intro_roadmap'] = bool(GENERIC[-1][1].search(ip))
    r['intro_insight_marker'] = bool(re.search(r'\b(key (insight|idea|observation)|we (observe|find|show|identify|argue|hypothesi[sz]e)|our (insight|observation))\b', ip, re.I))
    fig = None
    for mm in re.finditer(r'\\begin\{(figure\*?|wrapfigure)\}(.*?)\\end\{\1\}', body, re.S):
        fig = (mm.start(), mm.group(1), mm.group(2)); break
    tw = re.search(r'\\captionof\{figure\}', body[:intro_end])
    if tw and (not fig or tw.start() < fig[0]):
        fig = (tw.start(), 'captionof', body[tw.start():tw.start() + 3000])
    if fig:
        caps = [braced(fig[2], mm.end() - 1) for mm in re.finditer(r'\\caption(of\{figure\})?\s*(\[[^\]]*\])?\s*\{', fig[2])]
        cap = plain(caps[-1]) if caps else ''
        r['fig1_in_intro'] = fig[0] < intro_end
        r['fig1_before_text'] = fig[0] < first
        r['fig1_full_width'] = fig[1].endswith('*') or fig[1] == 'captionof'
        r['fig1_cap_words'] = len(words(cap)); r['fig1_caption'] = cap[:300]
    else:
        r['fig1_in_intro'] = False
    tl = [t.lower() for t in r['sections']]
    r['has_limitations'] = any('limitation' in t for t in tl) or '\\section*{limitations}' in body.lower()
    rw = [i for i, t in enumerate(tl) if re.search(r'related|prior work|background', t)]
    r['related_pos'] = 'after intro' if rw and rw[0] == 1 else 'later' if rw else 'none'
    return r

HEADING = re.compile(r'\\(part|chapter|(sub)*section|paragraph)\*?\s*(\[[^\]]*\])?\s*\{[^}]*\}')

def scan(src, anchors):
    """Sentence-level hits with file:line."""
    hits = {'claims': [], 'generic': [], 'stacking': []}
    body_start = src.find('\\begin{document}')
    text = src[body_start:]
    # cut bibliography
    m = re.search(r'\\bibliography\{|\\begin\{thebibliography\}|\\printbibliography', text)
    if m: text = text[:m.start()]
    off0 = body_start
    # section map: abstract span, then \section titles; captions are tagged separately
    marks = []
    am = re.search(r'\\begin\{abstract\}(.*?)\\end\{abstract\}', text, re.S)
    for mm in re.finditer(r'\\(section|appendix)\*?\s*(\{)?', text):
        title = braced(text, mm.end() - 1) if mm.group(2) else 'appendix'
        marks.append((mm.start(), plain(title).lower() if mm.group(1) == 'section' else 'appendix'))
    cap_spans = [(mm.start(), mm.start() + len(braced(text, mm.end() - 1)) + 2) for mm in re.finditer(r'\\caption\*?\s*(\[[^\]]*\])?\s*\{', text)]
    appendix_at = next((o for o, t in marks if t == 'appendix'), None)
    def section_of(o):
        if am and am.start() <= o <= am.end(): return 'abstract'
        if any(a <= o <= b for a, b in cap_spans): return 'caption'
        if appendix_at is not None and o >= appendix_at: return 'appendix'
        cur = 'front'
        for mo, t in marks:
            if mo <= o: cur = t
            else: break
        if re.search(r'intro', cur): return 'intro'
        if re.search(r'related|prior work|background', cur): return 'related work'
        if re.search(r'conclu|discussion|limitation', cur): return 'conclusion'
        return 'body'
    for sm in re.finditer(r'[^.!?]+[.!?]', text):
        raw = sm.group(0)
        if '\\' in raw and len(plain(raw)) < 20: continue
        s = plain(raw)
        if len(words(s)) < 4: continue
        start = sm.start() + len(raw) - len(raw.lstrip())
        f, ln = locate(anchors, off0 + start)
        sec = section_of(sm.end() - 1)   # a sentence that straddles a heading belongs to the section it ends in
        where = f'{os.path.basename(f)}:{ln} [{sec}]'
        snippet = s[:160]
        window = raw + text[sm.end():sm.end() + 80]   # evidence often follows: "(Tab. 2)", "(p < .01)"
        window = HEADING.sub(' ', window)   # a \section{...} command is not a pointer to a Section
        for name, rx, fix, needs_evidence in CLAIMS:
            mm = rx.search(s)
            if mm and (not needs_evidence or not EVIDENCE.search(window)):
                if sec == 'related work' and name != 'unscoped "first"': continue   # describing others' results
                hits['claims'].append((where, name, mm.group(0), snippet, fix, sec))
        for name, rx, fix in GENERIC:
            mm = rx.search(s)
            if mm: hits['generic'].append((where, name, mm.group(0), snippet, fix, sec))
        mm = STACK.search(s)
        if mm: hits['stacking'].append((where, 'stacked adjectives', mm.group(0), snippet, 'keep the one property you prove, with its evidence', sec))
    order = {'abstract': 0, 'intro': 1, 'caption': 2, 'front': 3, 'body': 4, 'conclusion': 5, 'related work': 6, 'appendix': 7}
    for k in hits: hits[k].sort(key=lambda h: order.get(h[5], 9))
    conn = len(CONNECTOR.findall(plain(text)))
    return hits, conn, len(words(plain(text)))

CODE = re.compile(r'\b[A-Z]{1,2}\d{1,2}[a-z]?\b')
CODE_OK = {'F1', 'L1', 'L2', 'T5', 'R2', 'P1', 'P2', 'Q1', 'Q2', 'Q3', 'Q4'}   # field-standard, not project codes

def codes(body):
    """Project-internal identifiers (R0, D1, M3, H4c, ...) in running text, tables and floats excluded."""
    t = body.split('\\bibliography')[0]
    t = re.sub(r'\\begin\{(table|figure|tabular)\*?\}.*?\\end\{\1\*?\}', ' ', t, flags=re.S)
    t = re.sub(r'\\(label|ref|cite\w*|eqref|includegraphics|input|newcommand)\*?(\[[^\]]*\])?\{[^}]*\}', ' ', t)
    pt = plain(t)
    found = {}
    for m in CODE.finditer(pt):
        if m.group(0) not in CODE_OK: found[m.group(0)] = found.get(m.group(0), 0) + 1
    return found, len(words(pt))

def compare(r, norms, venue):
    v = norms['venues'].get(venue) or norms['venues']['all']
    lines = []
    def q(key, label, val):
        lo, med, hi = v['q'][key]
        flag = '' if lo <= val <= hi else ('  ← below the middle half' if val < lo else '  ← above the middle half')
        lines.append(f'| {label} | {val} | {med} ({lo}–{hi}) |{flag}')
    def p(key, label, val):
        lines.append(f"| {label} | {'yes' if val else 'no'} | {v['p'][key]}% of papers |")
    lines += ['| measure | this paper | accepted papers: median (middle half) or share |', '|---|---|---|']
    q('title_words', 'title words', r['title_words']); p('title_colon', 'title has a colon', r['title_colon'])
    q('abs_words', 'abstract words', r['abs_words']); q('abs_sents', 'abstract sentences', r['abs_sents'])
    p('abs_numbers', 'abstract has a quantity', r['abs_numbers'])
    q('intro_words', 'intro words', r['intro_words']); q('intro_paras', 'intro paragraphs', r['intro_paras'])
    p('intro_contrib_list', 'contribution list in intro', r['intro_contrib_list'])
    p('intro_roadmap', 'roadmap paragraph', r['intro_roadmap'])
    p('fig1_in_intro', 'Figure 1 before end of intro', r['fig1_in_intro'])
    if r.get('fig1_cap_words') is not None and r['fig1_in_intro']:
        q('fig1_cap_words', 'Figure 1 caption words', r['fig1_cap_words'])
        p('fig1_full_width', 'Figure 1 full width', r['fig1_full_width'])
        p('fig1_before_text', 'Figure 1 above intro text', r['fig1_before_text'])
    p('has_limitations', 'Limitations section', r['has_limitations'])
    return lines

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('path'); ap.add_argument('--venue', default='all'); ap.add_argument('--out')
    ap.add_argument('--max-hits', type=int, default=40)
    a = ap.parse_args()
    venue = a.venue.lower()
    norms = json.load(open(NORMS))
    main_tex, base = find_main(a.path)
    src, anchors = expand(os.path.abspath(main_tex), base)
    pre, _, rest = src.partition('\\begin{document}')
    body = rest.split('\\end{document}')[0]
    r = structure(src, body, pre)
    hits, conn, nw = scan(src, anchors)

    L = [f'# Story check: {os.path.basename(main_tex)} (venue: {venue})', '',
         f"Title: {r['title']}", f"Sections: {' | '.join(r['sections'][:12])}", f"Related work: {r['related_pos']}", '',
         '## 1. Structure vs. accepted papers', *compare(r, norms, venue), '',
         'Outside the middle half is not wrong; it is a prompt to check whether the story needs it.']
    if r.get('fig1_caption'): L += ['', f"Figure 1 caption: {r['fig1_caption']}"]
    L += ['', f"Intro has an insight/observation marker: {'yes' if r['intro_insight_marker'] else 'no (check that the insight is stated explicitly)'}"]

    def block(title, items, note):
        out = ['', f'## {title} ({len(items)})', note]
        counts = {}
        for h in items: counts[h[5]] = counts.get(h[5], 0) + 1
        if counts: out.append('By section: ' + ', '.join(f'{k} {v}' for k, v in counts.items()))
        for where, name, match, snip, fix, _ in items[:a.max_hits]:
            out.append(f'- `{where}` **{name}**: "{match}": {snip}  \n  → {fix}')
        if len(items) > a.max_hits: out.append(f'- … {len(items) - a.max_hits} more')
        return out
    L += block('2. Claims to scope or support', hits['claims'],
               'Claims whose sentence has no number, Table/Figure/Section reference or citation nearby.')
    L += block('3. Generic prose (layer A)', sorted(hits['generic'] + hits['stacking'], key=lambda h: ['abstract', 'intro', 'caption', 'front', 'body', 'conclusion', 'related work', 'appendix'].index(h[5]) if h[5] in ['abstract', 'intro', 'caption', 'front', 'body', 'conclusion', 'related work', 'appendix'] else 9),
               'A few are normal in accepted papers; fix the ones in the abstract, intro and captions first.')
    found, nwb = codes(body)
    total = sum(found.values())
    top = ', '.join(f'{k}×{v}' for k, v in sorted(found.items(), key=lambda kv: -kv[1])[:15])
    L += ['', f'## 4. Internal codes in running text ({len(found)} distinct, {total} uses, {1000 * total / max(nwb, 1):.1f} per 1k words)',
          (top or 'none') + ('  \n  → Codes copied from the repository (run names, model ids, hypothesis numbers) make readers decode. '
           'Give each condition a short descriptive name (macro), keep at most a few new abbreviations, '
           'and put the code mapping in the appendix. See references/repo-mining.md §5.'
           if len(found) > 4 or total > 5 * max(nwb, 1) / 1000 else '')]
    L += ['', f'Decorative connectors (Furthermore/Moreover/Additionally/Notably/Importantly): {conn} '
              f'({1000 * conn / max(nw, 1):.1f} per 1k words; accepted papers average about 1.5 per 1k in abstract+intro).']
    rep = '\n'.join(L)
    if a.out:
        open(a.out, 'w', encoding='utf-8').write(rep); print('wrote', a.out)
    else:
        sys.stdout.reconfigure(encoding='utf-8'); print(rep)

if __name__ == '__main__':
    main()

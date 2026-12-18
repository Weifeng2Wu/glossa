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

def fragments(paths):
    """Draft parts checked on their own (intro.tex, abstract.tex, ...): wrap them in a minimal document.
    A file named *abstract* without an abstract environment becomes the abstract; a file named *intro*
    without a \\section becomes the introduction. Line numbers still point to the original files."""
    out, anchors = ['\\documentclass{article}\n\\begin{document}\n'], []
    pos = len(out[0])
    for p in paths:
        p = os.path.abspath(p); name = os.path.basename(p).lower()
        text, anc = expand(p, os.path.dirname(p))
        head = tail = ''
        if 'abstract' in name and '\\begin{abstract}' not in text:
            head, tail = '\\begin{abstract}\n', '\n\\end{abstract}\n'
        elif 'intro' in name and not re.search(r'\\section\*?\s*\{', text):
            head = '\\section{Introduction}\n'
        out.append(head); pos += len(head)
        anchors += [(pos + o, fp, fl) for o, fp, fl in anc]
        out.append(text + tail + '\n'); pos += len(text) + len(tail) + 1
    out.append('\\end{document}\n')
    return ''.join(out), anchors or [(0, paths[0], 1)]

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
    r['_abs_raw'] = m.group(1) if m else arg(body, 'abstract')
    r['_intro_raw'] = intro
    ip = plain(intro)
    paras =[p for p in re.split(r'\n\s*\n', re.sub(r'\\begin\{(figure|table|wrapfigure)\*?\}.*?\\end\{\1\*?\}', '', intro, flags=re.S)) if len(words(plain(p))) > 15]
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
        r['fig1_caption_raw'] = caps[-1] if caps else ''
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
    body_start = body_start + len('\\begin{document}') if body_start >= 0 else 0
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
CODE_OK = {'F1', 'L1', 'L2', 'T5', 'R2', 'P1', 'P2', 'Q1', 'Q2', 'Q3', 'Q4', 'BM25', 'FP4', 'FP8', 'FP16', 'FP32', 'BF16', 'QM9',
           'A100', 'H100', 'V100', 'RQ1', 'RQ2', 'RQ3', 'RQ4', 'RQ5'}   # field-standard names and research-question labels, not project codes

def codes(body):
    """Project-internal identifiers (run_07, exp3, cfg_b, H2b, ...) in running text, tables and floats excluded."""
    t = body.split('\\bibliography')[0]
    t = re.sub(r'\\begin\{(table|figure|tabular)\*?\}.*?\\end\{\1\*?\}', ' ', t, flags=re.S)
    t = re.sub(r'\\(label|ref|cite\w*|eqref|includegraphics|input|newcommand)\*?(\[[^\]]*\])?\{[^}]*\}', ' ', t)
    pt = plain(t)
    found = {}
    for m in CODE.finditer(pt):
        if m.group(0) in CODE_OK: continue
        if m.start() > 0 and pt[m.start() - 1] in '-/': continue   # part of a model or dataset name: DeepSeek-R1, Llama-3
        found[m.group(0)] = found.get(m.group(0), 0) + 1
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
    frag = r.get('_fragment')
    if r['title_words']:
        q('title_words', 'title words', r['title_words']); p('title_colon', 'title has a colon', r['title_colon'])
    if r['abs_words']:
        q('abs_words', 'abstract words', r['abs_words']); q('abs_sents', 'abstract sentences', r['abs_sents'])
        p('abs_numbers', 'abstract has a quantity', r['abs_numbers'])
    if r['intro_words']:
        q('intro_words', 'intro words', r['intro_words']); q('intro_paras', 'intro paragraphs', r['intro_paras'])
        p('intro_contrib_list', 'contribution list in intro', r['intro_contrib_list'])
        p('intro_roadmap', 'roadmap paragraph', r['intro_roadmap'])
    if frag: return lines
    p('fig1_in_intro', 'Figure 1 before end of intro', r['fig1_in_intro'])
    if r.get('fig1_cap_words') is not None and r['fig1_in_intro']:
        q('fig1_cap_words', 'Figure 1 caption words', r['fig1_cap_words'])
        p('fig1_full_width', 'Figure 1 full width', r['fig1_full_width'])
        p('fig1_before_text', 'Figure 1 above intro text', r['fig1_before_text'])
    p('has_limitations', 'Limitations section', r['has_limitations'])
    return lines

# ------------------------------------------------------------------ citations and cross-references
def project_files(roots, ext):
    seen = set()
    for root in roots:
        for d, dirs, files in os.walk(root):
            dirs[:] = [x for x in dirs if not x.startswith('.') and x not in ('node_modules', '__pycache__')]
            if d[len(root):].count(os.sep) > 3: dirs[:] = []
            for fn in files:
                if fn.endswith(ext):
                    f = os.path.abspath(os.path.join(d, fn))
                    if f not in seen: seen.add(f); yield f

def references(src, roots, bib_args):
    """Citation keys missing from the .bib files, and \\ref targets with no \\label anywhere in the project."""
    body = strip_comments(src)
    used = []
    for m in re.finditer(r'\\(?:no)?cite\w*\*?\s*(?:\[[^\]]*\]\s*){0,2}\{([^}]*)\}', body):
        used += [k.strip() for k in m.group(1).split(',') if k.strip()]
    bibs = list(bib_args or []) or list(project_files(roots, '.bib'))
    keys = set()
    for b in bibs:
        keys |= set(re.findall(r'@\w+\s*\{\s*([^,\s]+)\s*,', read(b)))
    keys |= set(re.findall(r'\\bibitem\s*(?:\[[^\]]*\])?\s*\{([^}]*)\}', body))
    labels = set(re.findall(r'\\label\s*\{([^}]*)\}', body))
    for t in project_files(roots, '.tex'):
        labels |= set(re.findall(r'\\label\s*\{([^}]*)\}', strip_comments(read(t))))
    refs = []
    for m in re.finditer(r'\\(?:ref|cref|Cref|autoref|eqref|pageref)\s*\{([^}]*)\}', body):
        refs += [k.strip() for k in m.group(1).split(',') if k.strip()]
    todo = [k for k in used + refs if re.match(r'(?i)todo|tbd|xxx|fixme', k)]
    L = ['', '## 7. Citations and cross-references']
    if bibs or keys:
        miss = sorted({k for k in used if k not in keys and k not in todo})
        L.append(f'- {len(set(used))} citation keys used; {len(bibs)} .bib file(s) read. '
                 + (f'**Not in any .bib: {", ".join(miss)}**. Never invent a key: use one from the .bib, or leave a visible '
                    '`\\cite{TODO-<what>}` and list it for the author.' if miss else 'All found.'))
    else:
        L.append(f'- {len(set(used))} citation keys used; no .bib found, so keys were not checked. Every key must come from '
                 'the author\'s bibliography; a needed reference that is not there gets a visible `\\cite{TODO-<what>}`.')
    dang = sorted({k for k in refs if k not in labels and k not in todo})
    if dang:
        L.append(f'- **\\ref targets with no \\label under {", ".join(os.path.basename(x) or x for x in roots)}: {", ".join(dang)}**. '
                 'If they are defined in files not checked here, ignore this; otherwise use an existing label, or a visible '
                 '`TODO-` label listed for the author. Never make up a label for a theorem, figure or section you have not seen.')
    if todo:
        L.append(f'- Placeholders for the author to fill: {", ".join(sorted(set(todo)))}')
    return L

# ------------------------------------------------------------------ rhythm, density and story line
sys.path.insert(0, HERE)
sys.dont_write_bytecode = True   # keep the skill folder clean
import story_metrics as sm   # same functions that produced the corpus norms

def expand_macros(pre, text):
    """Expand argument-free \\newcommand / \\def macros so that names like \\Method count as words."""
    defs = {}
    for m in re.finditer(r'\\(?:re)?newcommand\*?\s*\{?\s*\\([A-Za-z]+)\s*\}?\s*\{|\\providecommand\*?\s*\{?\s*\\([A-Za-z]+)\s*\}?\s*\{|\\def\s*\\([A-Za-z]+)\s*\{', pre):
        name = m.group(1) or m.group(2) or m.group(3)
        val = braced(pre, m.end() - 1)
        if '#' not in val and len(val) < 200:
            defs[name] = val.replace('\\xspace', '').replace('\\ ', ' ')
    for _ in range(2):
        for name, val in defs.items():
            text = re.sub(r'\\' + name + r'(?![A-Za-z])(\{\})?', lambda _m: val, text)
    return text

def pct(x): return f'{100 * x:.0f}%'

def fmt_metric(key, x):
    if x is None: return '-'
    if key.endswith('share') or key.endswith('_pos') or key.startswith('open_'): return pct(x)
    if isinstance(x, float) and x != int(x): return f'{x:.1f}'
    return f'{int(x)}'

ABS_ROWS = [('numbers', 'numbers', 'high'), ('max_num_sent', 'most numbers in one sentence', 'high'),
            ('mean_len', 'mean sentence length (words)', 'both'), ('short_share', 'short sentences (<= 12 words)', 'high'),
            ('long_share', 'long sentences (>= 35 words)', 'high'), ('colon_share', 'sentences with a colon', 'high'),
            ('participle_share', 'sentences ending in ", <verb>-ing ..."', 'high'),
            ('propose_pos', 'first "we propose / introduce / present" (0% = first sentence)', 'both')]
INTRO_ROWS = [('numbers', 'numbers', 'high'), ('max_num_para', 'most numbers in one paragraph', 'high'),
              ('max_num_sent', 'most numbers in one sentence', 'high'), ('mean_len', 'mean sentence length (words)', 'both'),
              ('short_share', 'short sentences (<= 12 words)', 'high'), ('long_share', 'long sentences (>= 35 words)', 'high'),
              ('colon_share', 'sentences with a colon', 'high'), ('participle_share', 'sentences ending in ", <verb>-ing ..."', 'high'),
              ('open_additive', 'sentences opening with Moreover/Furthermore/Additionally/Notably', 'high'),
              ('cite_sent_share', 'sentences with a citation', 'both'),
              ('ref_sent_share', 'sentences pointing to a Figure/Table/Section', 'low'),
              ('words_per_para', 'words per paragraph (median)', 'both'), ('acronyms_distinct', 'distinct acronyms', 'high'),
              ('propose_pos', 'first "we propose / introduce / present" (0% = first sentence)', 'both')]
TYPE_KEYS = {'method': 'new-method', 'theory': 'theory', 'benchmark': 'benchmark-or-dataset', 'dataset': 'benchmark-or-dataset',
             'analysis': 'analysis-or-finding', 'finding': 'analysis-or-finding', 'system': 'system-or-application'}

def story(r, body, pre, norms, venue, ptype):
    tn = norms.get('text')
    if not tn: return []
    vn = tn['venues'].get(venue) or tn['venues']['all']
    ty = tn['types'].get(TYPE_KEYS.get(ptype or '', ''), {})
    ex = lambda s: expand_macros(pre, s or '')
    ab, it = ex(r.get('_abs_raw')), ex(r.get('_intro_raw'))
    main = ex(re.split(r'\\appendix\b|\\bibliography\{|\\begin\{thebibliography\}|\\printbibliography', body)[0])
    title = plain(ex(arg(pre, 'title') or arg(body, 'title') or arg(body, 'icmltitle')))
    A, I = sm.section(ab, False), sm.section(it, True)
    if not A and not I: return ['', '## 5. Rhythm and density', 'Abstract and introduction too short to measure (or not found).']
    L = ['', f'## 5. Rhythm and density vs accepted papers ({venue}, n={vn["n"]}' + (f'; numbers vs {TYPE_KEYS[ptype]} papers' if ty else '') + ')',
         'Measured with the same script as the corpus. "q90" = 90% of accepted papers are at or below this value.', '',
         '| part | measure | this paper | accepted: median (middle half) | q10 / q90 | |', '|---|---|---|---|---|---|']
    flags = []
    for part, vals, rows, sec in (('abstract', A, ABS_ROWS, 'abs'), ('intro', I, INTRO_ROWS, 'intro')):
        if not vals: continue
        for key, label, side in rows:
            qs = (ty.get(sec, {}).get(key) or vn[sec].get(key))
            x = vals.get(key)
            if not qs or x is None: continue
            q10, q25, q50, q75, q90 = qs
            mark = ''
            if side in ('high', 'both') and x > q90: mark = 'above 90% of accepted papers'
            if side in ('low', 'both') and x < q10: mark = 'below 90% of accepted papers'
            if key == 'ref_sent_share' and x == 0: mark = 'no pointer at all (31% of accepted intros have none)'
            if mark: flags.append((part, label, mark))
            L.append(f'| {part} | {label} | {fmt_metric(key, x)} | {fmt_metric(key, q50)} ({fmt_metric(key, q25)}–{fmt_metric(key, q75)}) | {fmt_metric(key, q10)} / {fmt_metric(key, q90)} | {mark} |')
    L += ['', 'Outside the range is a prompt, not an error. What usually matters (see references/prose-and-claims.md §7):',
          '- numbers: accepted intros give a few headline numbers and spread them; 92% have no paragraph with more than 4 numbers;',
          '- trailing ", <verb>-ing ..." clauses are the text feature most associated with generic prose in the corpus;',
          '- pointers to Figures/Tables/Sections are the feature most associated with claims judged traceable.']
    # leads: where the density sits
    q90p = (ty.get('intro', {}).get('max_num_para') or vn['intro']['max_num_para'])[4]
    q90s = (ty.get('intro', {}).get('max_num_sent') or vn['intro']['max_num_sent'])[4]
    paras = [p for item, p in sm.split(sm.clean(it)) if not item]
    leads = []
    for k, p in enumerate(paras, 1):
        n = sum(sm.numbers(s) for s in p)
        p = [x.replace(sm.C, '[cite]') for x in p]
        if n > q90p: leads.append(f'- intro paragraph {k} ("{p[0][:70]}…") has {n} numbers; keep the 1–3 that carry the claim, move the rest to the experiments')
        for s in p:
            if sm.numbers(s) > q90s: leads.append(f'- sentence with {sm.numbers(s)} numbers: "{s[:120]}…"')
    part_s = [s for s in sm.sents_of(ab) + sm.sents_of(it) if sm.PART.search(s) and len(s[:sm.PART.search(s).start()].split()) >= 6]
    for s in part_s[:8]:
        leads.append(f'- trailing clause: "…{s[sm.PART.search(s).start():][:100]}" → if it adds a consequence or significance, make it its own sentence with evidence or cut it; if it describes the mechanism, keep it')
    if leads: L += ['', 'Where to look:'] + leads
    if not I: return L
    # story line
    nr = sm.narrative(title, ab, it, ex(r.get('fig1_caption_raw')), main, need_abstract=False) or {}
    sp, pp = vn['story']['p'], vn['story']['q']
    IS = [x.replace(sm.C, '[cite]') for x in sm.sents_of(it)]
    first = lambda rx: next(((i, s) for i, s in enumerate(IS) if rx.search(s)), None)
    g, ins, pr = first(sm.GAP), first(sm.INSIGHT), first(sm.PROPOSE)
    L += ['', '## 6. Story line', '']
    if g: L.append(f'- First gap sentence at {pct(g[0] / len(IS))} of the intro (accepted median {pct(pp["gap_pos"][2])}, 90% by {pct(pp["gap_pos"][4])}): "{g[1][:140]}"')
    else: L.append('- No gap sentence detected (however/fail to/remains/lack ...). Check that the intro states what current work cannot do, and why.')
    if pr: L.append(f'- First "we propose/introduce/present" at {pct(pr[0] / len(IS))}: "{pr[1][:120]}"')
    if nr.get('gap_before_propose') is False:
        L.append(f'  → the method arrives before any gap sentence; {sp["gap_before_propose"]:.0f}% of accepted papers state the gap first.')
    if ins: L.append(f'- Insight/observation marker: "{ins[1][:140]}"')
    else: L.append(f'- No explicit insight marker ("our key insight", "we observe that", ...); {sp["has_insight_marker"]:.0f}% of accepted intros have one. '
                   'Check that the insight is stated in some form (see references/intro.md §5).')
    if nr.get('has_name'):
        L.append(f'- Name introduced in the abstract is reused: title {"yes" if nr.get("name_in_title") else "no"} ({sp["name_in_title"]:.0f}% of named papers), '
                 f'intro {nr.get("name_in_intro", 0)}× (median {pp["name_in_intro"][2]:.0f}), Figure 1 caption {"-" if nr.get("name_in_fig1cap") is None else "yes" if nr["name_in_fig1cap"] else "no"} ({sp["name_in_fig1cap"]:.0f}%), '
                 f'method opening {"-" if nr.get("name_in_method_open") is None else "yes" if nr["name_in_method_open"] else "no"} ({sp["name_in_method_open"]:.0f}%), '
                 f'conclusion {"-" if nr.get("name_in_concl") is None else "yes" if nr["name_in_concl"] else "no"} ({sp["name_in_concl"]:.0f}%)')
    if nr.get('title_in_abs_first2') is not None:
        L.append(f'- Title words in the first two abstract sentences: {pct(nr["title_in_abs_first2"])} (accepted median {pct(pp["title_in_abs_first2"][2])}, q10 {pct(pp["title_in_abs_first2"][0])})')
    ae, ie = nr.get('abs_end'), nr.get('intro_end')
    if ae: L.append(f'- Abstract ends with: {ae} (accepted: ' + ', '.join(f'{k} {v:.0f}%' for k, v in vn['story']['abs_end'].items()) + ')'
                    + ('  → a closing significance line is rare and goes with more generic prose; end on a result or the release' if ae == 'implication' else ''))
    if ie: L.append(f'- Intro ends with: {ie} (accepted: ' + ', '.join(f'{k} {v:.0f}%' for k, v in vn['story']['intro_end'].items()) + ')'
                    + ('  → remove the roadmap' if ie == 'roadmap' else ''))
    if nr.get('intro_stock_opener') or nr.get('abs_stock_opener'):
        L.append(f'- Stock opener in the first sentence ({sp["intro_stock_opener"]:.0f}% of accepted intros, {sp["abs_stock_opener"]:.0f}% of abstracts)')
    return L

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('path', nargs='+', help='main .tex, a project folder, or one or more draft parts (intro.tex abstract.tex)')
    ap.add_argument('--venue', default='all'); ap.add_argument('--out')
    ap.add_argument('--max-hits', type=int, default=40)
    ap.add_argument('--bib', nargs='*', help='.bib files to check citation keys against (default: every .bib in the project folder)')
    ap.add_argument('--type', help='paper type for number norms: method|theory|benchmark|analysis|system')
    a = ap.parse_args()
    venue = a.venue.lower()
    norms = json.load(open(NORMS, encoding='utf-8'))
    whole = len(a.path) == 1 and (os.path.isdir(a.path[0]) or '\\begin{document}' in read(a.path[0]))
    if whole:
        main_tex, base = find_main(a.path[0])
        src, anchors = expand(os.path.abspath(main_tex), base)
    else:
        missing = [p for p in a.path if not os.path.isfile(p)]
        if missing: sys.exit('not found: ' + ', '.join(missing))
        main_tex, base = ' + '.join(os.path.basename(p) for p in a.path), os.path.dirname(os.path.abspath(a.path[0]))
        src, anchors = fragments(a.path)
    pre, _, rest = src.partition('\\begin{document}')
    body = rest.split('\\end{document}')[0]
    r = structure(src, body, pre)
    r['_fragment'] = not whole
    hits, conn, nw = scan(src, anchors)

    L = [f'# Story check: {os.path.basename(main_tex) if whole else main_tex} (venue: {venue})', '',
         *(['Checked as draft parts: title, Figure 1, conclusion and section-level checks need the full paper.', ''] if not whole else []),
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
           'and put the code mapping in the appendix. See references/repo-mining.md §5. '
           '(In 2,401 accepted papers, over 90% of intros contain no such code and 1.5% contain three or more; the common exceptions are RQ1–RQ3.)'
           if len(found) > 4 or total > 5 * max(nwb, 1) / 1000 else '')]
    L += ['', f'Decorative connectors (Furthermore/Moreover/Additionally/Notably/Importantly): {conn} '
              f'({1000 * conn / max(nw, 1):.1f} per 1k words; accepted papers average about 1.5 per 1k in abstract+intro).']
    L += story(r, body, pre, norms, venue, (a.type or '').lower())
    roots = [base] if whole else sorted({os.path.dirname(os.path.dirname(os.path.abspath(p))) for p in a.path})
    L += references(src, roots, a.bib)
    rep = '\n'.join(L)
    if a.out:
        open(a.out, 'w', encoding='utf-8').write(rep); print('wrote', a.out)
    else:
        sys.stdout.reconfigure(encoding='utf-8'); print(rep)

if __name__ == '__main__':
    main()

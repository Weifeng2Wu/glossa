"""Text-level and story-level metrics of an abstract and introduction.

The corpus statistics in assets/norms.json ("text" block) were computed with exactly these functions over
2,401 accepted 2026 papers (papers2026/scripts/build_text_norms.py), so a draft measured here is compared
like with like. Standard library only.

section(raw_tex, is_intro) -> sentence, paragraph and number metrics
narrative(title, abstract, intro, fig1_caption, main) -> gap/insight/method order, name threading, endings
"""
import re, statistics

ENVS = r'figure\*?|table\*?|wrapfigure|wraptable|algorithm\*?|algorithmic|equation\*?|align\*?|gather\*?|multline\*?|eqnarray\*?|tabular\*?|lstlisting|verbatim|minted|tikzpicture|center'
ABBREV = [r'e\.g\.', r'i\.e\.', r'et al\.', r'etc\.', r'vs\.', r'cf\.', r'Fig\.', r'Figs\.', r'Eq\.', r'Eqs\.', r'Sec\.', r'Secs\.', r'Tab\.', r'resp\.', r'approx\.', r'w\.r\.t\.', r'a\.k\.a\.', r'No\.', r'Ref\.', r'Refs\.', r'Dr\.', r'Prof\.', r'Appx\.', r'App\.']
C, I = '\u27e6C\u27e7', '\u27e6I\u27e7'   # citation and list-item sentinels


def clean(tex):
    t = re.sub(r'(?<!\\)%.*', '', tex)
    t = re.sub(r'https?://\S+', ' URL ', t)
    for _ in range(2):
        t = re.sub(r'\\begin\{(' + ENVS + r')\}.*?\\end\{\1\}', ' ', t, flags=re.S)
    t = re.sub(r'\\(sub)*section\*?\{[^{}]*\}', '\n\n', t)
    t = re.sub(r'\\paragraph\*?\{([^{}]*)\}', r'\n\n\1 ', t)
    t = re.sub(r'\\item\s*(\[[^\]]*\])?', '\n\n' + I + ' ', t)
    t = re.sub(r'\\begin\{[^}]*\}|\\end\{[^}]*\}', '\n\n', t)
    t = re.sub(r'\$\$.*?\$\$|\\\[.*?\\\]|\\\(.*?\\\)', ' MATH ', t, flags=re.S)
    t = re.sub(r'(?<!\\)\$[^$]*\$', ' MATH ', t)
    t = re.sub(r'\\(auto|c|C|eq|page|name)?ref\*?\{[^}]*\}', 'REF', t)
    t = re.sub(r'\\(cite\w*)\*?(\[[^\]]*\])*\{[^}]*\}', ' ' + C + ' ', t)
    t = t.replace('[CITE]', ' ' + C + ' ')
    t = re.sub(r'\\(footnote|url|href|label)\*?(\[[^\]]*\])*\{[^}]*\}', ' ', t)
    t = re.sub(r'\\(textbf|textit|emph|texttt|textsc|underline|mathrm|textrm|textsf|text|mbox|hbox)\{([^{}]*)\}', r'\2', t)
    t = re.sub(r'---|\u2014', ' \u2014 ', t)
    t = re.sub(r'\\[a-zA-Z]+\*?(\[[^\]]*\])?', ' ', t)
    t = re.sub(r'[{}~]', ' ', t)
    return t.replace('``', '"').replace("''", '"').replace('\\%', '%')


def split(text):
    """-> list of paragraphs; each paragraph = (is_item, [sentences])"""
    paras = []
    for para in re.split(r'\n\s*\n', text):
        p = re.sub(r'\s+', ' ', para).strip()
        if not p:
            continue
        item = p.startswith(I)
        p = p.replace(I, '').strip()
        for a in ABBREV:
            p = re.sub(a, lambda m: m.group(0).replace('.', '\u2024'), p)
        p = re.sub(r'(\d)\.(\d)', '\\1\u2024\\2', p)
        ss = []
        for s in re.split(r'(?<=[.!?])["\')]*\s+(?=["(]?[A-Z0-9' + C[0] + r'])', p):
            s = s.replace('\u2024', '.').strip()
            if len(words(s)) >= 3:
                ss.append(s)
        if ss:
            paras.append((item, ss))
    return paras


def words(s):
    return [w for w in s.replace(C, ' ').split() if re.search(r'[A-Za-z0-9]', w)]


NUM = re.compile(r'(?<![\w\-./@])\d+(?:[.,]\d+)*(?:\s?%|\s?\u00d7|x\b|[KMBk]\b)?(?![\w\-])')
YEAR = re.compile(r'^(19|20)\d\d$')


def numbers(s):
    n = 0
    for m in NUM.finditer(s):
        tok, a, b = m.group(0), m.start(), m.end()
        if YEAR.match(tok):
            continue
        if len(tok) <= 2 and a > 0 and s[a - 1] == '(' and s[b:b + 1] == ')':
            continue
        if len(tok) <= 2 and s[b:].strip() in ('.', ')', ''):
            continue
        n += 1
    return n


PART = re.compile(r',\s+(?:thereby\s+|thus\s+|ultimately\s+|further\s+|significantly\s+|effectively\s+|substantially\s+)?(?!including\b|according\b|regarding\b|following\b|depending\b|existing\b|during\b|notwithstanding\b)[a-z]+ing\b[^,;:]*[.!?]["\')]*$')
CONTRAST = re.compile(r'\brather than\b|\bneed not\b|\bnot (?:just|merely|simply|only)\b[^.]*\bbut\b|\b(?:is|are|was|were) not\b[^.,;]{1,60}\bbut\b', re.I)
PASSIVE = re.compile(r'\b(?:is|are|was|were|be|been|being)\s+(?:\w+ly\s+)?(?!needed\b|used to\b)\w+(?:ed|en|wn|lt|ught)\b', re.I)
ADD_OPEN = re.compile(r'^(?:Moreover|Furthermore|Additionally|In addition|Notably|Importantly|Besides|Also)\b')
CONTRA_OPEN = re.compile(r'^(?:However|Nevertheless|Nonetheless|Yet|But|In contrast|Unfortunately|Despite|Although|While)\b')
CAUSE_OPEN = re.compile(r'^(?:Therefore|Thus|Hence|Consequently|As a result|To this end|Accordingly)\b')
ENUM_OPEN = re.compile(r'^(?:First|Second|Third|Fourth|Finally|Firstly|Secondly|Lastly)\b')
PROPOSE = re.compile(r'\b(?:we|this paper|this work)\s+(?:\w+ly\s+)?(?:propose|introduce|present|develop|design|study|investigate|ask)\b|\bin this (?:paper|work)\b', re.I)
ACRO = re.compile(r'\b(?=[A-Za-z0-9\-]*[A-Z][A-Za-z0-9\-]*[A-Z])[A-Za-z][A-Za-z0-9\-]{1,}\b')
CODE = re.compile(r'\b[A-Z]{1,2}\d{1,2}[a-z]?\b')
CODE_OK = {'F1', 'L1', 'L2', 'T5', 'R2', 'P1', 'P2', 'Q1', 'Q2', 'Q3', 'Q4', 'A100', 'H100', 'V100', 'U2', 'B1', 'B2', 'C4', 'S4', 'X1', 'M2', 'M3', 'E5', 'K8', 'G1'}
NOT_ACRO = {'REF', 'MATH', 'URL'}


def sent_feats(ss):
    lens = [len(words(s)) for s in ss]
    k = len(ss)
    nums = [numbers(s) for s in ss]
    first = [re.sub(r'^[^A-Za-z]+', '', s) for s in ss]
    return {
        'sents': k,
        'words': sum(lens),
        'mean_len': statistics.mean(lens),
        'sd_len': statistics.pstdev(lens),
        'short_share': sum(l <= 12 for l in lens) / k,
        'long_share': sum(l >= 35 for l in lens) / k,
        'numbers': sum(nums),
        'num_sent_share': sum(n > 0 for n in nums) / k,
        'max_num_sent': max(nums),
        'colon_share': sum(':' in s for s in ss) / k,
        'semicolon_share': sum(';' in s for s in ss) / k,
        'paren_share': sum(bool(re.search(r'\([^)]*[A-Za-z]{3}[^)]*\)', s)) for s in ss) / k,
        'dash_share': sum('\u2014' in s for s in ss) / k,
        'question_share': sum(s.rstrip('"\')').endswith('?') for s in ss) / k,
        'cite_sent_share': sum(C in s for s in ss) / k,
        'ref_sent_share': sum('REF' in s for s in ss) / k,
        'math_sent_share': sum('MATH' in s for s in ss) / k,
        'we_share': sum(bool(re.search(r'\b(?:we|our|us)\b', s, re.I)) for s in ss) / k,
        'passive_share': sum(bool(PASSIVE.search(s)) for s in ss) / k,
        'participle_share': sum(bool(PART.search(s)) and len(s[:PART.search(s).start()].split()) >= 6 for s in ss) / k,
        'contrast_share': sum(bool(CONTRAST.search(s)) for s in ss) / k,
        'open_additive': sum(bool(ADD_OPEN.match(f)) for f in first) / k,
        'open_contrast': sum(bool(CONTRA_OPEN.match(f)) for f in first) / k,
        'open_causal': sum(bool(CAUSE_OPEN.match(f)) for f in first) / k,
        'open_enum': sum(bool(ENUM_OPEN.match(f)) for f in first) / k,
        'opener_diversity': len({f.split()[0].lower() for f in first if f.split()}) / k,
    }


def section(tex, is_intro):
    raw = tex or ''
    paras = split(clean(raw))
    ss = [s for _, p in paras for s in p]
    if len(ss) < 3:
        return None
    f = sent_feats(ss)
    text = ' '.join(ss)
    wc = max(f['words'], 1)
    acr = {a for a in ACRO.findall(text) if a not in NOT_ACRO and not CODE.fullmatch(a)}
    codes = {c for c in CODE.findall(text) if c not in CODE_OK}
    f['acronyms_distinct'] = len(acr)
    f['acronyms_per100w'] = 100 * sum(1 for a in ACRO.findall(text) if a in acr) / wc
    f['codes_distinct'] = len(codes)
    f['first_sent_len'] = len(words(ss[0]))
    pos = [i for i, s in enumerate(ss) if PROPOSE.search(s)]
    f['propose_pos'] = pos[0] / len(ss) if pos else None
    if is_intro:
        body = [p for it, p in paras if not it]
        items = [p for it, p in paras if it]
        f['paras'] = len(body)
        f['items'] = len(items)
        f['item_words'] = statistics.median([len(words(' '.join(p))) for p in items]) if items else None
        sp = [len(p) for p in body] or [0]
        f['sents_per_para'] = statistics.median(sp)
        f['max_sents_para'] = max(sp)
        f['one_sent_para_share'] = sum(x == 1 for x in sp) / max(len(body), 1)
        f['words_per_para'] = statistics.median([len(words(' '.join(p))) for p in body]) if body else 0
        # topic sentence: first sentence shorter than paragraph mean
        ts = [len(words(p[0])) <= statistics.mean(len(words(s)) for s in p) for p in body if len(p) >= 3]
        f['topic_short_share'] = sum(ts) / len(ts) if ts else None
        pn = [sum(numbers(s) for s in p) for p in body]
        f['max_num_para'] = max(pn) if pn else 0
        f['num_paras_share'] = sum(x > 0 for x in pn) / max(len(body), 1)
        f['bold_leads'] = len(re.findall(r'\\(?:textbf|paragraph)\{', raw))
        f['emph'] = len(re.findall(r'\\(?:emph|textit)\{', raw))
    return f



STOP = set('''a an the and or but nor for so yet of in on at to from by with without within into onto over under about above below
between among through during before after than then this that these those such it its they them their we our us you your he she
is are was were be been being has have had do does did can could may might must shall should will would not no only also very
more most less least much many some any each every all both either neither other another same own which who whom whose what
when where why how there here as if while whether because since though although however thus therefore hence via per et al
new novel based using use used show shows shown propose proposed present presents paper work approach method methods results result
model models one two three first second further moreover furthermore additionally specifically existing prior recent recently
well even still just like due across toward towards upon whereas often typically generally significantly substantially'''.split())


def toks(s):
    out = []
    for w in re.findall(r'[A-Za-z][A-Za-z\-]+', s.replace(C, ' ')):
        w = w.lower().strip('-')
        if len(w) < 3 or w in STOP or w in ('ref', 'math', 'url'):
            continue
        if w.endswith('ies') and len(w) > 4:
            w = w[:-3] + 'y'
        elif w.endswith('s') and not w.endswith('ss') and len(w) > 3:
            w = w[:-1]
        out.append(w)
    return out


def bigrams(s):
    t = toks(s)
    return {a + ' ' + b for a, b in zip(t, t[1:])}


def sents_of(tex):
    return [s for _, p in split(clean(tex or '')) for s in p]


GAP = re.compile(r'^(?:However|Yet|But|Unfortunately|Nevertheless|Nonetheless|Despite|In contrast)\b|\b(?:remain(?:s|ed)? (?:challenging|difficult|unclear|open|unexplored|limited|underexplored|elusive|an open)|fail(?:s|ed)? to|struggle(?:s|d)?|suffer(?:s|ed)? from|is (?:still )?lacking|lack(?:s)? (?:of )?|cannot|is limited|are limited|bottleneck|overlook)', re.I)
INSIGHT = re.compile(r'\b(?:key|main|core|central) (?:insight|idea|observation|intuition|finding)\b|\bour (?:insight|observation|intuition|hypothesis)\b|\bwe (?:observe|find|found|notice|argue|hypothesi[sz]e|show) that\b|\bthe intuition\b|\bwe (?:identify|reveal|uncover)\b', re.I)
STOCK = re.compile(r'^(?:In recent years|Recently|Over the past|In the past (?:few )?(?:years|decade)|With the (?:rapid|recent|remarkable) (?:development|advance|progress|growth|success)|The (?:rapid|recent) (?:development|advance|progress|rise))|\b(?:has|have) (?:attracted|gained|received|drawn) (?:increasing|growing|significant|considerable|much|great|widespread)|\b(?:has|have) (?:emerged|become) (?:as )?(?:a|an|the) (?:promising|powerful|popular|prominent|dominant|key|fundamental|important)', re.I)
EXAMPLE_OPEN = re.compile(r'^(?:For example|For instance|Consider|Imagine|Suppose|As an example|To illustrate|Take)\b')
EXAMPLE_ANY = re.compile(r'\b(?:for example|for instance|e\.g\.|such as|consider|imagine|suppose)\b', re.I)
BACKREF = re.compile(r'^(?:This|These|Such|To (?:address|tackle|overcome|solve|bridge|fill|close|this end|that end)|In response|Motivated by|Inspired by|Building on|Based on (?:this|these|our)|However|Yet|But|Thus|Therefore|Hence|Consequently|As a result|Accordingly|Unlike|In contrast)\b')
RESULT = re.compile(r'\b(?:outperform\w*|achiev\w*|improv\w*|surpass\w*|reduc\w*|demonstrat\w*|show(?:s|n|ing)? that|experiments?|empirical(?:ly)?|results?|state-of-the-art|accuracy|speedup|faster)\b', re.I)
RELEASE = re.compile(r'\b(?:code|dataset|data|model|benchmark|weights|checkpoints|implementation)s?\b[^.]*\b(?:available|released|release|publicly|open-source|github)\b|URL|github', re.I)
IMPL = re.compile(r'\b(?:implication|suggest\w*|pave\w*|open\w* (?:up )?(?:new|the door)|future|step toward|foundation for|shed\w* light|insight\w* into|call\w* for|highlight\w*|underscore\w*|broader)\b', re.I)
ROADMAP = re.compile(r'\b(?:rest|remainder) of (?:the|this) paper\b|\borganized as follows\b|\bSection REF (?:introduces|presents|describes|discusses)', re.I)
CONTRIB = re.compile(r'\bcontributions?\b|\bwe (?:summari[sz]e|make the following)\b', re.I)
CONCL = re.compile(r'^(?:conclusions?|concluding remarks|discussion and conclusions?|conclusion and future work|conclusions? and (?:limitations|outlook|discussion)|summary)', re.I)
METHODISH = re.compile(r'method|approach|framework|model|our|propos|design|architecture|algorithm|pipeline|system|formulation|setup|problem|preliminar', re.I)


def section_text(main, title_re):
    """Return text of the first \\section whose title matches title_re."""
    parts = re.split(r'(\\section\*?\{[^{}]*\})', main)
    for i in range(1, len(parts) - 1, 2):
        t = re.sub(r'\\section\*?\{|\}$', '', parts[i])
        if title_re(t):
            return t, parts[i + 1]
    return None, ''


def classify_end(s, kind):
    if kind == 'intro':
        if ROADMAP.search(s):
            return 'roadmap'
        if CONTRIB.search(s):
            return 'contributions'
    if RELEASE.search(s):
        return 'release'
    if numbers(s) or RESULT.search(s):
        return 'results'
    if IMPL.search(s):
        return 'implication'
    return 'other'


def jacc(a, b):
    return len(a & b) / len(a | b) if a and b else 0.0


def narrative(title, abstract, intro, fig1_caption, main, need_abstract=True):
    """Story-level features from raw LaTeX parts: title (plain), abstract, intro, Figure 1 caption, main body.
    need_abstract=False (drafts checked part by part) keeps the intro features when the abstract is missing;
    abstract-based features are then None. The corpus statistics use the default."""
    title = title or ''
    A = sents_of(abstract)
    paras = split(clean(intro or ''))
    body = [p for it, p in paras if not it]
    items = [p for it, p in paras if it]
    I = [s for _, p in paras for s in p]
    if (len(A) < 3 and need_abstract) or len(I) < 5 or len(body) < 2:
        return None
    if len(A) < 3:
        A = []
    main = main or ''
    ct, conc = section_text(main, lambda t: bool(CONCL.match(t.strip())))
    C = sents_of(conc)[:20]
    # method opening: first section after intro that is not related work/background
    secs = re.split(r'(\\section\*?\{[^{}]*\})', main)
    mo = []
    for i in range(1, len(secs) - 1, 2):
        t = re.sub(r'\\section\*?\{|\}$', '', secs[i]).strip()
        if re.match(r'intro', t, re.I) or re.search(r'related|background|prior work|literature', t, re.I):
            continue
        if METHODISH.search(t) or i > 1:
            mo = sents_of(secs[i + 1])[:4]
            break
    cap = sents_of(fig1_caption) if fig1_caption else []

    r = {}
    # through-line: title words echoed
    tw = set(toks(title))
    a_t, i_t = set(toks(' '.join(A))), set(toks(' '.join(I)))
    r['title_in_abs'] = len(tw & a_t) / len(tw) if tw and A else None
    r['title_in_abs_first2'] = len(tw & set(toks(' '.join(A[:2])))) / len(tw) if tw and A else None
    r['title_in_intro_p1'] = len(tw & set(toks(' '.join(body[0])))) / len(tw) if tw else None
    # method / handle name defined in abstract, reused downstream
    names = []
    for s in A:
        if PROPOSE.search(s) or re.search(r'\b(?:called|named|dubbed|termed)\b', s):
            names += [n for n in re.findall(r'\b[A-Z][A-Za-z0-9]*[A-Z][A-Za-z0-9\-]*\b', s) if n not in ('REF', 'MATH', 'URL') and len(n) >= 3]
    name = names[0] if names else None
    r['has_name'] = name is not None
    if name:
        pat = re.compile(r'\b' + re.escape(name) + r'\b')
        r['name_in_title'] = bool(pat.search(title))
        r['name_in_intro'] = len(pat.findall(' '.join(I)))
        r['name_in_fig1cap'] = bool(pat.search(' '.join(cap))) if cap else None
        r['name_in_concl'] = bool(pat.search(' '.join(C))) if C else None
        r['name_in_method_open'] = bool(pat.search(' '.join(mo))) if mo else None
    # abstract key bigrams reused
    ab = bigrams(' '.join(A))
    r['abs_bigrams_in_intro'] = len(ab & bigrams(' '.join(I))) / len(ab) if ab else None
    r['abs_bigrams_in_concl'] = len(ab & bigrams(' '.join(C))) / len(ab) if ab and C else None
    r['abs_concl_jacc'] = jacc(a_t, set(toks(' '.join(C)))) if C and A else None
    r['intro_p1_concl_jacc'] = jacc(set(toks(' '.join(body[0]))), set(toks(' '.join(C)))) if C else None
    # intro cohesion
    bridges, paraov, back = [], [], []
    for p, q in zip(body, body[1:]):
        bridges.append(jacc(set(toks(p[-1])), set(toks(q[0]))))
        paraov.append(jacc(set(toks(' '.join(p))), set(toks(' '.join(q)))))
    for p in body[1:]:
        back.append(bool(BACKREF.match(re.sub(r'^[^A-Za-z]+', '', p[0]))))
    r['bridge_overlap'] = statistics.mean(bridges)
    r['para_overlap'] = statistics.mean(paraov)
    r['para_open_backref'] = statistics.mean(back)
    # pivots
    n = len(I)
    g = [i for i, s in enumerate(I) if GAP.search(s)]
    ins = [i for i, s in enumerate(I) if INSIGHT.search(s)]
    pr = [i for i, s in enumerate(I) if PROPOSE.search(s)]
    r['gap_pos'] = g[0] / n if g else None
    r['insight_pos'] = ins[0] / n if ins else None
    r['propose_pos'] = pr[0] / n if pr else None
    r['has_insight_marker'] = bool(ins)
    r['gap_before_propose'] = (g[0] < pr[0]) if g and pr else None
    r['insight_before_propose'] = (ins[0] <= pr[0]) if ins and pr else None
    r['gap_sentence_share'] = len(g) / n
    # hooks and examples
    r['stock_opener'] = bool(STOCK.search(I[0])) or (bool(STOCK.search(A[0])) if A else False)
    r['abs_stock_opener'] = bool(STOCK.search(A[0])) if A else None
    r['intro_stock_opener'] = bool(STOCK.search(I[0]))
    r['intro_first_has_number'] = numbers(I[0]) > 0
    r['intro_first_question'] = I[0].rstrip('"\')').endswith('?')
    r['example_open_share'] = sum(bool(EXAMPLE_OPEN.match(s)) for s in I) / n
    r['example_any_share'] = sum(bool(EXAMPLE_ANY.search(s)) for s in I) / n
    # endings
    last_body = body[-1]
    tail = items[-1] if items and paras[-1][0] else last_body
    r['intro_end'] = 'contributions' if (items and paras[-1][0] and any(CONTRIB.search(s) for s in sum(body[-1:], []))) else classify_end(' '.join(tail[-2:] if not paras[-1][0] else last_body[-1:]), 'intro')
    if paras[-1][0]:
        r['intro_end'] = 'list'  # intro ends on a bulleted list
    r['abs_end'] = classify_end(A[-1], 'abs') if A else None
    r['concl_found'] = bool(C)
    r['concl_words'] = sum(len(words(s)) for s in sents_of(conc)) if C else None
    r['concl_future'] = bool(re.search(r'\bfuture (?:work|research|direction)', conc, re.I)) if C else None
    r['concl_limit'] = bool(re.search(r'\blimitation', conc, re.I)) if C else None
    return r




def corpus_paper(d):
    """Narrative features for one corpus record (papers2026/corpus/<venue>/<id>.json)."""
    figs = d.get('figures') or []
    fig1 = next((f for f in figs if f.get('before_intro_end') or (f.get('pos') or 1) < 0.15), None)
    return narrative(d.get('title'), d.get('abstract'), d.get('intro'), fig1.get('caption') if fig1 else None, d.get('main'))

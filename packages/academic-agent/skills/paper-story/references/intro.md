# Writing the introduction

The introduction is where the story is won. Reviewers decide what the paper claims, whether the
gap is real and whether the idea is interesting here; the rest of the paper is checked against it.

## Contents
1. Shape, length and order
2. The default skeleton, paragraph by paragraph
3. Hooks (paragraph 1)
4. Making the gap real: tension and evidence
5. The insight
6. Method, results, contributions and the last paragraph
7. What goes with a story readers can check
8. Storytelling techniques
9. Diagnosing an existing intro (polish mode)

## 1. Shape, length and order

Full corpus (2,444 papers; sentence-level rows measured on the 2,401 with a usable abstract and intro):

| measure | median | middle half | 90% at or below |
|---|---|---|---|
| words | 625 | 530–735 | |
| paragraphs | 7 | 5–8 | |
| sentences | 27 | 23–33 | 39 |
| words per paragraph | 87 | 68–108 | 132 |
| citations | 10 | 7–14 | |
| sentences carrying a citation | 26% | 19–33% | 41% |
| `\item` (contribution bullets) | 3 | 0–3 | |

All venues are close (ACL a bit shorter, ~565 words, 24 sentences).

**Order.** The gap comes first. In 95% of papers the first sentence that states a gap ("however", "fail to",
"remains unclear", "lack") comes before the first "we propose / introduce / present" sentence. The first gap
sentence sits a median 12% of the way into the intro (90% of papers have one by 35%), and the paper's own
method or study arrives at a median 49% (middle half 36–61%). So the first half is spent on the problem and
the gap. A draft whose method arrives before any gap, or only in the last paragraph, is outside what accepted
papers do; check whether the gap is motivated (early method) or buried under literature (late method).

## 2. The default skeleton

Paragraph roles found in the 996 close-read papers (median position from 0 = first to 1 = last):

| role | present | where |
|---|---|---|
| context | 93% | first |
| problem | 34% | ~0.2 |
| prior work | 45% | ~0.25 |
| gap | 60% | ~0.3 |
| research question | 13% | ~0.4 |
| insight | 29% as its own paragraph (69% state an insight somewhere) | ~0.5 |
| method | 79% | ~0.6 |
| results | 46% | ~0.83 |
| contributions | 68% | last |

The most frequent transitions are gap → method (30%), context → gap (28%), context → prior work (28%),
method → contributions (28%) and method → results (23%). A good default for ~7 paragraphs:

1. **Context**: the setting and why it matters. One paragraph, concrete, no history lesson.
2. **Problem / prior work**: what people try to do and how they currently do it.
3. **Gap**: the specific thing current approaches cannot do, and why (cause, not just symptom).
4. **Insight**: the idea that removes the cause. It may share a paragraph with the method; in papers
   that state both, 44% put the insight before the method and 43% in the same paragraph.
5. **Method**: what you build, named, described at the level of the insight, not the architecture.
6. **Results**: the 1–3 strongest results with baselines; 33% give specific numbers here, 58% stay qualitative.
7. **Contributions**: bullets (49%), prose (33%) or omitted (18%, more common at ICLR).

Analysis, benchmark and theory papers keep the arc but swap the middle: *research question or hypothesis →
what we measure/prove → findings*. ACL, ICLR and ICML use explicit questions more often.

## 3. Hooks (paragraph 1)

Common (each used by ≥16% of papers, in all venues):

- **Concrete task importance** (33%, 41–43% at AAAI and CVPR). Name the task and a specific reason it matters.
- **Broad field trend** (30%). Acceptable, but this is where generic openers live: among method papers, intros
  with a trend hook have a higher generic-prose score (5.6 vs 4.4 on the 0–18 scale). If you use it, make
  the first sentence specific to the paper's object of study, not to "AI" or "LLMs" in general.
  "Large language models …" opens 186 of the 2,444 intros. It is not wrong, but it makes the
  paper easy to mistake for many others.
- **Practical cost or need** (16%; ACL 24%, ICLR 20%). A cost, a deployment constraint, a real use case.
  Among method papers these intros were judged more specific (4.05 vs 3.75 on 1–5).

Options (under 10%, use only when the material really fits): definition of the problem, a theoretical
puzzle (ICLR/ICML), an open question, a surprising fact, a failure example.

Avoid: "In recent years…", "With the rapid development of…", "X has attracted increasing attention".
Such phrases occur somewhere in the abstract or intro of 38% of the 996 close-read papers (model label), but in
the full corpus only 7% of intros and 3% of abstracts open with one (script). The first sentence is the one place where they are clearly unusual.

## 4. Making the gap real

**Tension device**: how the gap is introduced.
- "However/but" contrast: 54% (CVPR 67%, AAAI 61%).
- An explicit question: 18% (ACL, ICLR and ICML ~22%; CVPR 10%).
- Trade-off dilemma (8%) and paradox (7%; ICLR/ICML 11–12%) are options.

In both comparison groups, the generic papers relied more on "however" (65% vs 55% among method papers).
A "however" is fine, but the sentence after it must name a cause, not just "they suffer from limitations".
Generic method papers also spread the gap over more sentences (12% vs 9% of intro sentences carry a gap
marker): one gap with its cause beats several vague ones.

**Evidence for the gap**: what persuades.
- Citations: 84%. Necessary but weak alone.
- A concrete example: 30%. A specific input/case where current methods fail.
- A figure: 22% (CVPR 34%). Often Figure 1 doubles as gap evidence.
- A formal argument: 12% (ICML 25%).
- Numbers: 11%. A measured cost, failure rate or gap size.
- An own pilot experiment: 5%, rare. It is strong when the repo already contains such a diagnostic;
  do not invent one.

Prefer giving at least one non-citation piece of evidence (example, figure, number or formal argument).
Among method papers, a gap backed by a number went with claims judged traceable in 67% of papers (vs 35%).

**Gap types** (all common, pick the true one): missing capability (29%), efficiency or cost (23%), accuracy
(22%), lack of understanding (21%; ACL/ICLR/ICML), robustness or safety (16%), evaluation flaw (14%),
generalization (13%), violated assumption (12%), unresolved trade-off (12%), data scarcity (12%).
State the cause: *why* does existing work fall short?

## 5. The insight

The insight is the sentence that makes the method feel inevitable rather than arbitrary. AI drafts most
often leave it out. 69% of papers state one explicitly, and among method papers the specific ones state it more
often (79% vs 70%). Method papers without an explicit insight were judged less specific (3.52 vs 3.90),
stated novelty explicitly less often (84% vs 97%) and had traceable claims less often (26% vs 42%).

Forms (common first):
- **Reframing the problem** (24%): "X is better understood as Y", which makes a different tool applicable.
- **Empirical observation** (15%): something measured that points to the fix.
- **First principles** (14%; CVPR 26%): a property of the domain (physics, geometry, data) the method exploits.
- **Theoretical result** (9%; ICLR/ICML 16–18%) and **analogy** to another field (8%) are options.

An explicit marker ("our key insight is", "we observe that", "we find that") appears in 42% of intros
(ICLR/ICML 56–58%, AAAI 34%), at a median 54% of the way through, i.e. next to the method rather than
before it. A marker is not required; a plainly stated insight is.

Test: if the insight sentence were deleted, would the method still read as a reasoned choice? If yes,
the sentence is not the insight.

## 6. Method, results, contributions and the last paragraph

- **Name the method** (74% do; CVPR 88%). Naming a phenomenon (14%) or a problem setting (16%) is a
  common way to make analysis or new-setting papers memorable. Then use the name: a method named in the
  abstract appears a median 4 times in the intro, in 86% of conclusions and in 54% of Figure 1 captions.
- **Describe the method at the level of the insight**, one paragraph, then at most one paragraph on how it works.
- **Results paragraph**: lead with the most important claim, attach the benchmark and baseline, and give
  the exact number from the evidence ledger. "Extensive experiments demonstrate the superiority…" is
  the single most frequent generic phrase in the corpus. Replace it with what was measured.
- **Number budget.** A few specific numbers help: method papers whose intro gives specific result numbers
  were judged more specific (4.21 vs 3.60) and more traceable (50% vs 32%). But accepted intros keep them few
  and spread out: median 1 number per intro (90% have 7 or fewer), 92% have no paragraph with more than 4
  numbers and 91% no sentence with more than 3. Benchmark and system papers carry more (median 4; 90% at or
  below 13 and 9), theory papers almost none. Pick the 1–3 numbers that carry the claim; the rest go to the
  experiments. `prose_check.py` lists paragraphs and sentences above these limits. The budget is for result
  numbers only: never cut a scope ("on English news", "for one model", "on 30 problems") or a caveat on a main
  result to meet it.
- **Contributions**: about three items (median item ~28 words), each a different *kind* (method, finding,
  dataset/benchmark, theory, evaluation protocol). An item that just restates "we conduct extensive
  experiments" is not a contribution. Each item should point to where it is supported.
- **The last paragraph.** Intros end on a bulleted list, usually the contributions (53%; CVPR 67%), or on the results (26%; ICLR 39%).
  A roadmap ending is essentially absent (0.2%).

## 7. What goes with a story readers can check

The close-read labels allow one more comparison: within the 628 method papers, papers that make a given
narrative choice against those that do not. "Specificity" is a 1–5 judgment of how concrete the abstract and
intro are; "traceable" means the main claims point to where they are supported. These are associations among
accepted papers, judged by the same model that labelled the choice, not causes. Figure-related rows are partly
by construction (a figure is a pointer).

| choice (share of method papers) | specificity with / without | traceable with / without |
|---|---|---|
| insight stated explicitly (75%) | 3.90 / 3.52 | 42% / 26% |
| results paragraph with specific numbers (33%) | 4.21 / 3.60 | 50% / 32% |
| no results in the intro at all (9%) | 3.41 / 3.84 | 19% / 40% |
| gap backed by a number (10%) | 4.20 / 3.76 | 67% / 35% |
| gap backed by a figure (27%) | 3.81 / 3.80 | 58% / 30% |
| gap backed by a concrete example (30%) | 3.82 / 3.79 | 40% / 37% |
| promises a controlled comparison (12%) | 4.17 / 3.75 | 60% / 35% |
| states a hypothesis, then tests it (12%) | 3.93 / 3.78 | 59% / 35% |
| tension posed as a question (13%) | 3.90 / 3.79 | 50% / 36% |
| hook: practical cost or need (17%) | 4.05 / 3.75 | 44% / 37% |
| hook: broad field trend (34%) | 3.68 / 3.86 | 37% / 38% |
| Figure 1 is a headline result plot (11%) | 4.17 / 3.75 | 65% / 34% |
| abstract states the insight (38%) | 3.99 / 3.68 | 44% / 34% |

What this suggests for the story spine: state the insight in words; back the gap with something a reader can
check (a number or a figure); give the results paragraph its one to three real numbers; and, when
the evidence is a controlled comparison or a tested hypothesis, say so in the intro. None of these needs more
words, and all of them come from the evidence ledger.

## 8. Storytelling techniques

Each close-read paper was summarised by the single most reusable technique its intro uses; the 996 summaries
were then sorted into 19 categories (primary plus optional secondary). Shares are lower bounds, because a
paper can use several techniques. Conventions (≥10% of papers and ≥5% in at least three venues):

- **Challenge-to-component map** (17%; CVPR 24%, method papers 20%, system papers 33%): number the 2–3
  obstacles, then answer them one-to-one with components or contributions in the same order.
- **Explicit research questions** (13%; analysis papers 27%) that structure intro, sections and experiments alike.
- **Prior-work walk** (13%): go through the existing families, each with its specific failure, until the
  remaining gap is the paper's target.
- **Concrete running example** (13%; ACL 20%, benchmark papers 24%, ICML 5%): one specific input, scenario
  or minimal pair that makes the gap tangible, ideally reused in Figure 1.

Options (under 10%, use when the material fits): diagnose the root cause, then fix it (9.6%; method papers 13%);
coin a name for a phenomenon, failure mode or setting (9%); attack a hidden assumption or conventional wisdom
(8%); scannable bold findings (8%; analysis papers 21%); position against prior bounds (7%; theory papers 57%);
a pilot measurement before the method (7%); calibrated scope (7%; analysis papers 17%); quantified real-world
stakes (6%; system papers 21%); two camps with mirror-image weaknesses and a middle path (6%); import from a
neighbouring field (6%); hypothesis with an isolating test (6%; analysis papers 23%); Figure 1 as the argument
(6%); reframe or unify special cases (5%); human or everyday analogy (5%); a desiderata list (4%; benchmark
papers 14%).

Use one or two that fit the evidence. Stacking many reads as a template.

## 9. Diagnosing an existing intro (polish mode)

Label each paragraph with its role (section 2) and check:
1. Can the problem be stated in one sentence after reading? (Accepted papers: ~98%.)
2. Is the gap's *cause* stated before the method, and is there non-citation evidence for it?
3. Is there an explicit insight, before or with the method?
4. Is novelty stated relative to the *closest* prior work?
5. Does each result claim have a number, a baseline and a setting, and does it point to a Section/Table?
   Are the numbers few and spread (section 6), not packed into one paragraph?
6. Is the method's name used consistently from the title to the conclusion?
7. Are contributions findable in seconds?
8. Is there a roadmap paragraph? Remove it.
9. Generic layer: stock opener, inflated words, stacked adjectives, vague quantifiers, trailing "-ing"
   clauses (see `prose-and-claims.md`).
10. If an earlier review called the work incremental over a named method: is the difference stated as a finding
    about the problem (what the closest method gets wrong, and why), and does the intro give the one control that
    separates the two ideas, with its number? A cheaper or more selective version of the same method reads as
    incremental unless the selection rule itself is the contribution and is shown to matter. (This item is
    editorial reasoning, not a corpus statistic.)

`prose_check.py` sections 5 and 6 measure most of these against the venue's accepted papers. Report the
diagnosis paragraph by paragraph, then rewrite. Keep every citation key and label the author used.

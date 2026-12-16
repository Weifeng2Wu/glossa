# Writing the introduction

The introduction is where the story is won. Reviewers decide what the paper claims, whether the
gap is real and whether the idea is interesting here; the rest of the paper is checked against it.

## Contents
1. Shape and length
2. The default skeleton, paragraph by paragraph
3. Hooks (paragraph 1)
4. Making the gap real: tension and evidence
5. The insight
6. Method, results and contributions
7. Common storytelling techniques
8. Diagnosing an existing intro (polish mode)

## 1. Shape and length (2,444 papers)

| measure | median | middle half |
|---|---|---|
| words | 625 | 530–735 |
| paragraphs | 7 | 5–8 |
| citations | 10 | 7–14 |
| `\item` (contribution bullets) | 3 | 0–3 |

All venues are close (ACL a bit shorter, ~565 words). The paper's own method/finding first appears around
60% of the way through the paragraphs, so the first half is spent on the problem and the gap. A draft that
introduces "we propose" in paragraph 1 or 2 usually has an under-motivated gap. One that reaches it only
in the last paragraph usually has too much literature review.

## 2. The default skeleton

Paragraph roles found in 996 close-read papers (median position from 0 = first to 1 = last):

| role | present | where |
|---|---|---|
| context | 93% | first |
| problem | 34% | ~0.2 |
| prior work | 44% | ~0.25 |
| gap | 62% | ~0.3 |
| insight | 30% as its own paragraph (69% state an insight somewhere) | ~0.5 |
| method | 81% | ~0.57 |
| results | 46% | ~0.83 |
| contributions | 70% | last |

The most frequent transitions are gap → method (34%), method → contributions (30%), context → prior
work (29%), context → gap (27%) and method → results (24%). A good default for ~7 paragraphs:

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
- **Broad field trend** (30%). Acceptable, but this is where generic openers live. If you use it, make
  the first sentence specific to the paper's object of study, not to "AI" or "LLMs" in general.
  "Large language models …" opens 186 of the 2,444 intros. It is not wrong, but it makes the
  paper easy to mistake for many others.
- **Practical cost or need** (16%; ACL 24%, ICLR 20%). A cost, a deployment constraint, a real use case.

Options (under 10%, use only when the material really fits): definition of the problem, a theoretical
puzzle (ICLR/ICML), an open question, a surprising fact, a failure example.

Avoid: "In recent years…", "With the rapid development of…", "X has attracted increasing attention".
These stock openers appear in 38% of orals but are rarely pervasive. They cost the reader a sentence and buy nothing.

## 4. Making the gap real

**Tension device**: how the gap is introduced.
- "However/but" contrast: 54% (CVPR 67%, AAAI 61%).
- An explicit question: 18% (ACL, ICLR and ICML ~22%; CVPR 10%).
- Trade-off dilemma (8%) and paradox (7%; ICLR/ICML 11–12%) are options.

In both comparison groups, the generic papers relied more on "however" (65% vs 55% among method papers).
A "however" is fine, but the sentence after it must name a cause, not just "they suffer from limitations".

**Evidence for the gap**: what persuades.
- Citations: 84%. Necessary but weak alone.
- A concrete example: 30%. A specific input/case where current methods fail.
- A figure: 22% (CVPR 34%). Often Figure 1 doubles as gap evidence.
- A formal argument: 12% (ICML 25%).
- Numbers: 11%. A measured cost, failure rate or gap size.
- An own pilot experiment: 5%, rare. It is strong when the repo already contains such a diagnostic;
  do not invent one.

Prefer giving at least one non-citation piece of evidence (example, figure, number or formal argument).

**Gap types** (all common, pick the true one): missing capability (29%), accuracy (22%), lack of
understanding (22%; ACL/ICLR/ICML), efficiency or cost (22%), robustness or safety (16%), evaluation flaw
(15%), violated assumption (13%), generalization (12%), unresolved trade-off (11%), data scarcity (11%).
State the cause: *why* does existing work fall short?

## 5. The insight

The insight is the sentence that makes the method feel inevitable rather than arbitrary. AI drafts most
often leave it out. 69% of papers state one explicitly, and among method papers the specific ones state it more
often (79% vs 70%).

Forms (common first):
- **Reframing the problem** (24%): "X is better understood as Y", which makes a different tool applicable.
- **Empirical observation** (15%): something measured that points to the fix.
- **First principles** (14%; CVPR 26%): a property of the domain (physics, geometry, data) the method exploits.
- **Theoretical result** (9%; ICLR/ICML 16–18%) and **analogy** to another field (8%) are options.

Test: if the insight sentence were deleted, would the method still read as a reasoned choice? If yes,
the sentence is not the insight.

## 6. Method, results and contributions

- **Name the method** (74% do; CVPR 88%). Naming a phenomenon (14%) or a problem setting (16%) is a
  common way to make analysis or new-setting papers memorable.
- **Describe the method at the level of the insight**, one paragraph, then at most one paragraph on how it works.
- **Results paragraph**: lead with the most important claim, attach the benchmark and baseline, and give
  the exact number from the evidence ledger. "Extensive experiments demonstrate the superiority…" is
  the single most frequent generic phrase in the corpus. Replace it with what was measured.
- **Contributions**: about three items, each a different *kind* (method, finding, dataset/benchmark,
  theory, evaluation protocol). An item that just restates "we conduct extensive experiments" is not a contribution.
  Each item should point to where it is supported.

## 7. Common storytelling techniques

Each close-read paper was asked for its single most reusable technique. These are the ones that recur
across venues (percentages are a lower bound, because each paper names only one):

- **Concrete running example** (≥17%): one specific input, scenario or minimal pair that makes the abstract
  gap tangible, ideally reused in Figure 1.
- **Coin a name** (≥15%) for the method, the phenomenon, or the failure mode, then use it consistently.
- **Numbered challenges mirrored by contributions** (≥13%): list the 2–3 obstacles, then answer them one-to-one
  with components or contributions in the same order.
- **Analogy to another field** (≥10%) that imports a known tool or intuition.
- **Explicit research questions** (≥9%; ACL/ICLR) that structure intro, sections and experiments alike.
- **Honest scoping** (≥8%): state where it does not apply; it pre-empts the obvious objection.
- **Diagnose before fixing** (≥7%): a quick analysis that locates the cause, then the method targets that cause.
- **Two families, each failing one side** (≥5%): position the method as removing a trade-off.
- **Name the hidden assumption** (≥5%) that prior work relies on and show when it breaks.

Use one or two that fit the evidence. Stacking many reads as a template.

## 8. Diagnosing an existing intro (polish mode)

Label each paragraph with its role (section 2) and check:
1. Can the problem be stated in one sentence after reading? (Accepted papers: ~98%.)
2. Is the gap's *cause* stated, and is there non-citation evidence for it?
3. Is there an explicit insight, before or with the method?
4. Is novelty stated relative to the *closest* prior work?
5. Does each result claim have a number, a baseline and a setting, and does it point to a Section/Table?
6. Are contributions findable in seconds?
7. Is there a roadmap paragraph? Remove it.
8. Generic layer: stock opener, inflated words, stacked adjectives, vague quantifiers (see `prose-and-claims.md`).

Report the diagnosis paragraph by paragraph, then rewrite. Keep every citation key and label the author used.

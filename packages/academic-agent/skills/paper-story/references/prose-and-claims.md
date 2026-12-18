# Prose and claims: the A/B/C pass

The goal is not to make the text sound "less like AI". It is to make it specific, checkable and easy to
skim. In this corpus, those properties separated the most specific accepted papers from the most
generic accepted ones. Do not try to guess who or what wrote a text. Never claim to detect AI authorship.

## Contents
1. What the data says
2. Layer A: what to cut (with replacements)
3. Layer B: what to keep
4. Layer C: what to add
5. Claim calibration and overclaiming
6. Before/after patterns
7. Rhythm and density

## 1. What the data says (996 close-read papers, prose scored 0–2 per feature)

| generic feature | present in orals | pervasive |
|---|---|---|
| vague quantifiers (various, numerous, a wide range of, "significant" with no figure) | 61% | 4% |
| stacked evaluative adjectives | 59% | 11% |
| inflated vocabulary (crucial, pivotal, seamless, landscape, holistic …) | 56% | 12% |
| superlatives with no number/baseline nearby | 53% | 9% |
| formulaic lists of three | 41% | 4% |
| em-dash / "X: Y" tics | 39% | 5% |
| stock openers | 38% | 2% |
| empty significance phrases ("paving the way") | 31% | 4% |
| decorative "Furthermore/Moreover" chains | 8% | 1% |

Venue means of the combined score: AAAI 5.3 > CVPR 5.0 > ACL 4.3 > ICLR 4.0 > ICML 3.3.
So a few occurrences are normal. What to avoid is the pervasive pattern, where the decoration *is* the text.
In the whole corpus individual buzzwords are rare: "delve" appears in 0.3% of papers and "realm" in 0.5%. "Crucial"
is the exception at 20%, and it reads as filler when nothing measurable follows it.

The combined generic score correlates strongly with weaker claim calibration (r = −0.64) and lower
specificity (r = −0.58), but not with findable contributions (r = +0.12). Generic writing comes with thin
substance, not with poor structure. That is why the pass below cuts A, keeps B and adds C.

## 2. Layer A: what to cut

| pattern | do instead |
|---|---|
| "In recent years, X has attracted increasing attention" | Start with the specific object and why it matters now, with a fact. |
| "a novel, efficient and robust framework" | One property, the one the paper proves, with the number: "a method that halves memory at equal accuracy (Tab. 2)". |
| "significantly / substantially / remarkably improves" with no figure | Give the number, baseline and benchmark; keep "significantly" only for statistical significance. |
| "various / numerous / a wide range of tasks" | List them or count them: "on 4 QA benchmarks". |
| "achieves state-of-the-art performance" | "outperforms <named baselines> on <benchmark> by <x> (Tab. n)". |
| "extensive experiments demonstrate the superiority/effectiveness" | Say what was measured and found. |
| "paving the way / opening new avenues / broad implications" | A concrete consequence or nothing. |
| "crucial / pivotal / paramount" | Say what depends on it, or delete. |
| "seamlessly integrates / holistic / multifaceted" | Name the mechanism. |
| chains of "Furthermore / Moreover / Additionally" | Let the logic connect sentences (because, so, which means), or start a new paragraph. |
| reflexive lists of three | Keep the items that carry content. |
| heavy em-dashes or "X: Y" headlines inside sentences | Ordinary syntax. |

## 3. Layer B: keep or strengthen

Accepted papers, especially the generic-sounding ones, are good at this, and reviewers (human or LLM)
use it to find things quickly. Do not flatten it while cutting A:
- a problem statement a reader can repeat in one sentence;
- a topic sentence that opens each paragraph with its point;
- contributions findable in seconds (a list or bold lead-ins);
- terms defined at first use (50% define a key term explicitly in the abstract or intro);
- consistent names for the method, components and phenomena across the text, figures and tables;
- **descriptive names, not repository codes.** Run names, model ids and hypothesis numbers from the code
  (run_07, exp3, cfg_b, H2b, Split A) make the reader decode every sentence. In 2,401 accepted papers, over 90% of
  intros contain no such code and 1.5% contain three or more; the usual exception is RQ1–RQ3 for research
  questions. See `repo-mining.md` §5.

## 4. Layer C: add substance

These are what specific papers have and generic ones lack (method papers, specific vs. generic quarter):
- **conditions on claims** (80% vs 40%): the setting, data or regime in which the claim holds;
- **traceable claims** (46% vs 27%): a pointer to the Section/Table/Figure/Theorem;
- **novelty relative to the closest work** (97% vs 88%);
- **an explicit insight** (79% vs 70%);
- **stated limits or scope** (19% vs 6%);
- **a named phenomenon or concept** (12% vs 6%);
- **pointers to the evidence inside the intro** ("(Fig. 2)", "Section 5", "Table 3"): in papers whose claims
  were judged traceable, a median 8% of intro sentences carry one, against 3% in the others. This was the
  text feature most strongly associated with that judgment.

## 5. Claim calibration and overclaiming

Accepted papers calibrate claims with named baselines (72%), conditions/settings (67%) and numbers (46%);
hedges (14%) and acknowledged limits (13%) are used more at ICML. Rules:

- **"First"**: the most frequently flagged overclaim. Use it only for a narrow, checkable scope:
  "to our knowledge, the first <specific thing> that <specific property> under <condition>". Check the
  related work section for counterexamples first. Unscoped "the first framework for X" invites a rejection-by-citation.
- **"State-of-the-art", "best", "outperforms"**: always attach the benchmark, metric and baselines. Say
  "on N of M benchmarks" when it is not all of them.
- **Generalization claims** ("works across domains"): name the domains tested; say "in our experiments".
- **Scope travels with the claim.** If an analysis covers one model, one dataset, one language or a subset, the
  sentence that states the finding says so, also in the abstract. Shortening a sentence or meeting the number
  budget is never a reason to drop "for GPT-5" or "on English news": a finding about one model that reads as a
  finding about all models is an overclaim, however well it reads.
- **Causal claims** from correlational evidence: use "is associated with" or "suggests", or point to the controlled ablation.
- **"Solves" / "eliminates"**: almost never true; give "reduces X from a to b".
- **"New paradigm"** (flagged 13 times as an overclaim): rarely earned; describe what changes instead.
- Hedge where the evidence is partial, not everywhere: one precise hedge is better than many vague ones.
- **Scope, then say it plainly.** Put the limits in the scope ("for GPT-5", "on depth ≥ 5"), then state the
  measured result without softening verbs. Rigor that turns the main finding into "may partly reflect" costs the
  story and adds no accuracy; keep the hedge for the inference that goes beyond the measurement.
- Every number must exist in the evidence ledger, with the same rounding and setting.

**Calibrated is not the same as self-weakening.** A calibrated claim says exactly what the evidence supports
and stops. A self-weakening paper adds disclaimers to the results ("we cannot exclude …", "this split is only
descriptive", "we do not claim …") wherever a doubt occurred to the authors. LLM reviewers read literally,
so they list each of these as a weakness. Rules:
- In results, state the finding at the strength the evidence has. Do not undermine it in the next sentence.
- Put threats to validity once, in Limitations, phrased as scope ("the effect may be smaller on longer documents").
- Leave out analyses that cannot support a conclusion (see `review.md`, triage) instead of printing and disclaiming them.
- Some things must never be dropped to look stronger: pre-registered outcomes, including failed or reversed
  predictions; main results that contradict the story; deviations from a stated protocol. Leaving these out is
  misreporting. Report them plainly, once.

## 6. Before/after patterns (constructed examples, not quotes)

> **Before:** With the rapid development of large language models, retrieval-augmented generation has attracted increasing attention. However, existing methods still suffer from various limitations.
> **After:** Retrieval-augmented generators answer from the passages they retrieve, so a single misleading passage can flip the answer. Current retrievers rank passages by similarity to the question, not by whether they support a correct answer.

> **Before:** Extensive experiments demonstrate that our novel framework significantly outperforms state-of-the-art methods.
> **After:** On three open-domain QA benchmarks, it raises exact match by 4.1–6.3 points over the strongest retriever–reader baselines (Tab. 2), with the largest gains on questions that have conflicting evidence (Sec. 5.3).

> **Before:** This work paves the way for more robust and trustworthy AI systems.
> **After:** The gains disappear when no retrieved passage contains the answer (Sec. 6), which bounds where the method helps.

The "after" versions keep the structure (problem → cause; claim → evidence) and swap decoration for
specifics. The numbers in them are placeholders: real ones must come from the ledger.

## 7. Rhythm and density (2,401 papers, measured by script)

These were measured with `scripts/story_metrics.py`, the same code `prose_check.py` runs on a draft, so the
comparison is like with like. Venues differ little; ACL abstracts and intros carry slightly more numbers.

| | abstract: median (90% at or below) | intro: median (90% at or below) |
|---|---|---|
| sentence length, words | 22.6 (28.2) | 22.4 (26.4) |
| short sentences (≤ 12 words) | 11% (25%) | 12% (23%) |
| long sentences (≥ 35 words) | 10% (29%) | 9% (21%) |
| numbers | 0 (4) | 1 (7) |
| most numbers in one sentence | 0 (3) | 1 (3) |
| most numbers in one paragraph | | 0 (4) |
| sentences with a colon | 0% (22%) | 9% (22%) |
| sentences ending in ", <verb>-ing …" | 14% (33%) | 13% (26%) |
| sentences opening with Moreover/Furthermore/Additionally/Notably | 0% (14%) | 3% (8%) |
| sentences with "we/our" | 43% (70%) | 32% (48%) |

Which of these go with generic prose? Among method papers, the most generic quarter differed from the least
generic quarter most in **trailing "-ing" clauses** (17% vs 12% of intro sentences; also lower specificity
across all 996 papers) and in **colons** (12% vs 8%, partly by definition, since a colon tic is one of the
scored generic features). Specific papers used slightly more passive sentences and more sentences with
mathematics. Sentence length, short sentences and paragraph length differed little (generic intros averaged
22.9 words per sentence against 22.2).

How to use this:
- **Trailing "-ing" clauses** ("…, enabling robust reasoning", "…, making it practical for deployment") usually
  attach an unsupported significance claim to a factual sentence. Make the consequence its own sentence with
  its evidence, or cut it. `prose_check.py` lists them.
- **Short sentences** are for pivots: the gap, the insight, the headline result. Around one sentence in eight
  is short in accepted intros; a draft where a quarter of the sentences are short reads choppy, and merging
  pairs into one sentence with a relation (because, so, while) usually fixes it.
- **Colons** are for lists, definitions and the contribution lead-in. A colon in every third sentence
  ("The key is simple: …", "This raises a question: …") reads as a stylistic tic.
- **Numbers**: see `intro.md` §6 for the budget by paper type. The pattern to avoid is a paragraph that packs
  the whole results table into prose.
- **Evidence pointers**: give each claim in the intro its pointer (Layer C above).

Treat values above the 90% line as prompts to reread the passage, not as errors: a paper about scaling may
need its numbers, and a definition-heavy theory paper may need its colons.


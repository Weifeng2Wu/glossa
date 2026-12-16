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
  (R0, D1, M3, H4b, Probe A) make the reader decode every sentence. See `repo-mining.md` §5.

## 4. Layer C: add substance

These are what specific papers have and generic ones lack (method papers, specific vs. generic quarter):
- **conditions on claims** (80% vs 40%): the setting, data or regime in which the claim holds;
- **traceable claims** (46% vs 27%): a pointer to the Section/Table/Figure/Theorem;
- **novelty relative to the closest work** (97% vs 88%);
- **an explicit insight** (79% vs 70%);
- **stated limits or scope** (19% vs 6%);
- **a named phenomenon or concept** (12% vs 6%).

## 5. Claim calibration and overclaiming

Accepted papers calibrate claims with named baselines (72%), conditions/settings (67%) and numbers (46%);
hedges (14%) and acknowledged limits (13%) are used more at ICML. Rules:

- **"First"**: the most frequently flagged overclaim. Use it only for a narrow, checkable scope:
  "to our knowledge, the first <specific thing> that <specific property> under <condition>". Check the
  related work section for counterexamples first. Unscoped "the first framework for X" invites a rejection-by-citation.
- **"State-of-the-art", "best", "outperforms"**: always attach the benchmark, metric and baselines. Say
  "on N of M benchmarks" when it is not all of them.
- **Generalization claims** ("works across domains"): name the domains tested; say "in our experiments".
- **Causal claims** from correlational evidence: use "is associated with" or "suggests", or point to the controlled ablation.
- **"Solves" / "eliminates"**: almost never true; give "reduces X from a to b".
- **"New paradigm"** (flagged 13 times as an overclaim): rarely earned; describe what changes instead.
- Hedge where the evidence is partial, not everywhere: one precise hedge is better than many vague ones.
- Every number must exist in the evidence ledger, with the same rounding and setting.

**Calibrated is not the same as self-weakening.** A calibrated claim says exactly what the evidence supports
and stops. A self-weakening paper adds disclaimers to the results ("we cannot exclude …", "this split is only
descriptive", "we do not claim …") wherever a doubt occurred to the authors. LLM reviewers read literally,
so they list each of these as a weakness. Rules:
- In results, state the finding at the strength the evidence has. Do not undermine it in the next sentence.
- Put threats to validity once, in Limitations, phrased as scope ("checks placed elsewhere may transfer more").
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

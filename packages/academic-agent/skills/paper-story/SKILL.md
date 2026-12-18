---
name: paper-story
description: Storytelling coach for ML/AI papers aimed at top venues (AAAI, ACL, CVPR, ICLR, ICML), built from what 2026 oral/spotlight papers actually do. Writes or rewrites the introduction, designs and critiques Figure 1, frames the method section, writes the abstract and title, removes generic machine-sounding prose without losing structure, and keeps every claim calibrated and backed by evidence from the code repository. Use it whenever someone is drafting, restructuring or polishing a LaTeX paper or a section of one, asks how to "tell the story", "sell" or "motivate" their work, wants a teaser figure or Figure 1 idea, says the writing reads like AI or is not attractive, worries about overclaiming, wants a reviewer-style check before submission, or asks to turn a code repo and experiment results into a paper, even if they never say "story".
---

# Paper story

Help researchers turn finished experiments into a paper whose story reviewers can follow and believe.
Users typically finish experiments first, then write in LaTeX, and often had an AI produce a first draft
that is structurally fine but flat. Talk with the user in their own language; write paper text in English.

Everything here comes from a study of 2026 oral/spotlight/highlight papers: structural statistics over
2,444 LaTeX sources and close reading of 996 of them (~200 per venue). A pattern is treated as a convention only
when it appears in at least 10% of papers and in at least three of the five venues; rarer moves are options, never
rules. Percentages quoted below come from that study (details in `references/data-provenance.md`).
They describe accepted papers, not causes of acceptance. Use them to set sensible defaults, not to force
a paper into a template.

## The three layers (the core idea)

Generic, machine-sounding prose is common even in orals: 61% of them use vague quantifiers somewhere,
59% stack adjectives and 56% use inflated words. Using these occasionally is harmless, but having them run through
the whole paper is rare (1–12% per feature). When the most generic quarter of method papers is compared with the least generic
quarter, both of them accepted, the clearest differences are in substance, not structure (findable
contributions are, if anything, more common in the generic group):

| | specific papers | generic papers |
|---|---|---|
| contributions easy to find (B) | 68% | 78% |
| claims point to their evidence (C) | 46% | 27% |
| claims state their conditions (C) | 80% | 40% |
| novelty stated relative to closest work (C) | 97% | 88% |
| explicit insight (C) | 79% | 70% |

So edit in three layers. We expect the same rules to serve human reviewers and LLM-assisted reviewing (a
design assumption, not a corpus finding), because both
look for a findable problem, a stated contribution and claims that can be checked:

- **A. Decoration: cut it.** Stock openers, inflated vocabulary, stacked adjectives, vague quantifiers,
  superlatives with no number or baseline, empty significance phrases ("paving the way").
- **B. Structure: keep or strengthen it.** One-sentence problem, topic sentences, findable contributions
  (a list or bold lead-ins), defined terms. Never trade this away while removing A.
- **C. Substance: add it.** The insight that explains why the method works, conditions under which each
  claim holds, a pointer from each claim to its evidence (section, table, figure, theorem), honest scope.

## Story serves the evidence

Story decides the order, the emphasis and which true facts come first. It never changes what is claimed.
When the two pull apart, rigor wins: rebuild the story around what the evidence supports, or tell the author
which experiment the story would need. This floor holds against every other rule in this skill, including the
number budget, the length norms and "calibrate, do not self-weaken":

- every number is exact and comes from the evidence ledger, with the same rounding and setting;
- **scope travels with the claim**: when a finding rests on one model, one dataset, one language or a subset,
  the sentence that states it in the abstract or intro says so ("for GPT-5", "on English news"). Scope costs
  words, not numbers; cut other numbers to meet the budget, never the scope;
- cause words ("because", "the cause is", "is driven by") only when a controlled test isolates the cause;
  otherwise report the intervention result itself or say "is associated with" / "suggests";
- results that contradict the story, losses on a main metric and deviations from the protocol are reported;
- the closest prior work is credited, and every novelty claim is checked against it.

"Do not self-weaken" is about piling disclaimers onto results. A claim with its scope is calibrated; the same
claim with its scope removed is an overclaim.

The opposite failure is just as real: rigor narrows **where** a claim holds, not **how clearly** it is said.
Inside its scope, state the finding as plainly as the evidence allows, with the measured number, and keep the
headline a finding. "For GPT-5, supplying the correct intermediate state raises success on deep tasks from 12%
to 59%" is scoped, checkable and memorable; "these results suggest that failures may stem not only from the
step itself" is none of these. Use "suggests" only for the inference beyond what was measured, once, after the
measured result has been stated plainly. A title can carry the finding when the finding holds for what the
paper tested, or name the measured effect instead of the explanation.

## Workflow

Work out the mode first, then follow the steps that apply. Ask for anything you cannot find, but look
before you ask: the repository and the draft usually contain the answer.

**Mode.** *From scratch*: there is a code repository with results but no usable draft. *Polish*: a LaTeX
draft exists, possibly AI-written, possibly partial. Most real requests are a mix (for example, "rewrite
the intro" when the rest exists). Also settle the **target venue** and the **paper type** (new method,
analysis/finding, benchmark/dataset, theory, system). Both change the defaults; see `references/venues.md`.

### 1. Build the evidence ledger (always)

Users usually point at a code repository instead of a draft. Run
`python <skill-dir>/scripts/scan_repo.py <repo>` to get an inventory, then read the files it flags
(README, configs, result tables/logs, eval scripts, existing .tex). Record in `paper_story/evidence.md`
inside the user's project, or in the chat if they prefer:

- each result with its exact number, dataset, metric, setting, baseline and the file it came from;
- what the method does differently from its closest prior work, in one line;
- ablations and what each one isolates;
- known failure cases and settings where the method does not help;
- a **limitations table**: each known limitation or evidence gap, the claim it affects, and the proposed handling
  (see "Limitations are the author's call" below);
- a naming table: each repository code (run, condition, model id, hypothesis number) and the descriptive
  name the paper will use instead (`references/repo-mining.md` §5).

Every number that ends up in the paper must come from this ledger. If a claim the story needs has no
evidence, do not soften the wording to hide the gap. Tell the user, and propose the smallest experiment
that would support the claim (they add experiments as needed). `references/repo-mining.md` explains where
evidence hides and how to read logs.

**Limitations are the author's call.** For each row of the limitations table propose one handling:
(a) scope stated in the claim itself; this is required whenever the limitation changes what a headline claim
means, so it is part of the floor above, not a choice; (b) one sentence in the Limitations section (threats to
validity, untested settings; ACL/ARR papers must have this section); (c) the smallest experiment that would remove
the limitation; (d) narrowing the claim. Draft with the conservative handling, (a) or (b), and list every row in
the reply for the author to confirm. Never drop a known limitation silently, and do not decide for the author to
leave one out or to put a new experiment in the paper. If the author decides to keep a (b)-type limitation out of
the main text, record the decision in the ledger.

### 2. Find the story spine

Before writing prose, agree with the user on six lines (show them; this is where the attractiveness
comes from, and AI drafts usually skip it):

1. **Problem**: one sentence a reviewer could repeat.
2. **Gap**: what existing work cannot do, and why, as one of the common gap types (missing capability,
   accuracy, lack of understanding, efficiency/cost, robustness/safety, evaluation flaw, violated assumption).
3. **Insight**: the one idea that explains why your approach works. 69% of papers state one explicitly.
   Its usual forms are reframing the problem (24%), an empirical observation (15%), first principles (14%,
   more common at CVPR), and at ICLR/ICML a theoretical result.
4. **Method**: what you do, named if it is a method (74% name it).
5. **Evidence**: the 2–3 strongest results from the ledger, with numbers and baselines.
6. **Scope**: where it holds and where it does not.

Four choices in the spine go with stories that read as specific and checkable (method papers; associations,
not causes; `references/intro.md` §7): an insight stated in words (specificity 3.90 vs 3.52, traceable claims
42% vs 26%), a gap backed by something checkable (a measured number or a figure; a concrete example is common but showed no
such association), a results
paragraph with one to three real numbers, and, when the evidence is a controlled comparison or a tested
hypothesis, saying so. Pick one or two storytelling techniques that fit the material (`intro.md` §8); the
common ones are a numbered challenge-to-component map, explicit research questions, a prior-work walk and a
concrete running example.

If the insight is not visible from the repo, interview the user. Ask what surprised them during the
experiments, which design choice mattered most in ablations, and what a naive approach gets wrong.

### 3. Write in this order: intro → Figure 1 → method opening → abstract → title

The order is deliberate. The intro fixes the story, Figure 1 condenses it, the method section delivers it,
and the abstract summarizes the whole paper, so it comes last.

- **Introduction**: read `references/intro.md`. Default skeleton (93% open with context; the method
  appears around the middle of ~7 paragraphs):
  context → problem/gap (with evidence) → insight → method → results → contributions. Pick the
  hook, tension device and gap evidence that suit the paper; the reference lists the common options and
  their venue differences.
- **Figure 1**: read `references/figure1.md`. Pick the figure's role from the paper type and venue, write
  a one-line message the figure must deliver, then a design brief and the caption. Give design advice and
  critique; do not produce final artwork unless asked.
- **Method opening**: read `references/method-abstract-title.md`. The first paragraph of the method section
  must reconnect to the insight before the details start.
- **Abstract, title and conclusion**: same reference. Use the common skeleton
  (context → problem/gap → method → how it works → results), and add the insight whenever the paper has one.
  The conclusion closes the arc with the same name and key terms.

### 4. Prose pass

Run `python <skill-dir>/scripts/prose_check.py <main.tex, folder, or draft parts such as abstract.tex intro.tex> --venue <venue> [--type method|theory|benchmark|analysis|system]`.
Draft parts are checked on their own, so there is no need to wrap them in a document. For text that is not LaTeX
(a title and abstract in Markdown), save the abstract as `abstract.tex` in a scratch folder first. It reports
A-layer hits with line numbers, repository codes left in running text, risky claims (unscoped "first", "state-of-the-art" or "significantly"
with no number nearby), structural metrics compared with accepted papers at that venue, rhythm and number
density (sentence length, numbers per paragraph, colons, trailing "-ing" clauses, pointers to evidence) and the
story line (where the gap, insight and method first appear, whether the name is threaded through, how the
abstract and intro end), all measured with the same code as the corpus, and citation keys missing from the `.bib`
or references with no label. `--type` sets the number norms for the paper type. Then fix the
draft by hand using `references/prose-and-claims.md`. Treat the script's output as leads, not verdicts:
"significantly" next to a p-value is fine.

### 5. Two-reviewer check before handing back

Read `references/review.md` and review the result twice: once as an expert human reviewer for that venue,
and once as an LLM reviewer that fills in the venue's review form from the text alone. Fix whatever either
review cannot find, such as the problem, the contributions, the evidence for each claim or the limitations,
then report what remains open. Triage the reviews first (`review.md`): wording and overclaims you fix directly,
but a request for a new analysis goes to the author before anything enters the paper.

## Writing rules that hold everywhere

- **No overclaiming.** In this corpus the word most often flagged as an overclaim was "first". Make a
  priority claim only when it is narrowly scoped ("to our knowledge, the first X that does Y under Z") and the
  related work backs it up. Do the same for "state-of-the-art": name the benchmark and the baselines. Back claims
  with what accepted papers use: named baselines (72%), conditions or settings (67%) and numbers (46%).
- **Every claim points to its evidence** (Section/Table/Figure/Theorem), and every number comes from the ledger.
- **Calibrate, do not self-weaken.** State each result at the strength its evidence has, and put threats to
  validity once in Limitations. Do not print an analysis that cannot support a conclusion and then disclaim it.
  Never drop pre-registered or contradicting main results to look stronger.
- **Readers should not have to decode.** Replace repository codes with descriptive names (see the naming table).
- **Credit the closest work** and state the delta plainly (81% of papers position themselves against the closest work).
- **Never copy sentences** from corpus papers or from other papers. Learn moves, not text.
- **Gap before method.** In 95% of accepted papers the first gap sentence comes before the first "we propose";
  the gap appears early (median 12% into the intro), the method around the middle.
- **Few numbers, well placed.** Accepted intros carry a median of 1 number (90% at most 7; benchmark and system
  papers more, theory almost none) and 92% have no paragraph with more than 4. Give the headline numbers and a
  pointer (Table/Figure/Section) to the rest; do not turn the results table into a paragraph.
- **One name, threaded through.** Once the method, phenomenon or setting has a name, use it in the title (if it
  fits), abstract, intro, Figure 1 caption, method opening and conclusion. Most accepted papers reuse it in the
  intro and conclusion; the method opening is where it is most often dropped (39% reuse it).
- **End on substance.** Abstracts end on a result or the release (77%), rarely on implications (5%); intros end
  on the contribution list or the results, essentially never on a roadmap.
- **No roadmap paragraph** ("The rest of this paper is organized as follows…"). Only 1.8% of accepted papers have one.
- **Prefer conventions to rare tricks.** A move used by under 10% of papers (a surprising-fact hook, a paradox
  framing, a pilot experiment in the intro) is fine when the material really supports it. Do not impose it.
- **Keep the LaTeX intact**: preserve labels, refs, citations and macros; edit the user's files only after
  showing the change, and keep the edits reviewable as a diff.
- **Never invent a citation key, label or bibliography entry.** Use keys from the author's `.bib` and labels that
  exist in the project. When the story needs a reference or a pointer that is not there, write a visible
  placeholder (`\cite{TODO-dapo}`, `\ref{TODO-fig-zero-variance}`) and list it for the author. A guessed key
  such as `yu2025dapo` compiles silently to a wrong or missing reference. `prose_check.py` section 7 lists keys
  missing from the `.bib` and references with no label.

## Output

Back in chat: the story spine, what changed and why (grouped by layer A/B/C), the limitations table with the
handling you drafted and the decisions the author needs to make, placeholders (`TODO-` citations and labels) to
fill, and anything the reviewer passes flagged. Keep the requested deliverable file clean: the text the author
asked for, ready to paste. Notes, alternatives and checklists go in the reply or in `paper_story/`, not in it. In the files: edited LaTeX. When writing from scratch, put sections where the
project's structure expects them (for example `sections/intro.tex`) or ask.

## Reference files

| file | read when |
|---|---|
| `references/intro.md` | writing or diagnosing an introduction |
| `references/figure1.md` | designing, choosing or reviewing Figure 1 and its caption |
| `references/method-abstract-title.md` | method-section opening, abstract, title, contribution list, conclusion |
| `references/prose-and-claims.md` | the A/B/C pass, claim calibration, de-generic rewriting, rhythm and number density |
| `references/venues.md` | target venue or paper type changes the defaults |
| `references/repo-mining.md` | extracting the story and the numbers from a code repository |
| `references/review.md` | the final human + LLM reviewer check |
| `references/data-provenance.md` | the user asks where a number or rule comes from |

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
the whole paper is rare (2–12% per feature). When the most generic quarter of method papers is compared with the least generic
quarter, both of them accepted, the difference is not structure but substance:

| | specific papers | generic papers |
|---|---|---|
| contributions easy to find (B) | 68% | 78% |
| claims point to their evidence (C) | 46% | 27% |
| claims state their conditions (C) | 80% | 40% |
| novelty stated relative to closest work (C) | 97% | 88% |
| explicit insight (C) | 79% | 70% |

So edit in three layers. The same rules serve human reviewers and LLM-assisted reviewing, because both
look for a findable problem, a stated contribution and claims that can be checked:

- **A. Decoration: cut it.** Stock openers, inflated vocabulary, stacked adjectives, vague quantifiers,
  superlatives with no number or baseline, empty significance phrases ("paving the way").
- **B. Structure: keep or strengthen it.** One-sentence problem, topic sentences, findable contributions
  (a list or bold lead-ins), defined terms. Never trade this away while removing A.
- **C. Substance: add it.** The insight that explains why the method works, conditions under which each
  claim holds, a pointer from each claim to its evidence (section, table, figure, theorem), honest scope.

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
- a naming table: each repository code (run, condition, model id, hypothesis number) and the descriptive
  name the paper will use instead (`references/repo-mining.md` §5).

Every number that ends up in the paper must come from this ledger. If a claim the story needs has no
evidence, do not soften the wording to hide the gap. Tell the user, and propose the smallest experiment
that would support the claim (they add experiments as needed). `references/repo-mining.md` explains where
evidence hides and how to read logs.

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
- **Abstract and title**: same reference. Use the common skeleton
  (context → problem/gap → method → how it works → results), and add the insight whenever the paper has one.

### 4. Prose pass

Run `python <skill-dir>/scripts/prose_check.py <main.tex or folder> --venue <venue>`. It reports
A-layer hits with line numbers, repository codes left in running text, risky claims (unscoped "first", "state-of-the-art" or "significantly"
with no number nearby) and structural metrics compared with accepted papers at that venue. Then fix the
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
- **No roadmap paragraph** ("The rest of this paper is organized as follows…"). Only 1.8% of accepted papers have one.
- **Prefer conventions to rare tricks.** A move used by under 10% of papers (a surprising-fact hook, a paradox
  framing, a pilot experiment in the intro) is fine when the material really supports it. Do not impose it.
- **Keep the LaTeX intact**: preserve labels, refs, citations and macros; edit the user's files only after
  showing the change, and keep the edits reviewable as a diff.

## Output

Back in chat: the story spine, what changed and why (grouped by layer A/B/C), open evidence gaps with suggested
experiments, and anything the reviewer passes flagged. In the files: edited LaTeX. When writing from scratch, put sections where the
project's structure expects them (for example `sections/intro.tex`) or ask.

## Running the scripts in Glossa

Both scripts are declared resources of this skill. Run them with `run_python`, skill ID `paper-story` and
script `scripts/scan_repo.py` or `scripts/prose_check.py`, passing the same arguments as above. Paths are
relative to the working directory, which is the project's review copy. Python 3 with the standard library is
enough. If `run_python` is unavailable (restricted mode) or fails, do the step by reading the files yourself
and say that the script was not run; never invent script output. Propose manuscript edits through Glossa's
review flow, not by rewriting files outside it.

## Reference files

| file | read when |
|---|---|
| `references/intro.md` | writing or diagnosing an introduction |
| `references/figure1.md` | designing, choosing or reviewing Figure 1 and its caption |
| `references/method-abstract-title.md` | method-section opening, abstract, title, contribution list |
| `references/prose-and-claims.md` | the A/B/C pass, claim calibration, de-generic rewriting |
| `references/venues.md` | target venue or paper type changes the defaults |
| `references/repo-mining.md` | extracting the story and the numbers from a code repository |
| `references/review.md` | the final human + LLM reviewer check |
| `references/data-provenance.md` | the user asks where a number or rule comes from |

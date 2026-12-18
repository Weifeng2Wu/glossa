# Two-reviewer check

Run two passes before handing a draft back. If the environment supports subagents, run each reviewer in a
fresh agent that gets only the paper's LaTeX (or the compiled PDF) and the venue name, not the conversation.
The author's context hides gaps that a real reviewer will hit. Otherwise, do both passes yourself and
deliberately read only what is on the page.

## Pass 1: expert human reviewer at <venue>

Read it as a busy area expert who knows the closest prior work. Produce:
- a two-sentence summary of what the paper claims (if you cannot write it, the story is not clear);
- the strongest reason to accept and the strongest reason to reject;
- the closest prior work the paper must beat or distinguish itself from, and whether it does so explicitly;
- claims that look larger than the evidence (overclaims), each with the sentence and the missing support;
- the questions you would ask the authors;
- whether Figure 1 conveys its message without reading the text.

## Pass 2: LLM reviewer filling in the venue's form

Many venues now see LLM-assisted reviews. An LLM reviewer reads literally and extracts. Fill in the
venue's review form from the text alone; if the user has the current form, use it. Otherwise use a generic one:
summary, strengths, weaknesses, questions, soundness, presentation, contribution, and limitations addressed (yes/no).
Then check extraction:

| item | found? | where (quote ≤ 1 line) |
|---|---|---|
| problem in one sentence | | |
| what is new vs. closest work | | |
| each contribution | | |
| evidence location for each main claim | | |
| key assumptions | | |
| limitations / scope | | |
| reproducibility details (data, code, hyper-parameters) | | |

Anything marked "not found" is a fix, usually a layer-B or layer-C fix (see `prose-and-claims.md`).
Do not add decorative phrasing to please an LLM reviewer. Generic text correlates with lower claim
calibration, which LLM reviewers also flag.

## Report back

Merge both passes into one list, ordered by severity:
1. story-level issues (unclear problem, missing insight, gap without evidence);
2. claims without support (the fix is evidence or narrower wording, never vaguer wording);
3. findability issues (contributions, limitations);
4. prose (layer A leftovers).

For each item, give the location, the problem and the concrete fix. Say what you did not check, for example "figure
artwork not seen".

## Triage before acting on the reviews

A reviewer's request is a lead, not an instruction. Sort every item before changing the paper:

| kind | what to do |
|---|---|
| wording, findability, a missing pointer or definition | fix it directly |
| an overclaim | narrow the sentence to what the ledger supports |
| a weakness or limitation the reviewer found | add it to the limitations table with a proposed handling; the author decides (SKILL.md, "Limitations are the author's call") |
| a request for a **new analysis or experiment** | do not put it in the paper on your own. Run it if it is cheap, record the result in the ledger, and ask the author whether it goes in the paper, the appendix or the rebuttal notes |

Before proposing that a new analysis go in the paper, check whether it can support any conclusion at all. Common
traps: subsets selected on the outcome of one of the compared conditions (e.g. "only the samples where the baseline
finished"), post-hoc splits chosen after seeing the data, and comparisons on very small subsets. Such
results stay in the ledger as rebuttal material, labelled with the reason.

Reviews today are often LLM-assisted and read sentence by sentence. An analysis that is printed in the
paper and then disclaimed ("both subsets are selected …, so this is descriptive") is extracted as a
weakness. It adds an attack surface without adding support.

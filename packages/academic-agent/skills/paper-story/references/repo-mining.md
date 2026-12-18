# Mining a code repository for the story

Users usually hand over a repository, not a draft. The repository holds the truth: what was built,
what was run and what came out. The story must be built from it, and every number must be traceable to it.

## 1. Inventory

Run `python <skill-dir>/scripts/scan_repo.py <repo> [--out inventory.md]`. It lists, by category:
docs (README, notes), configs, result files (csv/json/jsonl/log/txt under results/outputs/logs/runs/eval…),
experiment scripts (train/eval/sweep/ablation), figures, existing LaTeX, and recent git history. It skips
data, checkpoints, virtual environments and binaries. Read in this order: README → existing .tex/notes →
eval scripts and configs → result files → git log.

## 2. What to extract

| story element | where it usually is |
|---|---|
| problem and setting | README intro, task configs, dataset loaders |
| the method's key idea | the core module, the diff from a baseline implementation, comments, commit messages ("fix: X fails when…") |
| baselines | eval scripts, config names, result-table columns |
| main results | result csv/json, final lines of eval logs, wandb/tensorboard exports |
| ablations | configs or flags toggled one at a time; folders named ablation/abl/no_* |
| failure cases | issues, TODOs, notes, runs with bad numbers, commented-out experiments |
| efficiency | profiling scripts, logs with time/memory/FLOPs |

The insight often hides in the gap between a baseline and the method code, or in a commit message.
Ask the user when it is not there.

## 3. The evidence ledger

Keep one row per claimable fact, in `paper_story/evidence.md`:

```
| id | claim (plain) | number | metric | dataset/setting | compared to | source file:line | notes |
|----|---------------|--------|--------|-----------------|-------------|------------------|-------|
| R1 | ours beats best baseline on X | 71.4 vs 67.9 | EM | NQ, 5 seeds | BaselineB | results/nq.csv:12 | mean of seeds |
```

Rules:
- Copy numbers exactly; record seeds, averaging and the split (dev vs. test).
- If results conflict (two runs disagree), record both and ask which one is final.
- Mark entries that came from the user verbally as "user-stated" until a file confirms them.
- Note what is missing: a claim the story wants with no row is an **evidence gap**.

## 4. Evidence gaps → experiment suggestions

When the story needs a claim the ledger cannot support, propose the smallest experiment that would, and say what
the claim becomes if the experiment is not run. Typical requests:

| claim the story wants | minimal supporting experiment |
|---|---|
| component C is what makes it work | ablation removing C, same seeds |
| the gap exists (non-citation evidence) | a diagnostic on the baseline: error breakdown or a failure-rate count |
| it generalizes | one held-out dataset or domain |
| it is efficient | wall-clock/memory at matched quality, same hardware |
| the insight is the reason | a controlled variant that breaks the insight's assumption |

Never fill a gap with a plausible-looking number, and never describe a planned experiment as done.

## 5. Translate the repository's vocabulary

Repositories name things for the code: `run_07`, `exp3`, `cfg_b`, `M2`, `abl_c`, `H2b`. A paper that keeps these names
makes the reader hold a lookup table in their head, and it reads like an internal report. While building the
ledger, also build a naming table and use the paper names from the first draft:

| repository | paper | rule |
|---|---|---|
| condition / run codes | a short name that says what the condition is (`No-Retrieval`, `+Rerank`) | define a LaTeX macro per name so text, tables and figures stay consistent; keep the repo code in a comment |
| model ids (M1–M3) | the model's real name | abbreviate only inside tables, with the abbreviation in the caption |
| hypothesis ids (H1–H3) | the prediction written out | numbering is only worth it when hypotheses are cross-referenced many times |
| probe / split ids | a descriptive phrase (held-out-domain split) | |

Keep the number of new abbreviations small (two or three at most). Put the mapping from paper names to
repository codes in the appendix or supplement, so readers can match the released code. `prose_check.py`
reports how many codes are left in running text.

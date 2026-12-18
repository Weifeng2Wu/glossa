
## Running the scripts in Glossa

In Glossa, the `python <skill-dir>/scripts/...` commands above run through `run_python`: skill ID `paper-story`,
script `scripts/scan_repo.py` or `scripts/prose_check.py`, and the same arguments. `scripts/story_metrics.py` is
materialized alongside them and imported by `prose_check.py`; do not run it directly. Paths are relative to the
working directory, which is the project's review copy. Python 3 with the standard library is enough. If
`run_python` is unavailable (restricted mode) or fails, do the step by reading the files yourself and say that the
script was not run; never invent script output. Propose manuscript edits through Glossa's review flow, not by
rewriting files outside it.

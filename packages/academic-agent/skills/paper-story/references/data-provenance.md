# Where the numbers come from

**Corpus.** 2026 oral/spotlight/highlight papers from AAAI, ACL, CVPR, ICLR and ICML whose LaTeX sources
were on arXiv: 2,444 papers (AAAI 778, ACL 453, CVPR 557, ICLR 201, ICML 455). Papers without an arXiv
source (about 20–30% per venue) are not included.

**Full-corpus statistics (2,444 papers, no model involved).** A script extracted the main body, appendix,
figures and tables from each source, dropping the preamble, comments, bibliography and checklists, and computed
lengths, section order, figure placement, caption length and phrase frequencies in the abstract and intro.
Source: `papers2026/analysis/stats.md`.

**Close reading (996 papers, about 200 per venue).** Two stratified random samples (500 + 496, no overlap)
were read by Claude Sonnet using a fixed labelling guide. Each paper was reduced to its title, abstract,
introduction, Figure 1 caption and the opening of its method section. The labels cover paragraph roles,
hook, gap type and evidence, tension device, insight, naming, contributions, academic moves, claim
calibration, Figure 1 role and caption parts, method opening, abstract moves, nine generic-prose features and five
reviewer-legibility items. Sources: `papers2026/analysis/patterns.md`, `round2.md`.

**Reliability.** 50 papers were labelled twice, independently. Every field reached the bar: ordinal fields
agreed exactly ≥ 56% of the time and within one point 100% of the time; categorical fields ≥ 70%; list fields Jaccard ≥ 0.53.
Both passes used the same model, so this measures consistency, not ground truth.

**The "no one-off" rule.** A pattern is called common only if ≥ 10% of all close-read papers show it and
≥ 5% of papers do in at least three of the five venues. Everything else is reported as an option.

**The specific-vs-generic contrast.** The generic-prose score is the sum of nine features, each scored 0–2.
The least generic quarter (score ≤ 3) and most generic quarter (score ≥ 7) of the 628 method papers were compared,
so that paper type is not a confound (theory and analysis papers are much less generic). Both groups were
accepted, so differences reflect writing, not acceptance.

**Limits.** The data describe accepted papers; they do not show what causes acceptance. Labels are
model judgments. The corpus covers one year. The repository `papers2026/` contains the scripts
(`scripts/clean_tex.py`, `corpus_stats.py`, `make_batches.py`, `aggregate_labels.py`, `aggregate_v2.py`) to rebuild everything.

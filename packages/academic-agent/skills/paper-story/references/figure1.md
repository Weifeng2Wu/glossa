# Figure 1: choosing, designing, reviewing

Figure 1 is the second thing a reviewer reads, after the title and abstract and often before the intro.
Its job is to deliver **one message** of the story at a glance. The skill gives a design brief, a caption
and critique. It does not draw final artwork unless the user asks for a sketch (TikZ/matplotlib).

## Contents
1. Placement and size
2. Pick the role
3. Write the one-line message, then the brief
4. Caption
5. Reviewing an existing Figure 1
6. General design rules (not corpus statistics)

## 1. Placement and size (2,444 papers)

| | all | AAAI | ACL | CVPR | ICLR | ICML |
|---|---|---|---|---|---|---|
| a figure appears before the end of the intro | 75% | 70% | 79% | 90% | 73% | 64% |
| it sits above the intro text (teaser on page 1) | 20% | 9% | 12% | 43% | 21% | 17% |
| full width (`figure*`) | 38% | 30% | 30% | 53% | 21% | 43% |
| caption words, median | 42 | 36 | 36 | 50 | 49 | 49 |

At CVPR a page-1 figure is the norm. At ICML, a third of papers have no figure in the intro; theory papers
mostly do without one (62% of close-read theory papers had none). Do not force a figure onto a paper that
is better served by a theorem statement or a table. The intro text refers to the figure in 60% of papers:
if there is a Figure 1, cite it in the paragraph whose claim it supports.

## 2. Pick the role

Among close-read papers that have one, Figure 1 plays one of these roles:

| role | share | where it is common | what it shows |
|---|---|---|---|
| method overview | ~24% | all venues | the pipeline at the level of the insight |
| old vs. new comparison | ~19% | AAAI 22%, CVPR 24% of all papers | prior approach next to ours, the difference highlighted |
| problem illustration | ~14% | ACL 16% | the task or the failure, before any method |
| headline result plot | ~13% | ICLR 15% | one plot: ours vs. baselines on the key axis (accuracy vs. cost, scaling) |
| phenomenon evidence | ~13% | ICML 14%; analysis papers 22% | data that shows the phenomenon the paper explains |
| task example | ~9% | ACL 14%; benchmark papers 25% | one instance of the task/benchmark with its answer |
| qualitative results | ~6% | CVPR 12% | outputs, ours vs. others |

Over all 996 close-read papers (with or without a Figure 1), method overview (18%), old-vs-new comparison
(14%) and problem illustration (10%) meet the convention bar; headline result plot (9.9%) sits right at it,
and the rest are well-established options for the paper types named.

Among method papers, a headline result plot went with claims judged traceable far more often (65% vs 34%) and
with higher specificity (4.17 vs 3.75 on 1–5), while a method overview went with explicit novelty less often
(88% vs 95%): an overview shows *what* the method is, not *why it is better*. When the main claim is a
measurable advantage, consider letting Figure 1 show it. (Associations among accepted papers; a figure is
itself a pointer, so part of the traceability link is by construction.)

Choose by paper type first, then venue:
- **New method**: old-vs-new comparison if the difference is visual or structural, a method overview if the
  insight is a pipeline idea, a headline plot if the main claim is a trade-off (speed/accuracy, scaling).
- **Analysis/finding**: phenomenon evidence, the plot that makes the finding undeniable.
- **Benchmark/dataset**: a task example plus an overview of how the data or evaluation is built.
- **Theory**: often none. If one is used, show the phenomenon or the contrast the theorem explains.
- **System/application**: old-vs-new or overview.

If the gap needs non-citation evidence (see `intro.md` §4), Figure 1 can carry it: 22% of papers use a
figure as gap evidence (CVPR 34%).

## 3. One-line message, then the brief

Write the message before anything else, as a sentence a reviewer should be able to say after five seconds:
"prior methods drift over long horizons; ours stays stable", not "overview of our framework".
Then produce a brief:

```
Message:      <one sentence>
Role:         <role from §2>
Layout:       <panels and reading order, e.g. (a) prior | (b) ours, left to right>
Encodings:    <what is compared, which visual channel carries the difference>
Highlight:    <the single element the eye should land on>
Data source:  <ledger entry / file for any plotted number>
Size:         <column or full width; venue default from §1>
Caption:      <draft, see §4>
Reuse:        <the running example or names that must match the intro text>
```

If a running example is used in the intro, use the same example in Figure 1. When challenges are numbered
in the intro, label the panels with the same numbers.

## 4. Caption

Typical length: 1–3 sentences, ~40–50 words (shorter at AAAI/ACL). Parts, in order of frequency:
what is shown (45%), the takeaway (38%; CVPR 53%), a title phrase (37%), panel-by-panel notes (27%)
and how to read it (12%). A bold lead phrase is used by 24% (CVPR 40%). Numbers in the caption are
rare (3.5%); put numbers in the plot itself.

A good default:

```
\caption{\textbf{<Title phrase stating the message>.} <What is shown, panel by panel if needed>.
<Takeaway: what the reader should conclude, scoped to what the figure shows>.}
```

"Overview of …" and "Illustration of …" are the most common openings (they head ~10% of captions). They are
fine for a method overview, but a caption that only says "Overview of our framework" wastes the figure's best line.
Make the takeaway a claim the figure itself supports.

## 5. Reviewing an existing Figure 1

From the LaTeX alone you can see the caption, the placement, the width, the subfigure layout and
the image files. Open image files if the user provides them. Check:

1. Can the message be stated in one sentence? Does the caption state it?
2. Does the role fit the paper type and venue (§2)?
3. Is it placed and referenced where the intro makes the matching claim?
4. Does it share names, numbers and examples with the intro? (A method named in the abstract appears in the
   Figure 1 caption in 54% of papers that have one.)
5. For plots: is every number traceable to the evidence ledger? Are the baselines named, and is the axis the claimed one?
6. Does the caption overclaim ("significantly better") beyond what is shown?
7. Size: does the venue norm suggest full width, and would it read at print size?

Return the critique as: keep / change / why, then a revised brief and caption.

## 6. General design rules (common practice, not corpus statistics)

- One message per figure; cut panels that do not serve it.
- Put the comparison on a shared axis or side by side; use one accent color for "ours" and neutral grays for the rest.
- Make the text in the figure at least as large as the caption text at print size.
- Use the same color for the same concept everywhere in the paper.
- Prefer real outputs over schematic icons when the claim is about output quality.
- Keep pipeline overviews to the components the insight needs; implementation detail belongs in the method figure.

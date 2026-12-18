# Venue and paper-type defaults

The five venues share the same story arc; they differ in emphasis. Use this table to set defaults, then
follow the paper's material. (Full-corpus numbers: 2,444 papers; close-read numbers: 996 papers.)

| | AAAI | ACL | CVPR | ICLR | ICML |
|---|---|---|---|---|---|
| paper types (close read) | 72% method | 50% method, 20% benchmark, 18% analysis | 84% method | 58% method, 15% theory, 11% analysis | 52% method, 22% theory |
| Figure 1 before end of intro | 70% | 79% | 90% | 73% | 64% |
| Figure 1 on page 1 above text | 9% | 12% | 43% | 21% | 17% |
| typical Fig. 1 role | old-vs-new, overview | problem/task example | old-vs-new, overview, qualitative | headline plot, overview | none, phenomenon, overview |
| hook | task importance 41% | cost/need 24% | task importance 43% | trend / cost | trend; theoretical puzzle 10% |
| tension | "however" 61% | question 22% | "however" 67% | question 22%, paradox 11% | question 23%, paradox 12% |
| insight form | reframing | reframing, analogy | first principles 26% | reframing, theory 16% | reframing, theory 18% |
| gap evidence beyond citations | example, figure | example, numbers | figure 34% | example, formal | formal argument 25% |
| contributions as bullets | 52% | 50% | 55% | 41% | 45% |
| numbers in intro results | 22% | 40% | 30% | 39% | 32% |
| abstract mentions the insight | 25% | 28% | 36% | 52% | 48% |
| code/data link in abstract | 18% | 51% | 45% | 43% | 36% |
| related work right after intro | 74% | 69% | 95% | 58% | 56% |
| Limitations section | 9% | 90% | 11% | 15% | 18% |
| states limits in abstract/intro | 21% | 26% | 8% | 26% | 39% |
| generic-prose score (lower = more specific) | 5.3 | 4.3 | 5.0 | 4.0 | 3.3 |
| numbers in the intro, median (script) | 1 | 2 | 1 | 1 | 0 |
| explicit insight marker in the intro (script) | 34% | 39% | 39% | 56% | 58% |
| intro ends on a bulleted list (script) | 58% | 48% | 67% | 37% | 38% |
| abstract ends on code/data release (script) | 17% | 44% | 43% | 41% | 32% |
| conclusion section (script) | 93% | 97% | 95% | 89% | 84% |
| most common storytelling techniques (`intro.md` §8) | challenge map 20%, running example 18% | running example 20%, research questions 16% | challenge map 24%, prior-work walk 19% | research questions 16%, challenge map 13% | challenge map 16%, prior bounds 14% |

How to read the last row: AAAI and CVPR orals tolerate more generic phrasing, while ICML orals are the most
specific. This is a description, not a target. Aim for the specific end at every venue.

## Paper-type adjustments

- **New method**: the default arc. Insight before or with the method. Figure 1 is an old-vs-new comparison,
  an overview or a headline plot. The results paragraph uses numbers when the gains are clear-cut. A numbered
  challenge-to-component map (20% of method papers) and a root-cause diagnosis (13%) are the typical devices
  (main or secondary technique).
- **Analysis / finding**: research question or hypothesis instead of "we propose". Figure 1 shows the
  phenomenon. Findings are numbered and each is scoped; controlled comparisons are promised and delivered
  (ACL 26%, ICLR 18% promise them in the intro). Typical devices (as main or secondary technique): explicit research questions (27% of
  analysis papers), a hypothesis with an isolating test (23%), scannable bold findings (21%) and calibrated
  scope (17%). Intro numbers: median 2 (90% ≤ 11).
- **Benchmark / dataset**: the gap is an evaluation flaw or missing coverage. Name the benchmark; Figure 1
  shows a task example. Quantify the scale and the quality checks, and give the headline finding about current models.
  A running example (24%, main or secondary technique) and a desiderata list against existing benchmarks (14%) are typical. Intro numbers:
  median 4 (90% ≤ 13).
- **Theory**: the problem is stated formally early (ICLR/ICML 17–20%), with explicit assumptions and an
  informal statement of the main theorem in the intro. Figure 1 is optional. Credit to prior bounds is
  explicit (ICML 37% credit prior work explicitly). 57% of theory papers use positioning against prior bounds as
  their main or secondary device; the intro carries almost no numbers.
- **System / application**: the stakes are deployment needs and cost; an old-vs-new figure; scope stated honestly.
  Quantified real-world stakes (21%) and a challenge-to-component map (33%) are typical (main or secondary technique); intro numbers median 4.

## Venue-specific checks

- **ACL**: include a Limitations section (90%). Expect explicit research questions and controlled comparisons.
- **CVPR**: a page-1 teaser is close to standard; captions are longer (~50 words) and often have a bold lead (40%).
  Qualitative comparisons matter.
- **ICLR / ICML**: the insight belongs in the abstract (about half do). Theoretical support and stated
  assumptions are common. Moving related work later or omitting it is acceptable.
- **AAAI**: broad audience, so define terms and make the task's importance concrete early.

Page limits and required sections change each year. Ask the user for the current call for papers or
template and follow it over anything here.

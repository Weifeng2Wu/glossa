# Method opening, paper layout, abstract, title

## Contents
1. Method section: how to open it
2. Paper layout defaults
3. Abstract
4. Title
5. Conclusion

## 1. Method section: how to open it

The method section's first paragraph decides whether the reader carries the intro's insight into the
details or loses it. Openings seen in 996 close-read papers:

| opening | share | notes |
|---|---|---|
| formal setup (notation, problem definition) | 21% | AAAI 28%, CVPR/ICLR 26% |
| overview with a figure | 17% | AAAI/CVPR 23% |
| restate the problem or goal | 14% | |
| design principle / insight first | 9% | option |
| straight into technical detail | 7% | option |
| list of components | 5% | option |

(The remaining 26% had no clearly separable method opening.)

Among method papers, openings that restate the design principle or insight went with claims judged traceable
more often (51% vs 36%), and openings that lead with an overview figure went with lower specificity (3.62 vs
3.85 on 1–5) and fewer traceable claims (28% vs 41%). Associations, not causes; but they agree with the
default below. A method named in the abstract is mentioned in the first paragraphs of the method section in
only 39% of papers: the reader has to reconnect the section to the story unaided.

Default: one short paragraph that restates the goal in the paper's own terms, reminds the reader of the
insight, and previews the components in the order they will appear, with a pointer to the overview
figure if there is one. Then give the formal setup. Each component subsection should open with *what problem
it solves* (ideally one of the numbered challenges from the intro) before the equations.

Consistency checks:
- Names of components match the intro and Figure 1 exactly.
- Every design choice that the intro calls important has an ablation in the ledger; if not, flag it.
- Symbols are defined before use; the setup states its assumptions (21% of papers state assumptions explicitly, ICML 32%).

## 2. Paper layout defaults (2,444 papers)

| | all | AAAI | ACL | CVPR | ICLR | ICML |
|---|---|---|---|---|---|---|
| related work right after intro | 73% | 74% | 69% | 95% | 58% | 56% |
| related work later in the paper | 13% | 9% | 19% | 4% | 20% | 20% |
| no separate related work section | 14% | 17% | 11% | 2% | 22% | 24% |
| preliminaries/background section | 34% | 37% | 24% | 20% | 43% | 50% |
| analysis/discussion section | 28% | 22% | 39% | 16% | 32% | 37% |
| "Limitations" section | 26% | 9% | 90% | 11% | 15% | 18% |
| top-level sections, median | 6 | 6 | 7 | 5 | 6 | 6 |

ACL effectively requires a Limitations section. Elsewhere, scope usually lives in the intro or conclusion.
Moving related work later is a legitimate choice at ICLR/ICML when the intro already positions the paper.

## 3. Abstract

Write it last, from the story spine. Size: median 176 words (middle half 154–199), 8 sentences (7–9).
ACL and ICML run shorter (~165 words, 7 sentences), ICLR longer (~190).

Moves present in close-read abstracts: results 97%, method 96%, context 87%, how-it-works 84%, gap 70%,
problem 61%, significance 44%, release of code/data 41%, insight 37% (ICLR 52%, ICML 48%).
"We" (the paper's own contribution) usually arrives in sentence 2–3: the first "we propose / introduce /
present" sits at a median 29% of the abstract (90% by 50%).

Two moves go with how specific the abstract reads (method papers): stating the **insight** (3.99 vs 3.68 on
1–5; generic score 4.2 vs 5.3) and, in the other direction, a **significance** sentence (generic score 5.6 vs
4.4; traceable claims 32% vs 41%).

**Numbers.** 59% of abstracts contain no number at all, and 90% contain at most 3 (counting every number,
including dataset sizes). By paper type: method papers median 0 (90% ≤ 3), benchmark/dataset papers median 2
(90% ≤ 5), system papers median 1, theory papers 0. Put the one or two headline results there, each with its
scope: a finding measured on one model or one subset says so in the abstract too.

**Last sentence.** Abstracts end on a result (44%) or on the release of code or data (33%; ACL, CVPR and
ICLR 41–44%); 18% end otherwise, and only 5% end on a statement of implications ("paves the way", "opens new
directions").

Default skeleton (one sentence each unless noted):
1. Context, narrowed to the paper's object of study, not the whole field.
2. Problem and gap, with its cause.
3. Insight (include it whenever the paper has one).
4. "We propose/introduce <Name>, which …"
5–6. How it works, at the level of the insight.
7. Results: the strongest 1–2 claims, each with its setting and comparison; a number when the ledger has one
   (23% of abstracts contain a quantity; ACL 31%).
8. Optional: significance (specific, not "paves the way"), release (code link in 36%; ACL 51%).

Avoid: opening with "Large language models have …" plus a generic trend (109 abstracts open with exactly
those three words), "extensive experiments demonstrate the superiority", and closing lines that announce
broad impact without content.

## 4. Title

Median 10 words (8–11). 64% use a colon (CVPR 76%, ACL 69%, ICML 53%); 39% put an acronym or CamelCase
name before the colon (CVPR 56%, ICML 22%). Question titles are rare (1%).

The title's content words come back in the abstract (median 80% of them), and a median 43% of them already
appear in its first two sentences (under 17% in only 10% of papers). A title whose words appear nowhere in the
opening of the abstract makes the reader translate between the two.

Offer 3–5 candidates of different kinds, for example:
- "Name: what it does + for what" (method papers; the default at CVPR)
- a claim-style title that states the finding (analysis papers; common at ICLR/ICML)
- a descriptive title without a name (theory, analysis)

Check each candidate: does it say what is new, would a reader in the subfield search for these words, is
the name pronounceable and not already taken (ask the user to check), and does it avoid hype words
("towards", "unleashing", "revolutionizing") unless they are justified?

### Contribution list (if used)

About three items, of different kinds, each with a pointer to where it is supported, for example
"(Sec. 4, Tab. 2)". Use bold lead-ins when items are long. Do not list "extensive experiments" as a
contribution unless the evaluation itself is new.

## 5. Conclusion

92% of papers have a conclusion section (ICML 84%); median 115 words (middle half 89–155; ICLR/ICML ~130–140),
so usually one paragraph. It names the method or finding again (86% of papers with a named method), mentions
future work in 33% and limitations in 21% (ACL papers keep limitations in their own section).

Default: restate the claim at the strength the evidence supports, with the headline result; state the scope
once; give one concrete next step if there is a real one. It closes the arc the introduction opened, so use the
same name and the same key terms as the abstract.


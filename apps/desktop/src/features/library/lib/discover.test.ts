// @vitest-environment jsdom

import { invoke } from "@tauri-apps/api/core";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { EMPTY_METADATA } from "./bibtex";
import {
  cleanCrossrefAbstract,
  discoverPapers,
  parseArxivDiscover,
  parseCrossrefDiscover,
  parseOpenAlexDiscover,
  parseSemanticScholarDiscover,
  reconstructAbstract,
  resolvePaperPdfUrl,
} from "./discover";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(),
}));

const mockedInvoke = vi.mocked(invoke);

beforeEach(() => {
  mockedInvoke.mockReset();
});

describe("reconstructAbstract", () => {
  it("reconstructs ordered text from an OpenAlex inverted index", () => {
    expect(
      reconstructAbstract({
        world: [1, 4],
        Hello: [0],
        from: [2],
        this: [3],
      }),
    ).toBe("Hello world from this world");
  });

  it("returns empty string for missing or invalid indexes", () => {
    expect(reconstructAbstract(null)).toBe("");
    expect(reconstructAbstract({})).toBe("");
  });
});

describe("cleanCrossrefAbstract", () => {
  it("strips JATS markup and leading abstract labels", () => {
    expect(
      cleanCrossrefAbstract("<jats:title>Abstract</jats:title><jats:p>Fast &amp; clean.</jats:p>"),
    ).toBe("Fast & clean.");
  });
});

describe("parseArxivDiscover", () => {
  it("extracts metadata, abstract, comment, categories, and PDF link from Atom XML", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
      <feed xmlns="http://www.w3.org/2005/Atom"
            xmlns:opensearch="http://a9.com/-/spec/opensearch/1.1/"
            xmlns:arxiv="http://arxiv.org/schemas/atom">
        <opensearch:totalResults>42</opensearch:totalResults>
        <entry>
          <id>http://arxiv.org/abs/2401.12345v2</id>
          <published>2024-01-22T18:00:00Z</published>
          <title>  Attention Is Still All You Need  </title>
          <summary> We study fast attention. </summary>
          <arxiv:comment>Accepted at ICLR 2025 (Oral)</arxiv:comment>
          <author><name>Jane Doe</name></author>
          <author><name>John Smith</name></author>
          <category term="cs.CL" />
          <category term="cs.AI" />
        </entry>
      </feed>`;
    const result = parseArxivDiscover(xml, 0, 25, "ICLR 2025");
    expect(result.total).toBe(42);
    expect(result.hasMore).toBe(true);
    expect(result.papers).toHaveLength(1);
    const paper = result.papers[0];
    expect(paper?.id).toBe("arxiv:2401.12345");
    expect(paper?.metadata.type).toBe("inproceedings");
    expect(paper?.metadata.title).toBe("Attention Is Still All You Need");
    expect(paper?.metadata.authors).toEqual(["Doe, Jane", "Smith, John"]);
    expect(paper?.metadata.venue).toBe("ICLR 2025");
    expect(paper?.comment).toBe("Accepted at ICLR 2025 (Oral)");
    expect(paper?.abstract).toBe("We study fast attention.");
    expect(paper?.categories).toEqual(["cs.CL", "cs.AI"]);
    expect(paper?.pdfUrl).toBe("https://arxiv.org/pdf/2401.12345.pdf");
  });
});

describe("parseCrossrefDiscover", () => {
  it("parses Crossref works with citation counts, abstracts, and PDF links", () => {
    const body = JSON.stringify({
      message: {
        "total-results": 500,
        items: [
          {
            DOI: "10.1145/12345.67890",
            title: ["Scalable Retrieval in Practice"],
            author: [{ family: "Lovelace", given: "Ada" }],
            published: { "date-parts": [[2025, 6, 15]] },
            "container-title": ["SIGIR 2025"],
            type: "proceedings-article",
            "is-referenced-by-count": 73,
            abstract: "<jats:p>A practical study of retrieval.</jats:p>",
            URL: "https://doi.org/10.1145/12345.67890",
            link: [{ "content-type": "application/pdf", URL: "https://example.org/paper.pdf" }],
          },
        ],
      },
    });
    const result = parseCrossrefDiscover(body, 0, 25);
    expect(result.total).toBe(500);
    expect(result.hasMore).toBe(true);
    const paper = result.papers[0];
    expect(paper?.metadata.type).toBe("inproceedings");
    expect(paper?.metadata.venue).toBe("SIGIR 2025");
    expect(paper?.metadata.year).toBe("2025");
    expect(paper?.publishedDate).toBe("2025-06-15");
    expect(paper?.citedBy).toBe(73);
    expect(paper?.abstract).toBe("A practical study of retrieval.");
    expect(paper?.pdfUrl).toBe("https://example.org/paper.pdf");
  });
});

describe("parseOpenAlexDiscover", () => {
  it("extracts conference works, OA PDFs, abstracts, and citation metrics", () => {
    const body = JSON.stringify({
      meta: { count: 120 },
      results: [
        {
          id: "https://openalex.org/W123456",
          doi: "https://doi.org/10.1145/12345.67890",
          title: "Scalable Graph Retrieval",
          publication_year: 2025,
          publication_date: "2025-05-01",
          type: "article",
          cited_by_count: 88,
          is_retracted: false,
          authorships: [{ author: { display_name: "Ada Lovelace" } }],
          primary_location: {
            landing_page_url: "https://openreview.net/forum?id=xyz",
            source: { display_name: "NeurIPS", type: "conference" },
          },
          best_oa_location: {
            pdf_url: "https://openreview.net/pdf?id=xyz",
          },
          primary_topic: { display_name: "Information Retrieval" },
          abstract_inverted_index: { Graph: [0], retrieval: [1], scales: [2] },
        },
      ],
    });
    const result = parseOpenAlexDiscover(body, 0, 25);
    expect(result.total).toBe(120);
    const paper = result.papers[0];
    expect(paper?.metadata.type).toBe("inproceedings");
    expect(paper?.pdfUrl).toBe("https://openreview.net/pdf?id=xyz");
    expect(paper?.abstract).toBe("Graph retrieval scales");
  });
});

describe("parseSemanticScholarDiscover", () => {
  it("parses venue metadata, OA PDF URLs, and arXiv PDF fallbacks", () => {
    const body = JSON.stringify({
      total: 2,
      data: [
        {
          paperId: "abc123",
          title: "Direct Preference Alignment",
          abstract: "A concise alignment method.",
          year: 2024,
          venue: "ICML",
          citationCount: 250,
          authors: [{ name: "Alan Turing" }],
          externalIds: { ArXiv: "2405.00001" },
          publicationTypes: ["Conference"],
          fieldsOfStudy: ["Computer Science"],
        },
      ],
    });
    const result = parseSemanticScholarDiscover(body, 0, 25);
    const paper = result.papers[0];
    expect(paper?.metadata.type).toBe("inproceedings");
    expect(paper?.pdfUrl).toBe("https://arxiv.org/pdf/2405.00001.pdf");
    expect(paper?.citedBy).toBe(250);
  });
});

describe("discoverPapers", () => {
  it("browses preset top conferences by venue and year via arXiv without needing keywords", async () => {
    mockedInvoke.mockResolvedValueOnce(`<?xml version="1.0" encoding="UTF-8"?>
      <feed xmlns="http://www.w3.org/2005/Atom"
            xmlns:opensearch="http://a9.com/-/spec/opensearch/1.1/"
            xmlns:arxiv="http://arxiv.org/schemas/atom">
        <opensearch:totalResults>10</opensearch:totalResults>
        <entry>
          <id>http://arxiv.org/abs/2501.00001v1</id>
          <published>2025-01-10T00:00:00Z</published>
          <title>NeurIPS 2025 Overview Paper</title>
          <summary>Abstract text.</summary>
          <arxiv:comment>NeurIPS 2025 Oral</arxiv:comment>
          <author><name>Grace Hopper</name></author>
        </entry>
      </feed>`);

    const result = await discoverPapers({
      tab: "conferences",
      query: "",
      categories: [],
      venues: ["neurips"],
      yearFrom: 2025,
      yearTo: 2025,
      sort: "newest",
    });

    expect(mockedInvoke).toHaveBeenCalledWith("library_discover", {
      query: expect.objectContaining({
        source: "arxiv",
        venues: ["NeurIPS"],
        yearFrom: 2025,
        yearTo: 2025,
      }),
    });
    expect(result.papers).toHaveLength(1);
    expect(result.papers[0]?.metadata.venue).toBe("NeurIPS 2025");
    expect(result.papers[0]?.comment).toBe("NeurIPS 2025 Oral");
  });

  it("queries Crossref for all-discipline searches and citation-sorted conferences", async () => {
    mockedInvoke.mockResolvedValueOnce(
      JSON.stringify({
        message: {
          "total-results": 1,
          items: [
            {
              DOI: "10.1038/s41586-025-00001-1",
              title: "Cross-Discipline Breakthrough",
              author: [{ family: "Curie", given: "Marie" }],
              published: { "date-parts": [[2025]] },
              "container-title": ["Nature"],
              type: "journal-article",
              "is-referenced-by-count": 320,
            },
          ],
        },
      }),
    );

    const result = await discoverPapers({
      tab: "disciplines",
      query: "protein folding",
      categories: ["fields/13"],
      sort: "citations",
    });

    expect(mockedInvoke).toHaveBeenCalledWith("library_discover", {
      query: expect.objectContaining({
        source: "crossref",
        sort: "citations",
      }),
    });
    expect(result.papers[0]?.citedBy).toBe(320);
  });

  it("routes all-discipline searches to OpenAlex only when the OpenAlex key is configured", async () => {
    mockedInvoke.mockResolvedValueOnce(
      JSON.stringify({
        meta: { count: 1 },
        results: [
          {
            id: "https://openalex.org/W42",
            title: "Keyed OpenAlex Paper",
            publication_year: 2025,
            authorships: [{ author: { display_name: "Rosalind Franklin" } }],
            primary_location: { source: { display_name: "Nature", type: "journal" } },
          },
        ],
      }),
    );

    const result = await discoverPapers({
      tab: "disciplines",
      query: "dna",
      categories: ["fields/13"],
      sort: "citations",
      keys: { openalex: true, semanticscholar: false },
    });

    expect(mockedInvoke).toHaveBeenCalledWith("library_discover", {
      query: expect.objectContaining({
        source: "openalex",
        categories: ["fields/13"],
      }),
    });
    expect(result.papers[0]?.metadata.title).toBe("Keyed OpenAlex Paper");
  });

  it("resolves arXiv PDF URLs when explicit pdfUrl is absent", () => {
    expect(
      resolvePaperPdfUrl({
        metadata: { ...EMPTY_METADATA, arxiv: "1706.03762" },
      }),
    ).toBe("https://arxiv.org/pdf/1706.03762.pdf");
  });
});

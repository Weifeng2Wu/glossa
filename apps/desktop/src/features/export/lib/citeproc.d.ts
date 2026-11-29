// The subset of citeproc-js (https://citeproc-js.readthedocs.io) the exporter uses.
declare module "citeproc" {
  export type CitationItem = {
    id: string;
    locator?: string;
    label?: string;
    prefix?: string;
    suffix?: string;
    "suppress-author"?: boolean;
  };
  export type BibliographyMeta = {
    bibstart: string;
    bibend: string;
    hangingindent?: boolean;
    "second-field-align"?: false | "flush" | "margin";
  };
  export class Engine {
    constructor(
      sys: { retrieveLocale(lang: string): string; retrieveItem(id: string): unknown },
      style: string,
      lang?: string,
    );
    updateItems(ids: string[]): void;
    setOutputFormat(format: "html" | "text"): void;
    makeCitationCluster(items: CitationItem[]): string;
    makeBibliography(): false | [BibliographyMeta, string[]];
  }
  const CSL: { Engine: typeof Engine };
  export default CSL;
}

/**
 * Read-only investigation archive used by the page, the agent actions, and the bridge.
 * It reads only the bundled pre-run snapshot. It holds no prompts, admin APIs, or live fetch.
 */

const KIND_VALUES = ["non_disclosure", "undefined_metric", "pending_decision", "search_miss"];
const MIN_CLAIM_WORDS = 4;
const STOP_WORDS = new Set([
  "a", "an", "the", "of", "to", "and", "or", "in", "on", "for", "is", "are", "was", "were",
  "did", "does", "do", "that", "this", "with", "from", "by", "at", "as", "its", "it",
  "give", "gave", "what", "which", "who", "how",
]);

export class Archive {
  /**
   * Load the bundled English corpus from this site.
   *
   * :return: The parsed corpus object.
   */
  static async loadCorpus() {
    const url = new URL("./data/investigations.json", import.meta.url);
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error("The bundled investigation archive could not be read.");
    }
    const corpus = await response.json();
    if (!corpus || !Array.isArray(corpus.investigations)) {
      throw new Error("The bundled investigation archive is not a list of investigations.");
    }
    return corpus;
  }

  /**
   * Keep only investigations whose id, title, theme, or question text match the query.
   *
   * :param investigations: The archive list.
   * :param query: Plain-language search text.
   * :return: Matching investigation summaries.
   */
  static search(investigations, query) {
    const needle = String(query ?? "").trim().toLowerCase();
    if (!needle) {
      return investigations.map((item) => Archive.summary(item));
    }
    return investigations
      .filter((item) => Archive.haystack(item).includes(needle))
      .map((item) => Archive.summary(item));
  }

  /**
   * :param investigations: The archive list.
   * :param id: Investigation id.
   * :return: The investigation, or null.
   */
  static find(investigations, id) {
    const key = String(id ?? "").trim();
    return investigations.find((item) => item.id === key) ?? null;
  }

  /**
   * Check a claim against verbatim primary-source quotes, then against the ledger.
   * A miss is not a verdict that the claim is false in the world.
   *
   * :param investigation: One investigation.
   * :param claim: The claim to check.
   * :return: A three-state evidence result.
   */
  static verifyClaim(investigation, claim) {
    const text = String(claim ?? "").trim();
    const words = Archive.words(text);
    if (!investigation || words.length < MIN_CLAIM_WORDS) {
      return {
        status: "insufficient_claim",
        quoteFound: false,
        matches: [],
        reason: "Enter a claim of at least 4 words. A short phrase is not enough to quote or ledger.",
      };
    }
    const quoted = Archive.quoteMatches(investigation, words);
    if (quoted.length > 0) {
      return { status: "quoted", quoteFound: true, matches: quoted };
    }
    const ledgered = Archive.ledgerMatches(investigation, words, text);
    if (ledgered) {
      return {
        status: "ledgered",
        quoteFound: false,
        matches: [],
        ledgerId: ledgered.id,
        kind: ledgered.kind,
        documentHypothesis: ledgered.documentHypothesis,
        sourceGapText: ledgered.sourceGapText,
      };
    }
    return { status: "not_in_archive", quoteFound: false, matches: [] };
  }

  /**
   * :param investigation: One investigation.
   * :param claimWords: Normalized claim words.
   * :return: Verbatim quote matches, never title-only matches.
   */
  static quoteMatches(investigation, claimWords) {
    const matches = [];
    for (const citation of investigation.citations ?? []) {
      const quote = String(citation.quote ?? "");
      if (!Archive.quoteTextMatches(quote, claimWords)) {
        continue;
      }
      const nodeId = Archive.nodeIdForCitation(investigation, citation.index);
      matches.push({
        kind: "citation",
        nodeId,
        index: citation.index,
        quote: citation.quote,
        sourceUrl: citation.sourceUrl,
        sourceKind: citation.sourceKind,
        sourceTier: citation.sourceTier,
      });
    }
    return matches;
  }

  /**
   * :param investigation: One investigation.
   * :param claimWords: Normalized claim words.
   * :param claim: Original claim text.
   * :return: The first matching ledger row, or null.
   */
  static ledgerMatches(investigation, claimWords, claim) {
    const claimText = Archive.normalize(claim);
    for (const row of investigation.missingEvidence ?? []) {
      const body = Archive.ledgerBody(row);
      if (claimText.includes(Archive.normalize(row.id)) || Archive.textMatches(body, claimWords)) {
        return row;
      }
      if (Archive.distinctiveOverlap(body, claimWords)) {
        return row;
      }
    }
    return null;
  }

  /**
   * :param investigation: One investigation.
   * :param index: Citation index.
   * :return: The question ref that cites this source, or the citation index.
   */
  static nodeIdForCitation(investigation, index) {
    for (const question of investigation.questions ?? []) {
      for (const fact of question.facts ?? []) {
        if ((fact.citationIndexes ?? []).includes(index)) {
          return question.ref;
        }
      }
    }
    return `citation-${index}`;
  }

  /**
   * :param row: One ledger row.
   * :return: The ledger text used for matching.
   */
  static ledgerBody(row) {
    return [
      row.id,
      row.kind,
      row.documentHypothesis,
      ...(row.requiredFields ?? []),
      row.sourceGapText,
    ].join(" ");
  }

  /**
   * A text matches when it contains the claim, or when either side shares a
   * contiguous run of at least four words.
   *
   * :param text: Quote or ledger text.
   * :param claimWords: Normalized claim words.
   * :return: True when the claim matches that text.
   */
  /**
   * A quote matches when it contains the claim, or when four consecutive claim
   * words appear in that quote. A short quote phrase inside a longer claim is
   * not enough, because that would treat a source title or a shared fragment as
   * a verbatim match.
   *
   * :param quote: Verbatim citation quote.
   * :param claimWords: Normalized claim words.
   * :return: True when the claim matches the quote body.
   */
  static quoteTextMatches(quote, claimWords) {
    const quoteWords = Archive.words(quote);
    const body = quoteWords.join(" ");
    const claim = claimWords.join(" ");
    if (!claim || !body) {
      return false;
    }
    if (body.includes(claim) || claim.includes(body)) {
      return true;
    }
    return Archive.hasWindow(quoteWords, claimWords);
  }

  static textMatches(text, claimWords) {
    const bodyWords = Archive.words(text);
    const body = bodyWords.join(" ");
    const claim = claimWords.join(" ");
    if (!claim || !body) {
      return false;
    }
    if (body.includes(claim) || claim.includes(body)) {
      return true;
    }
    return Archive.hasWindow(bodyWords, claimWords) || Archive.hasWindow(claimWords, bodyWords);
  }

  /**
   * :param haystack: Words to search.
   * :param needle: Claim or quote words.
   * :return: True when four consecutive needle words appear in order.
   */
  static hasWindow(haystack, needle) {
    if (needle.length < MIN_CLAIM_WORDS) {
      return false;
    }
    const hay = ` ${haystack.join(" ")} `;
    for (let index = 0; index <= needle.length - MIN_CLAIM_WORDS; index += 1) {
      const window = ` ${needle.slice(index, index + MIN_CLAIM_WORDS).join(" ")} `;
      if (hay.includes(window)) {
        return true;
      }
    }
    return false;
  }

  /**
   * Catch a natural-language question that names a ledger figure without copying
   * a four-word ledger phrase. The overlap must include a number from that row.
   *
   * :param body: Ledger text.
   * :param claimWords: Normalized claim words.
   * :return: True when the claim names that ledger row's distinctive figure.
   */
  static distinctiveOverlap(body, claimWords) {
    const bodyTokens = new Set(Archive.contentTokens(Archive.words(body)));
    const claimTokens = Archive.contentTokens(claimWords);
    const shared = claimTokens.filter((token) => bodyTokens.has(token));
    return shared.length >= 3 && shared.some((token) => /^\d/.test(token));
  }

  /**
   * :param words: Normalized words.
   * :return: Content tokens, with percent signs removed from numbers.
   */
  static contentTokens(words) {
    return words
      .map((word) => word.replace(/%/g, ""))
      .filter((word) => !STOP_WORDS.has(word) && (word.length >= 3 || /^\d/.test(word)));
  }

  /**
   * :param text: Any claim, quote, or ledger text.
   * :return: Lowercase words.
   */
  static words(text) {
    return Archive.normalize(text).split(" ").filter(Boolean);
  }

  /**
   * :param text: Any claim, quote, or ledger text.
   * :return: Lowercase text with punctuation turned into spaces.
   */
  static normalize(text) {
    return String(text ?? "")
      .toLowerCase()
      .replace(/[^a-z0-9%]+/g, " ")
      .trim()
      .replace(/\s+/g, " ");
  }

  /**
   * :param investigation: One investigation, or null for every investigation.
   * :param kind: Optional missing-evidence kind.
   * :return: Ledger rows with public fields only.
   */
  /**
   * :param status: A verify-claim status.
   * :return: The public note for that status.
   */
  static claimNote(status) {
    if (status === "quoted") {
      return "A verbatim primary-source quote matches this claim. Answer with that quote and its source URL.";
    }
    if (status === "ledgered") {
      return "The claim matches a Missing Evidence Ledger row. A ledger entry is not a finding that the claim is false.";
    }
    if (status === "insufficient_claim") {
      return "Enter a claim of at least 4 words before checking quotes or the ledger.";
    }
    return "This archive has neither a matching quote nor a matching ledger row. That is not a finding that the claim is false.";
  }

  static missingEvidence(investigations, investigationId, kind) {
    const wantedKind = String(kind ?? "").trim();
    if (wantedKind && !KIND_VALUES.includes(wantedKind)) {
      return { ok: false, reason: "kind must be non_disclosure, undefined_metric, pending_decision, or search_miss.", field: "kind" };
    }
    const selected = investigationId
      ? investigations.filter((item) => item.id === investigationId)
      : investigations;
    if (investigationId && selected.length === 0) {
      return { ok: false, reason: "No investigation has that id.", field: "investigationId" };
    }
    const rows = [];
    for (const item of selected) {
      for (const row of item.missingEvidence ?? []) {
        if (wantedKind && row.kind !== wantedKind) {
          continue;
        }
        rows.push({
          investigationId: item.id,
          id: row.id,
          kind: row.kind,
          documentHypothesis: row.documentHypothesis,
          requiredFields: row.requiredFields ?? [],
          status: row.status,
          sourceGapText: row.sourceGapText ?? "",
        });
      }
    }
    return { ok: true, rows };
  }

  /**
   * :param item: One bundled investigation.
   * :return: The public fields that the page and the bridge may return.
   */
  static publicInvestigation(item) {
    return {
      id: item.id,
      title: item.title,
      theme: item.theme,
      source: item.source,
      session: item.session,
      lenses: item.lenses ?? [],
      questions: item.questions ?? [],
      citations: item.citations ?? [],
      primarySources: item.primarySources ?? [],
      missingEvidence: (item.missingEvidence ?? []).map((row) => ({
        id: row.id,
        kind: row.kind,
        documentHypothesis: row.documentHypothesis,
        requiredFields: row.requiredFields ?? [],
        status: row.status,
        sourceGapText: row.sourceGapText ?? "",
      })),
    };
  }

  /**
   * :param item: One investigation.
   * :return: A short public summary.
   */
  static summary(item) {
    return {
      id: item.id,
      title: item.title,
      theme: item.theme,
      source: item.source,
      questionCount: (item.questions ?? []).length,
      citationCount: (item.citations ?? []).length,
      primarySourceCount: (item.primarySources ?? []).length,
      missingEvidenceCount: (item.missingEvidence ?? []).length,
      lenses: item.lenses ?? [],
    };
  }

  static haystack(item) {
    const parts = [item.id, item.title, item.theme];
    for (const question of item.questions ?? []) {
      parts.push(question.text);
    }
    for (const citation of item.citations ?? []) {
      parts.push(citation.quote, citation.title);
    }
    for (const row of item.missingEvidence ?? []) {
      parts.push(row.documentHypothesis, row.sourceGapText);
    }
    return parts.join(" ").toLowerCase();
  }
}

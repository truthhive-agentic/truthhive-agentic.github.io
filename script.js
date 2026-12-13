/**
 * Page object for the public investigation archive.
 * The page buttons and the agent actions call the same methods.
 * Browsing the snapshot does not need an API key.
 */
import { Archive } from "./archive.js";

export class App {
  /** @type {ArchivePage | null} */
  static page = null;

  /**
   * Load the bundled corpus and render the public page.
   */
  static async boot() {
    const corpus = await Archive.loadCorpus();
    App.page = new ArchivePage(corpus);
    App.page.bind();
    App.page.render();
  }
}

class ArchivePage {
  /**
   * :param corpus: The bundled investigation archive.
   */
  constructor(corpus) {
    this.corpus = corpus;
    this.query = "";
    this.selectedId = corpus.investigations[0]?.id ?? "";
    this.version = 0;
  }

  bind() {
    document.getElementById("search-form")?.addEventListener("submit", (event) => {
      event.preventDefault();
      const field = document.getElementById("search-query");
      this.search(field ? field.value : "");
    });
    document.getElementById("show-all")?.addEventListener("click", () => {
      this.showAll();
    });
  }

  /**
   * :return: Plain JSON for the agent and the page.
   */
  getState() {
    const investigations = this.allInvestigations();
    const selected = this.selected();
    const ledger = Archive.missingEvidence(investigations, "", "");
    return {
      ok: true,
      version: this.version,
      corpus: this.corpus.corpus,
      language: this.corpus.language,
      snapshot: this.corpus.snapshot,
      note: this.corpus.note,
      query: this.query,
      selectedId: this.selectedId,
      investigations: investigations.map((item) => Archive.summary(item)),
      selected: selected ? Archive.publicInvestigation(selected) : null,
      missingEvidence: ledger.ok ? ledger.rows : [],
    };
  }

  /**
   * Show every bundled investigation. Used by the page when the visitor clears a search.
   *
   * :return: The full archive state.
   */
  showAll() {
    this.query = "";
    const field = document.getElementById("search-query");
    if (field && "value" in field) {
      field.value = "";
    }
    if (!Archive.find(this.allInvestigations(), this.selectedId)) {
      this.selectedId = this.allInvestigations()[0]?.id ?? "";
    }
    this.version += 1;
    this.render();
    return { ok: true, state: this.getState() };
  }

  /**
   * :param query: Search text from the page or the agent. Empty shows every investigation.
   * :return: Matching summaries, or the full list when the query is empty.
   */
  search(query) {
    const text = String(query ?? "").trim();
    this.query = text;
    const matches = Archive.search(this.allInvestigations(), text);
    if (matches.length === 1) {
      this.selectedId = matches[0].id;
    } else if (matches.length > 0 && !matches.some((item) => item.id === this.selectedId)) {
      this.selectedId = matches[0].id;
    }
    this.version += 1;
    this.render();
    return { ok: true, query: text, matches, state: this.getState() };
  }

  /**
   * :param id: Investigation id.
   * :return: The public investigation, or a refusal.
   */
  getInvestigation(id) {
    const item = Archive.find(this.allInvestigations(), id);
    if (!item) {
      return { ok: false, reason: "No investigation has that id.", field: "investigationId" };
    }
    this.selectedId = item.id;
    this.version += 1;
    this.render();
    return { ok: true, investigation: Archive.publicInvestigation(item) };
  }

  /**
   * :param claim: Claim text.
   * :param investigationId: Optional investigation id.
   * :return: Archive matches. A miss is not a world-level false verdict.
   */
  verifyClaim(claim, investigationId) {
    const text = String(claim ?? "").trim();
    if (!text) {
      return { ok: false, reason: "Enter the claim to check.", field: "claim" };
    }
    const item = investigationId
      ? Archive.find(this.allInvestigations(), investigationId)
      : this.selected();
    if (!item) {
      return { ok: false, reason: "No investigation is selected.", field: "investigationId" };
    }
    const result = Archive.verifyClaim(item, text);
    return {
      ok: result.status !== "insufficient_claim",
      investigationId: item.id,
      claim: text,
      status: result.status,
      quoteFound: result.quoteFound,
      matches: result.matches,
      ledgerId: result.ledgerId,
      kind: result.kind,
      documentHypothesis: result.documentHypothesis,
      sourceGapText: result.sourceGapText,
      reason: result.reason,
      note: Archive.claimNote(result.status),
    };
  }

  /**
   * :param investigationId: Optional investigation id.
   * :param kind: Optional ledger kind.
   * :return: Ledger rows or a refusal.
   */
  listMissingEvidence(investigationId, kind) {
    return Archive.missingEvidence(this.allInvestigations(), investigationId || "", kind || "");
  }

  allInvestigations() {
    return this.corpus.investigations ?? [];
  }

  selected() {
    return Archive.find(this.allInvestigations(), this.selectedId) ?? this.allInvestigations()[0] ?? null;
  }

  visibleInvestigations() {
    if (!this.query) {
      return this.allInvestigations();
    }
    const ids = new Set(Archive.search(this.allInvestigations(), this.query).map((item) => item.id));
    return this.allInvestigations().filter((item) => ids.has(item.id));
  }

  render() {
    const list = document.getElementById("investigation-list");
    const detail = document.getElementById("investigation-detail");
    const sources = document.getElementById("source-list");
    const ledger = document.getElementById("ledger-list");
    const status = document.getElementById("archive-status");
    if (status) {
      status.textContent = `${this.corpus.snapshot}. ${this.corpus.note}`;
    }
    const scope = document.getElementById("ledger-scope");
    const checked = document.getElementById("ledger-checked");
    const semantics = document.getElementById("ledger-semantics");
    if (scope) scope.textContent = this.corpus.ledgerScope;
    if (checked) checked.textContent = this.corpus.ledgerCheckedAt;
    if (semantics) semantics.textContent = this.corpus.ledgerSemantics;
    this.renderList(list);
    this.renderDetail(detail);
    this.renderSources(sources);
    this.renderLedger(ledger);
  }

  renderList(list) {
    if (!list) {
      return;
    }
    list.replaceChildren();
    const visible = this.visibleInvestigations();
    for (const item of visible) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = item.id === this.selectedId ? "card selected" : "card";
      button.textContent = `${item.title} (${item.id})`;
      button.addEventListener("click", () => {
        this.getInvestigation(item.id);
      });
      list.append(button);
    }
    if (visible.length === 0) {
      list.textContent = "No bundled investigation matches that phrase.";
    }
  }

  renderDetail(detail) {
    if (!detail) {
      return;
    }
    detail.replaceChildren();
    const selected = this.selected();
    if (!selected) {
      detail.textContent = "No investigation is selected.";
      return;
    }
    const heading = document.createElement("h3");
    heading.textContent = selected.title;
    const theme = document.createElement("p");
    theme.textContent = `Theme: ${selected.theme}. Source: ${selected.source}.`;
    detail.append(heading, theme);
    for (const question of selected.questions ?? []) {
      const block = document.createElement("article");
      const q = document.createElement("p");
      q.textContent = `${question.ref}: ${question.text}`;
      block.append(q);
      for (const fact of question.facts ?? []) {
        const factLine = document.createElement("p");
        factLine.textContent = fact.text;
        block.append(factLine);
      }
      for (const unknown of question.unknownItems ?? []) {
        const gap = document.createElement("p");
        gap.className = "gap";
        gap.textContent = `Unconfirmed: ${unknown}`;
        block.append(gap);
      }
      detail.append(block);
    }
  }

  renderSources(list) {
    if (!list) {
      return;
    }
    list.replaceChildren();
    const selected = this.selected();
    if (!selected) {
      list.textContent = "No investigation is selected.";
      return;
    }
    for (const citation of selected.citations ?? []) {
      const row = document.createElement("li");
      const title = citation.title || citation.sourceUrl || "Untitled source";
      row.append(`[${citation.index}] ${title}. ${citation.quote} `);
      if (/^https:\/\//.test(String(citation.sourceUrl ?? ""))) {
        const link = document.createElement("a");
        link.href = citation.sourceUrl;
        link.textContent = citation.sourceUrl;
        link.rel = "noreferrer";
        row.append(link);
      }
      list.append(row);
    }
  }

  renderLedger(list) {
    if (!list) {
      return;
    }
    list.replaceChildren();
    const ledger = Archive.missingEvidence(this.allInvestigations(), "", "");
    for (const row of ledger.rows) {
      const item = document.createElement("li");
      item.className = row.investigationId === this.selectedId ? "ledger-row selected" : "ledger-row";
      item.textContent = `${row.investigationId} · ${row.kind} · ${row.documentHypothesis}. ${row.sourceGapText}`;
      list.append(item);
    }
  }
}

if (typeof window !== "undefined") {
  await App.boot();
}

// Registers this site's read-only archive operations with the agent runtime.
// agent-manifest.json loads this module through "actions.module". Only the names in
// "actions.agentTools" become model tools, called website_<name>.
import { App } from "./script.js";

class SiteActions {
  /**
   * :param actions: The runtime registry facade.
   */
  static registerActions(actions) {
    actions.register(SiteActions.readStateAction());
    actions.register(SiteActions.searchAction());
    actions.register(SiteActions.getInvestigationAction());
    actions.register(SiteActions.verifyClaimAction());
    actions.register(SiteActions.listMissingEvidenceAction());
  }

  static readStateAction() {
    return {
      name: "get_archive_state",
      description: "Read the bundled pre-run investigation list, the selected investigation, and the missing-evidence rows. Call it before answering about what this archive contains, and again in each turn that needs it. This site reads only the December 2026 snapshot.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => App.page.getState(),
    };
  }

  static searchAction() {
    return {
      name: "search_investigations",
      description: "Search the bundled archive by theme, title, quote, or question text. Call it when the visitor names a topic. An empty query is not valid here; omit the search and read the archive state to list every investigation. Returns matching investigation ids and titles, or ok false with a reason.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["query"],
        properties: {
          query: { type: "string", minLength: 1, maxLength: 200, description: "Theme or phrase from the visitor." },
        },
      },
      execute: (args) => {
        const text = String(args.query ?? "").trim();
        if (!text) {
          return { ok: false, reason: "Enter a theme or phrase to search.", field: "query" };
        }
        return App.page.search(text);
      },
    };
  }

  static getInvestigationAction() {
    return {
      name: "get_investigation",
      description: "Read one bundled investigation: questions, facts, citations, primary sources, lenses as id and label, and missing-evidence rows. Use an id from website_get_archive_state or website_search_investigations.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["investigationId"],
        properties: {
          investigationId: { type: "string", minLength: 1, maxLength: 80, description: "Investigation id from the archive." },
        },
      },
      execute: (args) => App.page.getInvestigation(args.investigationId),
    };
  }

  static verifyClaimAction() {
    return {
      name: "verify_claim",
      description: "Check a claim of at least 4 words against verbatim primary-source quotes, then against the Missing Evidence Ledger. Returns status quoted, ledgered, not_in_archive, or insufficient_claim, plus quoteFound. A quoted result includes the quote, source URL, and node id. A ledgered result includes ledgerId and kind. A miss is not a finding that the claim is false.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["claim"],
        properties: {
          claim: { type: "string", minLength: 1, maxLength: 400, description: "The claim to check against published text." },
          investigationId: { type: "string", minLength: 1, maxLength: 80, description: "Optional investigation id. Omit to use the selected investigation." },
        },
      },
      execute: (args) => App.page.verifyClaim(args.claim, args.investigationId),
    };
  }

  static listMissingEvidenceAction() {
    return {
      name: "list_missing_evidence",
      description: "List unconfirmed evidence rows from the bundled snapshot: kind, document hypothesis, required fields, status, and the gap text. Optional investigationId and kind filters. Omit both to list every row.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          investigationId: { type: "string", minLength: 1, maxLength: 80, description: "Optional investigation id." },
          kind: {
            type: "string",
            enum: ["non_disclosure", "undefined_metric", "pending_decision", "search_miss"],
            description: "Optional missing-evidence kind.",
          },
        },
      },
      execute: (args) => App.page.listMissingEvidence(args.investigationId, args.kind),
    };
  }
}

export const registerActions = SiteActions.registerActions;

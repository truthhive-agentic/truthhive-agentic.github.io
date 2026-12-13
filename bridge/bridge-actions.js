// Public reads shared with other agent sites. The bridge frame has no page UI.
// Every action is a read of the bundled pre-run snapshot. Returned investigations
// use Archive.publicInvestigation, so callers see only fields already in that snapshot.
import { Archive } from "../archive.js";

class BridgeActions {
  static EVERY_SITE = ["*"];

  static registerActions(actions) {
    actions.register(BridgeActions.searchAction());
    actions.register(BridgeActions.getInvestigationAction());
    actions.register(BridgeActions.verifyClaimAction());
    actions.register(BridgeActions.listMissingEvidenceAction());
  }

  static searchAction() {
    return {
      name: "search_investigations",
      description: "Search the bundled investigation archive by theme, title, quote, or question text. Changes nothing.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["query"],
        properties: {
          query: { type: "string", minLength: 1, maxLength: 200 },
        },
      },
      execute: async (args) => {
        const corpus = await Archive.loadCorpus();
        const text = String(args.query ?? "").trim();
        if (!text) {
          return { ok: false, reason: "Enter a theme or phrase to search.", field: "query" };
        }
        return { ok: true, matches: Archive.search(corpus.investigations, text) };
      },
    };
  }

  static getInvestigationAction() {
    return {
      name: "get_investigation",
      description: "Read one bundled investigation. Changes nothing.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["investigationId"],
        properties: {
          investigationId: { type: "string", minLength: 1, maxLength: 80 },
        },
      },
      execute: async (args) => {
        const corpus = await Archive.loadCorpus();
        const item = Archive.find(corpus.investigations, args.investigationId);
        if (!item) {
          return { ok: false, reason: "No investigation has that id.", field: "investigationId" };
        }
        return { ok: true, investigation: Archive.publicInvestigation(item) };
      },
    };
  }

  static verifyClaimAction() {
    return {
      name: "verify_claim",
      description: "Check a claim of at least 4 words against verbatim quotes, then the ledger. Returns quoted, ledgered, not_in_archive, or insufficient_claim. Changes nothing.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["claim"],
        properties: {
          claim: { type: "string", minLength: 1, maxLength: 400 },
          investigationId: { type: "string", minLength: 1, maxLength: 80 },
        },
      },
      execute: async (args) => {
        const corpus = await Archive.loadCorpus();
        const text = String(args.claim ?? "").trim();
        if (!text) {
          return { ok: false, reason: "Enter the claim to check.", field: "claim" };
        }
        const requested = String(args.investigationId ?? "").trim();
        const selected = requested
          ? corpus.investigations.filter((item) => item.id === requested)
          : corpus.investigations;
        if (requested && selected.length === 0) {
          return { ok: false, reason: "No investigation has that id.", field: "investigationId" };
        }
        for (const item of selected) {
          const result = Archive.verifyClaim(item, text);
          if (result.status === "insufficient_claim") {
            return { ok: false, investigationId: item.id, claim: text, ...result, note: Archive.claimNote(result.status) };
          }
          if (result.status !== "not_in_archive") {
            return { ok: true, investigationId: item.id, claim: text, ...result, note: Archive.claimNote(result.status) };
          }
        }
        const fallback = selected[0];
        const result = Archive.verifyClaim(fallback, text);
        return { ok: true, investigationId: fallback.id, claim: text, ...result, note: Archive.claimNote(result.status) };
      },
    };
  }

  static listMissingEvidenceAction() {
    return {
      name: "list_missing_evidence",
      description: "List unconfirmed evidence rows from the bundled archive. Changes nothing.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          investigationId: { type: "string", minLength: 1, maxLength: 80 },
          kind: {
            type: "string",
            enum: ["non_disclosure", "undefined_metric", "pending_decision", "search_miss"],
          },
        },
      },
      execute: async (args) => {
        const corpus = await Archive.loadCorpus();
        return Archive.missingEvidence(corpus.investigations, args.investigationId || "", args.kind || "");
      },
    };
  }
}

export const registerActions = BridgeActions.registerActions;

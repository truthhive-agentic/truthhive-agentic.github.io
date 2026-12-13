// Checks that the public archive network, manifest and actions work together.
// Run: node --test "tests/*.test.mjs"
import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import test from "node:test";
import { ActionRegistry } from "../runtime/actions.js";
import { AgentNetwork, validateNetwork } from "../runtime/kernel.js";
import { buildToolTable, runAgent } from "../runtime/runner.js";
import { TraceBus } from "../runtime/trace.js";
import { StubDocument } from "./stub_document.mjs";
import { ScriptedModel } from "./scripted_model.mjs";
import { Archive } from "../archive.js";

const NETWORK_NAME = "truthhive_read";
const BASE = "https://archive.example";
const CORPUS = JSON.parse(await readFile(new URL("../data/investigations.json", import.meta.url), "utf8"));
const PUBLIC_FIELDS = [
  "id",
  "title",
  "theme",
  "source",
  "session",
  "lenses",
  "questions",
  "citations",
  "primarySources",
  "missingEvidence",
];

globalThis.document = StubDocument.fromHtml(
  await readFile(new URL("../index.html", import.meta.url), "utf8"),
  `${BASE}/`,
);
globalThis.fetch = async (input) => {
  const href = String(input);
  if (href.includes("investigations.json")) {
    return { ok: true, json: async () => CORPUS };
  }
  return { ok: false, status: 404, json: async () => ({}) };
};

const { App } = await import("../script.js");
await App.boot();
const { registerActions } = await import("../site-actions.js");
const { registerActions: registerBridgeActions } = await import("../bridge/bridge-actions.js");
const { AssistantMount } = await import("../site.js");

class ArchiveSiteTest {
  static async load() {
    const config = JSON.parse(await readFile(new URL(`../${NETWORK_NAME}.network.json`, import.meta.url), "utf8"));
    const manifest = JSON.parse(await readFile(new URL("../agent-manifest.json", import.meta.url), "utf8"));
    return { config, manifest, network: new AgentNetwork(config, NETWORK_NAME) };
  }

  static scope() {
    return { base: BASE, network: NETWORK_NAME };
  }

  static async registry() {
    const registry = new ActionRegistry();
    await registerActions({
      register: registry.register.bind(registry, ArchiveSiteTest.scope()),
    });
    return registry;
  }

  static context(loaded, registry, model) {
    return {
      network: loaded.network,
      manifest: loaded.manifest,
      actions: registry,
      baseOrigin: BASE,
      displayOrigin: new URL(BASE).host,
      trace: new TraceBus(),
      isTop: true,
      frontMan: loaded.network.findFrontMan(),
      history: [],
      llm: model,
    };
  }
}

test("published network validates and names the front agent", async () => {
  const loaded = await ArchiveSiteTest.load();
  const problems = validateNetwork(loaded.network);
  assert.deepEqual(problems.errors, []);
  assert.equal(loaded.manifest.networks[0].front_man, "truthhive_reader");
  assert.equal(loaded.network.findFrontMan(), "truthhive_reader");
  assert.equal(loaded.manifest.actions.agentTools.includes("set_live_source"), false);
});

test("archive search, claim check and missing-evidence list stay read-only", async () => {
  const matches = Archive.search(CORPUS.investigations, "GPAI");
  assert.equal(matches[0].id, "eu-ai-act-gpai-transparency-2026");
  const investigation = Archive.find(CORPUS.investigations, "eu-ai-act-gpai-transparency-2026");
  const quoted = Archive.verifyClaim(
    investigation,
    "Providers of general-purpose AI models that have been placed on the market before 2 August 2025",
  );
  assert.equal(quoted.status, "quoted");
  assert.equal(quoted.quoteFound, true);
  const articleQuote = quoted.matches.find((item) => /2 August 2027/.test(item.quote));
  assert.equal(Boolean(articleQuote), true);
  assert.equal(articleQuote.nodeId, "Q1");
  assert.match(articleQuote.sourceUrl, /^https:\/\//);
  const ledgered = Archive.verifyClaim(investigation, "Did Stanford's FMTI give a 7% transparency score?");
  assert.equal(ledgered.status, "ledgered");
  assert.equal(ledgered.quoteFound, false);
  assert.equal(ledgered.ledgerId, "mel-gpai-fmti-may-2024");
  assert.equal(ledgered.kind, "undefined_metric");
  const missing = Archive.verifyClaim(investigation, "the mayor personally approved the paving award");
  assert.equal(missing.status, "not_in_archive");
  assert.equal(missing.quoteFound, false);
  const shortClaim = Archive.verifyClaim(investigation, "transparency");
  assert.equal(shortClaim.status, "insufficient_claim");
  assert.equal(shortClaim.quoteFound, false);
  const titleOnly = Archive.verifyClaim(investigation, "What Training Dataset Transparency Mandates Hide");
  assert.notEqual(titleOnly.status, "quoted");
  assert.equal(titleOnly.quoteFound, false);
  assert.equal("supportedByArchive" in quoted, false);
  const ledger = Archive.missingEvidence(CORPUS.investigations, "", "");
  assert.equal(ledger.ok, true);
  assert.equal(ledger.rows.length, 9);
});

test("page opens the full snapshot without a live source", async () => {
  const shown = App.page.showAll();
  assert.equal(shown.ok, true);
  assert.equal(shown.state.investigations.length, 1);
  assert.equal(shown.state.missingEvidence.length, 9);
  assert.match(shown.state.snapshot, /Pre-run snapshot \(December 2026\)/);
  const found = App.page.search("training content");
  assert.equal(found.ok, true);
  assert.equal(found.matches[0].id, "eu-ai-act-gpai-transparency-2026");
  assert.equal(found.state.investigations.some((item) => item.id === "eu-ai-act-gpai-transparency-2026"), true);
});

test("bridge actions are reads and return only bundled snapshot fields", async () => {
  const registered = [];
  await registerBridgeActions({
    register: (action) => registered.push(action),
  });
  assert.equal(registered.length, 4);
  for (const action of registered) {
    assert.equal(action.effect, "read");
    assert.equal(action.availability, "bridge");
  }
  const getInvestigation = registered.find((action) => action.name === "get_investigation");
  const result = await getInvestigation.execute({ investigationId: "eu-ai-act-gpai-transparency-2026" });
  assert.equal(result.ok, true);
  assert.deepEqual(Object.keys(result.investigation).sort(), [...PUBLIC_FIELDS].sort());
  const bundled = Archive.publicInvestigation(Archive.find(CORPUS.investigations, "eu-ai-act-gpai-transparency-2026"));
  assert.deepEqual(result.investigation, bundled);
  const ledger = await registered.find((action) => action.name === "list_missing_evidence").execute({});
  const bundledIds = new Set(CORPUS.investigations.flatMap((item) => item.missingEvidence.map((row) => row.id)));
  assert.equal(ledger.rows.every((row) => bundledIds.has(row.id)), true);
});

test("front agent is offered every manifest action", async () => {
  const loaded = await ArchiveSiteTest.load();
  const registry = await ArchiveSiteTest.registry();
  const ctx = ArchiveSiteTest.context(loaded, registry, new ScriptedModel([]));
  const spec = loaded.network.getAgentSpec(loaded.network.findFrontMan());
  const table = await buildToolTable(ctx, spec, [], null);
  for (const name of loaded.manifest.actions.agentTools) {
    assert.ok(table.toolByName.get(`website_${name}`), name);
  }
});

test("scripted model can search the archive through website_search_investigations", async () => {
  const loaded = await ArchiveSiteTest.load();
  const registry = await ArchiveSiteTest.registry();
  const model = new ScriptedModel([
    { tool: "website_search_investigations", arguments: { query: "GPAI" } },
    { text: "The archive has the EU AI Act GPAI training-data investigation." },
  ]);
  const ctx = ArchiveSiteTest.context(loaded, registry, model);
  const result = await runAgent(ctx, loaded.network.findFrontMan(), "Search GPAI");
  assert.match(String(result?.text ?? result?.content ?? result ?? ""), /GPAI|training-data/i);
  assert.equal(model.calls.length, 2);
});

test("assistant greeting refuses a new Deep Dive", () => {
  assert.match(AssistantMount.GREETING, /cannot start a new Deep Dive/);
  assert.deepEqual(AssistantMount.DIALOGS, {});
});

test("every ledger row matches the published schema", async () => {
  const schema = JSON.parse(await readFile(new URL("../data/missing-evidence.schema.json", import.meta.url), "utf8"));
  for (const investigation of CORPUS.investigations) {
    for (const row of investigation.missingEvidence) {
      assert.deepEqual(Object.keys(row).sort(), [...schema.required].sort());
      assert.match(row.id, new RegExp(schema.properties.id.pattern));
      assert.equal(schema.properties.kind.enum.includes(row.kind), true);
      assert.equal(schema.properties.status.enum.includes(row.status), true);
      assert.equal(typeof row.documentHypothesis, "string");
      assert.equal(row.documentHypothesis.length > 0, true);
      assert.equal(Array.isArray(row.requiredFields), true);
      assert.equal(row.requiredFields.length > 0, true);
      assert.equal(row.requiredFields.every((field) => typeof field === "string" && field.length > 0), true);
      assert.equal(typeof row.sourceGapText, "string");
      assert.equal(row.sourceGapText.length > 0, true);
    }
  }
});

test("read-only bridge shares claim checks and the manifest calls no partner", async () => {
  const loaded = await ArchiveSiteTest.load();
  const bridge = JSON.parse(await readFile(new URL("../bridge/agent-manifest.json", import.meta.url), "utf8"));
  assert.equal(loaded.manifest.peer_policy.mode, "open");
  assert.equal(bridge.peer_policy.mode, "open");
  assert.equal(loaded.config.peer_policy.mode, "open");
  assert.deepEqual(loaded.manifest.allowed_peers, []);
  const registered = [];
  await registerBridgeActions({
    register: (action) => registered.push(action),
  });
  const verify = registered.find((action) => action.name === "verify_claim");
  assert.equal(verify.effect, "read");
  assert.deepEqual(verify.callerOrigins, ["*"]);
  const ledgered = await verify.execute({
    claim: "Did Stanford's FMTI give a 7% transparency score?",
    investigationId: "eu-ai-act-gpai-transparency-2026",
  });
  assert.equal(ledgered.status, "ledgered");
  assert.equal(ledgered.ledgerId, "mel-gpai-fmti-may-2024");
});

test("public root does not ship the HOCON source", async () => {
  await assert.rejects(() => access(new URL("../truthhive_read.hocon", import.meta.url)));
  await access(new URL("../source/truthhive_read.hocon", import.meta.url));
  await access(new URL("../.nojekyll", import.meta.url));
  await access(new URL("../runtime/LICENSE", import.meta.url));
  await access(new URL("../runtime/NOTICE", import.meta.url));
});

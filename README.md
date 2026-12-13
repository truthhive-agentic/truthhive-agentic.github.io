# TruthHive public archive (Open Agentic Web wrapper)

Read-only browser site for a pre-run investigation snapshot. The TruthHive application, prompts, and internal analysis services stay outside this folder.

## Judge quick test

Public site: https://truthhive-agentic.github.io/

No API key:

1. Open the public URL.
2. Open a citation source link and confirm the published quote. A claim check against that quote should return `quoted` with the quote, source URL, and node id.
3. Open Missing Evidence Ledger. Confirm each row's reason kind, and confirm the three ledger sentences: the allowed primary-source set, **As of December 12, 2026**, and that a ledger entry is not a finding that the claim is false.

With a visitor key:

1. Open **AI model settings** and paste an API key, or use **Connect with Otari**.
2. Ask both `"Did Stanford's FMTI give a 7% transparency score?"` and a claim that appears in a published quote, such as the Article 111 duty to comply by 2 August 2027. `verify_claim` should return `ledgered` with `mel-gpai-fmti-may-2024` for the first, and `quoted` with the verbatim quote for the second.

Ledger rows follow [`data/missing-evidence.schema.json`](data/missing-evidence.schema.json). The snapshot data license is [`data/LICENSE`](data/LICENSE).

This site follows the official challenge conventions from [cognizant-ai-labs/agentic-web](https://github.com/cognizant-ai-labs/agentic-web): a public `agent-manifest.json`, a resolved `.network.json`, the browser `runtime/`, site actions, and a chat with visitor-chosen LLM settings.

## Licenses

- Wrapper code, site actions, build scripts, and the browser runtime: Apache License 2.0. See `LICENSE`. The copied runtime also keeps `runtime/LICENSE` and `runtime/NOTICE`.
- Investigation data in `data/`: Creative Commons Attribution 4.0 International. See `data/LICENSE`. That file records attribution to the European Commission, the EU AI Act Service Desk, the Council of the European Union, Stanford CRFM, and TechPolicy.Press. The license covers this snapshot's investigation text and ledger. It does not relicense the cited source pages.

## Existing work and new work

Existing and not included here: the closed TruthHive Deep Dive core, internal prompts, and analysis services.

Built for this challenge: the Open Agentic Web static wrapper, the resolved `truthhive_read.network.json`, the `website_*` tool bridge, and the primary-source-checked investigation snapshot with its Missing Evidence Ledger.

## Minimum published files

Required by the MVP spec and the skill's agentified examples:

- `index.html` — page and assistant mount
- `agent-manifest.json` — network name, `front_man`, `.network.json` path, BYOK router, actions
- `truthhive_read.network.json` — resolved network (generated; do not edit by hand)
- `links.json` — peer-network link map
- `runtime/` — official browser runtime, plus `LICENSE` and `NOTICE`
- `site.js` — boots the runtime and the AI model settings panel
- `site-actions.js` — `website_*` tools
- `bridge/action-bridge.html` and `bridge/agent-manifest.json` — generated, so other agent sites can load this network
- `.nojekyll` — keeps GitHub Pages from hiding `.well-known/`
- `data/investigations.json`, `data/LICENSE`, and `data/missing-evidence.schema.json`

Also generated: `agent-mcp.json`, `.well-known/nsdeploy.json`, `.well-known/nsdeploy-agent.json`.

The HOCON source lives in `source/truthhive_read.hocon`. The public build does not copy that file into `dist/`.

## Judge test procedure

Node.js 22 or newer. From this folder:

```shell
node scripts/build_site.mjs
node scripts/serve_site.mjs dist --port 8080
```

Open the address the server prints. `file://` will not run the modules.

No API key is required for these checks:

1. Open the archive. Confirm the page says **Pre-run snapshot (December 2026)**.
2. Read the investigation, the citation sources, and every Missing Evidence Ledger row.
3. Confirm the ledger states the allowed primary-source set, **As of December 12, 2026**, and that a ledger entry is not a finding that the claim is false.
4. Search for `GPAI` and for `copyright consultation`. Both should keep the published investigation visible.
5. Search for a phrase that is absent, such as `mayor paving award`. The page should say that no bundled investigation matches.

Chat needs a visitor key:

1. Open **Ask** and **AI model settings**.
2. Paste an Otari, OpenRouter, or other OpenAI-compatible key, or use **Connect with Otari**.
3. Ask: "Does the archive prove a May 2024 transparency score of 7 percent?"
4. The assistant should use the ledger and say the snapshot does not prove that figure. A miss is not a finding that the claim is false in the world.
5. Ask: "List the unconfirmed evidence for the EU AI Act GPAI investigation."
6. The assistant should list ledger rows from `website_list_missing_evidence`.

The site reads only `data/investigations.json`.

## Rebuild published files

```shell
node scripts/build_site.mjs
node scripts/build_site.mjs --origin https://truthhive-agentic.github.io
node scripts/build_site.mjs --check
```

`--origin` writes that folder URL into `links.json` as `publicOrigin`, and into the network export URL in `agent-manifest.json` and `.well-known/nsdeploy.json`. Omit `--origin` for a subpath or custom domain that should stay relative. Asset paths in the page stay relative either way.

A `main` push can run the same checks and publish `dist/` with `.github/workflows/deploy-pages.yml`.

## Tests

```shell
node --test
```

## What this site will not do

- Start or resume a Deep Dive
- Change, vote on, or publish a post
- Call an application API or an internal analysis service
- Ship prompts or internal analysis code

The visitor's key stays in the browser and is sent only to the provider they choose.

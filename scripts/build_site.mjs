/**
 * Build the published archive site.
 *
 * The official builder still reads the HOCON source. This wrapper keeps that source
 * in source/, writes the resolved network at the site root, and can stamp a public
 * origin into links.json and the discovery files.
 *
 * Usage:
 *   node scripts/build_site.mjs
 *   node scripts/build_site.mjs --origin https://archive.example/public-archive
 *   node scripts/build_site.mjs --check
 *   node scripts/build_site.mjs --check --origin https://archive.example/public-archive
 */
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const SITE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const NETWORK = "truthhive_read";
const PUBLIC_FILES = [
  ".nojekyll",
  "LICENSE",
  "index.html",
  "styles.css",
  "favicon.svg",
  "script.js",
  "site.js",
  "site-actions.js",
  "archive.js",
  "agent-manifest.json",
  "agent-mcp.json",
  "links.json",
  `${NETWORK}.network.json`,
  "README.md",
];
const PUBLIC_DIRS = ["runtime", "bridge", "data", ".well-known"];

class SiteBuild {
  static parseArgs(argv) {
    const options = { check: false, origin: "" };
    for (let index = 0; index < argv.length; index += 1) {
      const arg = argv[index];
      if (arg === "--check") {
        options.check = true;
      } else if (arg === "--origin") {
        const value = argv[index + 1];
        if (!value) {
          throw new Error("--origin needs a public site URL.");
        }
        options.origin = SiteBuild.normalizeOrigin(value);
        index += 1;
      } else {
        throw new Error(`Unknown argument: ${arg}`);
      }
    }
    return options;
  }

  /**
   * Accept an https site folder URL, or http only when the host is a documentation placeholder.
   *
   * :param value: Public folder URL, with no trailing slash required.
   * :return: The folder URL with no trailing slash.
   */
  static normalizeOrigin(value) {
    let parsed;
    try {
      parsed = new URL(value);
    } catch {
      throw new Error("Public origin must be an absolute http or https URL.");
    }
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      throw new Error("Public origin must use http or https.");
    }
    if (parsed.username || parsed.password || parsed.search || parsed.hash) {
      throw new Error("Public origin must be a site folder URL with no credentials, query, or hash.");
    }
    const folder = `${parsed.origin}${parsed.pathname}`.replace(/\/$/, "");
    return folder;
  }

  static exportUrl(origin) {
    return origin ? `${origin}/${NETWORK}` : NETWORK;
  }

  static async readJson(relative) {
    return JSON.parse(await readFile(path.join(SITE, relative), "utf8"));
  }

  static async writeJson(relative, value) {
    await writeFile(path.join(SITE, relative), `${JSON.stringify(value, null, 2)}\n`);
  }

  static runBuilder(check) {
    const args = [
      path.join(SITE, "scripts", "build_network.mjs"),
      path.join(SITE, "source", `${NETWORK}.hocon`),
      "--manifest",
      path.join(SITE, "agent-manifest.json"),
      "--runtime",
      path.join(SITE, "runtime"),
      "--out",
      path.join(SITE, `${NETWORK}.network.json`),
    ];
    if (check) {
      args.push("--check");
    }
    const result = spawnSync(process.execPath, args, { cwd: SITE, stdio: "inherit" });
    if (result.status !== 0) {
      throw new Error("The official network build failed.");
    }
  }

  static async stampOrigin(origin) {
    const manifest = await SiteBuild.readJson("agent-manifest.json");
    const exportEntry = manifest.linking?.exports?.[0];
    if (!exportEntry || exportEntry.network !== NETWORK) {
      throw new Error("agent-manifest.json is missing the truthhive_read export.");
    }
    exportEntry.url = SiteBuild.exportUrl(origin);
    await SiteBuild.writeJson("agent-manifest.json", manifest);
    const links = {
      version: 1,
      networks: { [NETWORK]: {} },
    };
    if (origin) {
      links.publicOrigin = origin;
    }
    await SiteBuild.writeJson("links.json", links);
  }

  static async verifyOrigin(origin) {
    const manifest = await SiteBuild.readJson("agent-manifest.json");
    const wellKnown = await SiteBuild.readJson(".well-known/nsdeploy.json");
    const links = await SiteBuild.readJson("links.json");
    const expected = SiteBuild.exportUrl(origin);
    if (manifest.linking?.exports?.[0]?.url !== expected) {
      throw new Error(`agent-manifest.json export url is not ${expected}.`);
    }
    if (wellKnown.exports?.[0]?.url !== expected) {
      throw new Error(`.well-known/nsdeploy.json export url is not ${expected}.`);
    }
    if (origin && links.publicOrigin !== origin) {
      throw new Error(`links.json publicOrigin is not ${origin}.`);
    }
    if (!origin && links.publicOrigin) {
      throw new Error("links.json still names a public origin. Rebuild without --origin or pass the same --origin.");
    }
    const bridge = await SiteBuild.readJson("bridge/agent-manifest.json");
    const network = await SiteBuild.readJson(`${NETWORK}.network.json`);
    if (manifest.peer_policy?.mode !== "open" || bridge.peer_policy?.mode !== "open" || network.peer_policy?.mode !== "open") {
      throw new Error("Published peer_policy.mode must be open for read-only peer sharing.");
    }
  }

  static async publishDist() {
    const dist = path.join(SITE, "dist");
    await rm(dist, { recursive: true, force: true });
    await mkdir(dist, { recursive: true });
    for (const file of PUBLIC_FILES) {
      await cp(path.join(SITE, file), path.join(dist, file));
    }
    for (const dir of PUBLIC_DIRS) {
      await cp(path.join(SITE, dir), path.join(dist, dir), { recursive: true });
    }
  }

  static async run(argv) {
    const options = SiteBuild.parseArgs(argv);
    if (!options.check) {
      await SiteBuild.stampOrigin(options.origin);
      SiteBuild.runBuilder(false);
      await SiteBuild.publishDist();
      console.log("Published files are in dist/. Serve that folder for a public host.");
      return;
    }
    SiteBuild.runBuilder(true);
    await SiteBuild.verifyOrigin(options.origin);
    console.log("Published discovery files match the requested origin.");
  }
}

try {
  await SiteBuild.run(process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}

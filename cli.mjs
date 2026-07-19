#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROUTE = "doql://runtime/site-topology/query/parse";
export const RESULT_SCHEMA = "urirun.doql.site-topology.result/v1";
const TOPOLOGY_SCHEMA = "doql.site-topology/v1";
const EXTENSIONS = [".doql", ".doql.css", ".doql.less", ".doql.sass"];

function emit(payload) {
  process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
}

function flag(args, name) {
  const index = args.indexOf(`--${name}`);
  return index >= 0 && index + 1 < args.length ? args[index + 1] : "";
}

function canonicalExisting(value) {
  return fs.realpathSync(path.resolve(value));
}

export function allowedRoots(value = process.env.DOQL_ALLOWED_ROOTS || process.cwd()) {
  return String(value).split(path.delimiter).filter(Boolean).map(canonicalExisting);
}

function inside(file, root) {
  const relative = path.relative(root, file);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

export function resolveTopologyFile(file, roots = allowedRoots()) {
  if (!file) throw new Error("doql_topology_file_required");
  const resolved = canonicalExisting(file);
  if (!EXTENSIONS.some((extension) => resolved.endsWith(extension))) {
    throw new Error("doql_topology_extension_not_allowed");
  }
  if (!roots.some((root) => inside(resolved, root))) throw new Error("doql_topology_path_outside_allowed_roots");
  return resolved;
}

export function parseTopology({
  file,
  mainDomain = "",
  roots,
  doqlBin = process.env.DOQL_BIN || "doql",
  runner = spawnSync,
  timeoutMs = Number(process.env.DOQL_TIMEOUT_MS || 10000),
} = {}) {
  let resolved;
  try {
    resolved = resolveTopologyFile(file, roots || allowedRoots());
  } catch (error) {
    return {schema: RESULT_SCHEMA, ok: false, connector: "doql", error: error.message};
  }

  const args = ["-f", resolved, "topology"];
  if (mainDomain) args.push("--main-domain", mainDomain);
  const result = runner(doqlBin, args, {
    encoding: "utf8",
    timeout: timeoutMs,
    maxBuffer: 1024 * 1024,
    shell: false,
  });
  if (result.error) {
    const code = result.error.code === "ENOENT" ? "doql_runtime_unavailable" : `doql_runtime_error:${result.error.message}`;
    return {schema: RESULT_SCHEMA, ok: false, connector: "doql", error: code};
  }

  let topology;
  try {
    topology = JSON.parse(String(result.stdout || ""));
  } catch {
    return {schema: RESULT_SCHEMA, ok: false, connector: "doql", error: "doql_runtime_invalid_json"};
  }
  if (topology.schema !== TOPOLOGY_SCHEMA || !Array.isArray(topology.sites)) {
    return {schema: RESULT_SCHEMA, ok: false, connector: "doql", error: "doql_runtime_schema_mismatch"};
  }
  const ok = result.status === 0 && topology.ok === true;
  return {
    schema: RESULT_SCHEMA,
    ok,
    connector: "doql",
    topology,
    error: ok ? undefined : "doql_topology_invalid",
  };
}

export function bindings() {
  return {
    version: "urirun.bindings.v2",
    bindings: {
      [ROUTE]: {
        adapter: "argv-template",
        argv: ["urirun-connector-doql", "topology", "--file", "{file}", "--main-domain", "{main_domain}"],
        inputSchema: {
          type: "object",
          additionalProperties: false,
          properties: {
            file: {type: "string", title: "DOQL topology file"},
            main_domain: {type: "string", default: "", title: "Subscription main domain"}
          },
          required: ["file"]
        },
        kind: "query",
        meta: {connector: "doql", label: "Parse canonical DOQL site topology"},
        uri: ROUTE
      }
    }
  };
}

export async function main(argv = process.argv.slice(2)) {
  const command = argv[0] || "";
  if (command === "bindings") return emit(bindings());
  if (command === "manifest") return emit(JSON.parse(fs.readFileSync(path.join(HERE, "connector.manifest.json"), "utf8")));
  if (command === "topology") {
    const output = parseTopology({file: flag(argv, "file"), mainDomain: flag(argv, "main-domain")});
    emit(output);
    process.exitCode = output.ok ? 0 : 1;
    return;
  }
  process.stderr.write("usage: urirun-connector-doql {topology|bindings|manifest}\n");
  process.exitCode = 2;
}

if (path.resolve(process.argv[1] || "") === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    emit({schema: RESULT_SCHEMA, ok: false, connector: "doql", error: error.message});
    process.exitCode = 2;
  });
}

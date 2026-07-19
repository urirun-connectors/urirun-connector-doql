import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {RESULT_SCHEMA, ROUTE, bindings, parseTopology, resolveTopologyFile} from "./cli.mjs";

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "doql-connector-"));
  const file = path.join(root, "topology.doql.less");
  fs.writeFileSync(file, 'site[domain="example.com"] { source: www; }');
  return {root: fs.realpathSync(root), file: fs.realpathSync(file)};
}

test("bindings expose the read-only canonical topology route", () => {
  const binding = bindings().bindings[ROUTE];
  assert.equal(binding.kind, "query");
  assert.equal(binding.inputSchema.additionalProperties, false);
  assert.deepEqual(binding.inputSchema.required, ["file"]);
});

test("canonical runtime result is returned as typed connector output", () => {
  const {root, file} = fixture();
  const runner = (_bin, args, options) => {
    assert.equal(options.shell, false);
    assert.deepEqual(args, ["-f", file, "topology", "--main-domain", "example.com"]);
    return {status: 0, stdout: JSON.stringify({schema: "doql.site-topology/v1", ok: true, sites: [{domain: "example.com"}]})};
  };
  const output = parseTopology({file, mainDomain: "example.com", roots: [root], runner});
  assert.equal(output.schema, RESULT_SCHEMA);
  assert.equal(output.ok, true);
  assert.equal(output.topology.sites[0].domain, "example.com");
});

test("path outside the configured roots is rejected before runtime invocation", () => {
  const first = fixture();
  const second = fixture();
  assert.throws(() => resolveTopologyFile(second.file, [first.root]), /outside_allowed_roots/);
  const output = parseTopology({file: second.file, roots: [first.root], runner: () => assert.fail("runner called")});
  assert.equal(output.ok, false);
  assert.equal(output.error, "doql_topology_path_outside_allowed_roots");
});

test("missing canonical DOQL runtime produces a typed failure", () => {
  const {root, file} = fixture();
  const error = Object.assign(new Error("missing"), {code: "ENOENT"});
  const output = parseTopology({file, roots: [root], runner: () => ({error})});
  assert.equal(output.ok, false);
  assert.equal(output.error, "doql_runtime_unavailable");
});

test("invalid JSON and invalid topology never pass", () => {
  const {root, file} = fixture();
  const invalidJson = parseTopology({file, roots: [root], runner: () => ({status: 0, stdout: "banner"})});
  assert.equal(invalidJson.error, "doql_runtime_invalid_json");
  const invalidTopology = parseTopology({file, roots: [root], runner: () => ({status: 1, stdout: JSON.stringify({schema: "doql.site-topology/v1", ok: false, sites: [], diagnostics: [{severity: "error"}]})})});
  assert.equal(invalidTopology.ok, false);
  assert.equal(invalidTopology.error, "doql_topology_invalid");
});

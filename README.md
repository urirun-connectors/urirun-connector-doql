# urirun-connector-doql

Read-only URI connector for the canonical DOQL runtime.

Route:

```text
doql://runtime/site-topology/query/parse
```

The connector invokes `doql topology` with `shell: false`. Files must be under
one of the roots in `DOQL_ALLOWED_ROOTS` (separated with the platform path
delimiter). The default scope is the current working directory.

```bash
DOQL_ALLOWED_ROOTS=/workspace DOQL_BIN=doql \
  node cli.mjs topology --file /workspace/config/site-topology.doql.less \
  --main-domain example.com
```

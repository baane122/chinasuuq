import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";

// Node 22's --check does not type-strip TypeScript reliably.
// Use the project's lockfile-pinned TS parser; no remote imports executed.
const parse = (name, source) => ts.createSourceFile(name, source,
  ts.ScriptTarget.Latest, true).parseDiagnostics;
if (!parse("negative-control.ts","type Broken = {").length ||
    parse("positive-control.ts","type Provider = 'api' | 'worker';").length) {
  throw new Error("TypeScript parser controls failed");
}
const root = "apps/web/supabase/functions";
const files = [];
function walk(dir) {
  for (const e of readdirSync(dir,{withFileTypes:true})) {
    const path=join(dir,e.name);
    if (e.isDirectory() && !e.name.startsWith(".") && e.name !== "node_modules") walk(path);
    else if (e.isFile() && /\.(?:ts|tsx|mts|cts)$/.test(e.name)) files.push(path);
  }
}
walk(root);
if (files.length < 10) throw new Error("Expected at least 10 Edge sources");
let failures=0;
for (const file of files) {
  const source=readFileSync(file,"utf8");
  const diagnostics=parse(file,source);
  if (diagnostics.length) {
    failures+=diagnostics.length;
    console.error(ts.formatDiagnosticsWithColorAndContext(diagnostics,{
      getCurrentDirectory:()=>process.cwd(),
      getCanonicalFileName:f=>f,
      getNewLine:()=> "\n",
    }));
  }
}
if (failures) process.exitCode=1;
else console.log(`Edge TypeScript syntax OK (${files.length} files), positive and negative controls passed.`);

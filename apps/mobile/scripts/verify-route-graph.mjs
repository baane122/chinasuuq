// Run with node scripts/verify-route-graph.mjs. This is a static check, not a
// device test. Trace component imports and Expo links from the launch route.
// A Stack.Screen registration alone is not evidence that a screen is usable.
import { readdirSync, readFileSync } from "node:fs";
import { posix as path } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = fileURLToPath(new URL("../", import.meta.url));
const files = ["app", "src"].flatMap(dir => readdirSync(root + dir, { recursive: true })
  .filter(file => /(?<!\.d)\.tsx?$/.test(file)).map(file => dir + "/" + file.replaceAll("\\", "/")));
const graph = new Map(files.map(file => [file, new Set()]));
const screens = files.filter(file => file.startsWith("app/") && !file.endsWith("/_layout.tsx"));
const routes = new Map();
const errors = new Set();
const links = [];
const required = new Map();
const registered = new Set();
const hiddenTabs = new Set();
const plain = route => route.replace(/\/\([^/]+\)/g, "");
const trimIndex = route => route.replace(/\/index$/, "").replace(/\/$/, "") || "/";
const dynamic = /^\[([^/]+)\]$/;

for (const file of screens) {
  const name = trimIndex(file.slice(3).replace(/\.tsx?$/, ""));
  for (const key of new Set([name, plain(name)])) {
    if (routes.has(key)) errors.add("Ambiguous Expo path " + key);
    routes.set(key, file);
  }
}

function unwrap(expr) {
  while (expr && (ts.isAsExpression(expr) || ts.isParenthesizedExpression(expr) || ts.isJsxExpression(expr))) expr = expr.expression;
  return expr;
}

function property(obj, name) {
  if (!obj || !ts.isObjectLiteralExpression(obj)) return;
  return obj.properties.find(p => p.name?.text === name)?.initializer;
}

for (const file of files) {
  const tree = ts.createSourceFile(file, readFileSync(root + file, "utf8"), ts.ScriptTarget.Latest, true);
  const edges = graph.get(file);
  const bindings = new Map();
  const position = node => file + ":" + (tree.getLineAndCharacterOfPosition(node.getStart()).line + 1);
  const addLink = (value, keys = [], depth = 0) => {
    const node = unwrap(value);
    if (!node || node.kind === ts.SyntaxKind.NullKeyword) return;
    if (ts.isConditionalExpression(node)) {
      addLink(node.whenTrue, keys, depth);
      addLink(node.whenFalse, keys, depth);
    } else if (ts.isIdentifier(node) && bindings.has(node.text) && depth < 3) {
      addLink(bindings.get(node.text), keys, depth + 1);
    } else if (ts.isObjectLiteralExpression(node)) {
      const params = unwrap(property(node, "params"));
      addLink(property(node, "pathname"), params?.properties?.map(p => p.name?.text) ?? []);
    } else if (ts.isStringLiteralLike(node) || ts.isTemplateExpression(node)) {
      const href = ts.isTemplateExpression(node)
        ? node.head.text + node.templateSpans.map(span => ":value" + span.literal.text).join("") : node.text;
      if (/^https?:\/\//.test(href)) return;
      links.push({ file, href, keys, source: position(node) });
    } else if (!(ts.isPropertyAccessExpression(node) && node.name.text === "route")) {
      errors.add(position(node) + " cannot statically verify " + node.getText());
    }
  };

  function visit(node) {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      const specifier = node.moduleSpecifier?.text;
      if (specifier?.startsWith(".") || specifier?.startsWith("@/")) {
        const base = specifier.startsWith("@/") ? "src/" + specifier.slice(2) : path.join(path.dirname(file), specifier);
        const target = [".ts", ".tsx", "/index.ts", "/index.tsx"].map(ext => base + ext).find(name => graph.has(name));
        if (target) edges.add(target);
      }
    }
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      bindings.set(node.name.text, node.initializer);
    }
    if (ts.isBindingElement(node) && node.name.getText() === "fallback" && node.initializer) {
      bindings.set("fallback", node.initializer);
    }
    // Account rows and home banners dispatch their route via a list item.
    if (ts.isPropertyAssignment(node) && node.name.text === "route") addLink(node.initializer);
    if (ts.isCallExpression(node)) {
      const name = node.expression.getText();
      if (/^router\.(push|replace|navigate|dismissTo)$/.test(name)) addLink(node.arguments[0]);
      if (name === "useLocalSearchParams") {
        const type = node.typeArguments?.[0];
        if (type && ts.isTypeLiteralNode(type)) {
          required.set(file, type.members.filter(member => !member.questionToken).map(member => member.name.text));
        }
      }
    }
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = node.tagName.getText();
      const attr = name => node.attributes.properties.find(p => p.name?.text === name)?.initializer;
      if (tag === "Link" || tag === "Redirect") addLink(attr("href"));
      if (tag === "BackButton" || tag === "ScreenHeader") {
        const fallback = attr("fallback");
        if (fallback && ts.isStringLiteral(fallback)) addLink(fallback);
      }
      if (tag === "Stack.Screen" || tag === "Tabs.Screen") {
        const name = unwrap(attr("name"))?.text;
        if (name) {
          const child = path.join(path.dirname(file), name);
          const target = [child + ".tsx", child + "/_layout.tsx"].find(key => graph.has(key));
          if (!target) errors.add(position(node) + " unknown registered screen " + name);
          else {
            if (registered.has(target)) errors.add(position(node) + " duplicate registration " + name);
            registered.add(target);
            if (tag === "Tabs.Screen") {
              const options = unwrap(attr("options"));
              // Expo Router 58 redirects hidden routes back to the first tab.
              // A hidden tab bar button alone still permits in-app navigation.
              const disabled = unwrap(property(options, "href"))?.kind === ts.SyntaxKind.NullKeyword ||
                unwrap(property(options, "hidden"))?.kind === ts.SyntaxKind.TrueKeyword;
              if (disabled) hiddenTabs.add(target);
              else edges.add(target);
            }
          }
        }
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(tree);
}

for (const { file, href, keys, source } of links) {
  const [raw, query] = href.split(/[?#]/);
  const pathname = trimIndex(raw);
  const supplied = new Set([...keys, ...new URLSearchParams(query).keys()]);
  let target = routes.get(pathname);
  if (!target) {
    const parts = pathname.split("/");
    for (const [route, candidate] of routes) {
      const segments = route.split("/");
      if (parts.length !== segments.length || !segments.every((s, i) => s === parts[i] || (dynamic.test(s) && parts[i]))) continue;
      target = candidate;
      segments.forEach(s => { if (dynamic.test(s)) supplied.add(s.match(dynamic)[1]); });
      break;
    }
  }
  if (!target) {
    errors.add(source + " missing screen " + href);
    continue;
  }
  if (hiddenTabs.has(target)) errors.add(source + " navigates to hidden tab " + href);
  graph.get(file).add(target);
  const routeKeys = Array.from(target.matchAll(/\[([^/]+)\]/g), match => match[1]);
  for (const key of [...routeKeys, ...(required.get(target) ?? [])]) {
    if (!supplied.has(key)) errors.add(source + " missing " + key + " for " + href);
  }
}

// Explicit external-only compatibility entry. Old bookmarks/notifications
// resolve through a thin redirect, never reintroduced into customer navigation.
const compatibility = "app/marketplace/[marketplace].tsx";
const shim = readFileSync(root + compatibility,"utf8");
if(!/<Redirect/.test(shim) || !/pathname: "\/search"/.test(shim) ||
    /import StaffMarketplaceBrowser|react-native-webview|<WebView/.test(shim)) {
  errors.add("Marketplace compatibility must be a redirect-only external entry.");
}
if(links.some(link => link.href.startsWith("/marketplace/") && link.file !== compatibility)) {
  errors.add("Current app navigation still targets retired marketplace entry.");
}
// Launch, direct fallback and nested layouts are loaded by Expo itself.
const reachable = new Set(["app/index.tsx", "app/+not-found.tsx", compatibility]);
for (const file of reachable) {
  if (!graph.has(file)) { errors.add("Missing entry " + file); continue; }
  const layout = path.dirname(file) + "/_layout.tsx";
  if (graph.has(layout)) reachable.add(layout);
  for (const dest of graph.get(file)) reachable.add(dest);
}
for (const file of screens) {
  if (!reachable.has(file)) errors.add("No incoming navigation from the app: " + file);
}
console.log("Expo navigation:", screens.length, "screens,", registered.size, "registrations,", links.length, "link targets.");
for (const error of errors) console.error(error);
if (errors.size) process.exitCode = 1;

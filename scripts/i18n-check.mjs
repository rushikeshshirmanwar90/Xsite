// Lists the English text in the app that has no Hindi and Marathi yet.
//
//   npm run i18n:check
//
// Free and offline: it only reads the code. Add what it lists to a file in
// i18n/strings, or paste the list to Claude and ask for the translations.
// Text missing from the dictionary shows in English, so nothing breaks.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { STRINGS, UNIT_WORDS } from '../i18n/strings/index.ts';
import { createTranslator } from '../i18n/translate.ts';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const translate = createTranslator(STRINGS, UNIT_WORDS);

// Kept in English on purpose: names, short forms, units, codes and samples
const KEEP = new Set(
  fs.readFileSync(path.join(ROOT, 'i18n/keep-english.txt'), 'utf8').split('\n').map((l) => l.trim().toLowerCase()).filter(Boolean),
);
// Reports and debug tools stay in English
const SKIP = /pdfReport|excelExport|costReportPdf|materialStockReport|paymentsReport|email|printPdf|PushNotificationSetup|NotificationPermissionFixer|ReportGenerator|contractorReport/i;

const TEXT_PROPS = /^(title|subtitle|label|placeholder|hint|caption|message|description|emptyTitle|emptyBody|accessibilityLabel|accessibilityHint|tabBarAccessibilityLabel|body|text|value|sub|detail|heading|desc|error)$/;
const TEXT_CALLS = /^(tr|toast(\.\w+)?|Alert\.(alert|prompt)|signalError|signalSuccess|set\w*Error)$/;

/** Every file the app's screens reach. */
function appFiles() {
  const seen = new Set();
  const resolve = (from, spec) => {
    const base = spec.startsWith('@/') ? path.join(ROOT, spec.slice(2)) : spec.startsWith('.') ? path.resolve(path.dirname(from), spec) : null;
    return base && ['', '.tsx', '.ts', '/index.tsx', '/index.ts'].map((e) => base + e).find((f) => /\.tsx?$/.test(f) && fs.existsSync(f) && fs.statSync(f).isFile());
  };
  const visit = (file) => {
    if (!file || seen.has(file) || file.includes(`${path.sep}i18n${path.sep}`)) return;
    seen.add(file);
    for (const m of fs.readFileSync(file, 'utf8').matchAll(/(?:from|import|require\(|import\()\s*['"]([^'"]+)['"]/g)) visit(resolve(file, m[1]));
  };
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!entry.name.startsWith('_')) walk(full);
      } else if (/\.tsx?$/.test(entry.name)) visit(full);
    }
  };
  walk(path.join(ROOT, 'app'));
  return [...seen].filter((f) => !SKIP.test(f));
}

const MAX_WORDINGS = 8;
const join = (a, b) => a.flatMap((x) => b.map((y) => x + y)).slice(0, MAX_WORDINGS);

/** The wordings an expression can produce, with {0} for each part known only while the app runs. */
function wordings(node) {
  if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isNonNullExpression(node)) return wordings(node.expression);
  if (ts.isJsxExpression(node)) return node.expression ? wordings(node.expression) : [''];
  if (ts.isStringLiteralLike(node) || ts.isNumericLiteral(node)) return [node.text];
  if (ts.isTemplateExpression(node)) {
    return node.templateSpans.reduce((all, span) => join(join(all, wordings(span.expression)), [span.literal.text]), [node.head.text]);
  }
  if (ts.isConditionalExpression(node)) return [...wordings(node.whenTrue), ...wordings(node.whenFalse)];
  if (ts.isBinaryExpression(node)) {
    const op = node.operatorToken.kind;
    if (op === ts.SyntaxKind.PlusToken) return join(wordings(node.left), wordings(node.right));
    if (op === ts.SyntaxKind.AmpersandAmpersandToken) return ['', ...wordings(node.right)];
    if (op === ts.SyntaxKind.BarBarToken || op === ts.SyntaxKind.QuestionQuestionToken) return [...wordings(node.left), ...wordings(node.right)];
  }
  return ['{}'];
}

const ENTITIES = { '&apos;': "'", '&#39;': "'", '&quot;': '"', '&amp;': '&', '&nbsp;': ' ', '&rsquo;': '’', '&ldquo;': '“', '&rdquo;': '”', '&middot;': '·' };
const jsxText = (raw) =>
  raw
    .split('\n')
    .map((line, i, all) => (i ? line.trimStart() : line).replace(i < all.length - 1 ? /\s+$/ : /$^/, ''))
    .filter(Boolean)
    .join(' ')
    .replace(/&[#\w]+;/g, (e) => ENTITIES[e] ?? e);

const missing = new Map();
let checked = 0;

function check(text, file, line) {
  let slot = 0;
  const shown = text.replace(/\s+/g, ' ').trim().replace(/\{\}/g, () => `{${slot++}}`);
  const words = shown.replace(/\{\d+\}/g, '');
  if (!/[A-Za-z]{2}/.test(words) || KEEP.has(shown.toLowerCase())) return;
  if (/^[\w-]+([./_][\w-]+)+$/.test(shown) || /^#|^https?:|@\w+\.\w/.test(shown)) return;
  checked++;
  // Stand-ins the dictionary can't contain, so only the wording itself is looked up
  const translated = ['Zq7', '7'].some((standIn) => {
    const sample = shown.replace(/\{\d+\}/g, standIn);
    return translate(sample, 'hi') !== sample;
  });
  if (!translated && !missing.has(shown)) missing.set(shown, `${path.relative(ROOT, file)}:${line}`);
}

for (const file of appFiles()) {
  const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const report = (node, texts) => {
    const line = source.getLineAndCharacterOfPosition(node.getStart()).line + 1;
    texts.forEach((t) => check(t, file, line));
  };
  const visit = (node) => {
    if (ts.isJsxElement(node) && /^(Animated\.)?Text$/.test(node.openingElement.tagName.getText()) && !/translate=\{false\}/.test(node.openingElement.getText())) {
      report(node, node.children.reduce((all, c) => join(all, ts.isJsxText(c) ? [jsxText(c.text)] : ts.isJsxExpression(c) ? wordings(c) : ['{}']), ['']));
    } else if (ts.isJsxAttribute(node) && node.initializer && TEXT_PROPS.test(node.name.getText())) {
      report(node, wordings(node.initializer));
    } else if (ts.isPropertyAssignment(node) && TEXT_PROPS.test(node.name.getText()) && ts.isStringLiteralLike(node.initializer) && /^[A-Z]/.test(node.initializer.text)) {
      report(node, wordings(node.initializer));
    } else if (ts.isCallExpression(node) && TEXT_CALLS.test(node.expression.getText())) {
      node.arguments.slice(0, 2).filter((a) => !ts.isArrayLiteralExpression(a) && !ts.isObjectLiteralExpression(a) && !ts.isArrowFunction(a)).forEach((a) => report(a, wordings(a)));
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
}

if (!missing.size) {
  console.log(`All ${checked} texts have Hindi and Marathi.`);
} else {
  for (const [text, where] of missing) console.log(`${text}\n    ${where}`);
  console.log(`\n${missing.size} of ${checked} texts are not translated yet.`);
}

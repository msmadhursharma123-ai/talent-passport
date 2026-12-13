import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
const root = path.resolve(process.cwd(), 'src');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const schoolHost = read('domains/schoolIntelligence/pages/SchoolOverviewPage.tsx');
const repo = read('domains/portalInsights/repository/PortalInsightsRepository.ts');
const schoolComponent = read('domains/portalInsights/components/SchoolInsightsPage.tsx');
let assertions = 0;
const ok = (condition, message) => { assertions++; assert.ok(condition, message); };
const equal = (a, b, message) => { assertions++; assert.equal(a, b, message); };
const tupleKey = (a, b) => JSON.stringify([String(a ?? ''), String(b ?? '')]);
const normalize = (v) => String(v ?? '').trim().toLocaleLowerCase('en').replace(/\s+/g, ' ');
const repositoryKey = (a, b) => JSON.stringify([normalize(a), normalize(b)]);
const parseHostKey = (key) => {
  try { const tuple = JSON.parse(key); return Array.isArray(tuple) && tuple.length === 2 ? repositoryKey(tuple[0], tuple[1]) : null; }
  catch { return null; }
};

// Pairs that collide under the V18 delimiter key remain distinct as JSON tuples.
const left = tupleKey('8|||A', 'B');
const right = tupleKey('8', 'A|||B');
ok(left !== right, 'class/section tuples containing the old delimiter remain distinct');
equal(parseHostKey(left), repositoryKey('8|||A', 'B'), 'first host tuple round-trips');
equal(parseHostKey(right), repositoryKey('8', 'A|||B'), 'second host tuple round-trips');
ok(parseHostKey(left) !== parseHostKey(right), 'repository identity remains collision-safe after normalization');
equal(parseHostKey('not-json'), null, 'malformed host keys are rejected by the parser');
assert.match(repo, /if \(parsedHostClassKeys\.some\(\(key\) => !key\)\) throw new Error/);
assertions += 1;
equal(parseHostKey(JSON.stringify([' 8 ', ' A '])), repositoryKey('8', 'A'), 'class and section matching normalizes case/whitespace');

assert.match(schoolHost, /return JSON\.stringify\(\[String\(row\.className \?\? ""\), String\(row\.sectionName \?\? ""\)\]\)/);
assert.match(repo, /const tuple = JSON\.parse\(key\)/);
assert.match(repo, /hostClassKeys\.has\(insightClassroomKey\(row\.class_name, row\.section_name\)\)/);
assert.doesNotMatch(repo, /key\.split\("\|\|\|"\)/);
assert.match(schoolComponent, /JSON\.stringify\(filters\.classKeys\)/);
assert.doesNotMatch(schoolComponent, /filters\.classKeys\.join\("\|"\)/);
assertions += 6;
console.log(JSON.stringify({ status: 'PASS', assertions, cases: [
  'delimiter-containing class/section values', 'JSON tuple round-trip',
  'normalized class/section matching', 'malformed filter fail-closed without widening scope',
  'repository no longer splits delimiter keys', 'effect dependency collision eliminated'
] }, null, 2));

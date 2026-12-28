// Build check: the site builds with zero records and with the three fixture records, a record page
// links to its source and shows the summary, and a raw HTML tag in a summary renders as text.
// Analyses: the fixture mesh renders its own page, is badged in the feed, and its text is escaped.
import { execFileSync } from "node:child_process";
import vm from "node:vm";
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { rowGrainRows, partyOf, ftcMoney, ftcRows, ftcCompare } from "../src/lib/ledger-rows.js";
import { firstSentence } from "../src/lib/text.js";
import { statusOf, daOfDocket, EXPIRING_DAYS, NO_MODELS_SENTINEL } from "../src/lib/approvals-status.js";

const root = path.resolve(import.meta.dirname, "..");
function build(recordsDir, analysesDir, ledgerDir, out) {
  fs.rmSync(out, { recursive: true, force: true });
  execFileSync("npx", ["eleventy", "--quiet"], { cwd: root, stdio: "inherit",
    env: { ...process.env, RECORDS_DIR: recordsDir, ANALYSES_DIR: analysesDir, LEDGER_DIR: ledgerDir, OUTPUT_DIR: out } });
}
const outEmpty = path.join(root, "tests/_out/empty");
const outFix = path.join(root, "tests/_out/fixtures");
const empty = path.join(root, "tests/_out/no-records");
const noAnalyses = path.join(root, "tests/_out/no-analyses");
const noLedger = path.join(root, "tests/_out/no-ledger");
fs.mkdirSync(empty, { recursive: true });

build(empty, noAnalyses, noLedger, outEmpty);
const home = fs.readFileSync(path.join(outEmpty, "index.html"), "utf8");
assert.match(home, /No records yet/);
assert.ok(fs.existsSync(path.join(outEmpty, "feed.xml")), "feed.xml with zero records");
assert.equal(fs.readFileSync(path.join(outEmpty, "_redirects"), "utf8").trim(), "", "no redirects with zero records");
// A real 404 page: without 404.html, Cloudflare Pages serves the homepage (200) for every missing path.
assert.match(fs.readFileSync(path.join(outEmpty, "404.html"), "utf8"), /Not in the file/, "404 page builds with zero records");
assert.ok(fs.existsSync(path.join(outEmpty, "by/list/index.html")), "list hub with zero records");
// The ledger page builds even with no ledger published, showing the not-yet-published state.
const ledgerEmpty = fs.readFileSync(path.join(outEmpty, "analyses/supply-chain-watch-lists/index.html"), "utf8");
assert.match(ledgerEmpty, /has not been published yet/, "ledger page has an empty state");

build(path.join(root, "tests/fixtures/records"), path.join(root, "tests/fixtures/analyses"),
      path.join(root, "tests/fixtures/ledger"), outFix);
const page = fs.readFileSync(path.join(outFix, "records/2026-01-01-fixture-order-aaaaaa/index.html"), "utf8");
assert.match(page, /https:\/\/example\.org\/order\.pdf/, "links to the source URL");
assert.match(page, /barring untrusted labs/, "shows the summary");
assert.match(page, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/, "raw HTML in a summary is escaped");
assert.doesNotMatch(page, /<script>alert/, "raw HTML in a summary is not markup");
assert.match(page, /&lt;b&gt;bold&lt;\/b&gt; in the title/, "raw HTML in a title is escaped");
// Stored copies live on R2 only: none is built into the site (also keeps every file under Pages' 25 MiB cap).
assert.ok(!fs.existsSync(path.join(outFix, "records/2026-01-01-fixture-order-aaaaaa/source.pdf")), "stored copy is not built into the site");
assert.ok(fs.existsSync(path.join(outFix, "records/2026-01-01-fixture-order-aaaaaa/meta.json")), "record meta.json is still published");
for (const dir of fs.readdirSync(path.join(outFix, "records"))) {
  for (const f of fs.readdirSync(path.join(outFix, "records", dir))) assert.ok(!f.startsWith("source."), `no source.* in the build: ${dir}/${f}`);
}
assert.ok(fs.existsSync(path.join(outFix, "ledger/ledger.json")), "ledger.json is published");
assert.ok(!fs.existsSync(path.join(outFix, "ledger/archive")), "ledger archives are not built into the site");
// Stored copies on R2: the record links its copy_url; a record without one falls back to the repo copy.
assert.match(page, /href="https:\/\/docs\.natsecnoir\.com\/records\/2026-01-01-fixture-order-aaaaaa\/source-0123abcd\.pdf">Stored copy</, "stored copy links its R2 URL");
assert.doesNotMatch(page, /href="\/records\/2026-01-01-fixture-order-aaaaaa\/source\.pdf"/, "no repo-copy link when R2 has it");
const noCopy = fs.readFileSync(path.join(outFix, "records/2025-11-15-fixture-notice-bbbbbb/index.html"), "utf8");
assert.doesNotMatch(noCopy, /Stored copy/, "a record without a public copy shows no stored-copy link");
// _redirects (Cloudflare Pages) sends old repo paths to R2: one rule per uploaded copy and per archive, nothing else.
const redirects = fs.readFileSync(path.join(outFix, "_redirects"), "utf8").trim().split("\n");
const copyRules = redirects.filter((l) => l.startsWith("/records/"));
assert.equal(copyRules.length, fs.readdirSync(path.join(root, "tests/fixtures/records")).filter((id) => {
  const m = JSON.parse(fs.readFileSync(path.join(root, "tests/fixtures/records", id, "meta.json"), "utf8"));
  return m.status === "approved" && m.source_copy_public && m.copy_url;
}).length, "one redirect per uploaded copy");
assert.deepEqual(redirects.filter((l) => !l.startsWith("/records/")).concat(copyRules.filter((l) => l.includes("fixture-order-aaaaaa"))), [
  "/ledger/archive/2026-06-01.html https://docs.natsecnoir.com/ledger/archive/2026-06-01-aaaa0001.html 301",
  "/ledger/archive/2026-09-12.html https://docs.natsecnoir.com/ledger/archive/2026-09-12-bbbb0002.html 301",
  "/records/2026-01-01-fixture-order-aaaaaa/source.pdf https://docs.natsecnoir.com/records/2026-01-01-fixture-order-aaaaaa/source-0123abcd.pdf 301",
], "redirects map old copy and archive paths to R2");
assert.ok(!fs.existsSync(path.join(outFix, "records/2025-06-01-fixture-draft-cccccc")), "a non-approved folder is not rendered");
const feedIdx = fs.readFileSync(path.join(outFix, "index.html"), "utf8");
assert.ok(feedIdx.indexOf("fixture-order-aaaaaa") < feedIdx.indexOf("fixture-notice-bbbbbb"), "feed is newest first");
// Tag chips (filter.js): every feed item carries its tags as JSON so the page can AND-filter by several.
assert.match(feedIdx, /data-tagchips/, "front page has the tag-chip container");
const unq = (h) => h.replace(/&quot;/g, '"').replace(/&#34;/g, '"');
assert.match(unq(feedIdx), /data-lists="\[\{"slug":"covered-list","label":"Covered List"\},\{"slug":"bad-labs","label":"Bad Labs"\}\]"[^>]*>[\s\S]*?fixture-order-aaaaaa/, "a feed row carries its tags as data-lists JSON");
const litIdx = unq(fs.readFileSync(path.join(outFix, "by/list/litigation/index.html"), "utf8"));
assert.match(litIdx, /data-tagchips/, "list pages have the tag-chip container");
assert.match(litIdx, /data-lists="\[\{"slug":"cfius","label":"CFIUS"\},\{"slug":"litigation","label":"Litigation"\}\]"/, "a two-tag record keeps both tags on a list page");
assert.match(fs.readFileSync(path.join(root, "src/js/filter.js"), "utf8"), /tags\.every\(/, "selected tags are ANDed");
const feed = fs.readFileSync(path.join(outFix, "feed.xml"), "utf8");
assert.match(feed, /<item>/, "feed has items");
assert.ok(fs.existsSync(path.join(outFix, "by/list/covered-list/index.html")), "list index page");
assert.ok(fs.existsSync(path.join(outFix, "by/agency/fcc/index.html")), "agency index page");

const analysis = fs.readFileSync(path.join(outFix, "analyses/fixture-analysis/index.html"), "utf8");
assert.match(analysis, /Fixture Analysis/, "analysis page renders its title");
assert.match(analysis, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/, "raw HTML in entry text is escaped");
assert.match(analysis, /href="https:\/\/example\.org\/da-26-0\.pdf#page=3"/, "citation links to the page anchor");
assert.match(analysis, /A fixture footnote/, "footnotes render");
assert.ok(fs.existsSync(path.join(outFix, "analyses/fixture-analysis/mesh.json")), "mesh.json is published beside the page");
assert.match(feedIdx, /class="item[^"]*analysis"[\s\S]*?<span class="type">Analysis<\/span>[\s\S]*?href="\/analyses\/fixture-analysis\/"/, "analysis is badged in the feed");
assert.ok(feedIdx.indexOf("fixture-analysis") < feedIdx.indexOf("fixture-notice-bbbbbb"), "analysis interleaves by date");

// FCC national-security orders (U11a): Federal Register panel, erratum notice, linked records, label.
{
  const rd = (id) => fs.readFileSync(path.join(outFix, `records/${id}/index.html`), "utf8");
  const fcc = rd("2025-02-01-fix-fcc-order-ffcc01");
  assert.match(fcc, /<section class="frpanel"/, "tagged record shows the Federal Register panel");
  assert.match(fcc, /Effective 2026-07-08/, "final rule shows its effective date");
  assert.match(fcc, /some provisions take effect later/, "partial effectiveness is noted");
  assert.match(fcc, /Final rule published <span class="mono">2026-06-09<\/span>/, "a rule without an effective date falls back to its publication date");
  assert.match(fcc, /Comments due 2999-01-15 · replies due 2999-02-14/, "open proposal shows both deadlines");
  assert.match(fcc, /data-until="2999-02-14"/, "open proposal carries its last deadline for the client flip");
  assert.match(fcc, /<span class="open mono" hidden>Comments due 2020-02-15[^<]*<\/span><span class="closed mono">Comment period closed/, "past proposal renders closed at build time");
  for (const u of ["2026-10001", "2026-10002", "2026-10003", "2020-10004"])
    assert.match(fcc, new RegExp(`href="https://www\\.federalregister\\.gov/d/${u}"`), `FR notice ${u} is linked`);
  assert.match(fcc, /FR notice · 91 FR 10001 ↗/, "citation rides with the FR link");
  assert.match(fcc, /checked 2026-03-01\./, "panel shows when the dates were last checked");
  assert.match(fcc, /<script src="\/js\/fr-panel\.js" defer>/, "client flip script loads when a proposal is shown");
  assert.match(fcc, /<p class="notice erratum">Erratum issued 2026-02-20/, "erratum notice with its date");
  assert.match(fcc, /href="https:\/\/docs\.fcc\.gov\/public\/attachments\/FCC-26-77A3\.pdf"/, "erratum is linked");
  assert.match(fcc, /<section class="linked">/, "editor-linked records section");
  assert.match(fcc, /href="\/records\/2026-01-01-fixture-order-aaaaaa\/"><span>[^<]*<\/span><span class="n mono">resolves the FNPRM in FCC 26-1<\/span>/, "linked record shows its stage");
  assert.doesNotMatch(fcc, /no-such-record/, "an unresolvable linked id is dropped");
  assert.match(fcc, /class="chip" href="\/by\/list\/fcc-natsec-order\/">FCC Orders</, "tag is labelled FCC Orders");
  assert.doesNotMatch(fcc, /Fcc natsec order/, "no fallback label");
  const back = rd("2026-01-01-fixture-order-aaaaaa");
  assert.match(back, /<section class="linked">/, "the target record links back");
  assert.match(back, /href="\/records\/2025-02-01-fix-fcc-order-ffcc01\/"><span>[^<]*<\/span><span class="n mono">linked from · resolves the FNPRM in FCC 26-1<\/span>/, "reverse link carries the stage");
  assert.doesNotMatch(back, /frpanel|notice erratum/, "an untagged record gets no panel or erratum");
  const pending = rd("2025-02-02-fix-fcc-pending-ffcc02");
  assert.match(pending, /Federal Register: pending/, "tagged record with no notice yet is pending");
  assert.doesNotMatch(pending, /fr-panel\.js/, "no client script without a proposal line");
  const notexp = rd("2025-02-03-fix-fcc-notexp-ffcc03");
  assert.match(notexp, /No Federal Register publication expected\./, "not_expected wins");
  assert.doesNotMatch(notexp, /Effective 2026/, "not_expected hides stray documents");
  const hub = fs.readFileSync(path.join(outFix, "by/list/fcc-natsec-order/index.html"), "utf8");
  assert.match(hub, /Commission-level FCC orders/, "list page carries the gloss");
  const notice = rd("2025-11-15-fixture-notice-bbbbbb");
  assert.doesNotMatch(notice, /frpanel|notice erratum|class="linked"/, "no leakage onto unrelated records");
}

// U11b structured reading view: a record with document.json renders numbered paragraphs, footnotes
// under each paragraph with marker and back links, a contents list, labelled parts, and the FCC PDF link.
{
  const doc = fs.readFileSync(path.join(outFix, "records/2025-03-01-fix-fcc-doc-ffcc04/text/index.html"), "utf8");
  assert.match(doc, /class="record fulltext structured"/, "structured view on a record with document.json");
  assert.match(doc, /<div class="db para" id="para-1">/, "paragraph 1 is anchored");
  assert.match(doc, /<a class="pn mono" href="#para-2"[^>]*>¶ 2<\/a>/, "paragraph 2 shows its number as a link");
  assert.match(doc, /R&amp;O\)\.<sup class="fnref"><a id="ref-fn-1" href="#fn-1">1<\/a><\/sup>/, "marker 1 links to its note in place");
  assert.match(doc, /today\.<sup class="fnref"><a id="ref-fn-2" href="#fn-2">2<\/a><\/sup>/, "a marker at the end of a paragraph links");
  assert.match(doc, /<li id="fn-1" value="1">Protecting Against National Security Threats[^<]*<a class="back" href="#ref-fn-1"/, "note 1 sits under its paragraph, number prefix stripped, with a back link");
  assert.match(doc, /section 15\.2123\) is covered/, "a marker glued to digits is left in the text");
  assert.match(doc, /<li id="fn-3" value="3">47 CFR 15\.212\. <a class="back" href="#para-2"/, "an unplaced marker's note links back to its paragraph");
  assert.match(doc, /&lt;covered&gt;/, "paragraph text is escaped");
  assert.doesNotMatch(doc, /<covered>/, "no raw markup from the Document");
  assert.match(doc, /<h2 class="partband" id="part-statement-brendan-carr">Statement of Brendan Carr<\/h2>/, "statement section is labelled");
  assert.match(doc, /<h2 class="partband" id="part-order">Order<\/h2>/, "order part is labelled");
  assert.doesNotMatch(doc, /part-synopsis/, "the untitled lead-in has no band");
  assert.match(doc, /<details class="toc" open>[\s\S]*href="#part-order"[\s\S]*href="#h1">I\. INTRODUCTION[\s\S]*href="#h2">A\. Modular Transmitters[\s\S]*href="#part-statement-brendan-carr"/, "contents lists parts and headings in order");
  assert.match(doc, /<span class="pgno mono">p\. 2<\/span>/, "source page marker where the page changes");
  assert.match(doc, /href="https:\/\/docs\.fcc\.gov\/public\/attachments\/FCC-25-90A1\.pdf">Official FCC PDF ↗/, "links the official FCC PDF");
  assert.match(doc, /2 numbered paragraphs, 4 footnotes/, "note line counts paragraphs and footnotes");
  assert.doesNotMatch(doc, /Page one text\./, "the page-text view is not rendered beside it");
  const rec = fs.readFileSync(path.join(outFix, "records/2025-03-01-fix-fcc-doc-ffcc04/index.html"), "utf8");
  assert.match(rec, /href="\/records\/2025-03-01-fix-fcc-doc-ffcc04\/text\/">Read the order · 2 pp\./, "record page says Read the order");
  const flat = fs.readFileSync(path.join(outFix, "records/2025-11-15-fixture-notice-bbbbbb/text/index.html"), "utf8");
  assert.doesNotMatch(flat, /structured|class="toc"/, "a record without document.json keeps the page view");
  assert.match(fs.readFileSync(path.join(outFix, "records/2025-11-15-fixture-notice-bbbbbb/index.html"), "utf8"), /Read the full text/, "and keeps its label");
}

// ---- Team Telecom agreements ledger (U5) ----
const tt = fs.readFileSync(path.join(outFix, "analyses/fixture-ledger/index.html"), "utf8");
const ttFlat = tt.replace(/\s+/g, " ");
// Each main row is bounded by its own </tr>; a lazy match stops before the following detail row.
const ttMainRows = tt.match(/<tr class="row"[\s\S]*?<\/tr>/g) || [];
// Slice one row's <tr class="row"> (main) by the record id in its Links cell.
function ttRow(id) {
  const at = tt.indexOf(`/records/${id}/`);
  assert.ok(at > 0, `row for ${id} is present`);
  const start = tt.lastIndexOf('<tr class="row"', at);
  return tt.slice(start, tt.indexOf("</tr>", at) + 5);
}
// The detail row immediately follows its main row.
function ttDetail(id) {
  const rowEnd = tt.indexOf("</tr>", tt.indexOf(`/records/${id}/`)) + 5;
  const ds = tt.indexOf('<tr class="detail"', rowEnd);
  return tt.slice(ds, tt.indexOf("</tr>", tt.indexOf("</td>", ds)) + 5);
}
assert.match(tt, /<table id="ledger" data-noun="agreements">/, "the row count names agreements, not entities");
// One <tr class="row"> per unfolded member: five rows (lumos, partial, gigsky-2022, ziply, newco).
assert.equal((tt.match(/<tr class="row/g) || []).length, 5, "one ledger row per unfolded member");

// AE1: a member with no overlay entry renders with its date, title, docket, record + PDF links, and
// a pending marker in each of the four analyst columns.
const newco = ttRow("2020-01-01-fix-loa-newco-aaaa01");
assert.match(newco, /2020-01-01/, "AE1 row shows the doc date");
assert.match(newco, /NewCo Letter of Agreement/, "AE1 row shows the record title as company");
assert.match(newco, /ISP-PDR-20200101-00001/, "AE1 row shows the docket");
assert.match(newco, /href="\/records\/2020-01-01-fix-loa-newco-aaaa01\/">record<\/a>/, "AE1 row links its record");
assert.match(newco, /href="https:\/\/docs\.natsecnoir\.com\/records\/2020-01-01-fix-loa-newco-aaaa01\/source-aaaa0100\.pdf"/, "AE1 row links its stored PDF");
assert.equal((newco.match(/class="pending"/g) || []).length, 4, "AE1 row shows four pending markers");
// The Company column shows the entity from a house-format title; other titles pass through unchanged.
assert.equal(partyOf("Plant Telephone Company — Letter of Agreement (Team Telecom)"), "Plant Telephone Company");
assert.equal(partyOf("PLCN - Google — National Security Agreement (Team Telecom, Docket SCL-LIC-20200827-00038)"), "PLCN - Google");
assert.equal(partyOf("Windstream — Mitigation Agreement (Team Telecom, Docket WC Docket No. 24-165)"), "Windstream");
assert.equal(partyOf("NewCo Letter of Agreement"), "NewCo Letter of Agreement");
assert.equal(partyOf(""), "");

// AE2: Gigsky is one parent row dated by the 2022 instrument, with a fold note and a history row for
// the 2017 instrument that links to its own record and PDF.
const gig = ttRow("2022-05-05-fix-gigsky-2022-bbbb02");
assert.match(gig, /2022-05-05/, "AE2 Gigsky row is dated by the newer instrument");
assert.match(gig.replace(/\s+/g, " "), /\+ 1 folded: superseded · GigSky \(2017 LOA\)/, "AE2 fold note names the superseded instrument");
assert.ok(tt.indexOf("2017-10-20-fix-gigsky-2017-cccc03") < 0 ? false : true);
const gigDetail = ttDetail("2022-05-05-fix-gigsky-2022-bbbb02").replace(/\s+/g, " ");
assert.match(gigDetail, /Instrument history/, "AE2 detail row has an instrument-history block");
assert.match(gigDetail, /superseded<\/span>GigSky \(2017 LOA\)/, "AE2 history tags the 2017 instrument superseded");
assert.match(gigDetail, /href="\/records\/2017-10-20-fix-gigsky-2017-cccc03\/">record<\/a>/, "AE2 history links the 2017 record");
assert.match(gigDetail, /href="https:\/\/docs\.natsecnoir\.com\/records\/2017-10-20-fix-gigsky-2017-cccc03\/source-cccc0300\.pdf"/, "AE2 history links the 2017 PDF");
// The folded 2017 instrument has no row of its own.
assert.ok(!ttMainRows.some((r) => r.includes("/records/2017-10-20-fix-gigsky-2017-cccc03/")), "the superseded 2017 instrument is not a standalone row");

// AE3: an overlay entry with fields and three terms lines renders its fields in the columns and
// three bullets in the detail; the currency stamp is the mesh last_changed, not the run date.
const lumos = ttRow("2024-06-01-fix-lumos-dddd04");
assert.match(lumos, /transfer of control/, "AE3 transaction type in its column");
assert.match(lumos, /DOJ · DHS · DoD/, "AE3 agencies joined in their column");
assert.match(lumos, /United States/, "AE3 country in its column");
assert.match(lumos, /3 bullets/, "AE3 terms cell shows the bullet count");
assert.doesNotMatch(lumos, /class="pending"/, "AE3 fully-extracted row shows no pending marker");
const lumosDetail = ttDetail("2024-06-01-fix-lumos-dddd04");
assert.equal((lumosDetail.match(/<li>/g) || []).length, 3, "AE3 detail row renders three term bullets");
assert.match(tt, /last accepted change 2026-02-15/, "R14 currency stamp is the mesh last_changed");
assert.doesNotMatch(tt, /last accepted change 2026-09-01/, "R14 stamp is not the mesh currency_date");

// R7 partial (revised 2026-11-07): a reviewed row shows its accepted fields, and a dash, not "pending",
// for each field the instrument did not state. "pending" is reserved for rows never reviewed (AE1 above).
const partial = ttRow("2023-01-01-fix-partial-gggg07");
assert.match(partial, /cable landing/, "R7 accepted transaction type renders");
assert.doesNotMatch(partial, /class="pending"/, "a reviewed row shows no pending marker");
assert.equal((partial.match(/<td>—<\/td>/g) || []).length, 3, "agencies, country and terms show a dash");
const partialDetail = partial + (tt.split(partial)[1] || "").split('<tr class="row"')[0];
assert.match(partialDetail, /No terms summary was extracted from this instrument\./, "detail says no terms were extracted");

// AE4: a record with only team-telecom does not appear, even though an overlay entry names its id.
assert.doesNotMatch(tt, /fix-teamonly-hhhh08/, "AE4 a non-member is absent even with an overlay entry");
assert.doesNotMatch(tt, /Should Not Render/, "AE4 the non-member's overlay label never renders");

// Companion: the Ziply row is dated by its own instrument with a companion history row for BCE.
const ziply = ttRow("2021-03-03-fix-ziply-eeee05");
assert.match(ziply, /2021-03-03/, "companion parent dated by its own instrument");
assert.match(ziply.replace(/\s+/g, " "), /\+ 1 folded: companion · BCE Holding Corporation/, "companion fold note");
const ziplyDetail = ttDetail("2021-03-03-fix-ziply-eeee05").replace(/\s+/g, " ");
assert.match(ziplyDetail, /companion<\/span>BCE Holding Corporation/, "companion history tags BCE companion");
assert.match(ziplyDetail, /href="\/records\/2019-11-21-fix-bce-ffff06\/">record<\/a>/, "companion history links the BCE record");

// Sort: rows are doc_date descending (lumos 2024 first, newco 2020 last).
assert.ok(tt.indexOf("2024-06-01-fix-lumos-dddd04") < tt.indexOf("2022-05-05-fix-gigsky-2022-bbbb02"), "rows are newest first");
assert.ok(tt.indexOf("2022-05-05-fix-gigsky-2022-bbbb02") < tt.indexOf("2020-01-01-fix-loa-newco-aaaa01"), "oldest unfolded row is last");

// Chain integrity: no member id appears in more than one row's chain and no row is dropped.
const foldedIds = ["2017-10-20-fix-gigsky-2017-cccc03", "2019-11-21-fix-bce-ffff06"];
for (const id of foldedIds) assert.ok(!ttMainRows.some((r) => r.includes(`/records/${id}/`)), `folded ${id} is not a top-level row`);

// Index: the ledger card shows its row count (5), not its overlay entry count (7).
const idx = fs.readFileSync(path.join(outFix, "analyses/index.html"), "utf8");
const card = idx.match(/href="\/analyses\/fixture-ledger\/"[\s\S]*?<\/a>/);
assert.ok(card, "the ledger has a card on the analyses index");
assert.match(card[0], /<span class="gn">5<\/span>/, "index card shows the row count, not the 7 overlay entries");

{
  const cases = [["Civil penalty of FIVE BILLION dollars ($5,000,000,000.00), payable", "$5B"],
    ["Civil penalty of two million two hundred and fifty thousand dollars ($2,250,000).", "$2.25M"],
    ["Civil penalty: $275,000,000.", "$275M"], ["Consumer redress of $7.8 million.", "$7.8M"],
    ["No money", "None"], ["Establish a data security program.", ""]];
  for (const [line, want] of cases) assert.equal(ftcMoney(line), want, line);
}
// FTC Links column: a proposed order is labelled so, after the complaint (editor 2026-12-25)
{
  const recs = [{ id: "c1", url: "/records/c1/", title: "X (complaint)", doc_date: "2026-01-01" },
                { id: "o1", url: "/records/o1/", title: "X", doc_date: "2026-02-01", copy: "https://r2.example/o1.pdf" }];
  const mesh = { entries: [{ key: "k", label: "X", text: "Do a thing.", fields: { documents: [
    { record_id: "c1", kind: "complaint", date: "2026-01-01", status: "current" },
    { record_id: "o1", kind: "order", date: "2026-02-01", stage: "proposed", status: "current" }] } }] };
  const row = ftcRows(mesh, recs).find((r) => r.id === "k");
  assert.deepEqual(row.links, [{ label: "complaint", record_url: "/records/c1/", pdf_url: "" },
                               { label: "proposed order", record_url: "/records/o1/", pdf_url: "https://r2.example/o1.pdf" }]);
}

// ---- FTC Privacy, Security & AI Orders (plans 2026-12-17-001, 2026-12-19-001): case grain ----
{
  const ftc = fs.readFileSync(path.join(outFix, "analyses/fixture-ftc/index.html"), "utf8");
  const main = (ftc.match(/<tr class="row[^"]*"[\s\S]*?<\/tr>/g) || []).map((r) => r.replace(/\s+/g, " "));
  const details = (ftc.match(/<tr class="detail"[\s\S]*?<\/tr>/g) || []).map((r) => r.replace(/\s+/g, " "));
  assert.equal(main.length, 4, "four published cases; the all-unpublished case is left off");
  assert.ok(!ftc.includes("Unpublished Co."), "a case with no mirrored Record is not shown");
  assert.ok(!ftc.includes("unpublished-zz9999"), "an unmirrored document is never linked");
  assert.ok(!ftc.includes("Conditional Approvals") && !ftc.includes("Docket / TT case"), "its own template, not another ledger's");
  for (const h of ["Date", "Company", "Forum", "Legal authority", "Topics", "Money", "Links"]) {
    assert.match(ftc, new RegExp(`<span class="lab">${h}</span>`), `column ${h}`);
  }
  assert.ok(!/<span class="lab">Order<\/span>/.test(ftc), "no Order column");
  const bh = main.find((r) => r.includes("BetterHelp"));
  const bhD = details[main.indexOf(bh)];
  assert.match(bh, /<td class="money">\$7\.8M<\/td>/, "Money column: the first line's figure, shortened");
  assert.match(main.find((r) => r.includes("Blackbaud")), /<td class="money">None<\/td>/, "\"No money\" shows None");
  assert.match(main.find((r) => r.includes("Lab Co.")), /<td class="money">—<\/td>/, "no figure in the first line: a dash");
  assert.ok(!/<span class="lab">What it requires<\/span>/.test(ftc) && !bh.includes("tcount"), "no What it requires column");
  assert.match(bhD, /<strong>What it requires<\/strong>\s*<ul><li>Monetary judgment of \$7,800,000\.<\/li><li>Do not share/, "the lines in the detail row, money first");
  assert.match(bh, /<td><a href="\/records\/2023-07-07-fix-ftc-order-ft0002\/">order<\/a><\/td>/, "Links: the current order, not the earlier analysis; no complaint, no complaint link");
  assert.match(main.find((r) => r.includes("Blackbaud")), /<td><a href="\/records\/2024-02-27-fix-ftc-analysis-ft0003\/">FTC analysis<\/a><\/td>/,
    "Links: no order in yet, the analysis stands in");
  assert.match(main.find((r) => r.includes("Lab Co.")),
    /<td><a href="\/records\/2025-06-01-fix-ftc-complaint-ft0005\/">complaint<\/a> · <a href="\/records\/2025-09-01-fix-ftc-release-ft0004\/">order<\/a><\/td>/,
    "Links: complaint, then order (editor 2026-12-25)");
  assert.match(bh, /FTC Act § 5 \(deception\); FTC Act § 5 \(unfairness\)/, "legal authority column");
  assert.ok(!bh.includes("foldnote"), "a final consent order carries no badge");
  assert.ok(!bhD.includes("source-note"), "a row read from the order carries no source note");
  assert.match(bhD, /<a href="\/records\/2023-07-07-fix-ftc-order-ft0002\/text\/#p2">Covered Information<\/a> · <span class="date">p\. 2<\/span>/,
    "a key definition links to its page once the order's text is public");
  assert.match(bhD, /earlier FTC analysis<\/span>[^<]*· <span class="date">2023-03-14/, "the superseded document is listed as earlier");
  assert.match(bhD, /cases-proceedings\/betterhelp/, "confirmed ftc.gov case link shown");
  const bb = main.find((r) => r.includes("Blackbaud"));
  const bbD = details[main.indexOf(bb)];
  assert.match(bb, /<span class="foldnote"><span class="b-proposed">Proposed<\/span> 2024-02-27 · comments by 2024-03-28<\/span>/, "Proposed under the company, with dates");
  const wt = main.find((r) => r.includes("Waiting Co."));
  assert.match(wt, /<span class="foldnote"><span class="b-awaiting">Final order awaiting upload<\/span> proposed 2022-03-01<\/span>/,
    "still proposed 180 days on: Final order awaiting upload, with its proposed date");
  assert.ok(!wt.includes("b-proposed") && !wt.includes("comments by"), "no Proposed badge once awaiting the final order");
  assert.match(bbD, /From the FTC(&#39;|')s analysis of the proposed order; the order(&#39;|')s text is not in yet\./, "analysis-only note");
  assert.match(bbD, /<a href="\/records\/2024-02-27-fix-ftc-analysis-ft0003\/">Covered Information<\/a>/, "no public text: the link goes to the record");
  assert.match(bbD, /variant of <a href="\/records\/2023-07-07-fix-ftc-order-ft0002\/text\/#p2">BetterHelp, Inc\. \(2023\)<\/a>/, "a variant names the earlier order, linked");
  const lab = main.find((r) => r.includes("Lab Co."));
  assert.match(lab, /class="row withdrawn"/);
  assert.match(lab, /b-withdrawn">Withdrawn<\/span> · <span class="b-vacated">Vacated<\/span>/, "Withdrawn and Vacated under the company");
  assert.match(lab, /FTC → 11th Cir\./, "forum with its appeal");
  assert.match(bb, /<td class="c-topics">Privacy · Security<\/td>/, "topics as plain text");
  assert.ok(!/class="chip"/.test(ftc), "no chips: search only, as on the Team Telecom table");
  assert.ok(!/stamp-note|methodology/.test(ftc), "only the opening paragraph of page copy");
  const csv = fs.readFileSync(path.join(outFix, "analyses/fixture-ftc/fixture-ftc.csv"), "utf8").trim().split("\n");
  assert.equal(csv.length, 5, "CSV: header plus the four shown cases");
  assert.match(csv[0], /^id,date,company,status,order_type,forum,legal_authority,money,topics,requires,requires_from,key_definitions,case_url,record_url$/);
  assert.ok(csv.some((l) => l.includes("Covered Information (p. 4) worded differently from BetterHelp, Inc. (2023)")), "CSV key definitions");
  const json = JSON.parse(fs.readFileSync(path.join(outFix, "analyses/fixture-ftc/fixture-ftc.json"), "utf8"));
  const jb = json.rows.find((r) => r.company === "Blackbaud, Inc.");
  assert.equal(jb.status, "proposed");
  assert.equal(jb.requires_from, "From the FTC's analysis of the proposed order");
  assert.deepEqual(jb.requires, ["No money", "Delete data it no longer needs.", "Maintain an information security program."]);
  assert.equal(json.rows.find((r) => r.company === "BetterHelp, Inc.").requires_from, "order");
  const card = fs.readFileSync(path.join(outFix, "analyses/index.html"), "utf8").match(/href="\/analyses\/fixture-ftc\/"[\s\S]*?<\/a>/);
  assert.ok(card, "the FTC ledger has a tile on the analyses index");
  assert.match(card[0], /<span class="gn">4<\/span>/, "the tile counts cases, not documents");
}

// ---- CFIUS presidential orders ledger (plan 2026-10-11-001, U4) ----
const ord = fs.readFileSync(path.join(outFix, "analyses/fixture-orders/index.html"), "utf8");
const ordMain = ord.match(/<tr class="row"[\s\S]*?<\/tr>/g) || [];
function ordRow(id) {
  const r = ordMain.find((x) => x.includes(`/records/${id}/`));
  assert.ok(r, `order row for ${id} is present`);
  return r.replace(/\s+/g, " ");
}
function ordDetail(id) {
  const rowEnd = ord.indexOf("</tr>", ord.indexOf(`/records/${id}/`)) + 5;
  const ds = ord.indexOf('<tr class="detail"', rowEnd);
  return ord.slice(ds, ord.indexOf("</tr>", ord.indexOf("</td>", ds)) + 5).replace(/\s+/g, " ");
}
// R1/AE5: rows are exactly the approved cfius records whose doc_type is "presidential order" (normalized),
// minus the folded companion: hiefo, nippon, suirui, broadcom (" Presidential  Order "), shiji, catic.
assert.equal(ordMain.length, 6, "one row per unfolded presidential order");
assert.ok(!ordMain.some((r) => r.includes("fix-complaint-suirui")), "a cfius complaint is not a row");
assert.ok(!ordMain.some((r) => r.includes("fix-eo-cfius")), "a cfius executive order is not a row");
assert.doesNotMatch(ord, /Should Not Render EO/, "a non-member's overlay entry never renders");
assert.ok(ordMain.some((r) => r.includes("fix-order-broadcom")), "doc_type matches after normalization");
// Sort: newest first; the 1990 order is last.
assert.ok(ord.indexOf("fix-order-hiefo") < ord.indexOf("fix-order-suirui"), "orders are newest first");
assert.ok(ordMain[ordMain.length - 1].includes("fix-order-catic"), "the 1990 order is the bottom row");
// Columns: fields, computed deadline, sourced status chip with a link.
const hiefo = ordRow("2025-10-02-fix-order-hiefo-oo0001");
assert.match(hiefo, /HieFo Corporation/, "acquirer renders");
assert.match(hiefo, /China/, "ultimate acquirer country renders");
assert.match(hiefo, /180 days \(2026-03-31\)/, "deadline shows days and the computed date");
assert.match(hiefo, /class="status s-pending-divestment">pending divestment<\/span>/, "status chip carries its value");
assert.match(hiefo, /source: <a href="https:\/\/home\.treasury\.gov\/fixture"/, "an http status source is a link");
assert.doesNotMatch(hiefo, /class="pending"/, "a fully reviewed row shows no pending marker");
// Companion fold (AE2): Nippon is one row, status amended, the June order folded beneath.
const nippon = ordRow("2025-01-03-fix-order-nippon-oo0002");
assert.match(nippon, /\+ 1 folded: companion · Order Amending the Nippon Steel Order/, "the amending order folds as a companion");
assert.match(nippon, />amended<\/span>/, "Nippon status is amended");
assert.ok(!ordMain.some((r) => r.includes("fix-order-nippon-amend")), "the amending order is not its own row");
// Extension + related (AE6): the extension replaces the shown date; related links only resolvable records.
const suirui = ordRow("2025-07-08-fix-order-suirui-oo0004");
assert.match(suirui, /120 days \(<s>2025-11-05<\/s> → 2026-01-05\)/, "an extension strikes the computed date");
assert.match(suirui, /extended · CFIUS extension \(fixture\)/, "the extension names its source");
assert.match(suirui, /parent: Suirui Group Co\., Ltd\./, "the controlling parent renders under the acquirer");
assert.doesNotMatch(suirui, /folded/, "a related record is not counted as folded");
const suiruiDetail = ordDetail("2025-07-08-fix-order-suirui-oo0004");
assert.match(suiruiDetail, /<span class="rel related">related<\/span>United States v\. Suirui — Complaint/, "related record listed in the detail");
assert.match(suiruiDetail, /href="\/records\/2025-10-20-fix-complaint-suirui-oo0005\/">record<\/a>/, "related record links its page");
assert.doesNotMatch(suiruiDetail, /no-such-record/, "an unresolvable related id is skipped, not a dead link");
// Stated date (1990), no deadline (Broadcom), nothing reviewed (Shiji).
assert.match(ordRow("1990-02-01-fix-order-catic-oo0006"), /by 1990-05-01/, "a date the order states renders as written");
assert.match(ordRow("1990-02-01-fix-order-catic-oo0006"), /<td>—<\/td>\s*<td>55 FR 3935/, "a row with no status shows a dash in Status");
assert.doesNotMatch(ordRow("1990-02-01-fix-order-catic-oo0006"), /class="pending"/, "a reviewed row with no status shows no pending marker");
assert.match(ordRow("2018-03-12-fix-order-broadcom-oo0008"), /<td>—<\/td>/, "an order with no deadline shows a dash");
assert.equal((ordRow("2020-03-06-fix-order-shiji-oo0009").match(/class="pending"/g) || []).length, 6, "an unreviewed order is pending in every field column (acquirer falls back to the title; status shows a dash)");
// Footnote, row-count noun, and exports (R5).
const notes = (ord.match(/<section class="ledger-notes"[\s\S]*?<\/section>/) || [""])[0].replace(/\s+/g, " ");
assert.ok(notes, "the Notes section renders below the table");
assert.ok(ord.indexOf('class="ledger-notes"') > ord.indexOf("</table>"), "notes sit below the table, not in it");
assert.equal((notes.match(/<ol>/g) || []).length, 1, "notes are one numbered list");
assert.match(notes, /Not rows: Section 721[\s\S]*?<li>EO 14083 \(2022\) · <span class="date">2022-09-15<\/span> · <a href="\/records\/2022-09-15-fix-eo-cfius-oo0007\/">record<\/a> · <a href="https:\/\/docs\.natsecnoir\.com\/records\/2022-09-15-fix-eo-cfius-oo0007\/[^"]+\.pdf"/, "a listed record links its page and PDF");
assert.doesNotMatch(notes, /Missing|no-such-record/, "an unresolvable note record is skipped");
assert.match(notes, /href="https:\/\/www\.congress\.gov\/crs-product\/IF10177"/, "editor HTML in a note renders");
assert.doesNotMatch(ord, /class="footnote"/, "notes replace the single-paragraph footnote");
assert.match(ord, /<table id="ledger" data-noun="orders">/, "the row count names orders");
const ordCsv = fs.readFileSync(path.join(outFix, "analyses/fixture-orders/fixture-orders.csv"), "utf8").trim().split("\n");
assert.match(ordCsv[0], /^id,signed,president,acquirer,/, "CSV header");
assert.equal(ordCsv.length, 7, "CSV has a header plus one line per row");
const ordJson = JSON.parse(fs.readFileSync(path.join(outFix, "analyses/fixture-orders/fixture-orders.json"), "utf8"));
assert.equal(ordJson.rows.find((r) => r.id.includes("hiefo")).deadline_date, "2026-03-31", "JSON carries the computed deadline date");
// The CFIUS mesh never renders through the Team Telecom template.
assert.ok(!fs.readFileSync(path.join(outFix, "analyses/fixture-orders/index.html"), "utf8").includes("Docket / TT case"), "orders page is not the TT template");

// ---- wide ledger header on every ledger page (editor decision 2026-10-11) ----
for (const id of ["fixture-ledger", "fixture-orders"]) {
  const html = fs.readFileSync(path.join(outFix, `analyses/${id}/index.html`), "utf8");
  assert.match(html, /<header class="lhead">[\s\S]*?<h1>[\s\S]*?<div class="meta-col">[\s\S]*?<p class="stamp">[\s\S]*?<\/header>/, `${id} renders the wide two-column header`);
}
assert.match(fs.readFileSync(path.join(outFix, "css/site.css"), "utf8"), /\.ledger-page \.lhead \{[^}]*width: min\(100vw - 24px, 1280px\)/, "the header breaks out to the table panel width");

// Backlink (R16): a member record links to the ledger; a non-member record does not.
const newcoPage = fs.readFileSync(path.join(outFix, "records/2020-01-01-fix-loa-newco-aaaa01/index.html"), "utf8");
assert.match(newcoPage, /href="\/analyses\/fixture-ledger\/">Tracked in Team Telecom Agreements/, "a member record backlinks the ledger");
assert.doesNotMatch(page, /\/analyses\/fixture-ledger\//, "a non-member record does not backlink the ledger");

// Feed opt-out (AE5): the ledger is absent from the front-page feed and from RSS.
assert.doesNotMatch(feedIdx, /\/analyses\/fixture-ledger\//, "the ledger is not on the front-page feed");
assert.doesNotMatch(feed, /fixture-ledger/, "the ledger is not in the RSS feed");

// Degradation + safety: every row is present without JS, and every absolute href in the article is
// on the same .gov/.mil allowlist the watch-lists page uses, or is a stored copy on our document host.
assert.doesNotMatch(tt, /<tr class="row[^"]*" hidden/, "ledger rows are visible without JS");
assert.match(tt, /<script src="\/js\/ledger\.js" defer><\/script>/, "the ledger reuses ledger.js");
const ttArticle = tt.slice(tt.indexOf('<article class="ledger-page">'), tt.indexOf("</article>"));
for (const m of ttArticle.matchAll(/<a href="(https?:\/\/[^"]+)"/g)) {
  const u = new URL(m[1]);
  const ownCopy = u.hostname === "docs.natsecnoir.com" && u.pathname.startsWith("/records/");
  assert.ok(u.protocol === "https:" && (ownCopy || /(^|\.)(gov|mil)$/i.test(u.hostname)), `ledger source link on the allowlist: ${m[1]}`);
}



// ---- Conditional Approvals row-grain ledger (U5) ----
// Data-layer coverage: rowGrainRows and the status helper are pure functions. The row-grain page
// template and its HTML render assertions (3 rendered rows, pending cells, exports) land with the
// template in U6; here we prove the assembled row data those assertions will build on.
const approvalsMesh = JSON.parse(fs.readFileSync(
  path.join(root, "tests/fixtures/analyses/fixture-approvals/mesh.json"), "utf8"));
// Two double-tagged member Records, shaped as records.js emits them (only the fields the assembler reads).
const mkRec = (id, doc_date, docket, title, lists) => ({
  id, doc_date, docket, title, url: `/records/${id}/`, copy: `https://docs.natsecnoir.com/records/${id}/source-${id.slice(-6)}00.pdf`,
  lists: lists.map((slug) => ({ slug })),
});
const PN1 = "2025-08-10-fix-approvals-pn1-aa0001";
const PN2 = "2025-09-15-fix-approvals-pn2-aa0002";
const approvalsRecords = [
  mkRec(PN1, "2025-08-10", "DA 26-000; ET Docket No. 21-232", "Fixture Conditional Approval Notice One",
        ["conditional-approval"]),
  mkRec(PN2, "2025-09-15", "DA 26-001; ET Docket No. 21-232", "Fixture Conditional Approval Notice Two",
        ["conditional-approval"]),
];
const asof = new Date("2026-09-27T00:00:00Z");
const dayOut = (n) => { const d = new Date(asof); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

// statusOf: the single rule used at build and (in U6) in the browser (R6).
assert.equal(statusOf(null, asof), "active", "no termination date is active");
assert.equal(statusOf(dayOut(-1), asof), "expired", "yesterday is expired");
assert.equal(statusOf(dayOut(30), asof), "expiring", "30 days out is expiring");
assert.equal(statusOf(dayOut(120), asof), "active", "120 days out is active");
assert.equal(statusOf(dayOut(90), asof), "expiring", "exactly 90 days out is expiring");
assert.equal(EXPIRING_DAYS, 90, "the shared threshold is 90 days");
assert.equal(daOfDocket("DA 26-957; ET Docket 21-232"), "DA 26-957", "the DA token is read from the docket");
assert.equal(daOfDocket("ISP-PDR-20200101-00001"), "", "a docket with no DA token yields empty");
assert.equal(NO_MODELS_SENTINEL, "(no models stated)", "the shared no-models sentinel");

const approvalsRows = rowGrainRows(approvalsMesh, approvalsRecords, asof);
// Two accepted rows for PN1 plus one placeholder for PN2 (R1, R2).
assert.equal(approvalsRows.length, 3, "two accepted rows and one placeholder");
const byRowId = Object.fromEntries(approvalsRows.map((r) => [r.id, r]));
// R4: the synthetic row id is stable across builds.
assert.deepEqual(rowGrainRows(approvalsMesh, approvalsRecords, asof).map((r) => r.id),
  approvalsRows.map((r) => r.id), "row ids are stable across two builds");
const routers = byRowId["da-26-000-fixture-co-routers"];
assert.ok(routers, "the router grant keeps its synthetic row id (R4)");
assert.equal(routers.record_id, PN1, "the row back-points at its member Record");
assert.equal(routers.doc_date, "2025-08-10", "PN date is joined from the Record, never stored on the row");
assert.equal(routers.da, "DA 26-000", "DA token is joined from the docket");
assert.equal(routers.record_url, `/records/${PN1}/`, "row links its Record");
assert.equal(routers.pdf_url, `https://docs.natsecnoir.com/records/${PN1}/source-${PN1.slice(-6)}00.pdf`, "row links its stored PDF on R2");
assert.deepEqual(routers.models, ["Model X, Rev 2", "Series 9000"], "models come from the entry text");
assert.equal(routers.category, "routers");
assert.equal(routers.issuer, "DoW");
assert.equal(routers.status_at_build, "active", "a far-future termination is active at build");
assert.equal(routers.placeholder, false);
assert.deepEqual(routers.lists, ["routers", "active"], "chip tokens are category + build status");
assert.match(routers.search, /fixture co/, "search carries the entity");
assert.match(routers.search, /da 26-000/, "search carries the DA");
assert.equal(routers.pending.category, false, "an extracted category is not pending");
// The amendment folds onto the row and marks the amending Record covered (no placeholder for it).
assert.equal(routers.amendments.length, 1, "the amendment rides the row");
assert.equal(routers.amendments[0].record_id, "2026-03-10-fix-approvals-amend-aa0003", "amendment names its Record");
assert.equal(routers.amendments[0].page, 3, "amendment carries its page citation");

// R8: the no-models sentinel becomes an empty models list flagged pending, never literal text.
const uas = byRowId["da-26-000-widgetworks-uas"];
assert.deepEqual(uas.models, [], "the sentinel yields an empty models list");
assert.equal(uas.pending.models, true, "an empty models list is a pending marker");
assert.doesNotMatch(uas.search, /no models stated/, "the sentinel never leaks into search");
assert.equal(uas.status_at_build, "active", "a null termination is active");

// Placeholder row for the member PN with no entry (R1): every column pending, its Record linked.
const placeholder = approvalsRows.find((r) => r.placeholder);
assert.equal(placeholder.record_id, PN2, "the placeholder is the un-extracted member");
assert.equal(placeholder.record_url, `/records/${PN2}/`, "the placeholder links its Record");
for (const k of ["models", "category", "issuer", "termination_date"]) {
  assert.equal(placeholder.pending[k], true, `placeholder ${k} is pending`);
}

// R3: a member that loses the conditional-approval tag drops all of its rows.
const untagged = approvalsRecords.map((r) => r.id === PN1 ? { ...r, lists: [{ slug: "covered-list" }] } : r);
const afterDrop = rowGrainRows(approvalsMesh, untagged, asof);
assert.ok(!afterDrop.some((r) => r.record_id === PN1), "dropping the tag removes both of PN1's rows");
assert.equal(afterDrop.length, 1, "only PN2's placeholder remains");

// Rows are newest-first by PN date, then by id (the PN2 placeholder is newer than PN1's grants).
assert.equal(approvalsRows[0].id, PN2, "the newest PN (the placeholder) sorts first");

// ---- Conditional Approvals public page + exports (U6) ----
const appv = fs.readFileSync(path.join(outFix, "analyses/fixture-approvals/index.html"), "utf8");
// R11 (plain header, editor decision 2026-11-22): one standfirst in the notices' own wording, then a
// single line linking the fcc.gov Covered List, which governs. No breadcrumb, eyebrow or currency column.
assert.match(appv, /href="https:\/\/www\.fcc\.gov\/supplychain\/coveredlist"/, "the header links the fcc.gov Covered List");
assert.match(appv, /which governs if the two differ/, "the header states the FCC list governs (R11)");
assert.match(appv, /foreign-produced devices are exempt from the FCC Covered List because the Department of War/, "the standfirst uses the notices' wording");
assert.ok(!/class="crumb"|class="eyebrow"|class="meta-col"|reader-friendly derivative/.test(appv), "the approvals header carries no breadcrumb, eyebrow, currency column or derivative callout");
assert.match(appv, /data-list="uas" aria-pressed="false">Drones<\/button>/, "the uas chip is labelled Drones");
assert.ok(!/>Uas</.test(appv), "no cell or chip reads Uas");
// The approvals fixture is rendered once (one article <h1>), not double-rendered by the record-grain template.
assert.equal((appv.match(/<h1>Conditional Approvals \(fixture\)<\/h1>/g) || []).length, 1, "the approvals fixture renders exactly one title h1");
// R6: an accepted row carries data-terminates equal to its fixture date and a build-time status cell.
const routersTr = appv.match(/<tr class="row"[^>]*data-terminates="2027-06-30"[\s\S]*?<\/tr>/);
assert.ok(routersTr, "the routers row carries data-terminates from the fixture");
const expectStatus = statusOf("2027-06-30", new Date());
assert.ok(routersTr[0].includes(`status ${expectStatus}`), `the routers status cell class matches the build-time rule (${expectStatus})`);
assert.ok(routersTr[0].includes('data-lists="routers active"'), "the accepted row seeds data-lists with category + build status");
// Grouped chips (R7): category chips carry data-group="category", status chips data-group="status".
assert.match(appv, /class="chip" data-group="category" data-list="routers"/, "a category chip carries data-group=category");
assert.match(appv, /class="chip" data-group="category" data-list="uas"/, "the uas category chip is derived from the rows");
assert.match(appv, /class="chip" data-group="status" data-list="expired"/, "a status chip carries data-group=status");
// The Team Telecom fixture ledger is unaffected — its (record-grain) page carries no grouped chips.
assert.ok(!tt.includes("data-group"), "the Team Telecom ledger page carries no grouped chips");
// R6/AE2/AE3: the status script loads before the chip/filter script so the first filter sees live status.
assert.ok(appv.indexOf('src="/js/approvals-status.js"') < appv.indexOf('src="/js/ledger.js"'),
  "approvals-status.js is loaded before ledger.js");
assert.ok(fs.existsSync(path.join(outFix, "js/approvals-status.js")), "approvals-status.js is published");
// R1: the placeholder row shows pending markers and no status badge other than "pending".
const placeholderTr = appv.match(/<tr class="row placeholder"[\s\S]*?<\/tr>/);
assert.ok(placeholderTr, "the un-extracted member renders as a placeholder row");
assert.match(placeholderTr[0], /class="status pending">pending extraction/, "the placeholder shows the pending-extraction marker");
assert.ok(!/status (active|expiring|expired)/.test(placeholderTr[0]), "the placeholder carries no active/expiring/expired badge");
// R12: both exports are linked from the page.
assert.match(appv, /href="\/analyses\/fixture-approvals\/fixture-approvals\.csv"/, "the page links the CSV export");
assert.match(appv, /href="\/analyses\/fixture-approvals\/fixture-approvals\.json"/, "the page links the JSON export");

// CSV export (R12): exact header, accepted rows only, models joined with "; ", comma cells quoted.
const csv = fs.readFileSync(path.join(outFix, "analyses/fixture-approvals/fixture-approvals.csv"), "utf8").trim();
const csvLines = csv.split("\n");
assert.equal(csvLines[0], "id,record_id,entity,category,issuer,models,pn_date,termination_date,status,da,record_url,pdf_url,source_url", "CSV header is the exact contract");
assert.equal(csvLines.length, 3, "CSV has the header plus 2 data lines (the placeholder is excluded)");
assert.ok(csv.includes('"Model X, Rev 2; Series 9000"'), "a multi-model cell is joined with '; ' and quoted for its comma");
assert.match(csv, /,https:\/\/www\.fcc\.gov\/fix-approvals-pn1\.pdf$/m, "source_url is the record's original fcc.gov URL");

// JSON export (R4/R12): top-level stamp + accepted rows only.
const jexp = JSON.parse(fs.readFileSync(path.join(outFix, "analyses/fixture-approvals/fixture-approvals.json"), "utf8"));
assert.equal(jexp.rows.length, 2, "JSON carries the 2 accepted rows");
assert.equal(jexp.pending_records, 1, "JSON reports 1 pending (placeholder) record");
assert.ok(jexp.built_at && jexp.expiring_days === EXPIRING_DAYS, "JSON top level has built_at and expiring_days");
for (const r of jexp.rows) assert.ok("id" in r && "status" in r && "termination_date" in r, "each JSON row has id, status, termination_date");


// ---- ledger page (U6/U7) ----
const ledgerPath = path.join(outFix, "analyses/supply-chain-watch-lists/index.html");
const ledger = fs.readFileSync(ledgerPath, "utf8");
const led = JSON.parse(fs.readFileSync(path.join(root, "tests/fixtures/ledger/ledger.json"), "utf8"));
// One <tr class="row"> per canonical entity in ledger.json.
const rowCount = (ledger.match(/<tr class="row/g) || []).length;
assert.equal(rowCount, led.entities.length, "one table row per canonical entity");
// Each list produces a provenance entry with its currency date and a .gov/.mil source link.
assert.match(ledger, /FCC Covered List/, "list label in the provenance strip");
assert.match(ledger, /as of 2026-06-01/, "list currency date is shown");
assert.match(ledger, /href="https:\/\/www\.fcc\.gov\/supplychain\/coveredlist"/, "a .gov source link");
assert.match(ledger, /href="https:\/\/media\.defense\.gov\/2026\/1260h-list\.pdf"/, "a .mil source link");
// Download-archive link points at the newest archive's R2 URL (the mirror's newest_archive_url).
const dl = ledger.match(/href="([^"]+)" download>Download archive \(([^)]+)\)/);
assert.ok(dl, "a Download-archive link is rendered");
assert.equal(dl[1], "https://docs.natsecnoir.com/ledger/archive/2026-09-12-bbbb0002.html", "download link points at the newest archive on R2");
assert.equal(dl[2], "2026-09-12.html", "download label names the newest snapshot");
// A whitespace-flattened copy for markers that wrap across template lines.
const flat = ledger.replace(/\s+/g, " ");
// subsidiaries_note renders the standing note.
assert.match(flat, /Includes named subsidiaries and affiliates: HiSilicon\./, "subsidiaries note renders");
// A no-results row exists (controls stay usable; JS toggles it).
assert.match(ledger, /class="noresults"[^>]*>\s*<td[^>]*>No entities match/, "no-results row is present");
// Detector flags are private (editor-only). Even if a list in the data still carries newer_notice_date
// (the fixture does), the public page must not show an awaiting-re-snapshot marker.
assert.doesNotMatch(flat, /newer notice detected|awaiting re-snapshot/, "detector flags never reach the public page");
// An entity dropped from all lists renders the formerly-listed marker with a last-archive link.
assert.match(flat, /formerly listed — <a href="https:\/\/docs\.natsecnoir\.com\/ledger\/archive\/2026-06-01-aaaa0001\.html">last archive<\/a>/, "formerly-listed marker with last-archive link on R2");
// Every absolute source href in the ledger article is https on the .gov/.mil allowlist (the base
// layout's own links — newsletter, repo — are outside the article and not source links).
const article = ledger.slice(ledger.indexOf('<article class="ledger-page">'), ledger.indexOf("</article>"));
for (const m of article.matchAll(/<a href="(https?:\/\/[^"]+)"/g)) {
  const u = new URL(m[1]);
  // Archive links go to NatSec Noir's own snapshots on its document host, not to a source.
  const ownArchive = u.hostname === "docs.natsecnoir.com" && u.pathname.startsWith("/ledger/archive/");
  assert.ok(u.protocol === "https:" && (ownArchive || /(^|\.)(gov|mil)$/i.test(u.hostname)), `source link is on the .gov/.mil allowlist: ${m[1]}`);
}
// A removal-register row (private plan 2026-11-20-001): removed date, reason and the notice's citation,
// filed under its list's chip, with no expiry and no archive link needed.
assert.match(flat, /Removed Example Co\., Ltd\. <span class="basis"> \(removed 2026-11-10\)<\/span>/, "removed row shows its removal date");
assert.match(flat, /removed 2026-11-10 — Removed in compliance with a court order\./, "removal reason in the detail");
assert.match(flat, /<a href="https:\/\/www\.federalregister\.gov\/citation\/91-FR-72536"/, "removal cite links the Federal Register");
assert.match(ledger, /data-lists="1260h"[\s\S]{0,400}Removed Example Co/, "removed row sits under its list's chip");
// A pipeline-fed membership names its parent and links its page in the official PDF.
assert.match(flat, /listed under Parent Example Group/, "parent company shown for a subsidiary");
assert.match(ledger, /href="https:\/\/www\.govinfo\.gov\/content\/pkg\/FR-2026-06-10\/pdf\/2026-11571\.pdf#page=3"[^>]*>91 FR 35191</, "page link labelled with its citation");
// The interaction script is wired up and shipped.
assert.match(ledger, /<script src="\/js\/ledger\.js" defer><\/script>/, "ledger.js is referenced");
assert.ok(fs.existsSync(path.join(outFix, "js/ledger.js")), "ledger.js is published");
// Graceful degradation: without JS every entity row is present (not hidden) and source links resolve.
assert.doesNotMatch(ledger, /<tr class="row[^"]*" hidden/, "rows are visible without JS");

// ---- § 1260H removal history page (private plan 2026-11-22-001 U8) ----
const histPath = path.join(outFix, "analyses/1260h/index.html");
assert.ok(fs.existsSync(histPath), "the 1260H history page is built");
const hist = fs.readFileSync(histPath, "utf8");
const hflat = hist.replace(/\s+/g, " ");
const hart = hist.slice(hist.indexOf('<article class="ledger-page history-page">'), hist.indexOf("</article>"));
// One table row per event, newest first, each with an anchor the shared ledger links to.
const hevents = led.list_histories["1260h"].events;
assert.equal((hart.match(/<tr id="(removed|relisted)-/g) || []).length, hevents.length, "one history row per event");
assert.match(hist, /<tr id="removed-removed-example-co-ltd" data-date="2026-11-10" data-listed="2025-01-07">/, "removal rows carry the anchor the ledger links to");
assert.match(ledger, /href="\/analyses\/1260h\/#removed-removed-example-co-ltd">removal history<\/a>/, "the shared ledger links a removed row to its history");
assert.match(ledger, /href="\/analyses\/1260h\/">DoW § 1260H: the list and every removal since 2021/, "the watch-lists page links the history page");
// Quotes are verbatim and attributed; the FR's `` '' marks are shown as curly quotes.
assert.match(hflat, /“No longer owned by SMIC”/, "an entity note is quoted word for word");
assert.match(hflat, /<td class="src"> <a href="https:\/\/media\.defense\.gov\/2024\/Jan\/31\/[^"]+#page=3"[^>]*>DoW list PDF \(2024-01-31\), p\. 3<\/a> <a href="https:\/\/web\.archive\.org\/web\/20240131194654\/https:\/\/media\.defense\.gov\/[^"]+#page=3"[^>]*>archived copy<\/a>/, "sources: the official page, then the archived copy");
assert.match(hflat, /“No longer owned by SMIC”<span class="basis">stated ground · entity note<\/span>/, "an entity note beats the group heading, with role and scope");
assert.match(hflat, /“… Because They Do Not Operate Directly or Indirectly in the United States …”<span class="basis">stated ground · group heading over 6 names<\/span>/, "a long heading is cut to a verbatim excerpt with ellipses");
assert.doesNotMatch(hart, /<blockquote/, "no full-paragraph quotes on the page; the documents are linked");
assert.doesNotMatch(hart, /``|''/, "no Federal Register plain-text quotation marks");
// Removals come after the current list.
assert.ok(hart.indexOf('id="current"') < hart.indexOf('id="removals"'), "the current list comes before the removals");
// The site's own markers are bold and fixed; absences are stated as facts.
assert.match(hflat, /<b>No specific reason stated in 89 FR 102868\.<\/b>/, "no-reason marker for a notice that gives none");
assert.match(hflat, /<b>No removal notice; no reason stated\.<\/b>/, "marker for a company dropped with no notice");
assert.match(hflat, /Not in the Federal Register version of this list \(89 FR 22698\)\./, "a removal only the DoW PDF prints says so");
// Hesai: removed and re-listed, currently listed.
assert.match(hist, /<tr id="relisted-hesai-technology-co-ltd" class="relist" data-date="2024-10-23" data-listed="2024-01-31">/, "a re-listing is its own row");
assert.match(hflat, /currently listed<\/span><\/td> <td class="date">2024-01-31<\/td> <td class="date">re-listed /, "a re-listed company shows as currently listed");
// No editor-internal material reaches the page.
assert.doesNotMatch(hist, /internal_note|hkexnews|Annual Report 2021|outside_sources/, "internal notes and outside sources stay private");
// Every link in the article is .gov/.mil, a Wayback capture of a .gov/.mil URL, or on this site.
for (const m of hart.matchAll(/<a href="([^"]+)"/g)) {
  if (m[1].startsWith("/") || m[1].startsWith("#")) continue;
  const u = new URL(m[1]);
  const wayback = /^https:\/\/web\.archive\.org\/web\/\d{14}\/https:\/\/[^/]+\.(gov|mil)\//i.test(m[1]);
  assert.ok(u.protocol === "https:" && (wayback || /(^|\.)(gov|mil)$/i.test(u.hostname)), `history link is .gov/.mil or a Wayback capture of one: ${m[1]}`);
}
assert.match(hflat, /SHA-256 [0-9a-f]{64}/, "each saved DoW PDF lists its SHA-256");
assert.match(hflat, /On the list now <span class="meta">\(2\)<\/span>/, "current members of the list are shown");
// Each current company sits under the parent it is listed under; a parent not on the list leaves
// the company at the top level, still naming the parent.
assert.equal((hart.match(/<tr id="c-[^"]+" class="d\d/g) || []).length, 2, "one current-list row per company");
assert.match(hflat, /<span class="nm">Subsidiary Example Ltd\.<\/span><span class="basis">listed under Parent Example Group<\/span>/, "an unlisted parent is named on its company's row");
// Filter boxes and sortable headers, wired by history-table.js.
assert.match(hist, /<input class="tq" type="search" data-for="t-current"/, "the current list has a filter box");
assert.match(hist, /<input class="tq" type="search" data-for="t-removals"/, "the removals have a filter box");
assert.match(hist, /<th data-key="date" aria-sort="descending">/, "removals sort by date, newest first");
assert.match(hist, /<script src="\/js\/history-table\.js" defer><\/script>/, "the table script is loaded");
assert.ok(fs.existsSync(path.join(outFix, "js/history-table.js")), "history-table.js is published");
// First-listed dates: from the event itself, or found by name (exact, else ignoring case and
// punctuation) in the published "listed" chains; a company with no saved date shows none.
assert.match(hflat, /<tr id="removed-smic-hong-kong-international-company-limited" data-date="2024-01-31" data-listed="2021-06-03">/, "an event's own first-listed date is used");
assert.match(hflat, /data-listed="2022-10-05"[^>]*><td><span class="nm">Inspur Group Co\., Ltd\.<\/span>[\s\S]{0,200}<td class="date">2022-10-05<\/td>/, "a current company's date is found ignoring case and punctuation");
assert.match(hflat, /data-listed=""[^>]*><td><span class="nm">Subsidiary Example Ltd\./, "no date is invented for a company without one");
assert.match(hist, /<th data-key="listed"><span class="lab">Listed<\/span><\/th><th data-key="date" aria-sort="descending">/, "removals show Listed before Removed");

// ---- record and analysis pages (editorial redesign, U4) ----
assert.match(page, /<pre class="cite">NatSec Noir, "Fixture Order with &lt;b&gt;bold&lt;\/b&gt; in the title", 2026-01-01, https:\/\/natsecnoir\.com\/records\/2026-01-01-fixture-order-aaaaaa\/<\/pre>/, "citation block carries site, title, doc_date and canonical URL");
assert.match(page, /<dt>Persons of interest<\/dt>\s*<dd>[\s\S]*?Federal Communications Commission/, "persons of interest row lists the fixture entity");
const notice = fs.readFileSync(path.join(outFix, "records/2025-11-15-fixture-notice-bbbbbb/index.html"), "utf8");
assert.doesNotMatch(notice, /<dt>Persons of interest<\/dt>/, "persons row is omitted when a record names nobody");
assert.match(page, /<dt>Document date<\/dt>\s*<dd[^>]*>2026-01-01<\/dd>[\s\S]*?<dt>Entered<\/dt>\s*<dd[^>]*>2026-01-02<\/dd>/, "metadata shows document date and entered date");
const related = page.match(/<section class="related">[\s\S]*?<\/section>/);
assert.ok(related, "related records section renders when a record shares a list");
assert.match(related[0], /fixture-notice-bbbbbb/, "related list names the record sharing covered-list");
assert.doesNotMatch(related[0], /fixture-order-aaaaaa/, "related list never names the record itself");
assert.match(page, /<script src="\/js\/cite\.js" defer><\/script>/, "cite.js is referenced");
assert.ok(fs.existsSync(path.join(outFix, "js/cite.js")), "cite.js is published");

// ---- front page (editorial redesign, U3) ----
// Lead article, then the remaining feed as a real table; the lead is not repeated as a row.
assert.match(feedIdx, /<article class="item lead[^"]*analysis"[\s\S]*?<span class="type">Analysis<\/span>[\s\S]*?1 entries/, "lead meta line shows the analysis entry count");
const ledgerTable = feedIdx.match(/<table class="ledger">[\s\S]*?<\/table>/);
assert.ok(ledgerTable, "front page renders a ledger table");
assert.doesNotMatch(ledgerTable[0], /fixture-analysis/, "the lead is not repeated as a table row");
assert.match(ledgerTable[0], /<tr class="item"[^>]*data-date="2026-01-01"[^>]*data-search="[^"]*"[\s\S]*?<td class="ref[^"]*">FCC 26-1<\/td>/, "a record row carries data attributes and its docket in the Reference cell");
assert.ok(ledgerTable[0].indexOf("fixture-order-aaaaaa") < ledgerTable[0].indexOf("fixture-notice-bbbbbb"), "rows are newest first");
// Front-page rail (2026-11-14): filter + tags + newsletter only; the Browse box (list chips, By source, last filed) is gone.
assert.doesNotMatch(feedIdx, /class="browse"|class="railchips"|class="lastfiled"|<a class="more" href="\/by\/agency\/">/, "rail has no Browse box");
assert.doesNotMatch(feedIdx, /From the record|Persons of interest/, "derived pull-quote and people sections are gone");
assert.match(fs.readFileSync(path.join(root, "src/css/site.css"), "utf8"), /\.ledger \.item\[hidden\]\s*\{[^}]*display:\s*none\s*!important/, "filtered rows stay hidden when the table stacks");

// ---- chrome (visual redesign v2, U3) ----
// Every page carries exactly one nav.main with four tabs and one theme toggle; no secondary sub-row.
const expectedNav = ["/", "/analyses/", "/by/list/covered-list/", "/by/list/bad-labs/"];
function walk(dir) { return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => d.isDirectory() ? walk(path.join(dir, d.name)) : d.name === "index.html" ? [path.join(dir, d.name)] : []); }
for (const f of walk(outFix)) {
  const html = fs.readFileSync(f, "utf8");
  const navs = html.match(/<nav class="main"[\s\S]*?<\/nav>/g) || [];
  assert.equal(navs.length, 1, `one primary nav on ${path.relative(outFix, f)}`);
  const links = [...navs[0].matchAll(/<a[^>]*href="([^"]+)"[^>]*>/g)].map((m) => m[1]);
  assert.deepEqual(links, expectedNav, `nav order on ${path.relative(outFix, f)}`);
  assert.equal((html.match(/id="theme"/g) || []).length, 1, `exactly one theme toggle on ${path.relative(outFix, f)}`);
  // Every page ships the deferred theme script and the pre-paint anti-flash inline script, and the
  // anti-flash script runs before the stylesheet link so the stored theme applies before first paint.
  assert.match(html, /<script src="\/js\/theme\.js" defer><\/script>/, `theme.js on ${path.relative(outFix, f)}`);
  assert.match(html, /localStorage\.getItem\('theme'\)/, `anti-flash script on ${path.relative(outFix, f)}`);
  assert.ok(html.indexOf("localStorage.getItem('theme')") < html.indexOf('/css/site.css'), `anti-flash precedes the stylesheet on ${path.relative(outFix, f)}`);
  assert.doesNotMatch(html, /<div class="sub"/, `no secondary nav sub-row on ${path.relative(outFix, f)}`);
}
assert.ok(fs.existsSync(path.join(outFix, "js/theme.js")), "theme.js is published");
// Dark is the default (owner directive 2026-11-22): the pre-paint script sets dark unless light was stored.
const indexHtml = fs.readFileSync(path.join(outFix, "index.html"), "utf8");
assert.match(indexHtml, /var t = 'dark';/, "the pre-paint script defaults to dark");
assert.match(fs.readFileSync(path.join(outFix, "js/theme.js"), "utf8"), /: 'dark';/, "theme.js treats an unset theme as dark");

// ---- masthead spire band (2026-09-26) ----
// Every page opens with one black masthead band carrying the spire svg and the folded
// Newsletter/RSS/About links; the separate strip is gone, the favicon is linked, and the fonts
// request loads Marcellus SC, not Poiret One / Jost / EB Garamond (visual-redesign-v2 U2).
for (const [label, html] of [["front", feedIdx], ["record", page], ["empty front", home]]) {
  const masts = html.match(/<header class="mast">[\s\S]*?<\/header>/g) || [];
  assert.equal(masts.length, 1, `one masthead band on the ${label} page`);
  assert.match(masts[0], /<svg class="spire"/, `${label} masthead carries the inline spire`);
  assert.match(masts[0], />Newsletter</, `${label} masthead keeps the Newsletter link`);
  assert.match(masts[0], />RSS</, `${label} masthead keeps the RSS link`);
  assert.match(masts[0], />About</, `${label} masthead keeps the About link`);
  assert.doesNotMatch(html, /class="strip"/, `${label} page shows no separate strip`);
  assert.match(html, /<link rel="icon" href="\/favicon\.svg" type="image\/svg\+xml">/, `${label} head links the favicon`);
  assert.match(html, /fonts\.googleapis\.com\/css2\?family=Marcellus\+SC/, `${label} loads Marcellus SC`);
  assert.doesNotMatch(html, /family=Poiret\+One/, `${label} no longer loads Poiret One`);
  assert.doesNotMatch(html, /family=Jost/, `${label} no longer loads Jost`);
  assert.doesNotMatch(html, /family=EB\+Garamond/, `${label} no longer loads EB Garamond`);
  assert.match(masts[0], /Tech and geopolitics out of the shadows/, `${label} masthead carries the v2 tagline`);
  assert.doesNotMatch(html, /bureaucratic shadows/, `${label} drops the old bureaucratic-shadows motto`);
}
// The favicon passes through into every build output; its source shapes match the inline mark.
// (CI runs this test before `npm run build`, so assert the check's own out-dirs, never _site/.)
assert.ok(fs.existsSync(path.join(outFix, "favicon.svg")), "favicon.svg is published in the build");
assert.ok(fs.existsSync(path.join(outEmpty, "favicon.svg")), "favicon.svg is published with zero records");
const favicon = fs.readFileSync(path.join(root, "src/favicon.svg"), "utf8");
assert.match(favicon, /<polygon points="47,22 50,4 53,22"\s*\/>/, "favicon spire tip matches the inline mark");
assert.match(favicon, /<rect x="16" y="92" width="68" height="3"\s*\/>/, "favicon spire base matches the inline mark");

// ---- palette guard (editorial redesign, KTD10) ----
// Every colour literal in the stylesheet must be greyscale: hex with equal channels, rgb()/rgba()
// with equal r/g/b, or transparent. A jade, gold or any other accent slipping back in fails the build.
const css = fs.readFileSync(path.join(root, "src/css/site.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
// The v2 palette (KTD6): the intentional navy/ground/ink tokens are whitelisted; every other colour
// literal must still be greyscale (equal-channel hex, equal-channel rgb()/rgba(), or transparent).
const allowed = new Set(["ffffff","f7f7f7","0c0f14","5b6270","8e96a3","e2e2e2","24406b","090b0f","f1f4f7","0d1015","13161c","e8ecf1","9aa3b0","68717f","6f9bd8","04060a",
  // U6 exemption-status badges — the deliberate semantic-colour exception (light + dark ok/warn/bad).
  "1b7a47","8a5a00","a23a32","5bc49a","e0b04a","ec7a6e",
  // table row hover, light theme (cool blue-grey, 2026-11-22).
  "eef1f5"]);
// The status badges also carry tinted backgrounds; these exact rgb triples are the only
// non-greyscale rgba() allowed (used only for --ok-bg/--warn-bg/--bad-bg).
const allowedRgb = new Set(["27,122,71","138,90,0","162,58,50","91,196,154","224,176,74","236,122,110",
  "111,155,216"]); // --navy (dark) at 7%: the dark-theme row hover (2026-11-22)
const offenders = [];
for (const m of css.matchAll(/#([0-9a-f]{3,8})\b/gi)) {
  const h = m[1].toLowerCase();
  if (allowed.has(h)) continue;
  const rgb = h.length <= 4 ? [h[0], h[1], h[2]] : [h.slice(0, 2), h.slice(2, 4), h.slice(4, 6)];
  if (![3, 4, 6, 8].includes(h.length) || !(rgb[0] === rgb[1] && rgb[1] === rgb[2])) offenders.push(m[0]);
}
for (const m of css.matchAll(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/gi)) {
  if (allowedRgb.has(`${m[1]},${m[2]},${m[3]}`)) continue;
  if (!(m[1] === m[2] && m[2] === m[3])) offenders.push(m[0]);
}
assert.deepEqual(offenders, [], "site.css uses only greyscale colour literals");
assert.match(css, /tr\.row:hover > td \{ background: var\(--row-hover\); \}/, "ledger rows hover with the --row-hover token");
assert.doesNotMatch(css, /\.strip[^{]*\{[^}]*position:\s*sticky/, "the strip is not sticky");

// ---- litigation full text: text.json gets its own page, linked from the record rail ----
const withText = fs.readFileSync(path.join(outFix, "records/2025-11-15-fixture-notice-bbbbbb/index.html"), "utf8");
assert.match(withText, /href="\/records\/2025-11-15-fixture-notice-bbbbbb\/text\/">Read the full text · 2 pp\./, "record rail links its full text");
const textPage = fs.readFileSync(path.join(outFix, "records/2025-11-15-fixture-notice-bbbbbb/text/index.html"), "utf8");
assert.match(textPage, /id="p2"/, "text page anchors each source page");
assert.match(textPage, /with 1 page corrected by hand/, "text page discloses hand corrections");
assert.match(textPage, /extracted by machine and may contain errors/, "text page says it is machine-extracted");
assert.match(textPage, /class="report-link"[^>]*data-subject="Text error: \/records\/2025-11-15-fixture-notice-bbbbbb\/"/, "text page offers an error report");
assert.doesNotMatch(textPage, /corrections@|mailto:/, "no address in the page source");
assert.match(textPage, /&lt;script&gt;alert\(2\)/, "text page escapes the transcription");
assert.doesNotMatch(page, /Read the full text/, "records without text.json get no full-text link");
assert.ok(!fs.existsSync(path.join(outFix, "records/2026-01-01-fixture-order-aaaaaa/text/index.html")), "no text page without text.json");

// ---- oral arguments: recording linked out, transcript published with an unofficial notice ----
const argPage = fs.readFileSync(path.join(outFix, "records/2024-02-01-fixture-argument-eeeeee/index.html"), "utf8");
const unofficial = /Unofficial transcript prepared by NatSec Noir from the court(?:'|&#39;)s public recording\. The recording is authoritative\./;
assert.match(argPage, /href="https:\/\/media\.cadc\.uscourts\.gov\/recordings\/docs\/2024\/02\/23-1001\.mp3">Listen to the argument · media\.cadc\.uscourts\.gov ↗/, "argument links the court recording with its host");
assert.match(argPage, /href="\/records\/2024-02-01-fixture-argument-eeeeee\/text\/">Read the transcript · 2 pp\./, "argument links its transcript text");
assert.match(argPage, /href="https:\/\/docs\.natsecnoir\.com\/records\/2024-02-01-fixture-argument-eeeeee\/source-0e0e0e0e\.pdf">Transcript \(PDF\)</, "argument links its transcript PDF");
assert.match(argPage, unofficial, "argument page carries the unofficial-transcript notice");
assert.doesNotMatch(argPage, /Open the source|Stored copy|Read the full text/, "argument page uses argument labels only");
assert.match(argPage, /<span class="k cat">oral argument/, "argument type shows as oral argument");
const argText = fs.readFileSync(path.join(outFix, "records/2024-02-01-fixture-argument-eeeeee/text/index.html"), "utf8");
assert.match(argText, /<strong class="speaker">JUDGE PILLARD<\/strong>: Counsel/, "transcript renders the speaker in bold");
assert.match(argText, /<p class="turn">UNITED STATES COURT OF APPEALS<\/p>/, "a caption paragraph renders with no speaker element");
assert.match(argText, unofficial, "transcript page carries the unofficial-transcript notice");
assert.doesNotMatch(argText, /cite the source document/, "transcript page drops the source-citation note");
assert.match(argText, /&lt;script&gt;alert\(3\)/, "transcript text is escaped");
for (const [own, other] of [["2024-02-01-fixture-argument-eeeeee", "2024-03-01-fixture-opinion-dddddd"],
                            ["2024-03-01-fixture-opinion-dddddd", "2024-02-01-fixture-argument-eeeeee"]]) {
  const rail = fs.readFileSync(path.join(outFix, `records/${own}/index.html`), "utf8").match(/<section class="related">[\s\S]*?<\/section>/);
  assert.ok(rail && rail[0].indexOf(other) !== -1, `${own} relates to ${other}`);
  assert.ok(rail[0].indexOf(`href="/records/${other}/"`) === rail[0].indexOf('href="/records/'), `${other} is first in ${own}'s rail (shared docket)`);
}
const opinionPage = fs.readFileSync(path.join(outFix, "records/2024-03-01-fixture-opinion-dddddd/index.html"), "utf8");
assert.match(opinionPage, /Open the source/, "a non-argument record keeps its source labels");
assert.doesNotMatch(opinionPage, unofficial, "a non-argument record has no unofficial notice");

// ---- interior retone (editorial redesign, U5): no retired v14 token names, no compat aliases, no images ----
const retired = css.match(/var\(--(accent|ink-2|ink-3|rule|rule2|rule-bright|rule-glow|accent-glow|band|card|card-sheen|brand-ink|glow1|glow2|neon|neon-wash|mint|rose|display|body|brand|mast|gold|jade|jade-deep|jade-hi|hair|hair2|hair3|panel|bg|dim|vermilion)\b/g) || [];
assert.deepEqual([...new Set(retired)], [], "site.css references no retired v14 token or compat alias");
assert.doesNotMatch(css, /\.jpe?g/i, "site.css references no photograph");

// ---- reading face (readable body font, 2026-11-07) ----
// Long reading text is Georgia (Gelasio where Georgia is missing); display text keeps Instrument Serif;
// no sans text is set in the thin 300 weight.
const ruleFont = (sel) => {
  const esc = sel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const m = css.match(new RegExp(`(?:^|\\})\\s*${esc}\\s*\\{([^}]*)\\}`, "m"));
  assert.ok(m, `site.css has a rule for ${sel}`);
  return m[1];
};
assert.match(css, /--text:\s*Georgia,\s*"Gelasio"/, "the reading-text token starts with Georgia, then Gelasio");
for (const sel of [".summary p", ".summary li", ".about p", ".about li", "article.fulltext .pg p",
  "article.fulltext.structured .db p", ".item.lead .ex"]) {
  assert.match(ruleFont(sel), /var\(--text\)/, `${sel} uses the reading face`);
}
for (const sel of [".record h1", ".record .stand", ".item.lead .stand", ".gloss", "footer .ft"]) {
  assert.match(ruleFont(sel), /var\(--serif\)/, `${sel} keeps the display face`);
}
assert.doesNotMatch(css, /font:[^;}]*\b300\b|font-weight:\s*300\b/, "no text is set in the thin 300 weight");
assert.match(home, /fonts\.googleapis\.com\/css2\?family=Marcellus\+SC[^"]*family=Gelasio/, "the font link loads Gelasio");
for (const img of ["blinds-plate.jpg", "letter-lamp.jpg", "banner-left.jpg", "banner-right.jpg"]) assert.ok(!fs.existsSync(path.join(root, "src/img", img)), `${img} is deleted`);

// ---- standfirst: an abbreviation's period does not end the first sentence ----
assert.equal(firstSentence("The D.C. Circuit upheld the order. It also held more."), "The D.C. Circuit upheld the order.");
assert.equal(firstSentence("Pacific Networks Corp. and ComNet lost. Next."), "Pacific Networks Corp. and ComNet lost.");
assert.equal(firstSentence("Commitments to the U.S. Department of Justice. Next."), "Commitments to the U.S. Department of Justice.");
assert.equal(firstSentence("Risks to U.S. national security. Next."), "Risks to U.S. national security.");
assert.equal(firstSentence("The FCC acted. Then it stopped."), "The FCC acted.");
assert.equal(firstSentence("Is it final? Yes."), "Is it final?");
assert.equal(firstSentence("No period here"), "No period here");

// ---- Analyses index order: the editor's order, then unlisted analyses ----
{
  const dir = fs.mkdtempSync(path.join(root, "tests/_out/order-"));
  const ids = ["covered-list", "zzz-new-analysis", "cfius-presidential-orders",
    "team-telecom-agreements", "conditional-approvals"];
  for (const id of ids) {
    fs.mkdirSync(path.join(dir, id));
    fs.writeFileSync(path.join(dir, id, "mesh.json"), JSON.stringify({ title: id, entries: [] }));
  }
  process.env.ANALYSES_DIR = dir;
  const { default: loadAnalyses } = await import(`../src/_data/analyses.js?order=${Date.now()}`);
  delete process.env.ANALYSES_DIR;
  assert.deepEqual(loadAnalyses().index.map((a) => a.id), ["conditional-approvals", "team-telecom-agreements",
    "cfius-presidential-orders", "covered-list", "zzz-new-analysis"],
    "the analyses index follows the editorial order");
  fs.rmSync(dir, { recursive: true });
}
const idxHtml = fs.readFileSync(path.join(outFix, "analyses/index.html"), "utf8");
assert.ok(idxHtml.indexOf("/analyses/supply-chain-watch-lists/") < idxHtml.indexOf("/analyses/fixture-"),
  "the Supply-Chain Watch Lists card comes first on the analyses index");

// ---- Select Committee on China (plan 2026-11-08-001 U10; owner-approved mockups 2026-11-11) ----
{
  const outSC = path.join(root, "tests/_out/committee");
  build(path.join(root, "tests/fixtures/committee/records"), path.join(root, "tests/fixtures/committee/analyses"), noLedger, outSC);
  const L = fs.readFileSync(path.join(outSC, "analyses/select-committee-on-china/index.html"), "utf8");
  assert.match(L, /<h1>Select Committee on China<\/h1>/, "committee ledger page renders its title");
  assert.match(L, /Strategic Competition Between the United States and the Chinese Communist Party/, "excerpt from the mesh");
  assert.match(L, /5 items \(2 letters, 1 report, 2 hearings\)/, "currency line counts by type; the transcript has no row");
  const order = [...L.matchAll(/<td class="date">([\d-]+)<\/td>/g)].map((m) => m[1]);
  assert.deepEqual(order, ["2026-11-18", "2026-11-04", "2026-10-07", "2026-09-16", "2023-07-20"], "rows newest first");
  for (const t of ["letter", "report", "hearing"]) assert.match(L, new RegExp(`data-list="${t}"`), `type chip: ${t}`);
  assert.doesNotMatch(L, /Transcript: The Biden/, "a hearing transcript is not a row of its own");
  const biden = L.slice(L.indexOf("The Biden Administration"), L.indexOf("</tr>", L.indexOf("The Biden Administration")));
  assert.match(biden, /Daniel J\. Kritenbrink/, "hearing row shows witness names");
  assert.match(biden, /href="https:\/\/www\.youtube\.com\/watch\?v=0FUMOPjI5PM"[^>]*>Video ↗/, "hearing row links its video");
  assert.match(biden, /href="\/records\/2026-11-12-sc-transcript-biden-sc0004\/">Transcript</, "hearing row links the committee transcript");
  assert.match(biden, /Committee page ↗/, "hearing row links the committee page");
  const imp = L.slice(L.indexOf("Import Controls"), L.indexOf("</tr>", L.indexOf("Import Controls")));
  assert.doesNotMatch(imp, /Transcript/, "a hearing without a transcript links only its video and page");
  assert.match(imp, /Craig Singleton; Oren Cass/, "several witnesses, names only");
  const rep = L.slice(L.indexOf("Free Trades"), L.indexOf("</tr>", L.indexOf("Free Trades")));
  assert.match(rep, /class="muted">—/, "a report has no addressee");
  // R21: the machine-summary label shows only while `summary_machine` is set.
  const casi = fs.readFileSync(path.join(outSC, "records/2026-11-12-sc-letter-casi-sc0001/index.html"), "utf8");
  assert.match(casi, /class="machine-label">Machine-drafted, not yet reviewed</, "machine-drafted summary is labelled");
  const webull = fs.readFileSync(path.join(outSC, "records/2026-11-12-sc-report-webull-sc0002/index.html"), "utf8");
  assert.doesNotMatch(webull, /machine-label/, "a reviewed summary carries no label");
  const hearingPage = fs.readFileSync(path.join(outSC, "records/2026-11-12-sc-hearing-biden-sc0003/index.html"), "utf8");
  assert.equal((hearingPage.match(/>Transcript: The Biden Administration/g) || []).length, 1,
    "a hearing and its transcript linked both ways list each other once");
  // R24: archive-marked records stay off the front page, its "last filed" date, and the RSS feed, but
  // keep their record and list pages; a weekly (unmarked) record appears as usual.
  const homeSC = fs.readFileSync(path.join(outSC, "index.html"), "utf8");
  const rss = fs.readFileSync(path.join(outSC, "feed.xml"), "utf8");
  for (const [html, where] of [[homeSC, "front page"], [rss, "RSS"]]) {
    assert.doesNotMatch(html, /Moolenaar, Khanna Seek Answers|Exposing Webull|Import Controls/, `archive-marked records are not on the ${where}`);
    assert.match(html, /Weekly Sweep Letter/, `the weekly record is on the ${where}`);
  }
  const listSC = fs.readFileSync(path.join(outSC, "by/list/select-committee/index.html"), "utf8");
  assert.match(listSC, /Moolenaar, Khanna Seek Answers/, "archive-marked records stay on their list page");
  assert.match(listSC, /Select Committee on China/, "the list slug has its label");
}

// A dismissed case (editor 2026-12-27): its own badge and note, no Proposed badge, and https court-filing links only.
{
  const [d] = ftcRows({ entries: [{ key: "ftc-x", text: "No order.", fields: { company: "X", case_status: "dismissed",
    status_note: "appeal pending in related case", documents: [{ record_id: "r1", kind: "complaint", date: "2024-01-01" }],
    case_links: [{ label: "Appeal docket", url: "https://www.courtlistener.com/docket/1/" }, { label: "Bad", url: "javascript:x" }] } }] },
    [{ id: "r1", url: "/records/r1/", title: "Complaint", doc_date: "2024-01-01" }]);
  assert.equal(d.status, "dismissed");
  assert.equal(d.money, "");
  const [m] = ftcRows({ entries: [{ key: "ftc-y", text: "No money.", fields: { money_label: "$400M, pending appeal",
    documents: [{ record_id: "r1", kind: "complaint" }] } }] }, [{ id: "r1", url: "/records/r1/", title: "Complaint" }]);
  assert.equal(m.money, "$400M, pending appeal", "the editor's Money wording wins over the figure read from the first line");
  assert.deepEqual(d.badges, [{ cls: "dismissed", label: "Dismissed", note: "appeal pending in related case" }]);
  assert.deepEqual(d.court_filings.map((k) => k.label), ["Appeal docket"]);
  const [c] = ftcRows({ entries: [{ key: "ftc-z", text: "x", fields: { documents: [{ record_id: "r1", kind: "complaint" }],
    case_links: [{ label: "Old order", url: "https://example.gov/o", column: "2019 order" }, { label: "Other", url: "https://example.gov/p" }] } }] },
    [{ id: "r1", url: "/records/r1/", title: "Complaint" }]);
  assert.deepEqual(c.links.map((k) => k.label), ["complaint", "2019 order"], "only a filing with a column label reaches Links");
}

// Key-definition changes (plan 2026-12-25-001 R1-R6).
{
  const byId = new Map([["o", { id: "o", url: "/records/o/", textUrl: "/records/o/text/" }]]);
  const from = { label: "Old Co.", date: "2019-05-02", record_id: "o", page: 3, term: "Personal Information" };
  const v = ftcCompare({ relation: "variant", from, counts: { clauses_added: 1, words_changed: 2, clauses_removed: 0 },
    hunks: [{ added: "x" }], tag: "narrows" }, byId, "Personal Information");
  assert.equal(v.counts, "1 clause added, 2 words changed");
  assert.equal(v.tag, "narrows");
  assert.equal(v.from_url, "/records/o/text/#p3");
  const w = ftcCompare({ relation: "variant", renamed: true, from, tag: "wording only", hunks: [{ added: "x" }] }, byId, "Covered Information");
  assert.equal(`${w.label} ${w.suffix}`, "same wording as minor edits");
  assert.equal(w.renamed, "Personal Information");
  assert.equal(w.hunks.length, 0);
  assert.equal(ftcCompare(undefined, byId, "x"), null);
}

// ---- ITC 337 import bans: one row per investigation ----
{
  const itc = fs.readFileSync(path.join(outFix, "analyses/fixture-itc/index.html"), "utf8").replace(/\s+/g, " ");
  const main = itc.match(/<tr class="row"[\s\S]*?<\/tr>/g) || [];
  assert.equal(main.length, 2, "a case with no published document is left off");
  assert.ok(!itc.includes("Unpublished Things") && !itc.includes("unpublished-zz9999"), "and is never linked");
  assert.match(main[0], /337-TA-9901/, "latest ruling first");
  assert.match(itc, /Covers investigations with a ruling since 2024-12-17\. Showing 2 of 5;/, "coverage line");
  assert.match(main[0], /data-ban="yes"/);
  assert.match(main[1], /data-ban="no" data-tag="1"/);
  assert.match(main[0], /order \(PDF\)<\/a>/, "a public copy is linked as the order's PDF");
  assert.match(main[0], /exclusion_orders\.htm"[^>]*>USITC page<\/a>/, "a private copy links the official page");
  assert.match(main[0], /Same dates and status as the order above\./);
  assert.match(main[0], /Covered articles and exceptions/, "the quote and its exceptions are shown together");
  assert.match(main[1], /class="rtag">No domestic industry</, "tag");
  assert.ok(!itc.includes("Conditional Approvals"), "its own template, not another ledger's");
  const csv = fs.readFileSync(path.join(outFix, "analyses/fixture-itc/fixture-itc.csv"), "utf8").trim().split("\n");
  assert.equal(csv.length, 3, "header and every row");
  const json = JSON.parse(fs.readFileSync(path.join(outFix, "analyses/fixture-itc/fixture-itc.json"), "utf8"));
  assert.equal(json.rows.length, 2);
}

console.log("site check: ok");

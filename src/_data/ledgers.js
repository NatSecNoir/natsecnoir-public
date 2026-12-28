// Assembles each ledger-kind analysis into a table of rows at build time (KTD3/KTD4). A ledger mesh
// carries `kind: "ledger"`, `membership.lists_all` (the slugs a Record must all have to be a
// member), and overlay `entries`. Two grains are supported: the default `grain: "record"` renders
// one row per unfolded member Record (Team Telecom agreements); `grain: "row"` renders one row per
// approval, plus a placeholder per un-extracted member, so one Public Notice grants many rows
// (Conditional Approvals). A record-grain mesh with `profile: "presidential-order"` (CFIUS orders)
// is split out as `orders`: same grain, its own columns and template; `profile: "committee"` (Select
// Committee on China) likewise as `committee`. Membership is computed here
// against the mirrored Records, so a records mirror alone publishes a row (with pending markers) and
// the private app never renders the table.
// The row-assembly itself lives in ../lib/ledger-rows.js: this module has ONLY a default export,
// because Eleventy would otherwise load the module namespace and the rows would never reach the
// templates. The two grains are returned pre-split because Eleventy's YAML pagination.filter cannot
// express a grain test — the same reason analyses.js returns a pre-filtered `pages` array.
import loadRecords from "./records.js";
import loadAnalyses from "./analyses.js";
import { recordGrainRows, rowGrainRows, orderRows, committeeRows, ftcRows, FTC_TOPIC_LABELS, itcRows, itcExports } from "../lib/ledger-rows.js";
import { EXPIRING_DAYS } from "../lib/approvals-status.js";

export default function () {
  const analyses = loadAnalyses().all.filter((a) => a.kind === "ledger");
  if (!analyses.length) return { all: [], byId: {}, recordGrain: [], rowGrain: [], orders: [], committee: [], ftc: [], itc: [] };

  const records = loadRecords().all;
  // Compute the build stamp once here, never at module import, so a long-lived process re-derives
  // view-time status against the actual build date (KTD5).
  const today = new Date();

  const all = [];
  const idIndex = {};
  const recordGrain = [];
  const rowGrain = [];
  const orders = [];
  const committee = [];
  const ftc = [];
  const itc = [];
  for (const mesh of analyses) {
    const grain = mesh.grain || "record";
    // R14: the stamp is the last accepted change; fall back to currency_date only when a mesh has
    // never accepted anything, so a check run that accepts nothing does not move the stamp.
    const currency_date = mesh.last_changed || mesh.currency_date || "";
    let led;
    if (mesh.profile === "itc-337") {
      // ITC 337 import bans: one row per investigation, its own template (analysis-itc.njk).
      const rows = itcRows(mesh, records);
      const built_at = today.toISOString();
      const exports = itcExports(rows);
      led = { ...mesh, rows, count: rows.length, currency_date, built_at, csv_rows: exports.csv,
              export_json: { built_at, currency_date, rows: exports.rows } };
      itc.push(led);
    } else if (mesh.profile === "ftc-order") {
      // FTC Privacy, Security & AI Orders: case grain (one row per matter, many Records), its own template.
      const rows = ftcRows(mesh, records);
      const built_at = today.toISOString();
      const cases = rows.filter((r) => !r.placeholder);
      const exportRows = cases.map((r) => ({
        id: r.id, date: r.date, company: r.company, status: r.status, order_type: r.order_type, forum: r.forum,
        legal_authority: r.authority, money: r.money, topics: r.topics.map((t) => t.slug), requires: r.lines,
        requires_from: r.source_note ? r.source_note.split(";")[0] : "order",
        key_definitions: r.key_definitions.map((k) => ({ term: k.term, page: k.page, url: k.url,
          worded_differently_from: k.cmp && k.cmp.relation === "variant" ? k.cmp.from : "" })),
        case_url: r.case_url,
        documents: [...r.documents, ...r.earlier].map((d) => ({ kind: d.kind, date: d.date, earlier: d.earlier,
          record_url: d.record_url, pdf_url: d.pdf_url })),
      }));
      // CSV: one cell per field, lists joined (lines with " | ", topics and terms with "; ").
      const csvRows = exportRows.map((r) => [r.id, r.date, r.company, r.status, r.order_type, r.forum,
        r.legal_authority, r.money, r.topics.join("; "), r.requires.join(" | "), r.requires_from,
        r.key_definitions.map((k) => `${k.term}${k.page ? ` (p. ${k.page})` : ""}`
          + (k.worded_differently_from ? ` worded differently from ${k.worded_differently_from}` : "")).join("; "),
        r.case_url, (r.documents.find((d) => !d.earlier) || {}).record_url || ""]);
      const topics = Object.entries(FTC_TOPIC_LABELS)
        .map(([slug, label]) => ({ slug, label, n: cases.filter((r) => r.topics.some((t) => t.slug === slug)).length }))
        .filter((t) => t.n);
      led = { ...mesh, rows, count: cases.length, pending_records: rows.length - cases.length, topics, currency_date,
              built_at, export_rows: exportRows, csv_rows: csvRows, export_json: { built_at, currency_date, rows: exportRows } };
      ftc.push(led);
    } else if (grain === "row") {
      const rows = rowGrainRows(mesh, records, today);
      // Machine-readable export: accepted rows only (placeholders are un-extracted, so they carry
      // no status or models and are excluded from the CSV/JSON per R12).
      const exportRows = rows
        .filter((r) => !r.placeholder)
        .map((r) => ({
          id: r.id, record_id: r.record_id, entity: r.entity, category: r.category,
          issuer: r.issuer, models: r.models, pn_date: r.doc_date,
          termination_date: r.termination_date, status: r.status_at_build, da: r.da,
          record_url: r.record_url, pdf_url: r.pdf_url, source_url: r.source_url,
        }));
      const authority_url = "https://www.fcc.gov/supplychain/coveredlist";
      const built_at = today.toISOString();
      const pending_records = rows.filter((r) => r.placeholder).length;
      // Distinct categories present among accepted rows, for the category chip group.
      const categories = [...new Set(rows.filter((r) => !r.placeholder).map((r) => r.category).filter(Boolean))].sort();
      led = {
        ...mesh, rows, count: rows.length, expiring_days: EXPIRING_DAYS, currency_date,
        built_at, authority_url, pending_records, categories, export_rows: exportRows,
        export_json: { built_at, currency_date, authority_url, expiring_days: EXPIRING_DAYS, pending_records, rows: exportRows },
      };
      rowGrain.push(led);
    } else if (mesh.profile === "presidential-order") {
      // CFIUS orders ledger: record grain with its own columns and template (analysis-orders.njk).
      const rows = orderRows(mesh, records);
      const built_at = today.toISOString();
      const exportRows = rows.map((r) => ({
        id: r.id, signed: r.doc_date, president: r.president, acquirer: r.acquirer,
        acquirer_parent: r.acquirer_parent, acquirer_country: r.country, target: r.target, sector: r.sector,
        action: r.action, deadline_days: r.deadline.days, deadline_date: r.deadline.date,
        deadline_extended_to: r.deadline.extended_to, status: r.status, status_source: r.status_source,
        citation: r.docket, record_url: r.record_url, pdf_url: r.pdf_url,
      }));
      // Notes below the table (mesh `notes`): each a line of editor-written HTML, optionally listing
      // records — resolved here to record/PDF links; an id that is not a mirrored record is skipped.
      const byId = new Map(records.map((r) => [r.id, r]));
      const notes = (mesh.notes || []).map((n) => ({
        html: n.html || "",
        records: (n.records || []).map((x) => {
          const r = byId.get(x.id);
          return r ? { label: x.label || r.title, date: r.doc_date, record_url: r.url, pdf_url: r.copy || "" } : null;
        }).filter(Boolean),
      }));
      led = { ...mesh, rows, count: rows.length, currency_date, built_at, export_rows: exportRows, notes,
              export_json: { built_at, currency_date, rows: exportRows } };
      orders.push(led);
    } else if (mesh.profile === "committee") {
      // Select Committee on China: record grain with its own columns and template (analysis-committee.njk).
      const rows = committeeRows(mesh, records);
      const counts = { letter: 0, report: 0, hearing: 0 };
      for (const r of rows) counts[r.type] += 1;
      led = { ...mesh, rows, count: rows.length, counts, currency_date };
      committee.push(led);
    } else {
      const rows = recordGrainRows(mesh, records);
      led = { ...mesh, rows, count: rows.length, currency_date };
      recordGrain.push(led);
    }
    all.push(led);
    idIndex[mesh.id] = led;
  }
  all.sort((a, b) => (b.doc_date || "").localeCompare(a.doc_date || "") || b.id.localeCompare(a.id));
  return { all, byId: idIndex, recordGrain, rowGrain, orders, committee, ftc, itc };
}

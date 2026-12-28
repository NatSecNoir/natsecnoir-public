// Pure row-assembly for ledger-kind analyses, split out of src/_data/ledgers.js so it can be unit
// tested directly and so the data file exposes only its default export (Eleventy treats a global
// _data module's default as the data global; adding named exports there makes Eleventy load the
// module namespace instead of calling the default, so the assembled rows never reach the templates
// and pagination fails with "Could not find pagination data"). Two grains: `record` (one row per
// unfolded member Record, Team Telecom) and `row` (one row per approval, Conditional Approvals).
import { statusOf, daOfDocket, NO_MODELS_SENTINEL } from "./approvals-status.js";

// Terms/models live in the entry `text`, one bullet per line (KTD2). Empty lines are dropped.
function linesOf(entry) {
  return (entry && entry.text ? entry.text.split("\n") : []).map((t) => t.trim()).filter(Boolean);
}

// The stored copy is the only source link on the page: its R2 URL.
const pdfOf = (r) => (r && r.copy) || "";

// doc_type in the stored form the private app compares on: trimmed, lowercased, inner whitespace collapsed.
export const normalizeDocType = (s) => String(s || "").trim().replace(/\s+/g, " ").toLowerCase();

// Whether a Record carries every membership slug the mesh requires and, when the mesh sets
// `membership.doc_types` (the CFIUS orders ledger), one of those document types.
function memberTest(mesh) {
  const wants = (mesh.membership && mesh.membership.lists_all) || [];
  const types = mesh.membership && mesh.membership.doc_types ? mesh.membership.doc_types.map(normalizeDocType) : null;
  return (r) => wants.length > 0 && wants.every((slug) => (r.lists || []).some((l) => l.slug === slug))
    && (!types || types.includes(normalizeDocType(r.doc_type)));
}

// The Company column shows the entity, not the whole title: a Team Telecom agreement title in the house
// format ("Plant Telephone Company — Letter of Agreement (Team Telecom, Docket …)", enforced privately
// by records.tt_title_ok) gives "Plant Telephone Company". Any other title is shown as it is.
const TT_TITLE = /^(.+?) — (?:Letter of Agreement|National Security Agreement|Mitigation Agreement) \(Team Telecom(?:, Docket .+)?\)$/;
export const partyOf = (title) => { const t = String(title || ""); const m = TT_TITLE.exec(t); return m ? m[1] : t; };

// grain: "record" — one row per unfolded member, superseding/companion instruments folded beneath
// their parent row. The original ledger body, unchanged in behaviour.
export function recordGrainRows(mesh, records) {
  const byId = new Map(records.map((r) => [r.id, r]));
  const entries = new Map((mesh.entries || []).map((e) => [e.key, e]));
  const isMember = memberTest(mesh);
  const members = records.filter(isMember);
  const labelOf = (entry, r) => (entry && entry.label) || partyOf(r && r.title) || "";

  // Ids folded beneath a parent: named in some member's chain.supersedes or .companion.
  const folded = new Set();
  for (const r of members) {
    const chain = (entries.get(r.id) || {}).chain || {};
    for (const id of [...(chain.supersedes || []), ...(chain.companion || [])]) folded.add(id);
  }

  const rows = members.filter((r) => !folded.has(r.id)).map((r) => {
    const entry = entries.get(r.id);
    const fields = (entry && entry.fields) || {};
    const chain = (entry && entry.chain) || {};
    const terms = linesOf(entry);
    const agencies = fields.agencies || [];
    const company = labelOf(entry, r);

    // History: each folded id this row names, tagged by which list named it, in date order.
    const history = [];
    for (const [rel, ids] of [["superseded", chain.supersedes || []], ["companion", chain.companion || []]]) {
      for (const id of ids) {
        const h = byId.get(id);
        if (!h) continue; // a named id that is not a mirrored member is silently skipped
        history.push({
          rel, id,
          label: (entries.get(id) || {}).label || partyOf(h.title),
          date: h.doc_date, docket: h.docket || "",
          record_url: h.url, pdf_url: pdfOf(h),
        });
      }
    }
    history.sort((a, b) => (b.date || "").localeCompare(a.date || "") || a.id.localeCompare(b.id));

    const search = [company, r.title, fields.transaction_type, agencies.join(" "), fields.country,
      r.docket, ...(r.entities || [])].filter(Boolean).join(" ").toLowerCase().replace(/\s+/g, " ");

    return {
      id: r.id, date: r.doc_date, doc_date: r.doc_date, company,
      transaction_type: fields.transaction_type || "", agencies, country: fields.country || "",
      docket: r.docket || "", terms,
      record_url: r.url, pdf_url: pdfOf(r),
      history,
      foldsummary: history.map((h) => `${h.rel} · ${h.label}`).join("; "),
      // "pending" only until the row has an accepted entry; after review an empty field is a dash, since
      // the instrument did not state it (owner 2026-11-07: e.g. no foreign country named in a U.S. LOA).
      pending: {
        type: !entry, agencies: !entry, country: !entry, terms: !entry,
      },
      search,
    };
  });
  rows.sort((a, b) => (b.doc_date || "").localeCompare(a.doc_date || "") || a.id.localeCompare(b.id));
  return rows;
}

// grain: "row" — one row per entry whose `record_id` is a current member (R3: an entry whose Record
// lost a tag or approval is dropped), plus one placeholder row per member with no entry (R1). Each
// row joins its Record for the PN date, DA, and links, which are never stored in the overlay so they
// cannot drift. Rows are generic; the template names the columns.
export function rowGrainRows(mesh, records, today) {
  const byId = new Map(records.map((r) => [r.id, r]));
  const isMember = memberTest(mesh);
  const members = records.filter(isMember);
  const memberIds = new Set(members.map((r) => r.id));

  const rows = [];
  const covered = new Set(); // member ids already represented by an accepted row or an amendment
  for (const e of mesh.entries || []) {
    const rid = e.record_id;
    if (!rid || !memberIds.has(rid)) continue;
    const rec = byId.get(rid);
    const fields = e.fields || {};
    const lines = linesOf(e);
    const noModels = lines.length === 0 || (lines.length === 1 && lines[0] === NO_MODELS_SENTINEL);
    const models = noModels ? [] : lines;
    const termination_date = fields.termination_date || null;
    const status_at_build = statusOf(termination_date, today);
    const entity = e.label || (rec && rec.title) || "";
    const category = fields.category || "";
    const issuer = fields.issuer || "";
    const da = daOfDocket(rec && rec.docket);
    const amendments = (e.amendments || []).map((a) => {
      const ar = byId.get(a.record_id);
      covered.add(a.record_id); // an amending PN is folded here, not shown as a pending placeholder
      return {
        record_id: a.record_id, page: a.page || "", note: a.note || "",
        da: daOfDocket(ar && ar.docket), record_url: ar ? ar.url : "", pdf_url: pdfOf(ar),
        source_url: (ar && ar.source_url) || "",
        // A notice that removed the end date (e.g. the 2026-07 DoW determination reported in DA 26-768)
        // reads "end date lifted" in the Termination column; any other amendment reads "amended".
        lifted: /^termination lifted/i.test(a.note || ""),
      };
    });
    const search = [entity, ...models, category, issuer, da].filter(Boolean).join(" ")
      .toLowerCase().replace(/\s+/g, " ");
    covered.add(rid);
    rows.push({
      id: e.key, record_id: rid, doc_date: rec ? rec.doc_date : "", da,
      entity, category, issuer, models, termination_date, status_at_build,
      record_url: rec ? rec.url : "", pdf_url: pdfOf(rec), source_url: (rec && rec.source_url) || "", amendments,
      pending: { models: noModels, category: !category, issuer: !issuer, termination_date: false },
      search, lists: [category, status_at_build].filter(Boolean), placeholder: false,
    });
  }

  // Placeholders: members not yet represented by any accepted row or amendment.
  for (const r of members) {
    if (covered.has(r.id)) continue;
    const da = daOfDocket(r.docket);
    const entity = r.title || "";
    rows.push({
      id: r.id, record_id: r.id, doc_date: r.doc_date, da,
      entity, category: "", issuer: "", models: [], termination_date: null, status_at_build: "",
      record_url: r.url, pdf_url: pdfOf(r), source_url: r.source_url || "", amendments: [],
      pending: { models: true, category: true, issuer: true, termination_date: true },
      search: [entity, da].filter(Boolean).join(" ").toLowerCase().replace(/\s+/g, " "),
      lists: [], placeholder: true,
    });
  }
  rows.sort((a, b) => (b.doc_date || "").localeCompare(a.doc_date || "") || a.id.localeCompare(b.id));
  return rows;
}

// Profile `presidential-order` (CFIUS orders ledger): one row per unfolded member order, an amending
// order folded beneath as a companion (as Team Telecom), plus the hand-set facts the editor sources —
// status, a deadline extension — and `related` records (litigation) linked from the detail row.
// Deadline: "N days (date)" when the order counts from its own date; a date the order itself states
// wins; an extension replaces the shown date and keeps the original term.
function addDays(iso, days) {
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return "";
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function orderDeadline(fields, signed, extension) {
  const days = Number.isInteger(fields.deadline_days) ? fields.deadline_days : null;
  const stated = fields.deadline_date || "";
  const computed = !stated && days !== null && fields.deadline_from === "order date" ? addDays(signed, days) : "";
  const date = stated || computed;
  const ext = extension && extension.date ? extension : null;
  return {
    days, date, stated: Boolean(stated),
    extended_to: ext ? ext.date : "", extension_source: ext ? ext.source || "" : "",
    basis: !date && days !== null && fields.deadline_from && fields.deadline_from !== "order date" ? "counted from a date other than the order" : "",
    has_days: days !== null, absent: days === null && !date,
  };
}

export function orderRows(mesh, records) {
  const byId = new Map(records.map((r) => [r.id, r]));
  const entries = new Map((mesh.entries || []).map((e) => [e.key, e]));
  const isMember = memberTest(mesh);
  const members = records.filter(isMember);

  const folded = new Set();
  for (const r of members) {
    const chain = (entries.get(r.id) || {}).chain || {};
    for (const id of [...(chain.supersedes || []), ...(chain.companion || [])]) folded.add(id);
  }

  const linkOf = (rel, id) => {
    const h = byId.get(id);
    if (!h) return null; // not a mirrored (approved) record: skipped, never a dead link
    return { rel, id, label: (entries.get(id) || {}).label || h.title, date: h.doc_date, docket: h.docket || "",
             record_url: h.url, pdf_url: pdfOf(h) };
  };

  const rows = members.filter((r) => !folded.has(r.id)).map((r) => {
    const entry = entries.get(r.id) || {};
    const fields = entry.fields || {};
    const chain = entry.chain || {};
    const terms = linesOf(entry);
    const history = [];
    for (const [rel, ids] of [["superseded", chain.supersedes || []], ["companion", chain.companion || []], ["related", entry.related || []]]) {
      for (const id of ids) { const h = linkOf(rel, id); if (h) history.push(h); }
    }
    history.sort((a, b) => (b.date || "").localeCompare(a.date || "") || a.id.localeCompare(b.id));
    const folds = history.filter((h) => h.rel !== "related");
    const status = entry.status && entry.status.value ? entry.status : null;
    const deadline = orderDeadline(fields, r.doc_date, entry.deadline_extended_to);
    const acquirer = fields.acquirer || entry.label || r.title || "";
    const search = [acquirer, fields.acquirer_parent, fields.acquirer_country, fields.target, fields.sector,
      fields.action, fields.president, status && status.value, r.docket, r.title, ...(r.entities || [])]
      .filter(Boolean).join(" ").toLowerCase().replace(/\s+/g, " ");
    return {
      id: r.id, date: r.doc_date, doc_date: r.doc_date,
      president: fields.president || "", acquirer, acquirer_parent: fields.acquirer_parent || "",
      country: fields.acquirer_country || "", target: fields.target || "", sector: fields.sector || "",
      action: fields.action || "", deadline,
      status: status ? status.value : "", status_source: status ? status.source || "" : "",
      status_class: status ? `s-${status.value.replace(/\s+/g, "-")}` : "",
      docket: r.docket || "", terms, record_url: r.url, pdf_url: pdfOf(r),
      history, foldsummary: folds.map((h) => `${h.rel} · ${h.label}`).join("; "), foldcount: folds.length,
      pending: {
        president: !fields.president, acquirer: !fields.acquirer, country: !fields.acquirer_country,
        target: !fields.target, sector: !fields.sector, action: !fields.action,
        deadline: !Object.keys(fields).length, status: !status, terms: !terms.length,
      },
      search,
    };
  });
  rows.sort((a, b) => (b.doc_date || "").localeCompare(a.doc_date || "") || a.id.localeCompare(b.id));
  return rows;
}

// Select Committee on China (profile "committee", plan 2026-11-08-001 U7/U10): one row per approved letter,
// report, or hearing. Row fields come from the accepted mesh entry (built from Record metadata in the
// private app: addressee, witness names, committee page, video links); the title is always the live
// Record title. A hearing row links the committee's transcript when that Record is published and linked
// to the hearing through `related`. Newest first.
const COMMITTEE_TYPES = { letter: "Letter", report: "Report", hearing: "Hearing" };
export function committeeRows(mesh, records) {
  const byId = new Map(records.map((r) => [r.id, r]));
  const entries = new Map((mesh.entries || []).map((e) => [e.key, e]));
  const isMember = memberTest(mesh);
  const rows = [];
  for (const r of records.filter(isMember)) {
    const type = normalizeDocType(r.doc_type);
    if (!COMMITTEE_TYPES[type]) continue;
    const f = (entries.get(r.id) || {}).fields || {};
    const transcript = (r.linked || []).map((l) => byId.get(l.id))
      .find((o) => o && normalizeDocType(o.doc_type) === "hearing transcript");
    const videos = (f.video_urls || r.video_urls || []).filter((u) => /^https:\/\/www\.youtube\.com\/watch\?v=[A-Za-z0-9_-]{11}$/.test(u));
    const date = f.date || r.hearing_date || r.doc_date || "";
    const who = f.who !== undefined ? f.who : (type === "letter" ? r.addressee || "" : "");
    const committee_url = /^https:\/\/chinaselectcommittee\.house\.gov\//.test(f.committee_url || r.source_url || "")
      ? (f.committee_url || r.source_url) : "";
    rows.push({
      id: r.id, date, type, type_label: COMMITTEE_TYPES[type], title: r.title, record_url: r.url, who,
      committee_url, video_urls: videos, transcript_url: transcript ? transcript.url : "",
      search: [date, type, r.title, who].join(" ").toLowerCase().replace(/\s+/g, " "),
    });
  }
  rows.sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
  return rows;
}

// FTC Privacy, Security & AI Orders (profile "ftc-order"; plans 2026-12-17-001, 2026-12-19-001): case grain —
// one row per case from the accepted mesh entry, with every attached Record that is mirrored. Columns: Date ·
// Company (badges) · Forum · Legal authority · Topics · What it requires (the entry's lines, money first). A
// published member Record that no row names yet shows as a pending placeholder, as on the other ledgers.
// Key definitions link to the order's page on its text view once the text is public, else to the record.
export const FTC_TOPIC_LABELS = { privacy: "Privacy", security: "Security", ai: "AI & algorithms" };
const FTC_SOURCE_NOTE = {
  "FTC analysis": "From the FTC's analysis of the proposed order",
  "DOJ announcement": "From the Justice Department's announcement",
  "court opinion": "From the court's opinion",
};
const FTC_KIND_LABEL = { order: "order", analysis: "FTC analysis", announcement: "DOJ announcement",
  opinion: "court opinion", complaint: "complaint", other: "document" };

// The Money column: the first dollar figure of the first line (the reading puts money first), shortened
// ("$275M", "$5B", "$2.25M"); "None" when the line says no money; blank when neither. Code only.
export function ftcMoney(first) {
  const line = first || "";
  if (/^\s*no (money|monetary)/i.test(line)) return "None";
  const m = line.match(/\$\s?([\d,]+(?:\.\d+)?)(?:\s*(million|billion|thousand))?/i);
  if (!m) return "";
  const mult = { thousand: 1e3, million: 1e6, billion: 1e9 }[(m[2] || "").toLowerCase()] || 1;
  const n = parseFloat(m[1].replace(/,/g, "")) * mult;
  const short = (v, unit) => `$${+(v.toFixed(2))}${unit}`;
  if (n >= 1e9) return short(n / 1e9, "B");
  if (n >= 1e6) return short(n / 1e6, "M");
  if (n >= 1e3) return short(n / 1e3, "K");
  return `$${n}`;
}

function ftcPageLink(r, page) {
  if (!r) return "";
  return r.textUrl && page ? `${r.textUrl}#p${page}` : r.url;
}

// How a key definition differs from its closest earlier version (plan 2026-12-25-001 R1-R6): the mesh carries
// an allowlisted `compare`; the changed words are present only when both orders' text is public.
export function ftcCompare(c, byId, term) {
  if (!c || !["same", "variant"].includes(c.relation)) return null; // unlike definitions are not compared (editor 2026-12-27)
  const src = c.from || {};
  const rec = byId.get(src.record_id);
  const year = (src.date || "").slice(0, 4);
  const counts = c.counts || {};
  const parts = [["clauses_added", "clause added", "clauses added"], ["clauses_removed", "clause removed", "clauses removed"],
    ["words_changed", "word changed", "words changed"]]
    .filter(([k]) => counts[k]).map(([k, one, many]) => `${counts[k]} ${counts[k] === 1 ? one : many}`);
  const minor = c.relation === "variant" && c.tag === "wording only";
  const relation = minor ? "same" : c.relation;
  return {
    relation,
    label: { same: "same wording as", variant: "variant of" }[relation],
    from: year ? `${src.label} (${year})` : src.label || "an earlier order",
    from_url: ftcPageLink(rec, src.page), from_short: src.label || "", from_page: src.page,
    renamed: c.renamed && src.term && src.term !== term ? src.term : "",
    suffix: minor ? "minor edits" : "",
    counts: relation === "variant" ? parts.join(", ") : "",
    tag: relation === "variant" ? c.tag || "" : "",
    note: relation === "variant" ? c.note || "" : "",
    hunks: relation === "variant" ? c.hunks || [] : [],
  };
}

function ftcBadges(f) {
  const out = [];
  const status = f.case_status === "withdrawn" || f.case_status === "dismissed" ? f.case_status
    : (f.documents || []).some((d) => d.kind === "order" && d.stage === "final" && (d.status || "current") === "current")
      ? "final" : (f.documents || []).length ? "proposed" : "";
  if (status === "proposed" && f.awaiting_final) {
    // Still proposed 180 days on (set by the mirror; editor 2026-12-25): clears when the final order is on the row.
    out.push({ cls: "awaiting", label: "Final order awaiting upload", note: f.proposed_date ? `proposed ${f.proposed_date}` : "" });
  } else if (status === "proposed") {
    const bits = [f.proposed_date, f.comment_by ? `comments by ${f.comment_by}` : ""].filter(Boolean);
    out.push({ cls: "proposed", label: "Proposed", note: bits.join(" · ") });
  }
  if (status === "withdrawn") out.push({ cls: "withdrawn", label: "Withdrawn", note: "" });
  if (status === "dismissed") out.push({ cls: "dismissed", label: "Dismissed", note: f.status_note || "" });
  if (f.order_type === "litigated" || f.order_type === "vacated") {
    out.push({ cls: f.order_type, label: f.order_type === "vacated" ? "Vacated" : "Litigated", note: "" });
  }
  return { status, badges: out };
}

export function ftcRows(mesh, records) {
  const byId = new Map(records.map((r) => [r.id, r]));
  const isMember = memberTest(mesh);
  const named = new Set();
  const rows = [];
  for (const e of mesh.entries || []) {
    const f = e.fields || {};
    const docs = (f.documents || []).map((d) => {
      named.add(d.record_id);
      const r = byId.get(d.record_id);
      if (!r) return null; // not mirrored (unpublished): never a dead link
      return { id: r.id, kind: d.kind, kind_label: FTC_KIND_LABEL[d.kind] || "document", date: d.date || r.doc_date,
               title: r.title, record_url: r.url, pdf_url: pdfOf(r), earlier: (d.status || "current") !== "current",
               stage: d.stage || "" };
    }).filter(Boolean);
    if (!docs.length) continue; // a row whose Records are all unpublished stays off the page
    docs.sort((a, b) => (a.date || "").localeCompare(b.date || ""));
    const topics = (f.topics || []).map((t) => ({ slug: t, label: FTC_TOPIC_LABELS[t] || t }));
    const lines = (e.text || "").split("\n").map((l) => l.trim()).filter(Boolean);
    const { status, badges } = ftcBadges(f);
    const keyDefs = (f.key_definitions || []).filter((k) => byId.has(k.record_id)).map((k) => (
      { term: k.term, page: k.page, url: ftcPageLink(byId.get(k.record_id), k.page), cmp: ftcCompare(k.compare, byId, k.term), quote: k.quote || "" }));
    // Links column: the current order if it is in, else the newest current document; the complaint before it
    // (editor 2026-12-25: "complaint · order" or "complaint · proposed order").
    const current = docs.filter((d) => !d.earlier);
    const main = current.find((d) => d.kind === "order") || current[current.length - 1];
    const complaint = current.filter((d) => d.kind === "complaint").pop();
    const linkOf = (d) => ({ label: d.kind === "order" && d.stage === "proposed" ? "proposed order" : d.kind_label,
                             record_url: d.record_url, pdf_url: d.pdf_url });
    const links = [complaint, main].filter((d, i, a) => d && a.indexOf(d) === i).map(linkOf);
    // A court filing the editor also wants in the Links column carries its short label in `column`.
    for (const k of f.case_links || []) {
      if (k.column && /^https:\/\//.test(k.url || "")) links.push({ label: k.column, record_url: k.url, pdf_url: "" });
    }
    const company = f.company || e.label || docs[0].title;
    const source_note = f.requires_source && f.requires_source !== "order" && f.requires_source !== "editor"
      ? `${FTC_SOURCE_NOTE[f.requires_source] || `From the ${f.requires_source}`}; the order's text is not in yet.` : "";
    rows.push({
      id: e.key, date: f.date || docs[0].date, company, badges, status, topics,
      forum: f.forum_label || (f.forum === "administrative" ? "FTC" : ""), authority: f.authority || "",
      lines, money: f.money_label || ftcMoney(lines[0]), source_note, key_definitions: keyDefs, order_type: f.order_type || "",
      court_filings: (f.case_links || []).filter((k) => k.label && /^https:\/\//.test(k.url || "")),
      case_url: e.case_url || "", documents: docs.filter((d) => !d.earlier), earlier: docs.filter((d) => d.earlier),
      record_url: (main || docs[0]).record_url, pdf_url: (main || docs[0]).pdf_url, links, placeholder: false,
      search: [company, ...topics.map((t) => t.label), f.authority, f.forum_label, ...lines, e.key,
        ...badges.map((b) => b.label), ...keyDefs.map((k) => k.term), ...docs.map((d) => d.title)]
        .filter(Boolean).join(" ").toLowerCase().replace(/\s+/g, " "),
    });
  }
  for (const r of records.filter(isMember)) {
    if (named.has(r.id)) continue;
    rows.push({ id: r.id, date: r.doc_date, company: r.title, badges: [], status: "", topics: [], forum: "",
      authority: "", lines: [], money: "", source_note: "", key_definitions: [], order_type: "", case_url: "",
      documents: [{ id: r.id, kind: "other", kind_label: "document", date: r.doc_date, title: r.title,
                    record_url: r.url, pdf_url: pdfOf(r) }], earlier: [], record_url: r.url, pdf_url: pdfOf(r),
      court_filings: [], placeholder: true, search: [r.title, r.docket].filter(Boolean).join(" ").toLowerCase() });
  }
  rows.sort((a, b) => (b.date || "").localeCompare(a.date || "") || a.id.localeCompare(b.id));
  return rows;
}

// ITC Section 337 import bans (private plan 2026-12-25-001 U16): one row per investigation, built by the private
// app. The page shows what the mesh says; it decides only which links exist. A document is linked through its
// mirrored Record; its PDF only when the Record's copy is public, else the official page it came from.
const ITC_BAN_FILTER = { "in force": "yes", pending: "pending", none: "no" };
const ITC_BAN_CLASS = { "in force": "yes", pending: "pending", none: "no", checking: "check" };

export function itcRows(mesh, records) {
  const byId = new Map(records.map((r) => [r.id, r]));
  const doc = (d) => {
    const r = d && d.record ? byId.get(d.record) : null;
    if (!r) return { record_url: "", pdf_url: "", source_url: "" };
    const pdf = pdfOf(r);
    return { record_url: r.url, pdf_url: pdf, source_url: pdf ? "" : (/^https:\/\//.test(d.link || "") ? d.link : "") };
  };
  const rows = [];
  for (const e of mesh.entries || []) {
    const f = e.fields || {};
    const timeline = (f.timeline || []).map((t) => ({ date: t.date, text: t.text, ...doc(t) }));
    if (!timeline.some((t) => t.record_url)) continue; // no published document: the row stays off the page
    let above = "";
    const orders = (f.orders || []).map((o) => {
      const same = Boolean(o.status) && o.status === above; // the exclusion order's line drops "Final and in force"
      above = o.status || above;
      return { ...o, ...doc(o), same_as_above: same };
    });
    const bans = (f.import_ban || []).map((b) => ({ ...b, cls: ITC_BAN_CLASS[b.state] || "check" }));
    const respondents = f.respondents || [];
    const countries = [...new Set(respondents.map((r) => r.country).filter(Boolean))].sort();
    const patents = f.patents || [];
    const appeals = (f.appeals || []).map((a) => ({ ...a, url: /^https:\/\//.test(a.link || "") ? a.link : "" }));
    const tag = f.no_violation_reason || null;
    const latest = f.latest_ruling ? { ...f.latest_ruling, ...doc(f.latest_ruling) } : null;
    rows.push({
      id: e.key, number: f.number || "", product: f.product || "", complainants: f.complainants || [], respondents,
      countries, disposition: f.disposition || "", tag, orders, patents, appeals, latest, timeline, bans,
      ban_note: f.import_ban_note || "", notes: f.notes || [],
      ban_filter: [...new Set(bans.map((b) => ITC_BAN_FILTER[b.state]).filter(Boolean))].join(" "),
      search: [f.number, f.product, ...(f.complainants || []), ...respondents.flatMap((r) => [r.name, r.country]),
        ...bans.map((b) => `${b.answer} ${b.text}`), f.disposition, ...patents.flatMap((p) => [p.number, String(p.number).replace(/,/g, "")]),
        tag && tag.tag].filter(Boolean).join(" ").toLowerCase().replace(/\s+/g, " "),
    });
  }
  const at = (r) => (r.latest && r.latest.date) || "";
  rows.sort((a, b) => at(b).localeCompare(at(a)) || b.id.localeCompare(a.id));
  return rows;
}

export function itcExports(rows) {
  const out = rows.map((r) => ({
    case: r.number, product: r.product, complainants: r.complainants,
    respondents: r.respondents.map((x) => (x.country ? `${x.name} (${x.country})` : x.name)),
    import_ban: [...r.bans.map((b) => `${b.answer} ${b.text}`.trim()), r.ban_note].filter(Boolean),
    disposition: r.disposition, tag: r.tag ? r.tag.tag : "",
    orders: r.orders.map((o) => [o.type, o.status, o.term].filter(Boolean).join(": ")),
    patents: r.patents.map((p) => (p.expires ? `${p.number} (expires ${p.expires})` : p.number)),
    appeals: r.appeals.map((a) => (a.numbers && a.numbers.length ? `${a.numbers.join(", ")}: ${a.text}` : a.text)),
    latest_ruling_date: r.latest ? r.latest.date : "", latest_ruling: r.latest ? r.latest.text : "",
  }));
  const head = Object.keys(out[0] || { case: "" });
  return { rows: out, csv: [head, ...out.map((r) => head.map((k) => (Array.isArray(r[k]) ? r[k].join("; ") : r[k])))] };
}

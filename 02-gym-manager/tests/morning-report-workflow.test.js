"use strict";
// Checks for GM Morning Report (Task 7.9). Node built-in test runner, no dependencies.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const WF_DIR = path.join(ROOT, "workflows");
const TEMPLATE = path.join(ROOT, "sheet-template");
const LOGIC = fs.readFileSync(path.join(ROOT, "logic", "gym-logic.js"), "utf8");
const REPORT = "GM-Morning-Report.json";

const ALLOWED_VERSIONS = {
  "n8n-nodes-base.set": [3.4],
  "n8n-nodes-base.code": [2],
  "n8n-nodes-base.googleSheets": [4.7],
  "n8n-nodes-base.gmail": [2.2],
  "n8n-nodes-base.executeWorkflow": [1.3],
  "n8n-nodes-base.scheduleTrigger": [1.3],
  "n8n-nodes-base.manualTrigger": [1],
  "@n8n/n8n-nodes-langchain.googleGemini": [1.2],
};
const CRED_NAMES = {
  googleSheetsOAuth2Api: "Google Sheets account",
  gmailOAuth2: "Gmail account",
  googlePalmApi: "Google Gemini(PaLM) Api account",
};

function load(name) {
  const file = path.join(WF_DIR, name);
  assert.ok(fs.existsSync(file), name + " must exist");
  const text = fs.readFileSync(file, "utf8");
  return { text, wf: JSON.parse(text) };
}
const node = (wf, name) => {
  const n = wf.nodes.find((x) => x.name === name);
  assert.ok(n, "node " + name);
  return n;
};
const targets = (wf, from, branch) => (((wf.connections[from] || {}).main || [])[branch || 0] || []).map((t) => t.node);
function csvFile(file) {
  const lines = fs.readFileSync(file, "utf8").split(/\r?\n/).filter((l) => l.trim() !== "");
  const head = lines[0].split(",");
  return lines.slice(1).map((l) => {
    const c = l.split(",");
    const o = {};
    head.forEach((h, i) => { o[h] = c[i] === undefined ? "" : c[i]; });
    return o;
  });
}
const csv = (name) => csvFile(path.join(TEMPLATE, name));
const NONE = Symbol("first() returns undefined");
// Mock of n8n's $() and $input. A node that is not in `nodes` behaves like a node that did not run: it throws.
function run(nodeName, nodes, items) {
  const { wf } = load(REPORT);
  const code = node(wf, nodeName).parameters.jsCode;
  const lookup = (name) => {
    if (!(name in nodes)) {
      const fail = () => { throw new Error("Node '" + name + "' hasn't been executed"); };
      return { first: fail, all: fail };
    }
    const v = nodes[name];
    if (v === NONE) return { first: () => undefined, all: () => [] };
    const arr = Array.isArray(v) ? v : [v];
    return { first: () => ({ json: arr[0] }), all: () => arr.map((json) => ({ json })) };
  };
  const list = items || [];
  const out = new Function("$", "$input", code)(lookup, { all: () => list.map((json) => ({ json })), first: () => ({ json: list[0] }) });
  return out.map((o) => o.json);
}

// ---------- structure ----------
test("GM Morning Report: parses, node versions, settings, placeholders, credentials by name, no secrets", () => {
  const { text, wf } = load(REPORT);
  assert.equal(wf.name, "GM Morning Report");
  assert.deepEqual(wf.pinData, {});
  assert.deepEqual(wf.meta, {});
  assert.equal(wf.active, false);
  assert.equal(wf.id, undefined);
  assert.equal(wf.versionId, undefined);
  assert.equal(wf.settings.errorWorkflow, "PASTE_GM_ERROR_HANDLER_WORKFLOW_ID");
  assert.equal(wf.settings.timezone, "Europe/London");
  assert.equal(wf.settings.executionOrder, "v1");
  const names = new Set();
  const ids = new Set();
  for (const n of wf.nodes) {
    for (const f of ["type", "typeVersion", "position", "parameters", "name", "id"]) assert.ok(n[f] !== undefined, n.name + " missing " + f);
    assert.ok(!names.has(n.name), "duplicate node " + n.name);
    assert.ok(!ids.has(n.id), "duplicate id " + n.id);
    names.add(n.name);
    ids.add(n.id);
    assert.ok(ALLOWED_VERSIONS[n.type], "unexpected node type " + n.type);
    assert.ok(ALLOWED_VERSIONS[n.type].includes(n.typeVersion), n.name + " typeVersion " + n.typeVersion);
    for (const [kind, cred] of Object.entries(n.credentials || {})) {
      assert.equal(cred.name, CRED_NAMES[kind], n.name + " credential " + kind);
      assert.ok(cred.id === undefined || cred.id === "", n.name + " must not carry a credential id");
    }
  }
  for (const [from, outs] of Object.entries(wf.connections)) {
    assert.ok(names.has(from), "source " + from);
    for (const kind of Object.values(outs)) for (const br of kind) for (const t of br || []) assert.ok(names.has(t.node), from + " -> " + t.node);
  }
  assert.doesNotMatch(text, /AIza[0-9A-Za-z_-]{20}|sk_(test|live)_|rk_(test|live)_|whsec_|EAA[A-Za-z0-9]{20}|Bearer |instanceId|cachedResultUrl/);
  for (const m of text.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) || []) assert.match(m, /@example\.com$/);
  const stripped = text.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "");
  for (const m of stripped.match(/\+?\d[\d ()\-]{6,}\d/g) || []) assert.ok(m.replace(/\D/g, "") === "86400000", "phone-like number in file: " + m);
  assert.match(text, /PASTE_IRON_OAK_SHEET_ID/);
  assert.match(text, /PASTE_GM_SEND_MESSAGE_WORKFLOW_ID/);
});

test("GM Morning Report: schedule at 08:00 and manual trigger both feed Config; Config holds placeholders", () => {
  const { wf } = load(REPORT);
  const sched = wf.nodes.filter((n) => n.type === "n8n-nodes-base.scheduleTrigger");
  const manual = wf.nodes.filter((n) => n.type === "n8n-nodes-base.manualTrigger");
  assert.equal(sched.length, 1);
  assert.equal(manual.length, 1);
  assert.equal(sched[0].parameters.rule.interval[0].triggerAtHour, 8);
  assert.deepEqual(targets(wf, sched[0].name), ["Config"]);
  assert.deepEqual(targets(wf, manual[0].name), ["Config"]);
  const cfg = node(wf, "Config").parameters.assignments.assignments;
  assert.equal(cfg.find((a) => a.name === "sheet_id").value, "PASTE_IRON_OAK_SHEET_ID");
  assert.equal(cfg.find((a) => a.name === "workflow").value, "GM Morning Report");
  assert.deepEqual(targets(wf, "Config"), ["Read Settings"]);
  assert.deepEqual(targets(wf, "Read Settings"), ["Read Members"]);
  assert.deepEqual(targets(wf, "Read Members"), ["Read Payments"]);
  assert.deepEqual(targets(wf, "Read Payments"), ["Build Report"]);
});

test("GM Morning Report: three reads, never stop on an empty sheet", () => {
  const { wf } = load(REPORT);
  const reads = wf.nodes.filter((n) => n.type === "n8n-nodes-base.googleSheets" && n.parameters.operation === undefined);
  assert.deepEqual(reads.map((n) => n.parameters.sheetName.value).sort(), ["Members", "Payments", "Settings"]);
  for (const r of reads) {
    assert.equal(r.alwaysOutputData, true);
    assert.equal(r.executeOnce, true);
    assert.equal(r.parameters.documentId.mode, "id");
    assert.match(r.parameters.documentId.value, /\$\('Config'\)\.first\(\)\.json\.sheet_id/);
  }
});

test("GM Morning Report: Code nodes that use the logic contain gym-logic.js verbatim", () => {
  const { wf } = load(REPORT);
  const used = wf.nodes.filter((n) => n.type === "n8n-nodes-base.code" && /\b(todayIn|summarize)\(/.test(n.parameters.jsCode));
  assert.ok(used.length >= 1);
  assert.ok(used.some((n) => n.name === "Build Report"));
  for (const n of used) assert.ok(n.parameters.jsCode.includes(LOGIC), n.name + " must contain gym-logic.js");
});

test("GM Morning Report: Gemini node type, model, credential name, error output", () => {
  const { wf } = load(REPORT);
  const g = node(wf, "Gemini");
  assert.equal(g.type, "@n8n/n8n-nodes-langchain.googleGemini");
  assert.equal(g.parameters.modelId.value, "models/gemini-3-flash-preview");
  assert.equal(g.onError, "continueErrorOutput");
  assert.deepEqual(g.credentials, { googlePalmApi: { name: "Google Gemini(PaLM) Api account" } });
  assert.match(g.parameters.messages.values[0].content, /\$json\.prompt/);
  assert.deepEqual(targets(wf, "Build Report"), ["Error Rows", "Gemini"]);
});

test("GM Morning Report: Gemini success and error paths both reach email and WhatsApp", () => {
  const { wf } = load(REPORT);
  assert.deepEqual(targets(wf, "Gemini", 0), ["Summary OK"]);
  assert.deepEqual(targets(wf, "Gemini", 1), ["Summary Unavailable"]);
  assert.deepEqual(targets(wf, "Summary OK"), ["Build Email"]);
  assert.deepEqual(targets(wf, "Summary Unavailable"), ["Append Error Log"]);
  assert.deepEqual(targets(wf, "Append Error Log"), ["Build Email"]);
  assert.equal(node(wf, "Append Error Log").onError, "continueRegularOutput");
  assert.deepEqual(targets(wf, "Build Email"), ["Send Email"]);
  assert.equal(node(wf, "Send Email").onError, "continueErrorOutput");
  assert.deepEqual(targets(wf, "Send Email", 0), ["Send WhatsApp"]);
  assert.deepEqual(targets(wf, "Send Email", 1), ["Email Failed"]);
  assert.deepEqual(targets(wf, "Email Failed"), ["Append Email Error Log"]);
  assert.deepEqual(targets(wf, "Append Email Error Log"), ["Send WhatsApp"]);
  assert.equal(node(wf, "Append Email Error Log").onError, "continueRegularOutput");
  assert.equal(node(wf, "Send WhatsApp").onError, undefined, "a broken Send Message call must turn the run red");
  assert.deepEqual(targets(wf, "Send WhatsApp"), []);
  const incoming = Object.entries(wf.connections).flatMap(([from, o]) => o.main.flatMap((br, i) => (br || []).filter((x) => x.node === "Send WhatsApp").map(() => from + ":" + i)));
  assert.deepEqual(incoming.sort(), ["Append Email Error Log:0", "Send Email:0"]);
  assert.deepEqual(targets(wf, "Error Rows"), ["Append Data Error Log"]);
  assert.deepEqual(targets(wf, "Append Data Error Log"), []);
  assert.equal(node(wf, "Append Data Error Log").onError, "continueRegularOutput");
  const logHeader2 = ["time", "workflow", "member_id", "action", "channel", "result", "detail"];
  for (const n of ["Append Data Error Log", "Append Email Error Log"]) {
    const x = node(wf, n);
    assert.equal(x.parameters.operation, "append");
    assert.equal(x.parameters.sheetName.value, "Log");
    assert.deepEqual(Object.keys(x.parameters.columns.value), logHeader2);
  }
  const logHeader = ["time", "workflow", "member_id", "action", "channel", "result", "detail"];
  const a = node(wf, "Append Error Log");
  assert.equal(a.parameters.operation, "append");
  assert.equal(a.parameters.sheetName.value, "Log");
  assert.equal(a.parameters.options.cellFormat, "RAW");
  assert.deepEqual(Object.keys(a.parameters.columns.value), logHeader);
  assert.deepEqual(a.parameters.columns.schema.map((s) => s.id), logHeader);
});

test("GM Morning Report: Gmail node and Send Message call inputs", () => {
  const { wf } = load(REPORT);
  const mail = node(wf, "Send Email");
  assert.equal(mail.type, "n8n-nodes-base.gmail");
  assert.equal(mail.parameters.emailType, "text");
  assert.equal(mail.parameters.sendTo, "={{ $('Build Email').first().json.to }}");
  assert.equal(mail.parameters.subject, "={{ $('Build Email').first().json.subject }}");
  assert.equal(mail.parameters.message, "={{ $('Build Email').first().json.body }}");
  assert.equal(mail.parameters.options.appendAttribution, false);
  const send = node(wf, "Send WhatsApp");
  assert.equal(send.type, "n8n-nodes-base.executeWorkflow");
  assert.equal(send.parameters.workflowId.mode, "id");
  assert.equal(send.parameters.workflowId.value, "PASTE_GM_SEND_MESSAGE_WORKFLOW_ID");
  const v = send.parameters.workflowInputs.value;
  assert.deepEqual(Object.keys(v), ["workflow", "sheet_id", "member_id", "name", "phone", "email", "language", "template_base", "vars", "email_subject"]);
  assert.deepEqual(send.parameters.workflowInputs.schema.map((s) => s.id), Object.keys(v));
  assert.match(v.workflow, /Config/);
  assert.match(v.sheet_id, /Config/);
  assert.equal(v.template_base, "owner_report");
  assert.equal(v.language, "en");
  assert.equal(v.member_id, "");
  assert.equal(v.email, "", "no email: Send Message must not send a second email");
  assert.equal(v.email_subject, "");
  assert.match(v.name, /owner_name/);
  assert.match(v.phone, /owner_whatsapp/);
  assert.match(v.vars, /wa_vars/);
});

// ---------- behaviour ----------
const IRON = { members: csv("members.csv"), payments: csv("payments.csv"), settings: csv("settings.csv") };
function build(over) {
  const o = over || {};
  return run("Build Report", {
    Config: { sheet_id: "S", workflow: "GM Morning Report" },
    "Read Settings": o.settings || IRON.settings,
    "Read Members": o.members || IRON.members,
    "Read Payments": o.payments || IRON.payments,
  }, [])[0];
}
const setting = (key, value) => IRON.settings.map((s) => (s.key === key ? { key, value } : s));
const BODY_A = [
  "Active: 15",
  "Expiring this week: 10",
  "Unpaid: 4",
  "Consider marking as left: Sophie Turner",
  "Collected yesterday: 150 GBP",
  "Collected this month: 190 GBP",
  "Underpaid: none",
];
const finish = (rep, extra) => run("Build Email", Object.assign({ "Build Report": rep }, extra || {}), [{}])[0];

test("Morning Report case A: template data at demo_today 2026-12-15", () => {
  const r = build();
  assert.equal(r.today, "2026-12-15");
  assert.equal(r.subject, "Morning report — Iron Oak Fitness — 15 Dec 2026");
  assert.deepEqual(r.lines, BODY_A);
  assert.deepEqual(r.wa_vars, ["Sam", "15", "10", "4"]);
  assert.equal(r.to, "operator@example.com");
  assert.equal(r.prefix, "[TEST to: Sam Doyle]");
  assert.equal(r.owner_whatsapp, "+447700900001");
  assert.equal(r.owner_name, "Sam Doyle");
  assert.deepEqual(r.error_lines, []);
});

test("Morning Report case A: Gemini prompt carries only the given facts", () => {
  const r = build();
  assert.match(r.prompt, /3-5/);
  assert.match(r.prompt, /ONLY/);
  assert.match(r.prompt, /no markdown/i);
  for (const l of BODY_A) assert.ok(r.prompt.includes(l), "prompt has: " + l);
  assert.match(r.prompt, /M0008/);
});

test("Morning Report case B: underpaid payment P0005 for M0002", () => {
  const members = IRON.members.map((m) => (m.member_id === "M0002" ? Object.assign({}, m, { expiry_date: "2027-01-15" }) : m));
  const payments = IRON.payments.concat([{ payment_id: "P0005", member_id: "M0002", date: "2026-12-15", amount: "30", currency: "GBP", method: "cash", source: "form", external_ref: "", check: "underpaid", new_expiry: "2027-01-15" }]);
  const r = build({ members, payments });
  assert.deepEqual(r.lines, [
    "Active: 15",
    "Expiring this week: 9",
    "Unpaid: 4",
    "Consider marking as left: Sophie Turner",
    "Collected yesterday: 150 GBP",
    "Collected this month: 220 GBP",
    "Underpaid: Amelia Clarke",
  ]);
  assert.deepEqual(r.wa_vars, ["Sam", "15", "9", "4"]);
});

test("Morning Report: test mode goes to operator with prefix; only test_mode = no goes to the owner", () => {
  for (const v of ["yes", "YES", "", "maybe", "true"]) {
    const r = build({ settings: setting("test_mode", v) });
    assert.equal(r.to, "operator@example.com", "test_mode=" + JSON.stringify(v));
    assert.equal(r.prefix, "[TEST to: Sam Doyle]");
  }
  const missing = build({ settings: IRON.settings.filter((s) => s.key !== "test_mode") });
  assert.equal(missing.to, "operator@example.com");
  assert.equal(missing.prefix, "[TEST to: Sam Doyle]");
  for (const v of ["no", " No "]) {
    const live = build({ settings: setting("test_mode", v) });
    assert.equal(live.to, "owner@example.com");
    assert.equal(live.prefix, "");
  }
  const fin = finish(build({ settings: setting("test_mode", "no") }), { "Summary OK": { summary: "x" } });
  assert.ok(!fin.body.includes("[TEST"));
  assert.equal(fin.to, "owner@example.com");
});

test("Morning Report: money uses the Settings currency, empty lists say none, several names are joined", () => {
  const r = build({ settings: setting("currency", "PKR") });
  assert.ok(r.lines.includes("Collected yesterday: 150 PKR"));
  const members = IRON.members.map((m) => (m.member_id === "M0008" ? Object.assign({}, m, { expiry_date: "2026-12-10" }) : m));
  assert.ok(build({ members }).lines.includes("Consider marking as left: none"));
  const two = IRON.members.map((m) => (m.member_id === "M0007" ? Object.assign({}, m, { expiry_date: "2026-10-01" }) : m));
  assert.ok(build({ members: two }).lines.includes("Consider marking as left: Jack Wilson, Sophie Turner") || build({ members: two }).lines.includes("Consider marking as left: Sophie Turner, Jack Wilson"));
});

test("Morning Report: summarize errors are shown in the email, the run does not fail", () => {
  const members = IRON.members.map((m) => (m.member_id === "M0010" ? Object.assign({}, m, { expiry_date: "32/13/2026" }) : m));
  const r = build({ members });
  assert.equal(r.error_lines.length, 1);
  assert.match(r.error_lines[0], /M0010/);
  assert.match(r.error_lines[0], /32\/13\/2026/);
  const fin = finish(r, { "Summary OK": { summary: "ok" } });
  assert.match(fin.body, /M0010/);
});

test("Morning Report: empty or unreadable Settings throws a clear message", () => {
  assert.throws(() => build({ settings: [{}] }), /Settings tab is empty/);
  assert.throws(() => build({ settings: IRON.settings.filter((s) => s.key !== "gym_name") }), /gym_name/);
  assert.throws(() => build({ settings: IRON.settings.filter((s) => s.key !== "timezone") }), /timezone/);
  assert.throws(() => build({ settings: setting("operator_email", "") }), /operator_email/);
  assert.throws(() => build({ settings: setting("test_mode", "no").map((s) => (s.key === "owner_email" ? { key: "owner_email", value: "" } : s)) }), /owner_email/);
});

test("Morning Report: Summary OK takes the Gemini text; empty text counts as unavailable", () => {
  const ok = run("Summary OK", {}, [{ content: { parts: [{ text: "  Four members are unpaid.\n" }] } }])[0];
  assert.equal(ok.summary, "Four members are unpaid.");
  const empty = run("Summary OK", {}, [{ content: { parts: [{ text: " " }] } }])[0];
  assert.equal(empty.summary, "Summary unavailable today.");
  const none = run("Summary OK", {}, [{}])[0];
  assert.equal(none.summary, "Summary unavailable today.");
});

test("Morning Report case C: Gemini error output gives the fallback text and one Log error row", () => {
  const out = run("Summary Unavailable", { Config: { sheet_id: "S", workflow: "GM Morning Report" } }, [{ error: "models/broken-test is not found" }])[0];
  assert.equal(out.summary, "Summary unavailable today.");
  assert.equal(out.workflow, "GM Morning Report");
  assert.equal(out.result, "error");
  assert.equal(out.member_id, "");
  assert.match(out.detail, /Gemini/);
  assert.match(out.detail, /broken-test/);
  assert.match(out.time, /^\d{4}-\d{2}-\d{2}T/);
  assert.deepEqual(Object.keys(out).slice(0, 7), ["time", "workflow", "member_id", "action", "channel", "result", "detail"]);
  const obj = run("Summary Unavailable", { Config: { workflow: "GM Morning Report" } }, [{ error: { message: "quota" } }])[0];
  assert.match(obj.detail, /quota/);
});

test("Morning Report: Build Email joins the report and the summary on both paths", () => {
  const rep = build();
  const ok = finish(rep, { "Summary OK": { summary: "Please follow up on 4 unpaid members." } });
  assert.equal(ok.subject, "Morning report — Iron Oak Fitness — 15 Dec 2026");
  assert.equal(ok.to, "operator@example.com");
  assert.ok(ok.body.startsWith("[TEST to: Sam Doyle]"));
  assert.ok(ok.body.includes(BODY_A.join("\n")));
  assert.ok(ok.body.trimEnd().endsWith("Please follow up on 4 unpaid members."));
  assert.deepEqual(ok.wa_vars, ["Sam", "15", "10", "4"]);
  assert.equal(ok.owner_name, "Sam Doyle");
  assert.equal(ok.owner_whatsapp, "+447700900001");
  // Gemini failed: "Summary OK" never ran, so reading it throws, and the fallback text is used.
  const bad = finish(rep, {});
  assert.ok(bad.body.includes(BODY_A.join("\n")));
  assert.ok(bad.body.trimEnd().endsWith("Summary unavailable today."));
  assert.equal(bad.subject, ok.subject);
});

// ---------- try 2 ----------
test("Morning Report: summarize errors also become Log rows (none with clean data)", () => {
  assert.deepEqual(build().error_rows, []);
  const badMember = IRON.members.map((m) => (m.member_id === "M0010" ? Object.assign({}, m, { expiry_date: "32/13/2026" }) : m));
  const badPay = IRON.payments.map((p) => (p.payment_id === "P0002" ? Object.assign({}, p, { date: "soon" }) : p));
  const r = build({ members: badMember, payments: badPay });
  assert.equal(r.error_rows.length, 2);
  const m = r.error_rows.find((x) => x.member_id === "M0010");
  const p = r.error_rows.find((x) => x.member_id === "P0002");
  assert.ok(m && p);
  for (const x of [m, p]) {
    assert.deepEqual(Object.keys(x), ["time", "workflow", "member_id", "action", "channel", "result", "detail"]);
    assert.equal(x.workflow, "GM Morning Report");
    assert.equal(x.action, "report");
    assert.equal(x.channel, "");
    assert.equal(x.result, "error");
    assert.match(x.time, /^\d{4}-\d{2}-\d{2}T/);
  }
  assert.match(m.detail, /^member: .*32\/13\/2026/);
  assert.match(p.detail, /^payment: .*soon/);
  assert.equal(r.error_lines.length, 2, "the email block stays");
  assert.equal(run("Error Rows", {}, [r]).length, 2);
  assert.equal(run("Error Rows", {}, [build()]).length, 0);
});

test("Morning Report: money shows 2 decimals only when not a whole number", () => {
  const payments = IRON.payments.map((p) => (p.payment_id === "P0002" ? Object.assign({}, p, { amount: "110.5" }) : p));
  const r = build({ payments });
  assert.ok(r.lines.includes("Collected yesterday: 150.50 GBP"));
  assert.ok(r.lines.includes("Collected this month: 190.50 GBP"));
  assert.ok(build().lines.includes("Collected yesterday: 150 GBP"));
});

test("Morning Report: Email Failed builds a Log error row from the Gmail error output", () => {
  const a = run("Email Failed", {}, [{ error: "The credential \"Gmail account\" needs to be reconnected." }])[0];
  assert.equal(a.workflow, "GM Morning Report");
  assert.equal(a.action, "report");
  assert.equal(a.channel, "email");
  assert.equal(a.result, "error");
  assert.equal(a.member_id, "");
  assert.match(a.detail, /^Email send failed: .*reconnected/);
  assert.deepEqual(Object.keys(a), ["time", "workflow", "member_id", "action", "channel", "result", "detail"]);
  assert.match(run("Email Failed", {}, [{ error: { message: "quota" } }])[0].detail, /quota/);
});

test("Morning Report: Build Email falls back when Summary OK returns undefined or empty", () => {
  const rep = build();
  for (const v of [NONE, {}, { summary: "" }, { summary: "  " }]) {
    const out = finish(rep, { "Summary OK": v });
    assert.ok(out.body.trimEnd().endsWith("Summary unavailable today."));
  }
});

// ---------- try 3: regex escapes in the glue ----------
test("Morning Report: error text keeps every letter and collapses whitespace (Email Failed, Summary Unavailable)", () => {
  const input = "Session expired.\nPlease  reconnect access";
  const mail = run("Email Failed", {}, [{ error: input }])[0];
  assert.equal(mail.detail, "Email send failed: Session expired. Please reconnect access");
  const gem = run("Summary Unavailable", {}, [{ error: input }])[0];
  assert.equal(gem.detail, "Gemini error: Session expired. Please reconnect access");
});

test("Morning Report: owner first name is split on whitespace (Build Report glue)", () => {
  const r = build({ settings: setting("owner_name", "Sam   Doyle") });
  assert.equal(r.wa_vars[0], "Sam");
  assert.equal(build({ settings: setting("owner_name", "Sassy Sam") }).wa_vars[0], "Sassy");
});

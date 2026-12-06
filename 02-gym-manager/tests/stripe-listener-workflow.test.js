"use strict";
// Checks for GM Stripe Listener (Task 7.8). Node built-in test runner, no dependencies.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const WF_DIR = path.join(ROOT, "workflows");
const TEMPLATE = path.join(ROOT, "sheet-template");
const LOGIC = fs.readFileSync(path.join(ROOT, "logic", "gym-logic.js"), "utf8");
const FILE = "GM-Stripe-Listener.json";

const ALLOWED_VERSIONS = {
  "n8n-nodes-base.webhook": [2.1],
  "n8n-nodes-base.set": [3.4],
  "n8n-nodes-base.code": [2],
  "n8n-nodes-base.if": [2.2],
  "n8n-nodes-base.googleSheets": [4.7],
  "n8n-nodes-base.executeWorkflow": [1.3],
  "n8n-nodes-base.gmail": [2.2],
};

function load() {
  const file = path.join(WF_DIR, FILE);
  assert.ok(fs.existsSync(file), FILE + " must exist");
  const text = fs.readFileSync(file, "utf8");
  return { text, wf: JSON.parse(text) };
}
const node = (wf, name) => {
  const n = wf.nodes.find((x) => x.name === name);
  assert.ok(n, "node " + name);
  return n;
};
const targets = (wf, from, branch) => (((wf.connections[from] || {}).main || [])[branch || 0] || []).map((t) => t.node);
function reach(wf, starts) {
  const seen = new Set();
  const stack = [...starts];
  while (stack.length) {
    const n = stack.pop();
    if (seen.has(n)) continue;
    seen.add(n);
    for (const kind of Object.values(wf.connections[n] || {})) for (const br of kind) for (const t of br || []) stack.push(t.node);
  }
  return seen;
}
function csv(name) {
  const lines = fs.readFileSync(path.join(TEMPLATE, name), "utf8").split(/\r?\n/).filter((l) => l.trim() !== "");
  const head = lines[0].split(",");
  return lines.slice(1).map((l) => {
    const c = l.split(",");
    const o = {};
    head.forEach((h, i) => { o[h] = c[i] === undefined ? "" : c[i]; });
    return o;
  });
}
function run(nodeName, nodes, items) {
  const { wf } = load();
  const code = node(wf, nodeName).parameters.jsCode;
  const lookup = (name) => {
    const v = nodes[name];
    const arr = v === undefined ? [] : Array.isArray(v) ? v : [v];
    return { first: () => ({ json: arr[0] }), all: () => arr.map((json) => ({ json })) };
  };
  const list = items || [];
  const out = new Function("$", "$input", code)(lookup, { all: () => list.map((json) => ({ json })), first: () => ({ json: list[0] }) });
  return out.map((o) => o.json);
}

// ---------- structure ----------
test("GM Stripe Listener: parses, node versions, settings, placeholders, no secrets", () => {
  const { text, wf } = load();
  assert.equal(wf.name, "GM Stripe Listener");
  assert.deepEqual(wf.pinData, {});
  assert.deepEqual(wf.meta, {});
  assert.equal(wf.active, false);
  assert.equal(wf.id, undefined);
  assert.equal(wf.versionId, undefined);
  assert.equal(wf.settings.errorWorkflow, "PASTE_GM_ERROR_HANDLER_WORKFLOW_ID");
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
      assert.equal(cred.name, kind === "gmailOAuth2" ? "Gmail account" : "Google Sheets account");
      assert.ok(cred.id === undefined || cred.id === "");
    }
  }
  for (const [from, outs] of Object.entries(wf.connections)) {
    assert.ok(names.has(from), "source " + from);
    for (const kind of Object.values(outs)) for (const br of kind) for (const t of br || []) assert.ok(names.has(t.node), from + " -> " + t.node);
  }
  assert.match(text, /PASTE_IRON_OAK_SHEET_ID/);
  assert.match(text, /PASTE_GM_APPLY_PAYMENT_WORKFLOW_ID/);
  assert.doesNotMatch(text, /AIza[0-9A-Za-z_-]{20}|sk_(test|live)_|rk_(test|live)_|whsec_|EAA[A-Za-z0-9]{20}|Bearer |instanceId|cachedResultUrl/);
  for (const m of text.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) || []) assert.match(m, /@example\.com$/);
  const stripped = text.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "");
  for (const m of stripped.match(/\+?\d[\d ()\-]{6,}\d/g) || []) assert.ok(m.replace(/\D/g, "") === "86400000", "phone-like number in file: " + m);
});

test("GM Stripe Listener: webhook is POST gm-stripe and answers 200 immediately", () => {
  const { wf } = load();
  const hooks = wf.nodes.filter((n) => n.type === "n8n-nodes-base.webhook");
  assert.equal(hooks.length, 1);
  const h = hooks[0];
  assert.equal(h.parameters.httpMethod, "POST");
  assert.equal(h.parameters.path, "gm-stripe");
  // n8n drops default values on export, so accept the key absent or the expected value.
  assert.ok(h.parameters.responseMode === undefined || h.parameters.responseMode === "onReceived");
  assert.ok(h.parameters.options.responseCode === undefined || h.parameters.options.responseCode === 200);
  assert.deepEqual(targets(wf, h.name), ["Config"]);
});

test("GM Stripe Listener: Config holds placeholder; four reads tolerate empty tabs", () => {
  const { wf } = load();
  const cfg = node(wf, "Config").parameters.assignments.assignments;
  assert.equal(cfg.find((a) => a.name === "sheet_id").value, "PASTE_IRON_OAK_SHEET_ID");
  assert.equal(cfg.find((a) => a.name === "workflow").value, "GM Stripe Listener");
  const reads = wf.nodes.filter((n) => n.type === "n8n-nodes-base.googleSheets" && n.parameters.operation === undefined);
  assert.deepEqual(reads.map((n) => n.parameters.sheetName.value).sort(), ["Members", "Payments", "Plans", "Settings"]);
  for (const r of reads) {
    assert.equal(r.alwaysOutputData, true);
    assert.equal(r.executeOnce, true);
    assert.equal(r.parameters.documentId.mode, "id");
    assert.match(r.parameters.documentId.value, /\$\('Config'\)\.first\(\)\.json\.sheet_id/);
  }
  assert.deepEqual(targets(wf, "Config"), ["Read Settings"]);
  assert.deepEqual(targets(wf, "Read Settings"), ["Read Members"]);
  assert.deepEqual(targets(wf, "Read Members"), ["Read Plans"]);
  assert.deepEqual(targets(wf, "Read Plans"), ["Read Payments"]);
  assert.deepEqual(targets(wf, "Read Payments"), ["Parse Event"]);
});

test("GM Stripe Listener: Parse Event contains gym-logic.js verbatim", () => {
  const { wf } = load();
  assert.ok(node(wf, "Parse Event").parameters.jsCode.includes(LOGIC));
});

test("GM Stripe Listener: Apply Payment gets the 10 inputs; wiring of apply, error and log branches", () => {
  const { wf } = load();
  const ap = node(wf, "Apply Payment");
  assert.equal(ap.type, "n8n-nodes-base.executeWorkflow");
  assert.equal(ap.parameters.workflowId.mode, "id");
  assert.equal(ap.parameters.workflowId.value, "PASTE_GM_APPLY_PAYMENT_WORKFLOW_ID");
  const v = ap.parameters.workflowInputs.value;
  assert.deepEqual(Object.keys(v), ["sheet_id", "member_id", "plan", "amount", "method", "date", "source", "external_ref", "mode", "notify"]);
  assert.deepEqual(ap.parameters.workflowInputs.schema.map((s) => s.id), Object.keys(v));
  assert.equal(v.method, "stripe");
  assert.equal(v.date, "");
  assert.equal(v.source, "stripe");
  assert.equal(v.mode, "renewal");
  assert.equal(v.notify, "");
  for (const k of ["sheet_id", "member_id", "plan", "amount", "external_ref"]) assert.match(v[k], new RegExp("^=\\{\\{ \\$\\('Parse Event'\\)\\.first\\(\\)\\.json\\.apply\\." + k + " \\}\\}$"));
  assert.equal(ap.onError, "continueRegularOutput");
  assert.deepEqual(targets(wf, "Parse Event"), ["Apply?"]);
  assert.deepEqual(targets(wf, "Apply?", 0), ["Apply Payment"]);
  assert.deepEqual(targets(wf, "Apply?", 1), ["Outcome"]);
  assert.deepEqual(targets(wf, "Apply Payment"), ["Check Apply"]);
  assert.deepEqual(targets(wf, "Check Apply"), ["Outcome"]);
  assert.deepEqual(targets(wf, "Outcome"), ["Append Log"]);
  assert.deepEqual(targets(wf, "Append Log"), ["Send Email?"]);
  assert.deepEqual(targets(wf, "Send Email?", 0), ["Email Operator"]);
  assert.deepEqual(targets(wf, "Send Email?", 1), []);
  assert.deepEqual(targets(wf, "Email Operator"), []);
  const r = reach(wf, ["Check Apply"]);
  assert.ok(r.has("Append Log") && r.has("Email Operator"), "Apply Payment error path must reach Log and Gmail");
  const r2 = reach(wf, ["Apply?"]);
  assert.ok(r2.has("Append Log") && r2.has("Email Operator"));
});

test("GM Stripe Listener: Append Log columns and Email Operator", () => {
  const { wf } = load();
  const logHeader = ["time", "workflow", "member_id", "action", "channel", "result", "detail"];
  const a = node(wf, "Append Log");
  assert.equal(a.parameters.operation, "append");
  assert.equal(a.parameters.sheetName.value, "Log");
  assert.equal(a.parameters.options.cellFormat, "RAW");
  assert.deepEqual(Object.keys(a.parameters.columns.value), logHeader);
  assert.deepEqual(a.parameters.columns.schema.map((s) => s.id), logHeader);
  assert.equal(a.onError, "continueRegularOutput");
  const g = node(wf, "Email Operator");
  assert.equal(g.type, "n8n-nodes-base.gmail");
  assert.equal(g.credentials.gmailOAuth2.name, "Gmail account");
  assert.match(g.parameters.sendTo, /operator_email/);
  assert.match(g.parameters.subject, /subject/);
  assert.match(JSON.stringify(node(wf, "Send Email?").parameters.conditions), /send_email/);
});

// ---------- behaviour ----------
const MEMBERS = csv("members.csv");
const SETTINGS = csv("settings.csv");
const LINK = "plink_MONTHLY";
const PLANS = csv("plans.csv").map((p) => (p.plan === "Monthly" ? Object.assign({}, p, { stripe_link_id: LINK }) : p));
const PAYMENTS = csv("payments.csv");
function event(over) {
  const o = over || {};
  return {
    headers: {},
    body: Object.assign({
      id: "evt_TEST1",
      type: "checkout.session.completed",
      data: { object: Object.assign({ client_reference_id: "M0018", payment_link: LINK, amount_total: 4000, currency: "gbp" }, o.object || {}) },
    }, o.top || {}),
  };
}
function parse(ev, over) {
  const o = over || {};
  return run("Parse Event", {
    "Stripe Webhook": ev,
    Config: { sheet_id: "S", workflow: "GM Stripe Listener" },
    "Read Settings": o.settings || SETTINGS,
    "Read Members": o.members || MEMBERS,
    "Read Plans": o.plans || PLANS,
    "Read Payments": o.payments || PAYMENTS,
  }, []);
}
const LOGKEYS = ["time", "workflow", "member_id", "action", "channel", "result", "detail"];

test("Parse Event case A: valid event -> apply with the exact inputs", () => {
  const out = parse(event());
  assert.equal(out.length, 1);
  const r = out[0];
  assert.equal(r.route, "apply");
  assert.equal(r.send_email, false);
  assert.deepEqual(r.apply, { sheet_id: "S", member_id: "M0018", plan: "Monthly", amount: 40, external_ref: "evt_TEST1" });
});

test("Parse Event: member and plan lookups are trimmed and case-insensitive; plan name comes from Plans", () => {
  const members = MEMBERS.map((m) => m);
  const plans = PLANS.map((p) => (p.plan === "Monthly" ? Object.assign({}, p, { stripe_link_id: "  " + LINK + " " }) : p));
  const r = parse(event({ object: { client_reference_id: " m0018 " } }), { members, plans })[0];
  assert.equal(r.route, "apply");
  assert.equal(r.apply.member_id, "M0018");
  assert.equal(r.apply.plan, "Monthly");
});

test("Parse Event: amount is amount_total / 100, including pence", () => {
  assert.equal(parse(event({ object: { amount_total: 11050 } }))[0].apply.amount, 110.5);
});

test("Parse Event case B: event id already in Payments.external_ref -> skipped, no apply, no email", () => {
  const payments = PAYMENTS.concat([{ payment_id: "P0005", member_id: "M0018", external_ref: "evt_TEST1" }]);
  const r = parse(event(), { payments })[0];
  assert.equal(r.route, "log");
  assert.equal(r.apply, undefined);
  assert.equal(r.send_email, false);
  assert.deepEqual(Object.keys(r).filter((k) => LOGKEYS.includes(k)), LOGKEYS);
  assert.equal(r.workflow, "GM Stripe Listener");
  assert.equal(r.member_id, "M0018");
  assert.equal(r.result, "skipped");
  assert.match(r.detail, /^duplicate event/);
  assert.match(r.detail, /evt_TEST1/);
  assert.match(r.time, /^\d{4}-\d{2}-\d{2}T/);
});

test("Parse Event case C: unknown member M9999 -> error row and operator email", () => {
  const r = parse(event({ object: { client_reference_id: "M9999" } }))[0];
  assert.equal(r.route, "log");
  assert.equal(r.apply, undefined);
  assert.equal(r.workflow, "GM Stripe Listener");
  assert.equal(r.member_id, "M9999");
  assert.equal(r.result, "error");
  assert.match(r.detail, /M9999/);
  assert.match(r.detail, /not found/);
  assert.match(r.detail, /evt_TEST1/);
  assert.equal(r.send_email, true);
  assert.equal(r.operator_email, "operator@example.com");
  assert.equal(r.subject, "GM error — GM Stripe Listener");
  assert.match(r.body, /M9999/);
  assert.match(r.body, /not found/);
  assert.match(r.body, /evt_TEST1/);
});

test("Parse Event: missing client_reference_id -> error row and email", () => {
  const r = parse(event({ object: { client_reference_id: null } }))[0];
  assert.equal(r.result, "error");
  assert.equal(r.member_id, "");
  assert.match(r.detail, /not found/);
  assert.equal(r.send_email, true);
});

test("Parse Event: unknown payment_link -> error row and email, member kept", () => {
  const r = parse(event({ object: { payment_link: "plink_OTHER" } }))[0];
  assert.equal(r.result, "error");
  assert.equal(r.member_id, "M0018");
  assert.match(r.detail, /plink_OTHER/);
  assert.match(r.detail, /not found/);
  assert.match(r.detail, /evt_TEST1/);
  assert.equal(r.send_email, true);
  assert.match(r.body, /evt_TEST1/);
  // A plan whose stripe_link_id cell is empty must not match an empty payment_link.
  const blank = parse(event({ object: { payment_link: null } }))[0];
  assert.equal(blank.result, "error");
});

test("Parse Event: bad amount -> error row and email", () => {
  for (const amount_total of [0, null, "abc", -500]) {
    const r = parse(event({ object: { amount_total } }))[0];
    assert.equal(r.result, "error", String(amount_total));
    assert.equal(r.send_email, true);
    assert.match(r.detail, /evt_TEST1/);
  }
});

test("Parse Event: non-checkout event types and empty bodies do nothing at all", () => {
  assert.deepEqual(parse(event({ top: { type: "payment_intent.succeeded" } })), []);
  assert.deepEqual(parse(event({ top: { type: undefined } })), []);
  assert.deepEqual(parse({ headers: {} }), []);
});

test("Parse Event: empty Payments tab (one blank row) still works", () => {
  const r = parse(event(), { payments: [{}] })[0];
  assert.equal(r.route, "apply");
});

test("Parse Event: no operator_email in Settings -> error is still logged, no email attempted", () => {
  const settings = SETTINGS.filter((s) => s.key !== "operator_email");
  const r = parse(event({ object: { client_reference_id: "M9999" } }), { settings })[0];
  assert.equal(r.result, "error");
  assert.equal(r.send_email, false);
  assert.match(r.detail, /operator_email/);
});

// ---------- Check Apply ----------
const PARSED = { route: "apply", send_email: false, apply: { sheet_id: "S", member_id: "M0018", plan: "Monthly", amount: 40, external_ref: "evt_TEST1" }, ctx: { event_id: "evt_TEST1", member_id: "M0018", operator_email: "operator@example.com", workflow: "GM Stripe Listener" } };
const check = (out) => run("Check Apply", { "Parse Event": PARSED }, [out]);

test("Check Apply: a good Apply Payment result ends quietly (no log, no email)", () => {
  assert.deepEqual(check({ payment_id: "P0005", new_expiry: "2027-01-28", check: "ok" }), []);
});

test("Check Apply: {error} from Apply Payment is logged and emailed with the event id", () => {
  const r = check({ error: "Plan Monthly not found" })[0];
  assert.equal(r.route, "log");
  assert.equal(r.workflow, "GM Stripe Listener");
  assert.equal(r.member_id, "M0018");
  assert.equal(r.result, "error");
  assert.match(r.detail, /Plan Monthly not found/);
  assert.match(r.detail, /evt_TEST1/);
  assert.equal(r.send_email, true);
  assert.equal(r.operator_email, "operator@example.com");
  assert.equal(r.subject, "GM error — GM Stripe Listener");
  assert.match(r.body, /evt_TEST1/);
  assert.match(r.body, /Plan Monthly not found/);
});

test("Check Apply: a result with no payment id is treated as an error too", () => {
  const r = check({})[0];
  assert.equal(r.result, "error");
  assert.equal(r.send_email, true);
});

test("Outcome passes items through unchanged", () => {
  assert.deepEqual(run("Outcome", {}, [{ a: 1 }, { a: 2 }]), [{ a: 1 }, { a: 2 }]);
});

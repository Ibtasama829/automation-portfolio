"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { dailyActions, summarize, addDays, parseSheetDate } = require("../gym-logic.js");

const TEMPLATE = path.join(__dirname, "..", "..", "sheet-template");

// Tiny CSV parser: handles quoted fields, commas inside quotes, "" escapes, CRLF.
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else { inQuotes = false; }
      } else { field += c; }
    } else if (c === '"') { inQuotes = true; }
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field); field = "";
      rows.push(row); row = [];
    } else { field += c; }
  }
  if (field !== "" || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => !(r.length === 1 && r[0] === ""));
}

function load(rel) {
  const text = fs.readFileSync(path.join(TEMPLATE, rel), "utf8").replace(/^﻿/, "");
  const [header, ...body] = parseCsv(text);
  return body.map((r) => Object.fromEntries(header.map((h, i) => [h, r[i] === undefined ? "" : r[i]])));
}

const iron = {
  members: load("members.csv"),
  payments: load("payments.csv"),
  plans: load("plans.csv"),
  settings: load("settings.csv"),
  log: load("log.csv"),
};
const shaheen = {
  members: load("local/members.csv"),
  plans: load("local/plans.csv"),
  settings: load("local/settings.csv"),
};

const ids = (acts, kind) => acts.filter((a) => a.send === kind).map((a) => a.member_id);

test("parseCsv handles quoted fields with commas", () => {
  assert.deepEqual(parseCsv('a,"b,c",d\n1,"x ""y""",3\n'), [["a", "b,c", "d"], ["1", 'x "y"', "3"]]);
});

for (const [label, d] of [["Iron Oak", iron], ["Shaheen", shaheen]]) {
  test(`${label}: every member's plan exists and IDs are unique`, () => {
    const planNames = new Set(d.plans.map((p) => p.plan));
    for (const m of d.members) assert.ok(planNames.has(m.plan), `${m.member_id} plan ${m.plan}`);
    const idList = d.members.map((m) => m.member_id);
    assert.equal(new Set(idList).size, idList.length);
  });

  test(`${label}: no real contacts`, () => {
    for (const m of d.members) {
      assert.ok(m.phone === "" || /^\+44 ?7700 ?900\d{3}$|^\+?9200000000\d{2}$/.test(m.phone), `${m.member_id} phone ${m.phone}`);
      assert.ok(m.email === "" || m.email.endsWith("@example.com"), `${m.member_id} email ${m.email}`);
    }
  });
}

test("Iron Oak: dailyActions on 2026-12-15", () => {
  const acts = dailyActions(iron.members, "2026-12-15", 2);
  assert.deepEqual(ids(acts, "reminder"), ["M0001", "M0002", "M0003", "M0015", "M0016", "M0017"]);
  assert.deepEqual(ids(acts, "expired_notice"), ["M0006"]);
  assert.equal(acts.find((a) => a.member_id === "M0004").new_status, "expiring");
  assert.equal(acts.find((a) => a.member_id === "M0012").new_status, "active");
  for (const a of acts) assert.equal(a.error, undefined, `${a.member_id} error ${a.error}`);
});

test("Iron Oak: summarize on 2026-12-15", () => {
  const s = summarize(iron.members, iron.payments, "2026-12-15");
  assert.deepEqual(s, {
    active: 15,
    expiringThisWeek: 10,
    unpaid: 4,
    considerLeft: ["M0008"],
    collectedYesterday: 150,
    collectedThisMonth: 190,
    underpaid: [],
    errors: [],
  });
});

test("Iron Oak: settings and log shape", () => {
  const s = Object.fromEntries(iron.settings.map((r) => [r.key, r.value]));
  assert.equal(s.demo_today, "2026-12-15");
  assert.equal(s.test_mode, "yes");
  assert.equal(iron.log.length, 0);
  const logHeader = fs.readFileSync(path.join(TEMPLATE, "log.csv"), "utf8").split(/\r?\n/)[0];
  assert.equal(logHeader, "time,workflow,member_id,action,channel,result,detail");
});

test("Shaheen: dailyActions on 2026-12-15", () => {
  const acts = dailyActions(shaheen.members, "2026-12-15", 2);
  assert.deepEqual(ids(acts, "reminder"), ["L0001", "L0004"]);
  assert.deepEqual(ids(acts, "expired_notice"), ["L0002"]);
  for (const a of acts) assert.equal(a.error, undefined);
});

// ---- Stronger checks (try 2) ----
const HEADERS = {
  "members.csv": "member_id,name,phone,email,plan,start_date,expiry_date,status,consent,language,reminder_sent_for,expired_notice_sent_for,notes",
  "payments.csv": "payment_id,member_id,date,amount,currency,method,source,external_ref,check,new_expiry",
  "plans.csv": "plan,days,price,stripe_link,stripe_link_id",
  "settings.csv": "key,value",
  "log.csv": "time,workflow,member_id,action,channel,result,detail",
};
const FILES = [
  ...Object.keys(HEADERS),
  "local/members.csv",
  "local/plans.csv",
  "local/settings.csv",
];
const raw = (rel) => fs.readFileSync(path.join(TEMPLATE, rel), "utf8");
const SETTING_KEYS = [
  "gym_name", "currency", "timezone", "reminder_days", "channels", "default_language",
  "owner_name", "owner_whatsapp", "owner_email", "operator_whatsapp", "operator_email",
  "report_time", "stripe_enabled", "test_mode", "demo_today",
];

test("headers match the plan exactly for every CSV", () => {
  for (const f of FILES) {
    const expected = HEADERS[path.basename(f)];
    assert.equal(raw(f).split("\n")[0], expected, f);
  }
});

test("settings files have exactly the 15 keys in order", () => {
  for (const [label, d] of [["Iron Oak", iron], ["Shaheen", shaheen]]) {
    assert.deepEqual(d.settings.map((r) => r.key), SETTING_KEYS, label);
  }
});

test("settings contacts are fictional", () => {
  for (const [label, d] of [["Iron Oak", iron], ["Shaheen", shaheen]]) {
    const s = Object.fromEntries(d.settings.map((r) => [r.key, r.value]));
    for (const k of ["owner_whatsapp", "operator_whatsapp"]) {
      assert.ok(/^\+44 ?7700 ?900\d{3}$|^\+?9200000000\d{2}$/.test(s[k]), `${label} ${k} ${s[k]}`);
    }
    for (const k of ["owner_email", "operator_email"]) {
      assert.ok(s[k].endsWith("@example.com"), `${label} ${k} ${s[k]}`);
    }
  }
});

test("every non-empty date cell is YYYY-MM-DD and parseSheetDate leaves it unchanged", () => {
  const cells = [];
  for (const [label, d] of [["Iron Oak", iron], ["Shaheen", shaheen]]) {
    for (const m of d.members) {
      for (const c of ["start_date", "expiry_date", "reminder_sent_for", "expired_notice_sent_for"]) cells.push([`${label} ${m.member_id} ${c}`, m[c]]);
    }
    const demo = d.settings.find((r) => r.key === "demo_today");
    cells.push([`${label} demo_today`, demo.value]);
  }
  for (const p of iron.payments) for (const c of ["date", "new_expiry"]) cells.push([`${p.payment_id} ${c}`, p[c]]);
  for (const [name, v] of cells) {
    if (v === "") continue;
    assert.match(v, /^\d{4}-\d{2}-\d{2}$/, name);
    assert.equal(parseSheetDate(v), v, name);
  }
});

test("file hygiene: no BOM, no CR, consistent column counts", () => {
  for (const f of FILES) {
    const text = raw(f);
    assert.notEqual(text.charCodeAt(0), 0xfeff, `${f} BOM`);
    assert.ok(!text.includes("\r"), `${f} has CR`);
    const rows = parseCsv(text);
    for (const r of rows) assert.equal(r.length, rows[0].length, `${f} row ${r[0]}`);
  }
});

test("start_date equals expiry_date minus the plan's days", () => {
  for (const d of [iron, shaheen]) {
    const days = Object.fromEntries(d.plans.map((p) => [p.plan, Number(p.days)]));
    for (const m of d.members) {
      assert.equal(m.start_date, addDays(m.expiry_date, -days[m.plan]), m.member_id);
    }
  }
});

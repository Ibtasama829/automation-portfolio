"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const L = require("../gym-logic.js");

test("parseSheetDate accepts both formats", () => {
  assert.equal(L.parseSheetDate("15/12/2026"), "2026-12-15");
  assert.equal(L.parseSheetDate("2026-12-15"), "2026-12-15");
});

test("parseSheetDate rejects bad input", () => {
  for (const bad of ["31/02/2026", "12/15/2026", "tomorrow", ""]) {
    assert.throws(() => L.parseSheetDate(bad), RangeError, bad);
  }
});

test("addDays", () => {
  assert.equal(L.addDays("2026-12-29", 30), "2027-01-28");
  assert.equal(L.addDays("2028-02-28", 1), "2028-02-29");
  assert.equal(L.addDays("2026-03-28", 2), "2026-03-30");
  assert.equal(L.addDays("2026-12-29", "30"), "2027-01-28");
});

test("daysBetween", () => {
  assert.equal(L.daysBetween("2026-12-15", "2026-10-29"), -47);
  assert.equal(L.daysBetween("2026-12-15", "2026-12-15"), 0);
  assert.equal(L.daysBetween("2026-03-28", "2026-03-30"), 2);
});

test("todayIn", () => {
  const now = new Date("2026-12-14T23:30:00Z");
  assert.equal(L.todayIn("Asia/Karachi", now), "2026-12-15");
  assert.equal(L.todayIn("Europe/London", now), "2026-12-14");
  assert.equal(L.todayIn("Europe/London", new Date(), "2026-12-15"), "2026-12-15");
  assert.equal(L.todayIn("Europe/London", new Date(), "15/12/2026"), "2026-12-15");
});

test("newExpiry demo cases", () => {
  assert.equal(L.newExpiry({ mode: "new", startDate: "2026-12-15", planDays: 30 }), "2027-01-14");
  assert.equal(
    L.newExpiry({ mode: "renewal", currentExpiry: "2026-12-29", paymentDate: "2026-12-15", planDays: 30 }),
    "2027-01-28"
  );
  assert.equal(
    L.newExpiry({ mode: "renewal", currentExpiry: "2026-12-15", paymentDate: "2026-12-15", planDays: 30 }),
    "2027-01-14"
  );
  assert.equal(
    L.newExpiry({ mode: "renewal", currentExpiry: "2026-11-24", paymentDate: "2026-12-15", planDays: 30 }),
    "2027-01-14"
  );
  assert.equal(
    L.newExpiry({ mode: "renewal", currentExpiry: "2027-01-08", paymentDate: "2026-12-15", planDays: 30 }),
    "2027-02-07"
  );
  assert.equal(
    L.newExpiry({ mode: "renewal", currentExpiry: "2026-12-29", paymentDate: "2026-12-15", planDays: "30" }),
    "2027-01-28"
  );
});

test("newExpiry rejects bad planDays and mode", () => {
  for (const bad of [0, -30, 1.5, "abc"]) {
    assert.throws(
      () => L.newExpiry({ mode: "new", startDate: "2026-12-15", planDays: bad }),
      RangeError,
      String(bad)
    );
  }
  assert.throws(() => L.newExpiry({ mode: "other", startDate: "2026-12-15", planDays: 30 }), RangeError);
});

test("parseAmount", () => {
  assert.equal(L.parseAmount("£40"), 40);
  assert.equal(L.parseAmount("3,000"), 3000);
  assert.equal(L.parseAmount("Rs 3000"), 3000);
  assert.equal(L.parseAmount("40.50"), 40.5);
  assert.equal(L.parseAmount("PKR 3,000"), 3000);
  assert.equal(L.parseAmount(25), 25);
  for (const bad of ["0", "-5", "free", ""]) {
    assert.throws(() => L.parseAmount(bad), RangeError, bad);
  }
});

test("paymentCheck", () => {
  assert.equal(L.paymentCheck(30, 40), "underpaid");
  assert.equal(L.paymentCheck("40", "40"), "ok");
  assert.equal(L.paymentCheck(45, 40), "ok");
});

test("normalizePhone", () => {
  assert.equal(L.normalizePhone("+44 7700 900123"), "447700900123");
  assert.equal(L.normalizePhone("0044 7700-900123"), "447700900123");
  assert.equal(L.normalizePhone("07700 900123"), null);
  assert.equal(L.normalizePhone("0300 1234567"), null);
  assert.equal(L.normalizePhone(""), null);
  assert.equal(L.normalizePhone("123"), null);
  assert.equal(L.normalizePhone(undefined), null);
});

test("nextId", () => {
  assert.equal(L.nextId(["M0001", "M0020", "bad", ""], "M"), "M0021");
  assert.equal(L.nextId([], "P"), "P0001");
  assert.equal(L.nextId(["P0003", "M0099"], "P"), "P0004");
});

const mk = (o) => ({
  member_id: "M1",
  status: "active",
  consent: "yes",
  phone: "+447700900111",
  email: "",
  expiry_date: "2026-12-20",
  reminder_sent_for: "",
  expired_notice_sent_for: "",
  ...o,
});
const act = (m, today = "2026-12-15", rd = 7) => L.dailyActions([m], today, rd)[0];

test("dailyActions status thresholds", () => {
  assert.equal(act(mk({ expiry_date: "2026-12-14" })).new_status, "expired");
  assert.equal(act(mk({ expiry_date: "2026-12-15" })).new_status, "expiring");
  assert.equal(act(mk({ expiry_date: "2026-12-22" })).new_status, "expiring");
  assert.equal(act(mk({ expiry_date: "2026-12-23" })).new_status, "active");
});

test("dailyActions send types and guards", () => {
  assert.equal(act(mk({ expiry_date: "2026-12-20" })).send, "reminder");
  assert.equal(act(mk({ expiry_date: "2026-12-23" })).send, null);
  assert.equal(act(mk({ expiry_date: "2026-12-10" })).send, "expired_notice");
  // guard equals current expiry: skip
  assert.equal(act(mk({ expiry_date: "2026-12-20", reminder_sent_for: "2026-12-20" })).send, null);
  // guard holds an older expiry: send
  assert.equal(act(mk({ expiry_date: "2026-12-20", reminder_sent_for: "2026-11-20" })).send, "reminder");
  assert.equal(
    act(mk({ expiry_date: "2026-12-10", expired_notice_sent_for: "2026-12-10" })).send,
    null
  );
  assert.equal(
    act(mk({ expiry_date: "2026-12-10", expired_notice_sent_for: "2026-11-10" })).send,
    "expired_notice"
  );
  // reminder guard does not block expired notice
  assert.equal(
    act(mk({ expiry_date: "2026-12-10", reminder_sent_for: "2026-12-10" })).send,
    "expired_notice"
  );
});

test("dailyActions left, consent, contacts", () => {
  const left = act(mk({ status: "left", expiry_date: "2026-12-10" }));
  assert.equal(left.new_status, "left");
  assert.equal(left.send, null);
  assert.equal(act(mk({ consent: "no" })).send, null);
  assert.equal(act(mk({ consent: "" })).send, null);
  assert.equal(act(mk({ phone: "", email: "" })).send, null);
  assert.equal(act(mk({ phone: "", email: "a@example.com" })).send, "reminder");
  assert.equal(act(mk({ member_id: "M7" })).member_id, "M7");
  assert.equal(L.dailyActions([mk({}), mk({ member_id: "M2" })], "2026-12-15", 7).length, 2);
});

test("summarize", () => {
  const today = "2026-12-15";
  const members = [
    mk({ member_id: "A", expiry_date: "2027-02-01" }), // active
    mk({ member_id: "B", expiry_date: "2026-12-15" }), // days 0: active, expiring
    mk({ member_id: "C", expiry_date: "2026-12-22" }), // days 7: expiring
    mk({ member_id: "D", expiry_date: "2026-12-23" }), // days 8: not expiring
    mk({ member_id: "E", expiry_date: "2026-12-14" }), // unpaid
    mk({ member_id: "F", expiry_date: "2026-11-15" }), // -30: unpaid, not considerLeft
    mk({ member_id: "G", expiry_date: "2026-11-14" }), // -31: considerLeft
    mk({ member_id: "H", status: "left", expiry_date: "2026-01-01" }), // ignored
  ];
  const payments = [
    { member_id: "A", date: "2026-12-14", amount: "40", check: "ok" },
    { member_id: "B", date: "2026-12-15", amount: 30, check: "underpaid" },
    { member_id: "C", date: "2026-12-01", amount: "£10", check: "ok" },
    { member_id: "D", date: "2026-11-30", amount: 500, check: "underpaid" }, // last month
    { member_id: "E", date: "2026-12-16", amount: 999, check: "ok" }, // future
    { member_id: "H", date: "14/12/2026", amount: 5, check: "ok" }, // DD/MM/YYYY
  ];
  const s = L.summarize(members, payments, today);
  assert.equal(s.active, 4);
  assert.equal(s.expiringThisWeek, 2);
  assert.equal(s.unpaid, 3);
  assert.deepEqual(s.considerLeft, ["G"]);
  assert.equal(s.collectedYesterday, 45);
  assert.equal(s.collectedThisMonth, 85);
  assert.deepEqual(s.underpaid, ["B"]);
});

test("isDuplicateEvent", () => {
  const p = [{ external_ref: "evt_1" }, { external_ref: "" }];
  assert.equal(L.isDuplicateEvent("evt_1", p), true);
  assert.equal(L.isDuplicateEvent("evt_2", p), false);
  assert.equal(L.isDuplicateEvent("evt_1", []), false);
});

test("routeMessage", () => {
  const member = { name: "Mia Robinson", phone: "+44 7700 900123", email: "mia@example.com" };
  const base = { channels: "both", test_mode: "yes", operator_whatsapp: "+44 7700 900999", operator_email: "op@example.com" };
  const t = L.routeMessage(member, base);
  assert.equal(t.whatsapp, "447700900999");
  assert.equal(t.email, "op@example.com");
  assert.equal(t.prefix, "[TEST to: Mia Robinson] ");

  const live = L.routeMessage(member, { ...base, test_mode: "no" });
  assert.equal(live.whatsapp, "447700900123");
  assert.equal(live.email, "mia@example.com");
  assert.equal(live.prefix, "");

  const noPhone = L.routeMessage({ ...member, phone: "" }, { ...base, test_mode: "no" });
  assert.equal(noPhone.whatsapp, null);
  assert.equal(noPhone.email, "mia@example.com");

  const wa = L.routeMessage(member, { ...base, test_mode: "no", channels: "whatsapp" });
  assert.equal(wa.email, null);
  assert.equal(wa.fallbackEmail, "mia@example.com");
  assert.equal(wa.whatsapp, "447700900123");

  const em = L.routeMessage(member, { ...base, test_mode: "no", channels: "email" });
  assert.equal(em.whatsapp, null);
  assert.equal(em.fallbackEmail, null);

  const badPhone = L.routeMessage({ ...member, phone: "07700 900123" }, { ...base, test_mode: "no" });
  assert.equal(badPhone.whatsapp, null);
});

test("paymentInstruction", () => {
  assert.equal(
    L.paymentInstruction({ stripe_link: "https://buy.stripe.com/test_x" }, "M0018", "yes", "en"),
    "Pay online: https://buy.stripe.com/test_x?client_reference_id=M0018"
  );
  assert.equal(
    L.paymentInstruction({ stripe_link: "https://buy.stripe.com/test_x" }, "M0018", "no", "ur"),
    "Fee front desk par jama karwayein."
  );
  assert.equal(L.paymentInstruction({ stripe_link: "" }, "M0018", "yes", "en"), "Please pay at the front desk.");
});

// ---- Try 2 additions ----
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

test("dailyActions guard compares parsed dates", () => {
  assert.equal(act(mk({ expiry_date: "20/12/2026", reminder_sent_for: "2026-12-20" })).send, null);
  assert.equal(act(mk({ expiry_date: "2026-12-20", reminder_sent_for: "2026-12-20 " })).send, null);
  assert.equal(act(mk({ expiry_date: "2026-12-20", reminder_sent_for: "20/12/2026" })).send, null);
});

test("dailyActions unparseable guard fails closed with error", () => {
  const r = act(mk({ expiry_date: "2026-12-20", reminder_sent_for: "junk" }));
  assert.equal(r.send, null);
  assert.equal(typeof r.error, "string");
});

test("dailyActions bad rows do not crash the run", () => {
  const r = L.dailyActions([mk({ member_id: "BAD", expiry_date: "junk" }), mk({ member_id: "OK" }), null], "2026-12-15", 7);
  assert.equal(r.length, 3);
  assert.equal(r[0].member_id, "BAD");
  assert.equal(r[0].new_status, null);
  assert.equal(r[0].send, null);
  assert.equal(typeof r[0].error, "string");
  assert.equal(r[1].send, "reminder");
  assert.equal(r[2].new_status, null);
  assert.equal(typeof r[2].error, "string");
});

test("summarize skips bad rows and reports errors", () => {
  const members = [mk({ member_id: "A", expiry_date: "2026-12-20" }), mk({ member_id: "BAD", expiry_date: "junk" })];
  const payments = [
    { member_id: "A", date: "2026-12-14", amount: 10, check: "ok" },
    { member_id: "A", date: "nope", amount: 10, check: "ok" },
    { member_id: "A", date: "2026-12-14", amount: "free", check: "ok" },
  ];
  const s = L.summarize(members, payments, "2026-12-15");
  assert.equal(s.active, 1);
  assert.equal(s.collectedYesterday, 10);
  assert.equal(s.errors.length, 3);
  assert.equal(s.errors[0].type, "member");
  assert.equal(s.errors[0].id, "BAD");
  assert.equal(s.errors[1].type, "payment");
  assert.equal(typeof s.errors[1].message, "string");
});

test("routeMessage test_mode fails safe", () => {
  const member = { name: "Mia", phone: "+44 7700 900123", email: "mia@example.com" };
  const base = { channels: "both", operator_whatsapp: "+44 7700 900999", operator_email: "op@example.com" };
  for (const tm of ["Yes", "", undefined, true, "YES", "no please"]) {
    const r = L.routeMessage(member, { ...base, test_mode: tm });
    assert.equal(r.whatsapp, "447700900999", String(tm));
    assert.equal(r.prefix, "[TEST to: Mia] ", String(tm));
  }
  assert.equal(L.routeMessage(member, { ...base, test_mode: " no " }).whatsapp, "447700900123");
  assert.equal(L.routeMessage(member, { ...base, test_mode: "NO" }).prefix, "");
});

test("routeMessage test mode needs member's own email", () => {
  const base = { channels: "both", test_mode: "yes", operator_whatsapp: "+44 7700 900999", operator_email: "op@example.com" };
  const r = L.routeMessage({ name: "Z", phone: "+44 7700 900123", email: "" }, base);
  assert.equal(r.email, null);
  const w = L.routeMessage({ name: "Z", phone: "+44 7700 900123", email: "" }, { ...base, channels: "whatsapp" });
  assert.equal(w.fallbackEmail, null);
});

test("routeMessage channels case-insensitive", () => {
  const r = L.routeMessage(
    { name: "Z", phone: "+44 7700 900123", email: "z@example.com" },
    { channels: " Both ", test_mode: "no" }
  );
  assert.equal(r.whatsapp, "447700900123");
  assert.equal(r.email, "z@example.com");
});

test("summarize and dailyActions normalise today", () => {
  const members = [mk({ member_id: "A", expiry_date: "2026-12-20" }), mk({ member_id: "E", expiry_date: "2026-12-01" })];
  const payments = [{ member_id: "A", date: "2026-12-14", amount: 10, check: "ok" }];
  assert.deepEqual(L.summarize(members, payments, "15/12/2026"), L.summarize(members, payments, "2026-12-15"));
  assert.deepEqual(L.dailyActions(members, "15/12/2026", 7), L.dailyActions(members, "2026-12-15", 7));
});

test("parseAmount comma only as thousands separator", () => {
  assert.equal(L.parseAmount("3,000"), 3000);
  assert.equal(L.parseAmount("1,234.50"), 1234.5);
  assert.throws(() => L.parseAmount("40,50"), RangeError);
  assert.throws(() => L.parseAmount("1.234,50"), RangeError);
});

test("paymentCheck validates input", () => {
  assert.equal(L.paymentCheck(30, "£40"), "underpaid");
  assert.throws(() => L.paymentCheck(30, ""), RangeError);
  assert.throws(() => L.paymentCheck("abc", 40), RangeError);
});

test("reminderDays validation", () => {
  for (const bad of [undefined, "", "abc", 1.5, -1]) {
    assert.throws(() => L.dailyActions([mk({})], "2026-12-15", bad), RangeError, String(bad));
  }
  assert.equal(act(mk({ expiry_date: "2026-12-15" }), "2026-12-15", "0").new_status, "expiring");
  assert.equal(act(mk({ expiry_date: "2026-12-16" }), "2026-12-15", 0).new_status, "active");
});

test("normalizePhone strips (0) trunk group", () => {
  assert.equal(L.normalizePhone("+44 (0) 7700 900123"), "447700900123");
  assert.equal(L.normalizePhone("+44 (0)7700 900123"), "447700900123");
});

test("dailyActions needs a deliverable contact", () => {
  assert.equal(act(mk({ phone: "07700 900123", email: "" })).send, null);
  assert.equal(act(mk({ phone: "07700 900123", email: "a@example.com" })).send, "reminder");
  assert.equal(act(mk({ phone: "+44 7700 900123", email: "" })).send, "reminder");
});

test("dailyActions case-insensitive fields", () => {
  assert.equal(act(mk({ consent: " Yes " })).send, "reminder");
  const l = act(mk({ status: "Left", expiry_date: "2026-12-10" }));
  assert.equal(l.new_status, "left");
  assert.equal(l.send, null);
});

test("summarize ignores Left case-insensitively", () => {
  const s = L.summarize([mk({ status: " LEFT ", expiry_date: "2026-12-10" })], [], "2026-12-15");
  assert.equal(s.unpaid, 0);
});

test("summarize rounds money", () => {
  const p = [
    { member_id: "A", date: "2026-12-14", amount: 0.1, check: "ok" },
    { member_id: "A", date: "2026-12-14", amount: 0.2, check: "ok" },
  ];
  const s = L.summarize([], p, "2026-12-15");
  assert.equal(s.collectedYesterday, 0.3);
  assert.equal(s.collectedThisMonth, 0.3);
});

test("todayIn still correct across zones", () => {
  assert.equal(L.todayIn("Asia/Karachi", new Date("2026-12-31T20:00:00Z")), "2027-01-01");
  assert.equal(L.todayIn("Europe/London", new Date("2026-07-01T23:30:00Z")), "2026-07-02");
});

test("expired notice only within 30 days", () => {
  assert.equal(act(mk({ expiry_date: "2026-11-15" })).send, "expired_notice"); // -30
  const r = act(mk({ expiry_date: "2026-11-14" })); // -31
  assert.equal(r.send, null);
  assert.equal(r.new_status, "expired");
});

test("file works pasted into a sandbox without module/require", () => {
  const src = fs.readFileSync(path.join(__dirname, "..", "gym-logic.js"), "utf8");
  assert.doesNotMatch(src, /\brequire\s*\(|\bimport\s/);
  const ctx = vm.createContext({});
  vm.runInContext(src, ctx);
  assert.equal(vm.runInContext('addDays("2026-12-29", 30)', ctx), "2027-01-28");
  assert.equal(vm.runInContext('typeof module', ctx), "undefined");
});

"use strict";
// Gym manager core logic. Pure functions, no dependencies (built-ins Date and Intl only).
// The whole text of this file is pasted into n8n Code nodes; this file is the source of truth.

function _isoFromParts(y, m, d, original) {
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    throw new RangeError("Impossible date: " + JSON.stringify(original));
  }
  return dt.toISOString().slice(0, 10);
}

function parseSheetDate(value) {
  const s = String(value === null || value === undefined ? "" : value).trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (m) return _isoFromParts(+m[1], +m[2], +m[3], s);
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
  if (m) return _isoFromParts(+m[3], +m[2], +m[1], s);
  throw new RangeError("Date must be YYYY-MM-DD or DD/MM/YYYY, got " + JSON.stringify(s));
}

function _toMs(date) {
  const iso = parseSheetDate(date);
  const p = iso.split("-");
  return Date.UTC(+p[0], +p[1] - 1, +p[2]);
}

function _toInt(value, label) {
  const s = String(value === null || value === undefined ? "" : value).trim();
  if (!/^-?\d+$/.test(s)) throw new RangeError(label + " must be a whole number, got " + JSON.stringify(s));
  return Number(s);
}

function addDays(date, days) {
  const n = _toInt(days, "days");
  return new Date(_toMs(date) + n * 86400000).toISOString().slice(0, 10);
}

function daysBetween(from, to) {
  return Math.round((_toMs(to) - _toMs(from)) / 86400000);
}

function todayIn(timeZone, now, override) {
  if (override !== undefined && override !== null && String(override).trim() !== "") {
    return parseSheetDate(override);
  }
  const d = now === undefined ? new Date() : now;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(d);
  const get = function (t) {
    return parts.filter(function (p) { return p.type === t; })[0].value;
  };
  return get("year") + "-" + get("month") + "-" + get("day");
}

function newExpiry(opts) {
  const o = opts || {};
  const planDays = _toInt(o.planDays, "planDays");
  if (planDays < 1) throw new RangeError("planDays must be 1 or more, got " + planDays);
  if (o.mode === "new") return addDays(o.startDate, planDays);
  if (o.mode === "renewal") {
    const paid = parseSheetDate(o.paymentDate);
    const cur = parseSheetDate(o.currentExpiry);
    const base = paid <= cur ? cur : paid;
    return addDays(base, planDays);
  }
  throw new RangeError('mode must be "new" or "renewal", got ' + JSON.stringify(o.mode));
}

function parseAmount(value) {
  if (typeof value === "number") {
    if (!Number.isFinite(value) || value <= 0) throw new RangeError("Amount must be greater than 0, got " + value);
    return value;
  }
  const raw = String(value === null || value === undefined ? "" : value);
  const cleaned = raw
    .replace(/PKR|GBP|USD|Rs\.?/gi, "")
    .replace(/[£$€\s]/g, "");
  if (!/^\d{1,3}(,\d{3})*(\.\d+)?$/.test(cleaned) && !/^\d+(\.\d+)?$/.test(cleaned)) {
    throw new RangeError("Amount must be a positive number, got " + JSON.stringify(raw));
  }
  const n = Number(cleaned.replace(/,/g, ""));
  if (!(n > 0)) throw new RangeError("Amount must be greater than 0, got " + JSON.stringify(raw));
  return n;
}

function paymentCheck(amount, planPrice) {
  return parseAmount(amount) < parseAmount(planPrice) ? "underpaid" : "ok";
}

function normalizePhone(value) {
  let d = String(value === null || value === undefined ? "" : value)
    .replace(/\(\s*0\s*\)/g, "")
    .replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (d.length < 8 || d.length > 15) return null;
  if (d.startsWith("0")) return null;
  return d;
}

function nextId(existingIds, prefix) {
  const re = new RegExp("^" + prefix + "(\\d{4,})$");
  let max = 0;
  for (const id of existingIds || []) {
    const m = re.exec(String(id === null || id === undefined ? "" : id).trim());
    if (m) max = Math.max(max, Number(m[1]));
  }
  return prefix + String(max + 1).padStart(4, "0");
}

function _norm(v) {
  return String(v === null || v === undefined ? "" : v).trim().toLowerCase();
}

function _money(n) {
  return Math.round(n * 100) / 100;
}

function dailyActions(members, today, reminderDays) {
  const rd = _toInt(reminderDays, "reminderDays");
  if (rd < 0) throw new RangeError("reminderDays must be 0 or more, got " + rd);
  const t = parseSheetDate(today);
  return (members || []).map(function (m) {
    const id = m && m.member_id !== undefined ? m.member_id : null;
    try {
      if (!m || typeof m !== "object") throw new RangeError("Member row is empty or invalid");
      if (_norm(m.status) === "left") return { member_id: id, new_status: "left", send: null };
      const expiry = parseSheetDate(m.expiry_date);
      const days = daysBetween(t, expiry);
      let status = "active";
      if (days < 0) status = "expired";
      else if (days <= rd) status = "expiring";
      const hasContact = normalizePhone(m.phone) !== null || String(m.email || "").trim() !== "";
      let send = null;
      let error;
      if (_norm(m.consent) === "yes" && hasContact) {
        const guardRaw = status === "expired" ? m.expired_notice_sent_for : m.reminder_sent_for;
        const guardText = String(guardRaw === null || guardRaw === undefined ? "" : guardRaw).trim();
        let guardOk = true;
        if (guardText !== "") {
          try {
            if (parseSheetDate(guardText) === expiry) guardOk = false;
          } catch (e) {
            guardOk = false;
            error = "Guard column is not a valid date: " + e.message;
          }
        }
        if (guardOk) {
          if (status === "expired" && days >= -30) send = "expired_notice";
          else if (status === "expiring") send = "reminder";
        }
      }
      const out = { member_id: id, new_status: status, send: send };
      if (error) out.error = error;
      return out;
    } catch (e) {
      return { member_id: id, new_status: null, send: null, error: e.message };
    }
  });
}

function summarize(members, payments, today) {
  const t = parseSheetDate(today);
  const yesterday = addDays(t, -1);
  const monthPrefix = t.slice(0, 7);
  const out = {
    active: 0,
    expiringThisWeek: 0,
    unpaid: 0,
    considerLeft: [],
    collectedYesterday: 0,
    collectedThisMonth: 0,
    underpaid: [],
    errors: [],
  };
  (members || []).forEach(function (m) {
    try {
      if (!m || typeof m !== "object") throw new RangeError("Member row is empty or invalid");
      if (_norm(m.status) === "left") return;
      const days = daysBetween(t, parseSheetDate(m.expiry_date));
      if (days >= 0) out.active++;
      if (days >= 0 && days <= 7) out.expiringThisWeek++;
      if (days < 0) out.unpaid++;
      if (days < -30) out.considerLeft.push(m.member_id);
    } catch (e) {
      out.errors.push({ type: "member", id: m && m.member_id !== undefined ? m.member_id : null, message: e.message });
    }
  });
  (payments || []).forEach(function (p) {
    try {
      if (!p || typeof p !== "object") throw new RangeError("Payment row is empty or invalid");
      const date = parseSheetDate(p.date);
      const amount = parseAmount(p.amount);
      if (date === yesterday) out.collectedYesterday += amount;
      if (date.slice(0, 7) === monthPrefix && date <= t) {
        out.collectedThisMonth += amount;
        if (_norm(p.check) === "underpaid" && out.underpaid.indexOf(p.member_id) === -1) out.underpaid.push(p.member_id);
      }
    } catch (e) {
      out.errors.push({ type: "payment", id: p && p.payment_id !== undefined ? p.payment_id : null, message: e.message });
    }
  });
  out.collectedYesterday = _money(out.collectedYesterday);
  out.collectedThisMonth = _money(out.collectedThisMonth);
  return out;
}

function isDuplicateEvent(eventId, payments) {
  const id = String(eventId === null || eventId === undefined ? "" : eventId);
  if (id === "") return false;
  return (payments || []).some(function (p) {
    return String(p.external_ref === null || p.external_ref === undefined ? "" : p.external_ref) === id;
  });
}

function routeMessage(member, settings) {
  const test = _norm(settings.test_mode) !== "no"; // fail safe: live only when exactly "no"
  const ch = _norm(settings.channels);
  const memberEmail = String(member.email || "").trim();
  const opEmail = String(settings.operator_email || "").trim();
  const wantsWa = ch === "whatsapp" || ch === "both";
  const wantsEmail = ch === "email" || ch === "both";
  const emailAddr = memberEmail === "" ? null : test ? (opEmail === "" ? null : opEmail) : memberEmail;
  let whatsapp = null;
  if (wantsWa && normalizePhone(member.phone) !== null) {
    whatsapp = test ? normalizePhone(settings.operator_whatsapp) : normalizePhone(member.phone);
  }
  return {
    whatsapp: whatsapp,
    email: wantsEmail ? emailAddr : null,
    fallbackEmail: ch === "whatsapp" ? emailAddr : null,
    prefix: test ? "[TEST to: " + member.name + "] " : "",
  };
}

function paymentInstruction(plan, memberId, stripeEnabled, language) {
  const link = plan && plan.stripe_link ? String(plan.stripe_link).trim() : "";
  if (_norm(stripeEnabled) === "yes" && link !== "") {
    return "Pay online: " + link + "?client_reference_id=" + memberId;
  }
  return _norm(language) === "ur" ? "Fee front desk par jama karwayein." : "Please pay at the front desk.";
}

if (typeof module !== "undefined") {
  module.exports = {
    parseSheetDate: parseSheetDate,
    addDays: addDays,
    daysBetween: daysBetween,
    todayIn: todayIn,
    newExpiry: newExpiry,
    parseAmount: parseAmount,
    paymentCheck: paymentCheck,
    normalizePhone: normalizePhone,
    nextId: nextId,
    dailyActions: dailyActions,
    summarize: summarize,
    isDuplicateEvent: isDuplicateEvent,
    routeMessage: routeMessage,
    paymentInstruction: paymentInstruction,
  };
}

/**
 * Vyapar Vaani - Pure Ledger & Customer Statement Logic
 *
 * Pure vanilla JavaScript (no DOM, no storage, no VV_Store, no VV_Proof, no VV_Query, no mutation).
 * Exposes window.VV_Ledger.
 */
(function (global) {
  "use strict";

  function toFiniteNumber(val) {
    return typeof val === "number" && isFinite(val) ? val : 0;
  }

  function round2(n) {
    if (typeof n !== "number" || !isFinite(n)) return 0;
    var val = Math.round((n + (n >= 0 ? 1e-12 : -1e-12)) * 100) / 100;
    return val === 0 ? 0 : val;
  }

  function formatAmount(n) {
    if (typeof n !== "number" || !isFinite(n)) return "0";
    var rounded = round2(n);
    if (rounded === 0) return "0";
    if (Math.abs(rounded - Math.round(rounded)) < 1e-9) {
      var whole = Math.round(rounded);
      return whole === 0 ? "0" : String(whole);
    }
    return String(rounded);
  }

  function deepClone(obj) {
    if (obj === null || typeof obj !== "object") return obj;
    if (obj instanceof Date) return new Date(obj.getTime());
    if (Array.isArray(obj)) {
      var arr = [];
      for (var i = 0; i < obj.length; i++) {
        arr.push(deepClone(obj[i]));
      }
      return arr;
    }
    var copy = {};
    var keys = Object.keys(obj);
    for (var k = 0; k < keys.length; k++) {
      var key = keys[k];
      copy[key] = deepClone(obj[key]);
    }
    return copy;
  }

  function compareByBalanceDescThenName(a, b) {
    if (b.balance !== a.balance) {
      return b.balance - a.balance;
    }
    var nameA = String(a.name || "");
    var nameB = String(b.name || "");
    var lowerA = nameA.toLowerCase();
    var lowerB = nameB.toLowerCase();
    if (lowerA < lowerB) return -1;
    if (lowerA > lowerB) return 1;
    if (nameA < nameB) return -1;
    if (nameA > nameB) return 1;
    return 0;
  }

  function buildReversedTargets(transactions) {
    var map = {};
    if (!Array.isArray(transactions)) return map;
    for (var i = 0; i < transactions.length; i++) {
      var rev = transactions[i];
      if (
        rev &&
        typeof rev === "object" &&
        rev.type === "reversal" &&
        rev.status === "saved" &&
        rev.linkedTransactionId
      ) {
        map[String(rev.linkedTransactionId)] = true;
      }
    }
    return map;
  }

  function makeIdLookup(ids) {
    var lookup = {};
    if (typeof Set !== "undefined" && ids instanceof Set) {
      ids.forEach(function (id) {
        if (id != null) lookup[String(id)] = true;
      });
      return lookup;
    }
    if (Array.isArray(ids)) {
      for (var i = 0; i < ids.length; i++) {
        if (ids[i] != null) lookup[String(ids[i])] = true;
      }
    }
    return lookup;
  }

  function parseTimeMs(datetime) {
    if (datetime == null) return 0;
    var ms = Date.parse(datetime);
    return isFinite(ms) ? ms : 0;
  }

  function debtRows(customers) {
    var list = Array.isArray(customers) ? customers : [];
    var rows = [];
    var total = 0;

    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      if (!c || typeof c !== "object") continue;
      var bal = round2(toFiniteNumber(c.balance));
      if (bal <= 0) continue;

      var custId = c.id !== undefined ? c.id : (c.customerId !== undefined ? c.customerId : null);
      rows.push({
        customerId: custId,
        name: c.name == null ? "" : String(c.name),
        balance: bal
      });
      total += bal;
    }

    rows.sort(compareByBalanceDescThenName);

    return {
      rows: rows,
      total: round2(total)
    };
  }

  function statement(transactions, customerId) {
    var list = Array.isArray(transactions) ? transactions : [];
    if (customerId === null || customerId === undefined) {
      return {
        entries: [],
        udhaarTotal: 0,
        paymentsTotal: 0,
        correctionNet: 0
      };
    }

    var reversedTargets = buildReversedTargets(list);
    var indexed = [];
    var udhaarTotal = 0;
    var paymentsTotal = 0;
    var correctionNet = 0;

    for (var i = 0; i < list.length; i++) {
      var tx = list[i];
      if (!tx || typeof tx !== "object") continue;
      if (tx.customerId !== customerId) continue;
      if (tx.status !== "saved" && tx.status !== "reversed") continue;

      var isReversalRow = tx.type === "reversal";
      var isReversedOrig =
        tx.status === "reversed" || Boolean(tx.id && reversedTargets[String(tx.id)]);
      var isReversed = isReversalRow || isReversedOrig;
      var isEffective =
        tx.status === "saved" && !isReversalRow && !(tx.id && reversedTargets[String(tx.id)]);

      if (isEffective) {
        if (tx.type === "udhaar") {
          udhaarTotal += toFiniteNumber(tx.creditAmount);
        } else if (tx.type === "payment") {
          paymentsTotal += toFiniteNumber(tx.totalAmount);
        } else if (tx.type === "correction") {
          correctionNet += toFiniteNumber(tx.balanceEffect);
        }
      }

      var copy = deepClone(tx);
      copy.isReversed = isReversed;

      indexed.push({
        copy: copy,
        timeMs: parseTimeMs(tx.datetime),
        idx: i
      });
    }

    indexed.sort(function (a, b) {
      if (b.timeMs !== a.timeMs) {
        return b.timeMs - a.timeMs;
      }
      return b.idx - a.idx;
    });

    var entries = [];
    for (var j = 0; j < indexed.length; j++) {
      entries.push(indexed[j].copy);
    }

    return {
      entries: entries,
      udhaarTotal: round2(udhaarTotal),
      paymentsTotal: round2(paymentsTotal),
      correctionNet: round2(correctionNet)
    };
  }

  function historySummary(customers, transactions) {
    var custList = Array.isArray(customers) ? customers : [];
    var txList = Array.isArray(transactions) ? transactions : [];
    var rows = [];
    var totalUdhaar = 0;
    var totalPayments = 0;
    var totalBaaki = 0;

    for (var i = 0; i < custList.length; i++) {
      var c = custList[i];
      if (!c || typeof c !== "object") continue;
      var custId = c.id !== undefined ? c.id : (c.customerId !== undefined ? c.customerId : null);
      var bal = round2(toFiniteNumber(c.balance));
      var status = bal > 0 ? "baaki" : (bal < 0 ? "advance" : "settled");
      var st = statement(txList, custId);

      rows.push({
        customerId: custId,
        name: c.name == null ? "" : String(c.name),
        udhaarTotal: st.udhaarTotal,
        paymentsTotal: st.paymentsTotal,
        correctionNet: st.correctionNet,
        balance: bal,
        status: status,
        entryCount: st.entries.length
      });

      totalUdhaar += st.udhaarTotal;
      totalPayments += st.paymentsTotal;
      if (bal > 0) {
        totalBaaki += bal;
      }
    }

    rows.sort(compareByBalanceDescThenName);

    return {
      rows: rows,
      totals: {
        udhaar: round2(totalUdhaar),
        payments: round2(totalPayments),
        baaki: round2(totalBaaki)
      }
    };
  }

  function filterEntries(entries, filter, disputedIds) {
    var list = Array.isArray(entries) ? entries : [];
    var mode = typeof filter === "string" ? filter : "all";
    var disputedLookup = mode === "dispute" ? makeIdLookup(disputedIds) : null;
    var out = [];

    for (var i = 0; i < list.length; i++) {
      var entry = list[i];
      if (!entry || typeof entry !== "object") continue;

      var keep = false;
      if (mode === "all" || (mode !== "udhaar" && mode !== "payment" && mode !== "dispute")) {
        keep = true;
      } else if (mode === "udhaar") {
        keep = entry.type === "udhaar";
      } else if (mode === "payment") {
        keep = entry.type === "payment";
      } else if (mode === "dispute") {
        keep =
          entry.type === "correction" ||
          (entry.type === "udhaar" && Boolean(entry.id && disputedLookup[String(entry.id)]));
      }

      if (keep) {
        out.push(deepClone(entry));
      }
    }

    return out;
  }

  global.VV_Ledger = {
    formatAmount: formatAmount,
    debtRows: debtRows,
    statement: statement,
    historySummary: historySummary,
    filterEntries: filterEntries
  };
})(window);

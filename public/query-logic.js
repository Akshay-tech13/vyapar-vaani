/**
 * Vyapar Vaani - Pure Query, Summary, Collections & Undo Eligibility Logic
 *
 * Pure vanilla JavaScript (no DOM, no storage, no VV_Store, no VV_Proof, no mutation).
 * Exposes window.VV_Query.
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

  function isOpeningEntry(tx) {
    if (!tx || typeof tx !== "object") return false;
    if (typeof tx.id === "string" && tx.id.indexOf("tx_seed_") === 0) {
      return true;
    }
    if (tx.transcript === "Opening balance (demo data)") {
      return true;
    }
    if (Array.isArray(tx.utterances) && tx.utterances.indexOf("Opening balance (demo data)") !== -1) {
      return true;
    }
    return false;
  }

  function effective(transactions) {
    if (!Array.isArray(transactions)) return [];
    var reversedTargets = {};
    var i;
    for (i = 0; i < transactions.length; i++) {
      var rev = transactions[i];
      if (
        rev &&
        typeof rev === "object" &&
        rev.type === "reversal" &&
        rev.status === "saved" &&
        rev.linkedTransactionId
      ) {
        reversedTargets[rev.linkedTransactionId] = true;
      }
    }

    var out = [];
    for (i = 0; i < transactions.length; i++) {
      var tx = transactions[i];
      if (!tx || typeof tx !== "object") continue;
      if (tx.status !== "saved") continue;
      if (tx.type === "reversal") continue;
      if (tx.id && reversedTargets[tx.id]) continue;
      out.push(tx);
    }
    return out;
  }

  function balanceAnswer(customerName, balance) {
    var name = customerName == null ? "" : String(customerName);
    var bal = round2(typeof balance === "number" && isFinite(balance) ? balance : 0);
    if (bal > 0) {
      return name + " ka ₹" + formatAmount(bal) + " udhaar baaki hai.";
    }
    if (bal < 0) {
      return name + " ne ₹" + formatAmount(Math.abs(bal)) + " advance diya hai.";
    }
    return name + " ka koi udhaar baaki nahi hai.";
  }

  function stockAnswer(product) {
    if (!product || typeof product !== "object") {
      return "Ye item stock me track nahi hai.";
    }
    var name = product.name == null ? "" : String(product.name);
    if (product.tracked === false) {
      return name + " ka stock track nahi ho raha.";
    }
    var stock = round2(toFiniteNumber(product.stock));
    var unit = product.unit == null ? "" : String(product.unit);
    var msg = name + " ka stock " + formatAmount(stock) + (unit ? " " + unit : "") + " bacha hai.";
    if (typeof product.reorderLevel === "number" && isFinite(product.reorderLevel) && stock <= product.reorderLevel) {
      msg += " Stock kam hai.";
    }
    return msg;
  }

  function stockOverview(products) {
    var list = Array.isArray(products) ? products : [];
    var rows = [];
    var lowStock = [];

    for (var i = 0; i < list.length; i++) {
      var prod = list[i];
      if (!prod || typeof prod !== "object") continue;
      if (prod.tracked === false) continue;
      var name = prod.name == null ? "" : String(prod.name);
      var stock = round2(toFiniteNumber(prod.stock));
      var unit = prod.unit == null ? "" : String(prod.unit);
      var reorderLevel =
        typeof prod.reorderLevel === "number" && isFinite(prod.reorderLevel)
          ? prod.reorderLevel
          : null;
      var low = reorderLevel !== null && stock <= reorderLevel;
      if (low) {
        lowStock.push(name);
      }
      rows.push({
        id: prod.id == null ? null : prod.id,
        name: name,
        stock: stock,
        unit: unit,
        reorderLevel: reorderLevel,
        low: low
      });
    }

    var text =
      rows.length +
      " items tracked hain. " +
      (lowStock.length > 0 ? "Kam stock: " + lowStock.join(", ") + "." : "Kam stock koi nahi.");

    return {
      total: rows.length,
      rows: rows,
      lowStock: lowStock,
      text: text,
      spokenText: text,
      shownText: text
    };
  }

  function toDateObj(val) {
    if (val instanceof Date) {
      return isNaN(val.getTime()) ? null : val;
    }
    if (val === null || val === undefined) return null;
    var d = new Date(val);
    return isNaN(d.getTime()) ? null : d;
  }

  function sameLocalDate(d1, d2) {
    if (!d1 || !d2) return false;
    return (
      d1.getFullYear() === d2.getFullYear() &&
      d1.getMonth() === d2.getMonth() &&
      d1.getDate() === d2.getDate()
    );
  }

  function makeIdSet(ids) {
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

  function summaryFor(transactions, products, now, disputedIds) {
    var refDate = toDateObj(now) || new Date();
    var eff = effective(transactions);
    var disputedLookup = makeIdSet(disputedIds);

    var cashSales = 0;
    var udhaar = 0;
    var payments = 0;
    var correctionNet = 0;
    var disputedCount = 0;
    var todayCount = 0;

    for (var i = 0; i < eff.length; i++) {
      var tx = eff[i];
      if (isOpeningEntry(tx)) continue;
      var txDate = toDateObj(tx.datetime);
      if (!sameLocalDate(txDate, refDate)) continue;

      todayCount += 1;
      if (tx.type === "udhaar") {
        cashSales += toFiniteNumber(tx.cashAmount);
        udhaar += toFiniteNumber(tx.creditAmount);
        if (tx.id && disputedLookup[String(tx.id)]) {
          disputedCount += 1;
        }
      } else if (tx.type === "sale") {
        cashSales += toFiniteNumber(tx.cashAmount);
      } else if (tx.type === "payment") {
        payments += toFiniteNumber(tx.totalAmount);
      } else if (tx.type === "correction") {
        correctionNet += toFiniteNumber(tx.balanceEffect);
      }
    }

    cashSales = round2(cashSales);
    udhaar = round2(udhaar);
    payments = round2(payments);
    correctionNet = round2(correctionNet);

    var lowStock = [];
    if (Array.isArray(products)) {
      for (var p = 0; p < products.length; p++) {
        var prod = products[p];
        if (
          prod &&
          typeof prod === "object" &&
          prod.tracked !== false &&
          typeof prod.stock === "number" &&
          isFinite(prod.stock) &&
          typeof prod.reorderLevel === "number" &&
          isFinite(prod.reorderLevel) &&
          prod.stock <= prod.reorderLevel
        ) {
          lowStock.push(String(prod.name || ""));
        }
      }
    }

    var text = "";
    if (todayCount === 0) {
      text = "Aaj abhi koi entry nahi hai.";
    } else {
      text =
        "Aaj ka summary: sale ₹" +
        formatAmount(cashSales) +
        ", udhaar ₹" +
        formatAmount(udhaar) +
        ", payment ₹" +
        formatAmount(payments) +
        ".";
      if (correctionNet !== 0) {
        text += " Correction: ₹" + formatAmount(correctionNet) + ".";
      }
      if (disputedCount > 0) {
        text += " Dispute me " + disputedCount + " entry.";
      }
    }
    if (lowStock.length > 0) {
      text += " Kam stock: " + lowStock.join(", ") + ".";
    }

    return {
      cashSales: cashSales,
      udhaar: udhaar,
      payments: payments,
      correctionNet: correctionNet,
      disputedCount: disputedCount,
      lowStock: lowStock,
      text: text
    };
  }

  function round4(n) {
    if (typeof n !== "number" || !isFinite(n)) return 0;
    var val = Math.round((n + (n >= 0 ? 1e-12 : -1e-12)) * 10000) / 10000;
    return val === 0 ? 0 : val;
  }

  function collectionsFor(transactions, customers, now, disputedIds, limit) {
    var maxRows = typeof limit === "number" && isFinite(limit) && limit >= 0 ? Math.floor(limit) : 5;
    var refDate = toDateObj(now) || new Date();
    var refMs = refDate.getTime();
    var refIso = refDate.toISOString();
    var eff = effective(transactions);
    var disputedLookup = makeIdSet(disputedIds);
    var custList = Array.isArray(customers) ? customers : [];

    var pendingRows = [];
    for (var c = 0; c < custList.length; c++) {
      var cust = custList[c];
      if (!cust || typeof cust !== "object") continue;
      var bal = toFiniteNumber(cust.balance);
      if (bal <= 0) continue;

      var queue = [];
      var earliestDatetime = null;
      var earliestMs = Infinity;
      var disputed = false;

      for (var t = 0; t < eff.length; t++) {
        var tx = eff[t];
        if (tx.customerId !== cust.id) continue;

        var txDate = toDateObj(tx.datetime);
        if (txDate && txDate.getTime() < earliestMs) {
          earliestMs = txDate.getTime();
          earliestDatetime = tx.datetime;
        } else if (earliestDatetime === null && tx.datetime) {
          earliestDatetime = tx.datetime;
        }

        if (tx.type === "udhaar" && tx.id && disputedLookup[String(tx.id)]) {
          disputed = true;
        }

        var effect = toFiniteNumber(tx.balanceEffect);
        if (effect > 0) {
          queue.push({
            datetime: tx.datetime,
            remaining: effect
          });
        } else if (effect < 0) {
          var payLeft = Math.abs(effect);
          while (payLeft > 1e-9 && queue.length > 0) {
            var head = queue[0];
            if (head.remaining <= payLeft + 1e-9) {
              payLeft = round4(payLeft - head.remaining);
              queue.shift();
            } else {
              head.remaining = round4(head.remaining - payLeft);
              payLeft = 0;
            }
          }
        }
      }

      var since = null;
      for (var q = 0; q < queue.length; q++) {
        if (queue[q].remaining > 1e-9) {
          since = queue[q].datetime;
          break;
        }
      }
      if (!since) {
        since = earliestDatetime || refIso;
      }

      var sinceDate = toDateObj(since);
      var sinceMs = sinceDate ? sinceDate.getTime() : refMs;
      var diffMs = refMs - sinceMs;
      var days = diffMs > 0 ? Math.floor(diffMs / 86400000) : 0;

      pendingRows.push({
        customerId: cust.id,
        name: cust.name == null ? "" : String(cust.name),
        balance: bal,
        since: since,
        days: days,
        disputed: disputed,
        _sortMs: sinceMs,
        _idx: c
      });
    }

    pendingRows.sort(function (a, b) {
      if (a._sortMs !== b._sortMs) {
        return a._sortMs - b._sortMs;
      }
      return a._idx - b._idx;
    });

    var rows = [];
    var count = Math.min(maxRows, pendingRows.length);
    for (var r = 0; r < count; r++) {
      var item = pendingRows[r];
      rows.push({
        customerId: item.customerId,
        name: item.name,
        balance: item.balance,
        since: item.since,
        days: item.days,
        disputed: item.disputed
      });
    }

    var more = Math.max(0, pendingRows.length - rows.length);
    var text = "";
    if (pendingRows.length === 0) {
      text = "Abhi kisi ka udhaar baaki nahi hai.";
    } else {
      var parts = [];
      for (var p = 0; p < rows.length; p++) {
        parts.push(rows[p].name + " ₹" + formatAmount(rows[p].balance) + " (" + rows[p].days + " din)");
      }
      text = "Pending: " + parts.join(", ");
      if (more > 0) {
        text += " Aur " + more + " customers pending hain.";
      }
    }

    return {
      rows: rows,
      more: more,
      text: text
    };
  }

  function undoTarget(transactions, eventsByTxId) {
    var eff = effective(transactions);
    var eligible = [];
    for (var i = 0; i < eff.length; i++) {
      if (!isOpeningEntry(eff[i])) {
        eligible.push(eff[i]);
      }
    }

    if (eligible.length === 0) {
      return {
        ok: false,
        tx: null,
        message: "Abhi hatane layak koi entry nahi hai."
      };
    }

    var lastTx = eligible[eligible.length - 1];
    if (lastTx.type === "correction") {
      return {
        ok: false,
        tx: lastTx,
        message: "Pichhli entry correction hai, hata nahi sakte."
      };
    }

    var events = [];
    if (eventsByTxId && lastTx.id) {
      if (typeof Map !== "undefined" && eventsByTxId instanceof Map) {
        events = eventsByTxId.get(lastTx.id) || [];
      } else if (typeof eventsByTxId === "object") {
        events = eventsByTxId[lastTx.id] || [];
      }
    }
    if (Array.isArray(events) && events.length > 0) {
      return {
        ok: false,
        tx: lastTx,
        message: "Is entry par verification ya dispute hai, hata nahi sakte."
      };
    }

    return {
      ok: true,
      tx: lastTx,
      message: null
    };
  }

  global.VV_Query = {
    isOpeningEntry: isOpeningEntry,
    effective: effective,
    formatAmount: formatAmount,
    balanceAnswer: balanceAnswer,
    stockAnswer: stockAnswer,
    stockOverview: stockOverview,
    summaryFor: summaryFor,
    collectionsFor: collectionsFor,
    undoTarget: undoTarget
  };
})(window);

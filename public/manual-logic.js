/**
 * Vyapar Vaani - Pure Multi-Item Manual Entry Logic
 *
 * Pure vanilla JavaScript (no DOM, no storage, no VV_Store, no mutation).
 * Exposes window.VV_Manual.
 */
(function (global) {
  "use strict";

  var MAX_ROWS = 10;
  var DEFAULT_MAX_AMOUNT = 1000000;

  function getMaxAmount() {
    if (global.VV_Proof && typeof global.VV_Proof.MAX_AMOUNT === "number" && isFinite(global.VV_Proof.MAX_AMOUNT)) {
      return global.VV_Proof.MAX_AMOUNT;
    }
    return DEFAULT_MAX_AMOUNT;
  }

  function round2(val) {
    var num = typeof val === "number" ? val : parseFloat(val);
    if (!isFinite(num)) return 0;
    var rounded = Math.round((num + (num >= 0 ? 1e-12 : -1e-12)) * 100) / 100;
    return rounded === 0 ? 0 : rounded;
  }

  function formatAmt(val) {
    if (global.VV_Proof && typeof global.VV_Proof.formatAmount === "function") {
      return global.VV_Proof.formatAmount(val);
    }
    var r = round2(val);
    if (Math.abs(r - Math.round(r)) < 1e-9) {
      return String(Math.round(r));
    }
    return String(r);
  }

  function isBlankVal(v) {
    return v === undefined || v === null || (typeof v === "string" && v.trim() === "");
  }

  function parseNumberVal(v) {
    if (isBlankVal(v)) return NaN;
    if (typeof v === "number") return v;
    return parseFloat(String(v).trim());
  }

  function findById(list, id) {
    if (!Array.isArray(list) || !id) return null;
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].id === id) {
        return list[i];
      }
    }
    return null;
  }

  function normalizeRows(rows, products) {
    var inputRows = Array.isArray(rows) ? rows : [];
    var prodList = Array.isArray(products) ? products : [];
    var outRows = [];
    var errors = [];
    var maxAmt = getMaxAmount();

    if (inputRows.length > MAX_ROWS) {
      errors.push("Zyada se zyada " + MAX_ROWS + " items add kar sakte hain.");
    }

    var limit = Math.min(inputRows.length, MAX_ROWS);
    for (var i = 0; i < limit; i++) {
      var r = inputRows[i];
      if (!r || typeof r !== "object") {
        continue;
      }

      var pid = isBlankVal(r.productId) ? "" : String(r.productId).trim();
      var blankQty = isBlankVal(r.qty);
      var blankRate = isBlankVal(r.rate);

      if (!pid && blankQty && blankRate) {
        continue;
      }

      var prod = pid ? findById(prodList, pid) : null;
      if (!prod) {
        errors.push("Row " + (i + 1) + ": Item chuniye.");
      }

      var qtyNum = parseNumberVal(r.qty);
      if (blankQty || !isFinite(qtyNum) || qtyNum <= 0) {
        errors.push("Row " + (i + 1) + ": Qty 0 se zyada honi chahiye.");
      }

      var rateNum;
      if (blankRate) {
        rateNum = prod && typeof prod.price === "number" && isFinite(prod.price) ? prod.price : 0;
      } else {
        rateNum = parseNumberVal(r.rate);
      }

      if (!isFinite(rateNum) || rateNum < 0) {
        errors.push("Row " + (i + 1) + ": Rate 0 ya usse zyada hona chahiye.");
      }

      if (prod && !blankQty && isFinite(qtyNum) && qtyNum > 0 && isFinite(rateNum) && rateNum >= 0) {
        var cleanRate = round2(rateNum);
        var amount = round2(qtyNum * cleanRate);
        outRows.push({
          productId: prod.id,
          name: prod.name,
          qty: qtyNum,
          unit: prod.unit,
          rate: cleanRate,
          amount: amount
        });
      }
    }

    var rawSum = 0;
    for (var k = 0; k < outRows.length; k++) {
      rawSum += outRows[k].amount;
    }
    var total = round2(rawSum);

    if (total > maxAmt) {
      errors.push("Total ₹" + formatAmt(maxAmt) + " se zyada nahi ho sakta.");
    }

    return {
      rows: outRows,
      total: total,
      errors: errors
    };
  }

  function validateForm(form, products, customers) {
    var f = form && typeof form === "object" ? form : {};
    var intent = f.type === "payment" || f.type === "cash_sale" ? f.type : "udhaar";
    var custList = Array.isArray(customers) ? customers : [];
    var errors = [];
    var maxAmt = getMaxAmount();

    var foundCust = f.customerId ? findById(custList, f.customerId) : null;
    if ((intent === "udhaar" || intent === "payment") && !foundCust) {
      errors.push("Customer chuniye.");
    }

    if (intent === "payment") {
      var payAmt = parseNumberVal(f.amount);
      if (!isFinite(payAmt) || round2(payAmt) <= 0) {
        errors.push("Amount 0 se zyada hona chahiye.");
      } else if (round2(payAmt) > maxAmt) {
        errors.push("Total ₹" + formatAmt(maxAmt) + " se zyada nahi ho sakta.");
      }
    } else {
      var norm = normalizeRows(f.rows, products);
      for (var i = 0; i < norm.errors.length; i++) {
        errors.push(norm.errors[i]);
      }
      if (norm.rows.length > 0) {
        if (norm.errors.length === 0 && norm.total <= 0) {
          errors.push("Amount 0 se zyada hona chahiye.");
        }
      } else if (norm.errors.length === 0) {
        var amt = parseNumberVal(f.amount);
        if (!isFinite(amt) || round2(amt) <= 0) {
          errors.push("Item daalein ya amount 0 se zyada likhein.");
        } else if (round2(amt) > maxAmt) {
          errors.push("Total ₹" + formatAmt(maxAmt) + " se zyada nahi ho sakta.");
        }
      }
    }

    return {
      ok: errors.length === 0,
      errors: errors,
      message: errors.length > 0 ? errors[0] : ""
    };
  }

  function buildDraft(form, products, customers) {
    var f = form && typeof form === "object" ? form : {};
    var intent = f.type === "payment" || f.type === "cash_sale" ? f.type : "udhaar";
    var custList = Array.isArray(customers) ? customers : [];

    var foundCust = f.customerId ? findById(custList, f.customerId) : null;
    var matchedCustomer = foundCust
      ? { id: foundCust.id, name: foundCust.name }
      : null;

    var items = [];
    var totalAmount = 0;

    if (intent === "payment") {
      var payNum = parseNumberVal(f.amount);
      totalAmount = isFinite(payNum) && payNum > 0 ? round2(payNum) : 0;
    } else {
      var norm = normalizeRows(f.rows, products);
      items = norm.rows;
      if (items.length > 0) {
        totalAmount = norm.total;
      } else {
        var amtNum = parseNumberVal(f.amount);
        totalAmount = isFinite(amtNum) && amtNum > 0 ? round2(amtNum) : 0;
      }
    }

    var cashAmount = intent === "cash_sale" ? totalAmount : 0;
    var creditAmount = intent === "udhaar" ? totalAmount : 0;

    return {
      intent: intent,
      customer: {
        matched: matchedCustomer,
        candidates: [],
        spokenName: matchedCustomer ? matchedCustomer.name : ""
      },
      items: items,
      totalAmount: totalAmount,
      cashAmount: cashAmount,
      creditAmount: creditAmount,
      needs: [],
      question: null,
      confidence: 1,
      warnings: [],
      normalizedText: ""
    };
  }

  global.VV_Manual = {
    MAX_ROWS: MAX_ROWS,
    normalizeRows: normalizeRows,
    validateForm: validateForm,
    buildDraft: buildDraft
  };
})(window);

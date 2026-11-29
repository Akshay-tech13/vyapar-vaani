/**
 * Vyapar Vaani - Pure Partial Payment / Split Suggestion Logic
 *
 * Pure vanilla JavaScript (no DOM, no storage, no VV_Store, no mutation).
 * Exposes window.VV_Split.
 */
(function (global) {
  "use strict";

  function round2(n) {
    if (typeof n !== "number" || !isFinite(n)) return 0;
    var val = Math.round((n + (n >= 0 ? 1e-12 : -1e-12)) * 100) / 100;
    return val === 0 ? 0 : val;
  }

  function formatAmount(n) {
    if (global.VV_Proof && typeof global.VV_Proof.formatAmount === "function") {
      return global.VV_Proof.formatAmount(n);
    }
    if (typeof n !== "number" || !isFinite(n)) return "0";
    var rounded = round2(n);
    if (rounded === 0) return "0";
    if (Math.abs(rounded - Math.round(rounded)) < 1e-9) {
      return String(Math.round(rounded));
    }
    return String(rounded);
  }

  function suggestSplit(parsed) {
    if (!parsed || typeof parsed !== "object") return null;
    if (parsed.intent !== "udhaar") return null;

    var customer = parsed.customer;
    if (!customer || typeof customer !== "object" || !customer.matched || typeof customer.matched !== "object") {
      return null;
    }
    var customerName = typeof customer.matched.name === "string" ? customer.matched.name.trim() : "";
    if (!customerName) return null;

    if (!Array.isArray(parsed.needs) || parsed.needs.length !== 1 || parsed.needs[0] !== "amount") {
      return null;
    }

    if (!Array.isArray(parsed.items) || parsed.items.length === 0) {
      return null;
    }

    if (typeof parsed.totalAmount !== "number" || !isFinite(parsed.totalAmount) || parsed.totalAmount <= 0) {
      return null;
    }
    if (typeof parsed.cashAmount !== "number" || !isFinite(parsed.cashAmount) || parsed.cashAmount !== 0) {
      return null;
    }
    if (typeof parsed.creditAmount !== "number" || !isFinite(parsed.creditAmount) || parsed.creditAmount !== parsed.totalAmount) {
      return null;
    }

    var rawItemsSum = 0;
    var itemParts = [];

    for (var i = 0; i < parsed.items.length; i++) {
      var it = parsed.items[i];
      if (!it || typeof it !== "object") return null;

      var hasProductId =
        typeof it.productId === "string" ? it.productId.trim().length > 0 : Boolean(it.productId);
      if (!hasProductId) return null;

      if (typeof it.rate !== "number" || !isFinite(it.rate) || it.rate <= 0) {
        return null;
      }
      if (typeof it.qty !== "number" || !isFinite(it.qty) || it.qty <= 0) {
        return null;
      }

      var itemName = typeof it.name === "string" ? it.name.trim() : "";
      if (!itemName) return null;

      var itemUnit = typeof it.unit === "string" ? it.unit.trim() : "";
      var itemAmount =
        typeof it.amount === "number" && isFinite(it.amount)
          ? it.amount
          : round2(it.qty * it.rate);
      if (!isFinite(itemAmount) || itemAmount <= 0) return null;

      rawItemsSum += itemAmount;
      var qtyStr = formatAmount(it.qty);
      itemParts.push(itemUnit ? (qtyStr + " " + itemUnit + " " + itemName) : (qtyStr + " " + itemName));
    }

    var itemsTotal = round2(rawItemsSum);
    var creditAmount = round2(parsed.totalAmount);
    if (!(creditAmount > 0 && creditAmount < itemsTotal)) {
      return null;
    }

    var cashAmount = round2(itemsTotal - creditAmount);
    if (!(cashAmount > 0)) {
      return null;
    }

    var itemsText = itemParts.join(" aur ");
    var totalStr = formatAmount(itemsTotal);
    var cashStr = formatAmount(cashAmount);
    var creditStr = formatAmount(creditAmount);

    var splitSentence =
      customerName +
      " ko " +
      itemsText +
      " diye, " +
      totalStr +
      " ka maal, " +
      cashStr +
      " nakad, " +
      creditStr +
      " udhaar";

    var fullSentence =
      customerName +
      " ko " +
      itemsText +
      " diye, " +
      totalStr +
      " rupaye udhaar";

    return {
      itemsTotal: itemsTotal,
      cashAmount: cashAmount,
      creditAmount: creditAmount,
      itemsText: itemsText,
      splitSentence: splitSentence,
      fullSentence: fullSentence
    };
  }

  global.VV_Split = {
    suggestSplit: suggestSplit
  };
})(window);

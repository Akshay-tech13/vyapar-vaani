/**
 * Vyapar Vaani - Pure Edit & Manual Draft Logic
 *
 * Pure vanilla JavaScript (no DOM, no storage, no VV_Store, no mutation).
 * Exposes window.VV_Edit.
 */
(function (global) {
  "use strict";

  function toFiniteNumber(val) {
    var num = typeof val === "number" ? val : parseFloat(val);
    return typeof num === "number" && isFinite(num) ? num : 0;
  }

  function round2(val) {
    var num = toFiniteNumber(val);
    return Math.round((num + (num >= 0 ? 1e-12 : -1e-12)) * 100) / 100;
  }

  function formatNumber(val) {
    var num = round2(val);
    if (Math.abs(num - Math.round(num)) < 1e-9) {
      return String(Math.round(num));
    }
    return String(num);
  }

  function deepClone(obj) {
    if (obj === null || typeof obj !== "object") return obj;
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
      copy[keys[k]] = deepClone(obj[keys[k]]);
    }
    return copy;
  }

  function recalcItem(item) {
    var src = item && typeof item === "object" ? deepClone(item) : {};
    var qty = toFiniteNumber(src.qty);
    var rate = toFiniteNumber(src.rate);
    src.qty = qty;
    src.rate = rate;
    src.amount = round2(qty * rate);
    return src;
  }

  function itemsSum(items) {
    if (!Array.isArray(items) || items.length === 0) return 0;
    var sum = 0;
    for (var i = 0; i < items.length; i++) {
      if (items[i] && typeof items[i] === "object") {
        sum += toFiniteNumber(items[i].amount);
      }
    }
    return round2(sum);
  }

  function applyType(draft, type) {
    var next = draft && typeof draft === "object" ? deepClone(draft) : {};
    var prevIntent = next.intent;
    var nextType = type === "payment" || type === "cash_sale" ? type : "udhaar";
    var total = round2(next.totalAmount);

    next.intent = nextType;

    if (nextType === "udhaar") {
      var wasSplitUdhaar =
        prevIntent === "udhaar" &&
        toFiniteNumber(next.cashAmount) > 0 &&
        toFiniteNumber(next.creditAmount) > 0;
      if (!wasSplitUdhaar) {
        next.cashAmount = 0;
        next.creditAmount = total;
      }
    } else if (nextType === "payment") {
      next.items = [];
      if (Object.prototype.hasOwnProperty.call(next, "itemsTotal")) {
        next.itemsTotal = 0;
      }
      next.cashAmount = 0;
      next.creditAmount = 0;
    } else if (nextType === "cash_sale") {
      next.customer = {
        matched: null,
        candidates: [],
        spokenName: ""
      };
      next.cashAmount = total;
      next.creditAmount = 0;
    }

    return next;
  }

  function validate(draft) {
    if (!draft || typeof draft !== "object") {
      return { ok: false, message: "Invalid draft." };
    }

    var totalNum = typeof draft.totalAmount === "number" ? draft.totalAmount : parseFloat(draft.totalAmount);
    var total = round2(totalNum);
    if (!isFinite(totalNum) || total <= 0) {
      return { ok: false, message: "Amount 0 se zyada hona chahiye." };
    }

    var intent = draft.intent;
    if (intent === "udhaar" || intent === "payment") {
      var matched = draft.customer && draft.customer.matched;
      if (!matched || !matched.id) {
        return { ok: false, message: "Customer chuniye." };
      }
    }

    if (intent === "udhaar") {
      var cash = toFiniteNumber(draft.cashAmount);
      var credit = toFiniteNumber(draft.creditAmount);
      if (cash < 0 || credit < 0) {
        return {
          ok: false,
          message: "Cash aur udhaar ka total ₹" + formatNumber(total) + " nahi ho raha. Sahi amount boliye."
        };
      }
      if (cash > 0 || credit > 0) {
        if (round2(cash + credit) !== total) {
          return {
            ok: false,
            message: "Cash aur udhaar ka total ₹" + formatNumber(total) + " nahi ho raha. Sahi amount boliye."
          };
        }
      }
    }

    return { ok: true, message: "" };
  }

  function buildEditNote(original, edited) {
    if (!original || !edited || typeof original !== "object" || typeof edited !== "object") {
      return null;
    }

    var changes = [];

    if (original.intent !== edited.intent) {
      changes.push("type " + (original.intent || "none") + " -> " + (edited.intent || "none"));
    }

    var origCust = original.customer && original.customer.matched ? original.customer.matched : null;
    var editCust = edited.customer && edited.customer.matched ? edited.customer.matched : null;
    var origCustKey = origCust ? String(origCust.id || origCust.name || "") : "";
    var editCustKey = editCust ? String(editCust.id || editCust.name || "") : "";
    if (origCustKey !== editCustKey) {
      changes.push(
        "customer " +
          (origCust && origCust.name ? origCust.name : "None") +
          " -> " +
          (editCust && editCust.name ? editCust.name : "None")
      );
    }

    var origTotal = round2(original.totalAmount);
    var editTotal = round2(edited.totalAmount);
    if (origTotal !== editTotal) {
      changes.push("amount ₹" + formatNumber(origTotal) + " -> ₹" + formatNumber(editTotal));
    }

    var origItems = Array.isArray(original.items) ? original.items : [];
    var editItems = Array.isArray(edited.items) ? edited.items : [];
    var minLen = Math.min(origItems.length, editItems.length);
    for (var i = 0; i < minLen; i++) {
      var oi = origItems[i] || {};
      var ei = editItems[i] || {};
      var itemLabel = ei.name || oi.name || ("Item " + (i + 1));

      if (round2(oi.qty) !== round2(ei.qty)) {
        changes.push(
          itemLabel +
            " qty " +
            formatNumber(toFiniteNumber(oi.qty)) +
            " -> " +
            formatNumber(toFiniteNumber(ei.qty))
        );
      }

      if (round2(oi.rate) !== round2(ei.rate)) {
        changes.push(
          itemLabel +
            " rate ₹" +
            formatNumber(toFiniteNumber(oi.rate)) +
            " -> ₹" +
            formatNumber(toFiniteNumber(ei.rate))
        );
      }

      if (String(oi.unit || "") !== String(ei.unit || "")) {
        changes.push(
          itemLabel + " unit " + (oi.unit || "-") + " -> " + (ei.unit || "-")
        );
      }
    }

    if (
      original.intent === "udhaar" &&
      edited.intent === "udhaar" &&
      (round2(original.cashAmount) > 0 || round2(edited.cashAmount) > 0)
    ) {
      if (round2(original.cashAmount) !== round2(edited.cashAmount)) {
        changes.push(
          "cash ₹" + formatNumber(round2(original.cashAmount)) + " -> ₹" + formatNumber(round2(edited.cashAmount))
        );
      }
      if (round2(original.creditAmount) !== round2(edited.creditAmount)) {
        changes.push(
          "udhaar ₹" + formatNumber(round2(original.creditAmount)) + " -> ₹" + formatNumber(round2(edited.creditAmount))
        );
      }
    }

    if (changes.length === 0) {
      return null;
    }

    return "Edited before saving: " + changes.join(", ");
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

  function draftFromManual(form, customers, products) {
    var f = form && typeof form === "object" ? form : {};
    var intent = f.type === "payment" || f.type === "cash_sale" ? f.type : "udhaar";

    var matchedCustomer = null;
    if (intent !== "cash_sale") {
      var foundCust = findById(customers, f.customerId);
      if (foundCust) {
        matchedCustomer = {
          id: foundCust.id,
          name: foundCust.name
        };
      }
    }

    var items = [];
    var qty = toFiniteNumber(f.qty);
    if (intent !== "payment" && f.productId && qty > 0) {
      var foundProd = findById(products, f.productId);
      if (foundProd) {
        var computed = recalcItem({
          productId: foundProd.id,
          name: foundProd.name,
          qty: qty,
          unit: foundProd.unit,
          rate: toFiniteNumber(foundProd.price),
          amount: 0
        });
        items.push({
          productId: computed.productId,
          name: computed.name,
          qty: computed.qty,
          unit: computed.unit,
          rate: computed.rate,
          amount: computed.amount
        });
      }
    }

    var formAmount = toFiniteNumber(f.amount);
    var totalAmount = 0;
    if (formAmount > 0) {
      totalAmount = round2(formAmount);
    } else if (items.length > 0) {
      totalAmount = items[0].amount;
    }

    var cashAmount = 0;
    var creditAmount = 0;
    if (intent === "cash_sale") {
      cashAmount = totalAmount;
    } else if (intent === "udhaar") {
      creditAmount = totalAmount;
    }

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
      warnings: []
    };
  }

  global.VV_Edit = {
    recalcItem: recalcItem,
    itemsSum: itemsSum,
    applyType: applyType,
    validate: validate,
    buildEditNote: buildEditNote,
    draftFromManual: draftFromManual
  };
})(window);

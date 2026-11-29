/**
 * Vyapar Vaani - Pure Proof & Dispute Logic
 *
 * Pure vanilla JavaScript (no DOM, no storage, no VV_Store, no mutation).
 * Exposes window.VV_Proof.
 */
(function (global) {
  "use strict";

  var MAX_AMOUNT = 1000000;

  var EVENT_TYPES = {
    customer_confirmed: true,
    customer_disputed: true,
    correction_added: true,
    correction_confirmed: true,
    original_upheld: true
  };

  var TRANSITIONS = {
    pending: {
      customer_confirmed: "customerConfirmed",
      customer_disputed: "disputed"
    },
    disputed: {
      correction_added: "resolvedWithCorrection",
      original_upheld: "settled"
    },
    resolvedWithCorrection: {
      correction_confirmed: "settled"
    },
    customerConfirmed: {},
    settled: {}
  };

  var BADGE_MAP = {
    pending: { label: "Unverified", tone: "grey" },
    customerConfirmed: { label: "Confirmed", tone: "green" },
    disputed: { label: "Disputed", tone: "amber" },
    resolvedWithCorrection: { label: "Corrected", tone: "blue" },
    settled: { label: "Resolved", tone: "darkgreen" }
  };

  var EVENT_LABEL_MAP = {
    customer_confirmed: "Customer confirmed",
    customer_disputed: "Customer disputed",
    correction_added: "Correction added",
    correction_confirmed: "Correction confirmed",
    original_upheld: "Original upheld"
  };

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

  function round2(n) {
    var val = Math.round(n * 100) / 100;
    return val === 0 ? 0 : val;
  }

  function deriveStatus(events) {
    if (!Array.isArray(events)) {
      return "pending";
    }
    var status = "pending";
    for (var i = 0; i < events.length; i++) {
      var ev = events[i];
      if (!ev || typeof ev !== "object" || Array.isArray(ev)) {
        continue;
      }
      var type = ev.type;
      var table = TRANSITIONS[status];
      if (table && Object.prototype.hasOwnProperty.call(table, type)) {
        status = table[type];
      }
    }
    return status;
  }

  function deriveCorrectionStatus(originalStatus) {
    return originalStatus === "settled" ? "customerConfirmed" : "pending";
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

  function canVerify(tx, status) {
    if (!tx || typeof tx !== "object") return false;
    if (tx.type !== "udhaar" && tx.type !== "correction") return false;
    if (tx.status !== "saved") return false;
    if (status !== "pending") return false;
    if (isOpeningEntry(tx)) return false;
    return true;
  }

  function canDispute(tx, status) {
    if (!tx || typeof tx !== "object") return false;
    if (tx.type !== "udhaar") return false;
    if (tx.status !== "saved") return false;
    if (status !== "pending") return false;
    if (isOpeningEntry(tx)) return false;
    return true;
  }

  function canCorrect(tx, events) {
    if (!tx || typeof tx !== "object") return false;
    if (tx.type !== "udhaar") return false;
    if (tx.status !== "saved") return false;
    return deriveStatus(events) === "disputed";
  }

  function canCloseDispute(status) {
    return status === "disputed";
  }

  function canReverse(tx, events) {
    if (!tx || typeof tx !== "object") return false;
    if (tx.status !== "saved") return false;
    if (tx.type === "correction") return false;
    if (events == null) return true;
    if (!Array.isArray(events)) return false;
    return events.length === 0;
  }

  function correctionEffect(originalCredit, correctedAmount) {
    var diff = Math.round((correctedAmount - originalCredit) * 100) / 100;
    return diff === 0 ? 0 : diff;
  }

  function formatAmount(n) {
    if (typeof n !== "number" || !isFinite(n)) return "0";
    var rounded = Math.round(n * 100) / 100;
    if (rounded === 0) return "0";
    if (Math.abs(rounded - Math.round(rounded)) < 1e-9) {
      return String(Math.round(rounded));
    }
    return String(rounded);
  }

  function validateCorrection(input) {
    var opts = input && typeof input === "object" ? input : {};
    var originalTx = opts.originalTx;
    var status = opts.status;
    var correctedAmount = opts.correctedAmount;
    var reason = opts.reason;

    if (!originalTx || typeof originalTx !== "object" || originalTx.type !== "udhaar") {
      return { ok: false, message: "Sirf udhaar entry par correction ho sakta hai." };
    }

    if (originalTx.status === "reversed") {
      return { ok: false, message: "Reversed entry par correction nahi ho sakta." };
    }

    if (originalTx.status !== "saved") {
      return { ok: false, message: "Sirf udhaar entry par correction ho sakta hai." };
    }

    if (status !== "disputed") {
      return { ok: false, message: "Sirf disputed entry par correction ho sakta hai." };
    }

    if (
      typeof correctedAmount !== "number" ||
      !isFinite(correctedAmount) ||
      correctedAmount < 0 ||
      correctedAmount > MAX_AMOUNT
    ) {
      return { ok: false, message: "Sahi amount daalein." };
    }

    var roundedCorrected = round2(correctedAmount);
    var origCredit = typeof originalTx.creditAmount === "number" && isFinite(originalTx.creditAmount)
      ? round2(originalTx.creditAmount)
      : 0;
    if (roundedCorrected === origCredit) {
      return { ok: false, message: "Naya amount purane amount se alag hona chahiye." };
    }

    if (typeof reason !== "string") {
      return { ok: false, message: "Wajah likhein." };
    }
    var trimmedReason = reason.trim();
    if (trimmedReason.length < 3 || trimmedReason.length > 200) {
      return { ok: false, message: "Wajah likhein." };
    }

    return { ok: true, message: null };
  }

  function buildVerificationMessage(tx, customerName, pendingTotal) {
    if (!tx || typeof tx !== "object") return "";
    var prefix = "";
    if (tx.type === "udhaar") {
      prefix = "Aapko ₹" + formatAmount(tx.creditAmount) + " ka udhaar add hua hai. ";
    } else if (tx.type === "correction") {
      if (typeof tx.balanceEffect !== "number" || !isFinite(tx.balanceEffect) || tx.balanceEffect === 0) {
        return "";
      }
      if (tx.balanceEffect < 0) {
        prefix = "Aapke hisaab me ₹" + formatAmount(Math.abs(tx.balanceEffect)) + " kam hua hai. ";
      } else {
        prefix = "Aapke hisaab me ₹" + formatAmount(tx.balanceEffect) + " badha hai. ";
      }
    } else {
      return "";
    }

    var totalNum = typeof pendingTotal === "number" && isFinite(pendingTotal) ? pendingTotal : 0;
    var suffix =
      totalNum < 0
        ? "Advance: ₹" + formatAmount(Math.abs(totalNum)) + "."
        : "Total pending: ₹" + formatAmount(totalNum) + ".";

    return prefix + suffix;
  }

  function badgeFor(status) {
    var entry = Object.prototype.hasOwnProperty.call(BADGE_MAP, status)
      ? BADGE_MAP[status]
      : BADGE_MAP.pending;
    return { label: entry.label, tone: entry.tone };
  }

  function eventLabel(type) {
    return Object.prototype.hasOwnProperty.call(EVENT_LABEL_MAP, type)
      ? EVENT_LABEL_MAP[type]
      : "";
  }

  function evidenceFor(tx, events, correctionTx, customerName) {
    var t = tx && typeof tx === "object" ? tx : {};
    var copiedEvents = Array.isArray(events) ? deepClone(events) : [];
    var status = deriveStatus(copiedEvents);
    var statusBadge = badgeFor(status);
    var hasCorrection = Boolean(correctionTx && typeof correctionTx === "object");
    var corrStatus = hasCorrection ? deriveCorrectionStatus(status) : null;
    var corrStatusLabel = hasCorrection ? badgeFor(corrStatus).label : null;

    return {
      id: t.id !== undefined ? t.id : null,
      customer: customerName != null ? String(customerName) : "",
      datetime: t.datetime !== undefined ? t.datetime : null,
      type: t.type !== undefined ? t.type : null,
      items: Array.isArray(t.items) ? deepClone(t.items) : [],
      totalAmount: typeof t.totalAmount === "number" ? t.totalAmount : 0,
      cashAmount: typeof t.cashAmount === "number" ? t.cashAmount : 0,
      creditAmount: typeof t.creditAmount === "number" ? t.creditAmount : 0,
      utterances: Array.isArray(t.utterances) ? deepClone(t.utterances) : [],
      editNote: t.editNote !== undefined ? t.editNote : null,
      warnings: Array.isArray(t.warnings) ? deepClone(t.warnings) : [],
      events: copiedEvents,
      correction: hasCorrection ? deepClone(correctionTx) : null,
      status: status,
      statusLabel: statusBadge.label,
      correctionStatus: corrStatus,
      correctionStatusLabel: corrStatusLabel,
      voiceClip: "Not recorded"
    };
  }

  global.VV_Proof = {
    MAX_AMOUNT: MAX_AMOUNT,
    EVENT_TYPES: deepClone(EVENT_TYPES),
    deriveStatus: deriveStatus,
    deriveCorrectionStatus: deriveCorrectionStatus,
    isOpeningEntry: isOpeningEntry,
    canVerify: canVerify,
    canDispute: canDispute,
    canCorrect: canCorrect,
    canCloseDispute: canCloseDispute,
    canReverse: canReverse,
    correctionEffect: correctionEffect,
    formatAmount: formatAmount,
    validateCorrection: validateCorrection,
    buildVerificationMessage: buildVerificationMessage,
    badgeFor: badgeFor,
    eventLabel: eventLabel,
    evidenceFor: evidenceFor
  };
})(window);

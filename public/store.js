/**
 * Vyapar Vaani - LocalStorage Ledger & Inventory Store
 *
 * Pure vanilla JavaScript (no ES6 modules, no external libraries).
 * Exposes window.VV_Store.
 */
(function (global) {
  "use strict";

  var STORAGE_KEY = "vv_data_v1";

  var VALID_TX_TYPES = {
    sale: true,
    udhaar: true,
    payment: true,
    correction: true,
    reversal: true
  };

  var VALID_TX_STATUSES = {
    draft: true,
    saved: true,
    reversed: true
  };

  var VALID_PROOF_STATUSES = {
    pending: true,
    customerConfirmed: true,
    disputed: true,
    settled: true,
    resolvedWithCorrection: true
  };

  var SUCCESS_MESSAGES = {
    udhaar: "Udhaar add ho gaya.",
    payment: "Payment mil gaya.",
    cash_sale: "Sale save ho gayi."
  };

  var state = {
    customers: [],
    products: [],
    transactions: []
  };

  var initialized = false;
  var savedParsedRefs = new WeakSet();
  var txSequence = 0;

  function deepClone(obj) {
    if (obj === null || typeof obj !== "object") return obj;
    if (Array.isArray(obj)) {
      var arrCopy = [];
      for (var i = 0; i < obj.length; i++) {
        arrCopy.push(deepClone(obj[i]));
      }
      return arrCopy;
    }
    var copy = {};
    var keys = Object.keys(obj);
    for (var k = 0; k < keys.length; k++) {
      var key = keys[k];
      copy[key] = deepClone(obj[key]);
    }
    return copy;
  }

  function deepFreeze(obj) {
    if (obj === null || typeof obj !== "object") return obj;
    Object.freeze(obj);
    var keys = Object.keys(obj);
    for (var i = 0; i < keys.length; i++) {
      deepFreeze(obj[keys[i]]);
    }
    return obj;
  }

  function roundNumber(val) {
    return Math.round(val * 10000) / 10000;
  }

  function addUniqueWarning(list, warning) {
    if (!warning) return;
    var w = String(warning).trim();
    if (w && list.indexOf(w) === -1) {
      list.push(w);
    }
  }

  function mergeWarnings(parsedWarnings, storeWarnings) {
    var merged = [];
    var i;
    if (Array.isArray(parsedWarnings)) {
      for (i = 0; i < parsedWarnings.length; i++) {
        addUniqueWarning(merged, parsedWarnings[i]);
      }
    }
    if (Array.isArray(storeWarnings)) {
      for (i = 0; i < storeWarnings.length; i++) {
        addUniqueWarning(merged, storeWarnings[i]);
      }
    }
    return merged;
  }

  function readStorageRaw() {
    try {
      if (!global.localStorage) return null;
      return global.localStorage.getItem(STORAGE_KEY);
    } catch (e) {
      return null;
    }
  }

  function writeStorageData(data) {
    try {
      if (!global.localStorage) return false;
      global.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
      return true;
    } catch (e) {
      return false;
    }
  }

  function buildSeedData() {
    var seed = global.VV_Seed || {};
    var customers = Array.isArray(seed.customers) ? deepClone(seed.customers) : [];
    var products = Array.isArray(seed.products) ? deepClone(seed.products) : [];
    var transactions =
      typeof seed.createInitialTransactions === "function"
        ? deepClone(seed.createInitialTransactions())
        : [];
    return {
      customers: customers,
      products: products,
      transactions: transactions
    };
  }

  function isValidPersistedData(data) {
    if (!data || typeof data !== "object" || Array.isArray(data)) return false;
    if (!Array.isArray(data.customers) || data.customers.length === 0) return false;
    if (!Array.isArray(data.products) || data.products.length === 0) return false;
    if (!Array.isArray(data.transactions)) return false;

    for (var i = 0; i < data.customers.length; i++) {
      var c = data.customers[i];
      if (!c || typeof c !== "object" || !c.id || !c.name) return false;
    }

    for (var j = 0; j < data.products.length; j++) {
      var p = data.products[j];
      if (!p || typeof p !== "object" || !p.id || !p.name || typeof p.stock !== "number") {
        return false;
      }
    }

    for (var k = 0; k < data.transactions.length; k++) {
      var tx = data.transactions[k];
      if (
        !tx ||
        typeof tx !== "object" ||
        !tx.id ||
        !VALID_TX_TYPES[tx.type] ||
        !VALID_TX_STATUSES[tx.status] ||
        !VALID_PROOF_STATUSES[tx.proofStatus] ||
        typeof tx.totalAmount !== "number" ||
        typeof tx.balanceEffect !== "number"
      ) {
        return false;
      }
    }

    return true;
  }

  function persistState() {
    writeStorageData(state);
  }

  function init() {
    var raw = readStorageRaw();
    var loaded = null;

    if (raw) {
      try {
        var parsed = JSON.parse(raw);
        if (isValidPersistedData(parsed)) {
          loaded = parsed;
        }
      } catch (e) {
        loaded = null;
      }
    }

    if (loaded) {
      state = loaded;
    } else {
      state = buildSeedData();
      persistState();
    }

    initialized = true;
  }

  function ensureInitialized() {
    if (!initialized) {
      init();
    }
  }

  function resetDemoData() {
    state = buildSeedData();
    initialized = true;
    persistState();
    try {
      if (global.localStorage) {
        global.localStorage.removeItem("vv_proof_events_v1");
      }
    } catch (e) {}
  }

  function findCustomerById(customerId) {
    if (!customerId) return null;
    for (var i = 0; i < state.customers.length; i++) {
      if (state.customers[i].id === customerId) {
        return state.customers[i];
      }
    }
    return null;
  }

  function findProductById(productId) {
    if (!productId) return null;
    for (var i = 0; i < state.products.length; i++) {
      if (state.products[i].id === productId) {
        return state.products[i];
      }
    }
    return null;
  }

  function computeCustomerBalance(customerId) {
    var sum = 0;
    for (var i = 0; i < state.transactions.length; i++) {
      var tx = state.transactions[i];
      if (tx.customerId === customerId && tx.status === "saved") {
        sum += tx.balanceEffect;
      }
    }
    return roundNumber(sum);
  }

  function getBalanceStatus(balance) {
    if (balance > 0) return "Pending";
    if (balance < 0) return "Advance";
    return "Settled";
  }

  function getContext() {
    ensureInitialized();
    return {
      customers: state.customers.map(function (c) {
        return {
          id: c.id,
          name: c.name,
          aliases: Array.isArray(c.aliases) ? c.aliases.slice() : []
        };
      }),
      products: state.products.map(function (p) {
        return {
          id: p.id,
          name: p.name,
          unit: p.unit,
          price: p.price,
          aliases: Array.isArray(p.aliases) ? p.aliases.slice() : []
        };
      })
    };
  }

  function getCustomers() {
    ensureInitialized();
    return state.customers.map(function (c) {
      var balance = computeCustomerBalance(c.id);
      return {
        id: c.id,
        name: c.name,
        aliases: Array.isArray(c.aliases) ? c.aliases.slice() : [],
        balance: balance,
        status: getBalanceStatus(balance)
      };
    });
  }

  function getProducts() {
    ensureInitialized();
    return state.products.map(function (p) {
      var copy = deepClone(p);
      copy.tracked = p.tracked !== false;
      return copy;
    });
  }

  function getTransactions() {
    ensureInitialized();
    var indexed = state.transactions.map(function (tx, idx) {
      var timeMs = Date.parse(tx.datetime);
      return {
        tx: tx,
        idx: idx,
        timeMs: isFinite(timeMs) ? timeMs : 0
      };
    });

    indexed.sort(function (a, b) {
      if (b.timeMs !== a.timeMs) {
        return b.timeMs - a.timeMs;
      }
      return b.idx - a.idx;
    });

    var reversedIds = buildReversedIdMap();
    return indexed.map(function (entry) {
      var copy = deepClone(entry.tx);
      if (copy.id && reversedIds[copy.id] && copy.type !== "reversal" && copy.status === "saved") {
        copy.status = "reversed";
      }
      return deepFreeze(copy);
    });
  }

  function getTotalUdhaar() {
    ensureInitialized();
    var customers = getCustomers();
    var total = 0;
    for (var i = 0; i < customers.length; i++) {
      if (customers[i].balance > 0) {
        total += customers[i].balance;
      }
    }
    return roundNumber(total);
  }

  function generateTransactionId() {
    txSequence += 1;
    return "tx_" + Date.now() + "_" + txSequence;
  }

  function normalizeUtterances(utterances, parsed) {
    var source = Array.isArray(utterances)
      ? utterances
      : (parsed && Array.isArray(parsed.transcripts) ? parsed.transcripts : []);
    var out = [];
    for (var i = 0; i < source.length; i++) {
      var s = String(source[i] == null ? "" : source[i]).trim();
      if (s) out.push(s);
    }
    return out;
  }

  function saveConfirmed(parsed, utterances, editNote) {
    ensureInitialized();

    if (!parsed || typeof parsed !== "object") {
      return { ok: false, error: "Invalid transaction draft." };
    }

    if (savedParsedRefs.has(parsed)) {
      return { ok: false, error: "This draft has already been saved." };
    }

    var intent = parsed.intent;
    if (intent !== "udhaar" && intent !== "payment" && intent !== "cash_sale") {
      return { ok: false, error: "Unsupported transaction intent." };
    }

    if (parsed.needs !== undefined && (!Array.isArray(parsed.needs) || parsed.needs.length > 0)) {
      return { ok: false, error: "Transaction draft is incomplete." };
    }

    if (parsed.question !== null && parsed.question !== undefined) {
      return { ok: false, error: "Transaction has an unresolved question." };
    }

    if (typeof parsed.totalAmount !== "number" || !isFinite(parsed.totalAmount) || parsed.totalAmount <= 0) {
      return { ok: false, error: "Transaction totalAmount must be greater than 0." };
    }

    var customerId = null;
    if (intent !== "cash_sale") {
      var matched = parsed.customer && parsed.customer.matched;
      var matchedId = matched && matched.id ? matched.id : null;
      var customerRecord = findCustomerById(matchedId);
      if (!customerRecord) {
        return { ok: false, error: "Customer must be matched before saving." };
      }
      customerId = customerRecord.id;
    }

    var txType = intent === "cash_sale" ? "sale" : intent;
    var totalAmount = roundNumber(parsed.totalAmount);
    var cashAmount = 0;
    var creditAmount = 0;
    var balanceEffect = 0;

    if (txType === "udhaar") {
      cashAmount =
        typeof parsed.cashAmount === "number" && isFinite(parsed.cashAmount) && parsed.cashAmount >= 0
          ? roundNumber(parsed.cashAmount)
          : 0;
      creditAmount =
        typeof parsed.creditAmount === "number" && isFinite(parsed.creditAmount) && parsed.creditAmount >= 0
          ? roundNumber(parsed.creditAmount)
          : roundNumber(Math.max(0, totalAmount - cashAmount));
      balanceEffect = creditAmount;
    } else if (txType === "payment") {
      cashAmount = 0;
      creditAmount = 0;
      balanceEffect = -totalAmount;
    } else {
      cashAmount = totalAmount;
      creditAmount = 0;
      balanceEffect = 0;
    }

    var storeWarnings = [];

    if (txType === "payment") {
      var currentBalance = computeCustomerBalance(customerId);
      if (totalAmount > currentBalance) {
        addUniqueWarning(storeWarnings, "payment exceeds balance");
      }
    }

    var inputItems = Array.isArray(parsed.items) ? parsed.items : [];
    var savedItems = [];
    var stockDeducted = [];

    for (var i = 0; i < inputItems.length; i++) {
      var rawItem = inputItems[i];
      if (!rawItem || typeof rawItem !== "object") continue;

      var qty = typeof rawItem.qty === "number" && isFinite(rawItem.qty) ? rawItem.qty : 0;
      var rate = typeof rawItem.rate === "number" && isFinite(rawItem.rate) ? rawItem.rate : 0;
      var amount = typeof rawItem.amount === "number" && isFinite(rawItem.amount) ? rawItem.amount : roundNumber(qty * rate);
      var prod = findProductById(rawItem.productId);

      if (!prod) {
        savedItems.push({
          productId: rawItem.productId || null,
          name: String(rawItem.name || "Unknown"),
          qty: qty,
          unit: String(rawItem.unit || ""),
          rate: rate,
          amount: amount,
          tracked: false,
          status: "Not tracked"
        });
        continue;
      }

      var spokenUnit = String(rawItem.unit || "").toLowerCase().trim();
      var productUnit = String(prod.unit || "").toLowerCase().trim();
      if (spokenUnit && productUnit && spokenUnit !== productUnit) {
        addUniqueWarning(storeWarnings, "unit assumed");
      }

      if (qty > 0 && prod.tracked !== false) {
        var deductedQty = 0;
        if (qty > prod.stock) {
          addUniqueWarning(storeWarnings, "stock low");
          deductedQty = roundNumber(prod.stock);
          prod.stock = 0;
        } else {
          deductedQty = roundNumber(qty);
          prod.stock = roundNumber(prod.stock - qty);
        }
        if (deductedQty > 0) {
          stockDeducted.push({
            productId: prod.id,
            qty: deductedQty
          });
        }
      }

      savedItems.push({
        productId: prod.id,
        name: prod.name,
        qty: qty,
        unit: String(rawItem.unit || prod.unit),
        rate: rate,
        amount: amount,
        tracked: prod.tracked !== false
      });
    }

    var finalWarnings = mergeWarnings(parsed.warnings, storeWarnings);
    var finalUtterances = normalizeUtterances(utterances, parsed);
    var finalEditNote = typeof editNote === "string" && editNote.trim() ? editNote.trim() : null;

    var tx = {
      id: generateTransactionId(),
      datetime: new Date().toISOString(),
      type: txType,
      customerId: customerId,
      items: savedItems,
      totalAmount: totalAmount,
      cashAmount: cashAmount,
      creditAmount: creditAmount,
      balanceEffect: balanceEffect,
      status: "saved",
      proofStatus: "pending",
      transcript: finalUtterances.join(" | "),
      utterances: finalUtterances,
      warnings: finalWarnings,
      editNote: finalEditNote,
      voiceClipId: null,
      linkedTransactionId: null,
      stockDeducted: stockDeducted
    };

    savedParsedRefs.add(parsed);
    state.transactions.push(tx);
    persistState();

    return {
      ok: true,
      transaction: deepFreeze(deepClone(tx)),
      message: SUCCESS_MESSAGES[intent],
      warnings: finalWarnings.slice()
    };
  }

  function setProofStatus(id, newStatus) {
    ensureInitialized();
    if (!VALID_PROOF_STATUSES[newStatus]) {
      return { ok: false, error: "Invalid proofStatus." };
    }
    for (var i = 0; i < state.transactions.length; i++) {
      if (state.transactions[i].id === id) {
        state.transactions[i].proofStatus = newStatus;
        persistState();
        return {
          ok: true,
          transaction: deepFreeze(deepClone(state.transactions[i]))
        };
      }
    }
    return { ok: false, error: "Transaction not found." };
  }

  var PROOF_EVENTS_KEY = "vv_proof_events_v1";

  var ALLOWED_ADD_PROOF_EVENT_TYPES = {
    customer_confirmed: true,
    customer_disputed: true,
    correction_confirmed: true,
    original_upheld: true
  };

  function persistStateChecked() {
    return writeStorageData(state);
  }

  function findTransactionById(txId) {
    if (!txId) return null;
    for (var i = 0; i < state.transactions.length; i++) {
      if (state.transactions[i].id === txId) {
        return state.transactions[i];
      }
    }
    return null;
  }

  function findSavedCorrectionForOriginal(originalId) {
    if (!originalId) return null;
    for (var i = 0; i < state.transactions.length; i++) {
      var t = state.transactions[i];
      if (t.type === "correction" && t.status === "saved" && t.linkedTransactionId === originalId) {
        return t;
      }
    }
    return null;
  }

  function readProofEventsRawStorage() {
    try {
      if (!global.localStorage) return null;
      return global.localStorage.getItem(PROOF_EVENTS_KEY);
    } catch (e) {
      return null;
    }
  }

  function readProofEvents() {
    var raw = readProofEventsRawStorage();
    if (!raw) return [];
    try {
      var parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      var list = [];
      for (var i = 0; i < parsed.length; i++) {
        var ev = parsed[i];
        if (
          ev &&
          typeof ev === "object" &&
          !Array.isArray(ev) &&
          typeof ev.id === "string" &&
          typeof ev.transactionId === "string" &&
          typeof ev.type === "string"
        ) {
          list.push(ev);
        }
      }
      return list;
    } catch (e) {
      return [];
    }
  }

  function writeProofEvents(events) {
    try {
      if (!global.localStorage) return false;
      global.localStorage.setItem(PROOF_EVENTS_KEY, JSON.stringify(events));
      return true;
    } catch (e) {
      return false;
    }
  }

  function nextProofEventId(events) {
    var maxSeq = 0;
    for (var i = 0; i < events.length; i++) {
      var idStr = events[i] && typeof events[i].id === "string" ? events[i].id : "";
      var match = /^ev_(\d+)$/.exec(idStr);
      if (match) {
        var seq = parseInt(match[1], 10);
        if (isFinite(seq) && seq > maxSeq) {
          maxSeq = seq;
        }
      }
    }
    return "ev_" + (maxSeq + 1);
  }

  function buildProofEvent(events, transactionId, type, note, correctionTxId) {
    var cleanNote = note == null ? "" : String(note).trim().slice(0, 200);
    return {
      id: nextProofEventId(events),
      transactionId: transactionId,
      datetime: new Date().toISOString(),
      type: type,
      note: cleanNote,
      correctionTxId: correctionTxId || null
    };
  }

  function appendProofEventToLog(event) {
    var events = readProofEvents();
    events.push(event);
    return writeProofEvents(events);
  }

  function getEventsForTxInternal(transactionId) {
    var all = readProofEvents();
    var out = [];
    for (var i = 0; i < all.length; i++) {
      if (all[i].transactionId === transactionId) {
        out.push(all[i]);
      }
    }
    return out;
  }

  function getProofEvents(transactionId) {
    ensureInitialized();
    var matching = getEventsForTxInternal(transactionId);
    var cloned = [];
    for (var i = 0; i < matching.length; i++) {
      cloned.push(deepClone(matching[i]));
    }
    return deepFreeze(cloned);
  }

  function getProofStatus(transactionId) {
    ensureInitialized();
    if (!global.VV_Proof) return "pending";
    var tx = findTransactionById(transactionId);
    if (!tx) return "pending";
    if (tx.type === "correction") {
      var orig = findTransactionById(tx.linkedTransactionId);
      if (!orig) return "pending";
      return global.VV_Proof.deriveCorrectionStatus(
        global.VV_Proof.deriveStatus(getEventsForTxInternal(orig.id))
      );
    }
    return global.VV_Proof.deriveStatus(getEventsForTxInternal(tx.id));
  }

  function addProofEvent(transactionId, type, note, correctionTxId) {
    ensureInitialized();
    if (!global.VV_Proof) {
      return { ok: false, error: "Proof logic is not loaded." };
    }

    var tx = findTransactionById(transactionId);
    if (!tx) {
      return { ok: false, error: "Transaction not found." };
    }

    if (!ALLOWED_ADD_PROOF_EVENT_TYPES[type]) {
      return { ok: false, error: "Invalid proof event type." };
    }

    var targetTxId = tx.id;
    var targetCorrectionTxId = correctionTxId || null;

    if (tx.type === "correction") {
      if (type !== "correction_confirmed") {
        return { ok: false, error: "Correction entry par sirf correction_confirmed ho sakta hai." };
      }
      if (tx.status !== "saved") {
        return { ok: false, error: "Correction entry saved nahi hai." };
      }
      var orig = findTransactionById(tx.linkedTransactionId);
      if (!orig || orig.type !== "udhaar" || orig.status !== "saved") {
        return { ok: false, error: "Original udhaar entry not found." };
      }
      if (getProofStatus(orig.id) !== "resolvedWithCorrection") {
        return { ok: false, error: "Correction confirm karne ke liye entry corrected status mein honi chahiye." };
      }
      targetTxId = orig.id;
      targetCorrectionTxId = tx.id;
    } else {
      var currentStatus = getProofStatus(tx.id);
      if (type === "customer_confirmed") {
        if (!global.VV_Proof.canVerify(tx, currentStatus)) {
          return { ok: false, error: "Is entry ko verify nahi kiya ja sakta." };
        }
      } else if (type === "customer_disputed") {
        if (!global.VV_Proof.canDispute(tx, currentStatus)) {
          return { ok: false, error: "Is entry par dispute nahi ho sakta." };
        }
      } else if (type === "original_upheld") {
        if (tx.type !== "udhaar" || tx.status !== "saved" || !global.VV_Proof.canCloseDispute(currentStatus)) {
          return { ok: false, error: "Is entry ka dispute close nahi ho sakta." };
        }
      } else if (type === "correction_confirmed") {
        if (tx.type !== "udhaar" || tx.status !== "saved" || currentStatus !== "resolvedWithCorrection") {
          return { ok: false, error: "Correction confirm karne ke liye entry corrected status mein honi chahiye." };
        }
        if (!targetCorrectionTxId) {
          var linkedCorr = findSavedCorrectionForOriginal(tx.id);
          targetCorrectionTxId = linkedCorr ? linkedCorr.id : null;
        }
      }
    }

    var existingEvents = readProofEvents();
    var newEvent = buildProofEvent(existingEvents, targetTxId, type, note, targetCorrectionTxId);
    if (!appendProofEventToLog(newEvent)) {
      return { ok: false, error: "Proof event save nahi ho saka." };
    }

    return {
      ok: true,
      event: deepFreeze(deepClone(newEvent))
    };
  }

  function addCorrection(originalId, opts) {
    ensureInitialized();
    if (!global.VV_Proof) {
      return { ok: false, error: "Proof logic is not loaded." };
    }

    var orig = findTransactionById(originalId);
    if (!orig || orig.type === "correction" || orig.type !== "udhaar") {
      return { ok: false, error: "Sirf udhaar entry par correction ho sakta hai." };
    }

    if (findSavedCorrectionForOriginal(originalId)) {
      return { ok: false, error: "Is entry par correction pehle hi ho chuka hai." };
    }

    var payload = opts && typeof opts === "object" ? opts : {};
    var check = global.VV_Proof.validateCorrection({
      originalTx: orig,
      status: getProofStatus(originalId),
      correctedAmount: payload.correctedAmount,
      reason: payload.reason
    });
    if (!check.ok) {
      return { ok: false, error: check.message };
    }

    var roundedAmount = Math.round(payload.correctedAmount * 100) / 100;
    var effect = global.VV_Proof.correctionEffect(orig.creditAmount, roundedAmount);
    var reasonText = "Correction: " + payload.reason.trim();

    var txSnapshot = deepClone(state.transactions);
    var eventsSnapshotRaw = readProofEventsRawStorage();

    var correctionTx = {
      id: generateTransactionId(),
      datetime: new Date().toISOString(),
      type: "correction",
      customerId: orig.customerId,
      items: [],
      totalAmount: Math.abs(effect),
      cashAmount: 0,
      creditAmount: 0,
      balanceEffect: effect,
      status: "saved",
      proofStatus: "pending",
      transcript: reasonText,
      utterances: [reasonText],
      warnings: [],
      editNote: null,
      voiceClipId: null,
      linkedTransactionId: originalId
    };

    state.transactions.push(correctionTx);
    if (!persistStateChecked()) {
      state.transactions = txSnapshot;
      persistStateChecked();
      return { ok: false, error: "Correction save nahi ho saka." };
    }

    var existingEvents = readProofEvents();
    var corrEvent = buildProofEvent(
      existingEvents,
      originalId,
      "correction_added",
      payload.reason,
      correctionTx.id
    );

    if (!appendProofEventToLog(corrEvent)) {
      state.transactions = txSnapshot;
      persistStateChecked();
      try {
        if (global.localStorage) {
          if (eventsSnapshotRaw === null) {
            global.localStorage.removeItem(PROOF_EVENTS_KEY);
          } else {
            global.localStorage.setItem(PROOF_EVENTS_KEY, eventsSnapshotRaw);
          }
        }
      } catch (e) {}
      return { ok: false, error: "Proof event save nahi ho saka." };
    }

    return {
      ok: true,
      transaction: deepFreeze(deepClone(correctionTx))
    };
  }

  function buildReversedIdMap() {
    var map = {};
    for (var i = 0; i < state.transactions.length; i++) {
      var t = state.transactions[i];
      if (t.type === "reversal" && t.status === "saved" && t.linkedTransactionId) {
        map[t.linkedTransactionId] = true;
      }
    }
    return map;
  }

  function findSavedReversalFor(txId) {
    if (!txId) return null;
    for (var i = 0; i < state.transactions.length; i++) {
      var t = state.transactions[i];
      if (t.type === "reversal" && t.status === "saved" && t.linkedTransactionId === txId) {
        return t;
      }
    }
    return null;
  }

  function reverseTransaction(txId) {
    ensureInitialized();
    if (!global.VV_Proof) {
      return { ok: false, error: "Proof logic is not loaded." };
    }

    var orig = findTransactionById(txId);
    if (!orig) {
      return { ok: false, error: "Transaction not found." };
    }
    if (orig.type === "reversal") {
      return { ok: false, error: "Reversal entry reverse nahi ho sakti." };
    }
    if (orig.status === "reversed" || findSavedReversalFor(orig.id)) {
      return { ok: false, error: "Entry pehle hi reverse ho chuki hai." };
    }
    if (global.VV_Proof.isOpeningEntry(orig)) {
      return { ok: false, error: "Opening balance entry reverse nahi ho sakti." };
    }

    var events = getEventsForTxInternal(orig.id);
    if (!global.VV_Proof.canReverse(orig, events)) {
      if (orig.type === "correction") {
        return { ok: false, error: "Correction entry reverse nahi ho sakti." };
      }
      return { ok: false, error: "Is entry par verification ya dispute hai, hata nahi sakte." };
    }

    var hasTrackedItem = false;
    if (Array.isArray(orig.items)) {
      for (var i = 0; i < orig.items.length; i++) {
        if (orig.items[i] && orig.items[i].productId) {
          hasTrackedItem = true;
          break;
        }
      }
    }
    if (hasTrackedItem && !Array.isArray(orig.stockDeducted)) {
      return { ok: false, error: "Purani entry ka stock restore nahi ho sakta." };
    }

    var txSnapshot = deepClone(state.transactions);
    var prodSnapshot = deepClone(state.products);

    if (Array.isArray(orig.stockDeducted)) {
      for (var s = 0; s < orig.stockDeducted.length; s++) {
        var dec = orig.stockDeducted[s];
        if (!dec || !dec.productId || typeof dec.qty !== "number" || !isFinite(dec.qty) || dec.qty <= 0) {
          continue;
        }
        var prod = findProductById(dec.productId);
        if (prod) {
          prod.stock = roundNumber(prod.stock + dec.qty);
        }
      }
    }

    var reversedEffect = orig.balanceEffect === 0 ? 0 : roundNumber(-orig.balanceEffect);
    if (reversedEffect === 0) reversedEffect = 0;
    var undoText = "Undo: " + orig.id;

    var reversalTx = {
      id: generateTransactionId(),
      datetime: new Date().toISOString(),
      type: "reversal",
      customerId: orig.customerId,
      items: [],
      totalAmount: orig.totalAmount,
      cashAmount: 0,
      creditAmount: 0,
      balanceEffect: reversedEffect,
      status: "saved",
      proofStatus: "pending",
      transcript: undoText,
      utterances: [undoText],
      warnings: [],
      editNote: null,
      voiceClipId: null,
      linkedTransactionId: orig.id,
      stockDeducted: []
    };

    state.transactions.push(reversalTx);
    if (!persistStateChecked()) {
      state.transactions = txSnapshot;
      state.products = prodSnapshot;
      persistStateChecked();
      return { ok: false, error: "Entry reverse nahi ho saki." };
    }

    return {
      ok: true,
      transaction: deepFreeze(deepClone(reversalTx))
    };
  }

  var RESERVED_CUSTOMER_WORDS = {
    haan: true,
    nahi: true,
    ok: true,
    undo: true,
    yes: true,
    no: true
  };

  function normalizeCustomerCompareKey(str) {
    return String(str == null ? "" : str).toLowerCase().replace(/\s+/g, "");
  }

  function getNextCustomerId() {
    var maxId = 0;
    for (var i = 0; i < state.customers.length; i++) {
      var rawId = String(state.customers[i].id || "");
      var m = /^c(\d+)$/i.exec(rawId);
      if (m) {
        var n = parseInt(m[1], 10);
        if (isFinite(n) && n > maxId) {
          maxId = n;
        }
      }
    }
    return "c" + (maxId + 1);
  }

  function addCustomer(name) {
    ensureInitialized();

    var cleaned = (name == null ? "" : String(name)).trim().replace(/\s+/g, " ");
    if (cleaned.length < 2 || cleaned.length > 40) {
      return { ok: false, error: "Naam 2 se 40 akshar ka likhein." };
    }

    if (
      /\d/.test(cleaned) ||
      /\p{N}/u.test(cleaned) ||
      !/^[\p{L}\p{M} .'\-]+$/u.test(cleaned) ||
      !/\p{L}/u.test(cleaned)
    ) {
      return { ok: false, error: "Naam me sirf akshar ho sakte hain." };
    }

    var key = normalizeCustomerCompareKey(cleaned);
    for (var i = 0; i < state.customers.length; i++) {
      if (normalizeCustomerCompareKey(state.customers[i].name) === key) {
        return { ok: false, error: "Yeh naam pehle se hai." };
      }
    }

    if (RESERVED_CUSTOMER_WORDS[key]) {
      return { ok: false, error: "Yeh naam product ya command jaisa hai." };
    }

    for (var j = 0; j < state.products.length; j++) {
      var prod = state.products[j];
      if (normalizeCustomerCompareKey(prod.name) === key) {
        return { ok: false, error: "Yeh naam product ya command jaisa hai." };
      }
      if (Array.isArray(prod.aliases)) {
        for (var a = 0; a < prod.aliases.length; a++) {
          if (normalizeCustomerCompareKey(prod.aliases[a]) === key) {
            return { ok: false, error: "Yeh naam product ya command jaisa hai." };
          }
        }
      }
    }

    var newId = getNextCustomerId();
    var record = {
      id: newId,
      name: cleaned,
      aliases: []
    };

    state.customers.push(record);
    if (!persistStateChecked()) {
      state.customers.pop();
      return { ok: false, error: "Customer save nahi ho saka." };
    }

    return {
      ok: true,
      customer: {
        id: record.id,
        name: record.name,
        aliases: [],
        balance: 0,
        status: "Settled"
      }
    };
  }

  function getNextProductId() {
    var maxId = 0;
    for (var i = 0; i < state.products.length; i++) {
      var rawId = String(state.products[i].id || "");
      var m = /^p(\d+)$/i.exec(rawId);
      if (m) {
        var n = parseInt(m[1], 10);
        if (isFinite(n) && n > maxId) {
          maxId = n;
        }
      }
    }
    return "p" + (maxId + 1);
  }

  function addProduct(input) {
    ensureInitialized();
    if (!global.VV_Entity || typeof global.VV_Entity.validateNewProduct !== "function") {
      return { ok: false, error: "Entity logic is not loaded." };
    }

    var check = global.VV_Entity.validateNewProduct(input, state.products);
    if (!check.ok || !check.product) {
      return { ok: false, error: (check && check.message) || "Sahi item details daalein." };
    }

    var validated = check.product;
    var itemKey = global.VV_Entity.nameKey(validated.name);
    for (var i = 0; i < state.products.length; i++) {
      var existing = state.products[i];
      if (!existing || typeof existing !== "object") continue;
      if (global.VV_Entity.nameKey(existing.name) === itemKey) {
        return { ok: false, error: "Ye item pehle se hai." };
      }
      if (Array.isArray(existing.aliases)) {
        for (var a = 0; a < existing.aliases.length; a++) {
          if (global.VV_Entity.nameKey(existing.aliases[a]) === itemKey) {
            return { ok: false, error: "Ye item pehle se hai." };
          }
        }
      }
    }

    var lowerName = validated.name.toLowerCase();
    var aliases = [lowerName];
    if (itemKey && itemKey !== lowerName) {
      aliases.push(itemKey);
    }

    var tracked = Boolean(validated.tracked);
    var stock = tracked && typeof validated.stock === "number" ? validated.stock : 0;

    var record = {
      id: getNextProductId(),
      name: validated.name,
      unit: validated.unit,
      price: validated.price,
      stock: stock,
      tracked: tracked,
      reorderLevel: 0,
      aliases: aliases
    };

    state.products.push(record);
    if (!persistStateChecked()) {
      state.products.pop();
      return { ok: false, error: "Item save nahi ho saka." };
    }

    return {
      ok: true,
      product: deepClone(record)
    };
  }

  global.VV_Store = {
    init: init,
    resetDemoData: resetDemoData,
    getContext: getContext,
    getCustomers: getCustomers,
    getProducts: getProducts,
    getTransactions: getTransactions,
    getTotalUdhaar: getTotalUdhaar,
    saveConfirmed: saveConfirmed,
    setProofStatus: setProofStatus,
    addProofEvent: addProofEvent,
    getProofEvents: getProofEvents,
    getProofStatus: getProofStatus,
    addCorrection: addCorrection,
    reverseTransaction: reverseTransaction,
    addCustomer: addCustomer,
    addProduct: addProduct
  };
})(window);

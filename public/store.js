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
    return deepClone(state.products);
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

    return indexed.map(function (entry) {
      return deepFreeze(deepClone(entry.tx));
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

      if (qty > 0) {
        if (qty > prod.stock) {
          addUniqueWarning(storeWarnings, "stock low");
          prod.stock = 0;
        } else {
          prod.stock = roundNumber(prod.stock - qty);
        }
      }

      savedItems.push({
        productId: prod.id,
        name: prod.name,
        qty: qty,
        unit: String(rawItem.unit || prod.unit),
        rate: rate,
        amount: amount,
        tracked: true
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
      linkedTransactionId: null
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

  global.VV_Store = {
    init: init,
    resetDemoData: resetDemoData,
    getContext: getContext,
    getCustomers: getCustomers,
    getProducts: getProducts,
    getTransactions: getTransactions,
    getTotalUdhaar: getTotalUdhaar,
    saveConfirmed: saveConfirmed,
    setProofStatus: setProofStatus
  };
})(window);

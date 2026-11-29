/**
 * Vyapar Vaani - Pure Customer & Product Entity Validation & Similarity Logic
 *
 * Pure vanilla JavaScript (no DOM, no storage, no VV_Store, no mutation).
 * Exposes window.VV_Entity.
 */
(function (global) {
  "use strict";

  var BASE_UNITS = ["kg", "gram", "litre", "ml", "packet", "piece", "dozen"];

  var HONORIFICS = {
    ji: true,
    bhaiya: true,
    bhai: true,
    sahab: true,
    didi: true
  };

  var RESERVED_WORDS = {
    haan: true,
    nahi: true,
    ha: true,
    han: true,
    udhaar: true,
    udhar: true,
    payment: true,
    cash: true,
    nakad: true,
    rupaye: true,
    rupees: true,
    total: true,
    sahi: true,
    galat: true,
    hatao: true,
    undo: true
  };

  var MAX_AMOUNT = 1000000;

  function hasDevanagari(str) {
    return /[\u0900-\u097F]/.test(str);
  }

  function round2(val) {
    var num = typeof val === "number" ? val : parseFloat(val);
    if (!isFinite(num)) return 0;
    var rounded = Math.round((num + (num >= 0 ? 1e-12 : -1e-12)) * 100) / 100;
    return rounded === 0 ? 0 : rounded;
  }

  function normalizeNameUnclipped(s, stripHonorifics) {
    var raw = String(s == null ? "" : s).trim().replace(/\s+/g, " ");
    if (!raw) return "";

    var words = raw.split(" ");
    var kept = [];
    for (var i = 0; i < words.length; i++) {
      var w = words[i];
      if (!w) continue;
      if (stripHonorifics && HONORIFICS[w.toLowerCase()]) {
        continue;
      }
      if (hasDevanagari(w)) {
        kept.push(w);
      } else if (/[A-Za-z]/.test(w)) {
        kept.push(w.charAt(0).toUpperCase() + w.slice(1).toLowerCase());
      } else {
        kept.push(w);
      }
    }
    return kept.join(" ").trim();
  }

  function normalizeName(s) {
    var full = normalizeNameUnclipped(s, true);
    if (full.length > 40) {
      return full.slice(0, 40).trim();
    }
    return full;
  }

  function nameKey(s) {
    return String(s == null ? "" : s)
      .toLowerCase()
      .replace(/[\s\p{P}]+/gu, "");
  }

  function isReservedWord(name) {
    if (!name) return false;
    var lower = String(name).toLowerCase().trim();
    if (RESERVED_WORDS[lower]) return true;
    var key = nameKey(lower);
    return Boolean(key && RESERVED_WORDS[key]);
  }

  function validateNewCustomer(name, customers) {
    var norm = normalizeNameUnclipped(name, true);
    if (norm.length < 2 || norm.length > 40) {
      return { ok: false, message: "Sahi naam daalein.", name: "" };
    }

    if (
      !/^[A-Za-z\u0900-\u0963\u0971-\u097F .]+$/.test(norm) ||
      !/[A-Za-z\u0900-\u0963\u0971-\u097F]/.test(norm)
    ) {
      return { ok: false, message: "Sahi naam daalein.", name: "" };
    }

    if (isReservedWord(norm)) {
      return { ok: false, message: "Ye naam use nahi ho sakta.", name: "" };
    }

    var key = nameKey(norm);
    var custList = Array.isArray(customers) ? customers : [];
    for (var i = 0; i < custList.length; i++) {
      var c = custList[i];
      if (!c || typeof c !== "object") continue;
      if (nameKey(c.name) === key) {
        return { ok: false, message: "Ye customer pehle se hai.", name: "" };
      }
    }

    return { ok: true, message: "", name: norm };
  }

  function levenshtein(a, b) {
    var m = a.length;
    var n = b.length;
    if (m === 0) return n;
    if (n === 0) return m;
    var prev = [];
    for (var j = 0; j <= n; j++) prev[j] = j;
    for (var i = 1; i <= m; i++) {
      var curr = [i];
      for (var k = 1; k <= n; k++) {
        var cost = a.charAt(i - 1) === b.charAt(k - 1) ? 0 : 1;
        curr[k] = Math.min(curr[k - 1] + 1, prev[k] + 1, prev[k - 1] + cost);
      }
      prev = curr;
    }
    return prev[n];
  }

  function firstWordLower(str) {
    var norm = normalizeNameUnclipped(str, true);
    if (!norm) return "";
    return norm.split(" ")[0].toLowerCase();
  }

  function isRomanLettersOnly(w) {
    return /^[a-z]+$/.test(w);
  }

  function cloneCustomer(c) {
    var copy = {};
    var keys = Object.keys(c);
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      copy[k] = Array.isArray(c[k]) ? c[k].slice() : c[k];
    }
    return copy;
  }

  function similarCustomers(name, customers) {
    var inputFirst = firstWordLower(name);
    if (!inputFirst) return [];
    var inputKey = nameKey(normalizeNameUnclipped(name, true));
    var list = Array.isArray(customers) ? customers : [];
    var matches = [];

    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      if (!c || typeof c !== "object" || !c.name) continue;
      var custKey = nameKey(c.name);
      if (inputKey && custKey === inputKey) {
        continue;
      }
      var custFirst = firstWordLower(c.name);
      if (!custFirst) continue;

      var similar = false;
      if (levenshtein(inputFirst, custFirst) <= 2) {
        similar = true;
      } else if (
        isRomanLettersOnly(inputFirst) &&
        isRomanLettersOnly(custFirst) &&
        inputFirst.length >= 3 &&
        custFirst.length >= 3 &&
        inputFirst.slice(0, 3) === custFirst.slice(0, 3)
      ) {
        similar = true;
      }

      if (similar) {
        matches.push(cloneCustomer(c));
      }
    }

    return matches;
  }

  function getAllowedUnits(products) {
    var map = {};
    var i;
    for (i = 0; i < BASE_UNITS.length; i++) {
      map[BASE_UNITS[i]] = true;
    }
    var list = Array.isArray(products) ? products : [];
    for (i = 0; i < list.length; i++) {
      var p = list[i];
      if (p && typeof p === "object" && typeof p.unit === "string") {
        var u = p.unit.trim().toLowerCase();
        if (u) map[u] = true;
      }
    }
    return map;
  }

  function parseOptionalNumber(val) {
    if (val === undefined || val === null) return { empty: true, num: null };
    if (typeof val === "boolean") return { empty: false, num: NaN };
    if (typeof val === "string") {
      var trimmed = val.trim();
      if (trimmed === "") return { empty: true, num: null };
      return { empty: false, num: Number(trimmed) };
    }
    if (typeof val === "number") {
      return { empty: false, num: val };
    }
    return { empty: false, num: NaN };
  }

  function validateNewProduct(input, products) {
    if (!input || typeof input !== "object") {
      return { ok: false, message: "Sahi item details daalein.", product: null };
    }

    var normName = normalizeNameUnclipped(input.name, false);
    if (normName.length < 2 || normName.length > 40) {
      return { ok: false, message: "Sahi item naam daalein.", product: null };
    }

    if (isReservedWord(normName)) {
      return { ok: false, message: "Ye naam use nahi ho sakta.", product: null };
    }

    var itemKey = nameKey(normName);
    var prodList = Array.isArray(products) ? products : [];
    for (var i = 0; i < prodList.length; i++) {
      var p = prodList[i];
      if (!p || typeof p !== "object") continue;
      if (nameKey(p.name) === itemKey) {
        return { ok: false, message: "Ye item pehle se hai.", product: null };
      }
      if (Array.isArray(p.aliases)) {
        for (var a = 0; a < p.aliases.length; a++) {
          if (nameKey(p.aliases[a]) === itemKey) {
            return { ok: false, message: "Ye item pehle se hai.", product: null };
          }
        }
      }
    }

    var unitRaw = typeof input.unit === "string" ? input.unit.trim().toLowerCase() : "";
    var allowedUnits = getAllowedUnits(prodList);
    if (!unitRaw || !allowedUnits[unitRaw]) {
      return { ok: false, message: "Sahi unit chuniye.", product: null };
    }

    var priceParsed = parseOptionalNumber(input.price);
    if (priceParsed.empty || !isFinite(priceParsed.num)) {
      return { ok: false, message: "Rate 0 se zyada hona chahiye.", product: null };
    }
    var roundedPrice = round2(priceParsed.num);
    if (priceParsed.num <= 0 || roundedPrice <= 0 || priceParsed.num > MAX_AMOUNT || roundedPrice > MAX_AMOUNT) {
      return { ok: false, message: "Rate ₹1000000 tak aur 0 se zyada hona chahiye.", product: null };
    }

    var stockParsed = parseOptionalNumber(input.stock);
    var stockVal = null;
    var tracked = false;
    if (!stockParsed.empty) {
      if (!isFinite(stockParsed.num) || stockParsed.num < 0) {
        return { ok: false, message: "Stock 0 ya usse zyada hona chahiye.", product: null };
      }
      stockVal = round2(stockParsed.num);
      tracked = true;
    }

    return {
      ok: true,
      message: "",
      product: {
        name: normName,
        unit: unitRaw,
        price: roundedPrice,
        stock: stockVal,
        tracked: tracked
      }
    };
  }

  global.VV_Entity = {
    ALLOWED_UNITS: BASE_UNITS.slice(),
    RESERVED_WORDS: Object.keys(RESERVED_WORDS),
    normalizeName: normalizeName,
    nameKey: nameKey,
    validateNewCustomer: validateNewCustomer,
    similarCustomers: similarCustomers,
    validateNewProduct: validateNewProduct
  };
})(window);

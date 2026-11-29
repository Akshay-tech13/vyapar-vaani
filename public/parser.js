/**
 * Vyapar Vaani - Voice-First Udhaar Ledger Command Parser
 *
 * Pure vanilla JavaScript (no ES6 modules, no external libraries).
 * Exposes window.VV_Parser = { parseCommand }.
 */
(function (global) {
  "use strict";

  // ---------------------------------------------------------------------------
  // STEP 1 LOOKUP TABLES: Honorifics, Script Mapping & Particles
  // ---------------------------------------------------------------------------

  var HONORIFICS = {
    ji: true,
    bhaiya: true,
    bhai: true,
    sahab: true,
    didi: true,
    madam: true,
    sir: true,
    "जी": true,
    "भैया": true,
    "भाई": true,
    "साहब": true,
    "दीदी": true
  };

  var CANONICAL_TOKEN_MAP = {
    // udhaar
    udhaar: "udhaar",
    udhar: "udhaar",
    udhari: "udhaar",
    "उधार": "udhaar",
    "उधर": "udhaar",
    "उदार": "udhaar",
    "उधारी": "udhaar",
    // nakad
    nakad: "nakad",
    nagad: "nakad",
    cash: "nakad",
    "नकद": "nakad",
    "नगद": "nakad",
    "कैश": "nakad",
    // rupaye
    rupaye: "rupaye",
    rupay: "rupaye",
    rupees: "rupaye",
    rs: "rupaye",
    "₹": "rupaye",
    "रु": "rupaye",
    "आरएस": "rupaye",
    "आईएस": "rupaye",
    "रुपये": "rupaye",
    "रुपए": "rupaye",
    "रूपये": "rupaye",
    "रूपए": "rupaye",
    "रुपया": "rupaye",
    // modifiers & fractions
    sadhe: "sadhe",
    saadhe: "sadhe",
    sade: "sadhe",
    "साढ़े": "sadhe",
    "साढे": "sadhe",
    "सारे": "sadhe",
    "साडे": "sadhe",
    sava: "sava",
    sawa: "sava",
    "सवा": "sava",
    "सव": "sava",
    paune: "paune",
    pone: "paune",
    "पौने": "paune",
    "पोने": "paune",
    dedh: "dedh",
    "डेढ़": "dedh",
    "डेढ": "dedh",
    dhai: "dhai",
    dhaai: "dhai",
    "अढ़ाई": "dhai",
    "ढाई": "dhai",
    // payment
    payment: "payment",
    pay: "payment",
    jama: "payment",
    "पेमेंट": "payment",
    "जमा": "payment",
    // total override keywords
    total: "total",
    "टोटल": "total",
    amount: "amount",
    "अमाउंट": "amount",
    hi: "hi",
    "ही": "hi",
    // diye
    diye: "diye",
    diya: "diye",
    de: "diye",
    "दिए": "diye",
    "दिया": "diye",
    // beche
    beche: "beche",
    becha: "beche",
    bik: "beche",
    "बेचे": "beche",
    "बेचा": "beche",
    // kitna
    kitna: "kitna",
    kitne: "kitna",
    kitni: "kitna",
    "कितना": "kitna",
    "कितने": "kitna",
    "कितनी": "kitna",
    // baaki
    baaki: "baaki",
    baki: "baaki",
    "बाकी": "baaki",
    // bacha
    bacha: "bacha",
    bache: "bacha",
    bachi: "bacha",
    "बचा": "bacha",
    "बचे": "bacha",
    "बची": "bacha",
    // haan
    haan: "haan",
    haa: "haan",
    han: "haan",
    ha: "haan",
    "हाँ": "haan",
    "हां": "haan",
    // confirm words
    theek: "theek",
    thik: "theek",
    "ठीक": "theek",
    sahi: "sahi",
    shi: "sahi",
    sai: "sahi",
    "सही": "sahi",
    hai: "hai",
    "है": "hai",
    // nahi
    nahi: "nahi",
    nahin: "nahi",
    nai: "nahi",
    "नहीं": "nahi",
    "नही": "nahi",
    "गलत": "galat",
    // pichhla
    pichhla: "pichhla",
    pichla: "pichhla",
    pichhli: "pichhla",
    pichli: "pichhla",
    "पिछला": "pichhla",
    "पिछली": "pichhla",
    // entry & undo
    entry: "entry",
    "एंट्री": "entry",
    "एन्ट्री": "entry",
    undo: "undo",
    wapas: "wapas",
    "वापस": "wapas",
    le: "le",
    "ले": "le",
    lo: "lo",
    "लो": "lo",
    // hatao
    hatao: "hatao",
    "हटाओ": "hatao",
    // stock
    stock: "stock",
    stok: "stock",
    "स्टॉक": "stock",
    "स्टोक": "stock",
    // aur
    aur: "aur",
    "और": "aur",
    // ka
    ka: "ka",
    ke: "ka",
    ki: "ka",
    "का": "ka",
    "के": "ka",
    "की": "ka",
    // ko
    ko: "ko",
    "को": "ko",
    // ne
    ne: "ne",
    "ने": "ne"
  };

  var UNIT_MAP = {
    kg: "kg",
    kilo: "kg",
    kilogram: "kg",
    "किलो": "kg",
    "किलोग्राम": "kg",
    litre: "litre",
    liter: "litre",
    ltr: "litre",
    "लीटर": "litre",
    packet: "packet",
    pkt: "packet",
    "पैकेट": "packet",
    piece: "piece",
    pcs: "piece",
    pc: "piece",
    "पीस": "piece",
    dozen: "dozen",
    darjan: "dozen",
    "दर्जन": "dozen"
  };

  // Built-in fallback aliases keyed by canonical lowercase product name
  var FALLBACK_PRODUCT_ALIASES = {
    cheeni: ["cheeni", "chini", "sugar", "shakkar", "चीनी"],
    tel: ["tel", "oil", "तेल"],
    aata: ["aata", "atta", "flour", "आटा"],
    chawal: ["chawal", "rice", "चावल"],
    dal: ["dal", "daal", "दाल"],
    "chai patti": ["chai patti", "chai", "tea", "चाय पत्ती", "चाय"],
    sabun: ["sabun", "soap", "साबुन"],
    namak: ["namak", "salt", "नमक"]
  };

  // Grammar & filler particles ignored in confidence scoring and customer matching
  var FILLER_PARTICLES = {
    ko: true,
    ka: true,
    ki: true,
    ke: true,
    ne: true,
    hai: true,
    hain: true,
    "है": true,
    "हैं": true,
    aaj: true,
    "आज": true,
    aur: true,
    se: true,
    "से": true,
    mein: true,
    me: true,
    "में": true,
    pe: true,
    par: true,
    kya: true,
    "क्या": true,
    bhi: true,
    to: true,
    ya: true,
    "या": true,
    sunao: true,
    "सुनाओ": true,
    batao: true,
    "बताओ": true
  };

  // Non-customer command/intent/role keywords
  var RESERVED_KEYWORDS = {
    udhaar: true,
    nakad: true,
    rupaye: true,
    payment: true,
    diye: true,
    beche: true,
    kitna: true,
    baaki: true,
    bacha: true,
    haan: true,
    nahi: true,
    pichhla: true,
    hatao: true,
    aur: true,
    ka: true,
    ko: true,
    ne: true,
    maal: true,
    samaan: true,
    saman: true,
    "माल": true,
    "सामान": true,
    stock: true,
    "स्टॉक": true,
    summary: true,
    hisab: true,
    hisaab: true,
    "हिसाब": true,
    kisse: true,
    kis: true,
    kaun: true,
    "किससे": true,
    "कौन": true,
    paise: true,
    paisa: true,
    "पैसे": true,
    "पैसा": true,
    maangne: true,
    mangne: true,
    lene: true,
    "मांगने": true,
    "लेने": true,
    entry: true,
    undo: true,
    theek: true,
    thik: true,
    sahi: true,
    ok: true,
    okay: true,
    yes: true,
    galat: true,
    no: true,
    total: true,
    amount: true,
    hi: true,
    hai: true,
    hain: true,
    aaj: true,
    se: true,
    mein: true,
    sunao: true,
    batao: true,
    "|" : true
  };

  var UNDO_PHRASE_WORDS = {
    pichhla: true,
    last: true,
    entry: true,
    hatao: true,
    undo: true,
    wapas: true,
    le: true,
    lo: true,
    kar: true,
    "do": true
  };

  // ---------------------------------------------------------------------------
  // STEP 2 LOOKUP TABLES: Hindi Numbers (0-99, Multipliers, Fractions, Modifiers)
  // ---------------------------------------------------------------------------

  var HINDI_BASE_NUMBERS = {
    shunya: 0, zero: 0, "शून्य": 0, "जीरो": 0, "ज़ीरो": 0,
    ek: 1, "एक": 1,
    "do": 2, "दो": 2,
    teen: 3, tin: 3, "तीन": 3,
    chaar: 4, char: 4, "चार": 4,
    paanch: 5, panch: 5, "पांच": 5, "पाँच": 5,
    chhe: 6, chhah: 6, che: 6, "छह": 6, "छे": 6, "छः": 6,
    saat: 7, sat: 7, "सात": 7,
    aath: 8, ath: 8, "आठ": 8,
    nau: 9, "नौ": 9,
    das: 10, "दस": 10,
    gyarah: 11, gyaarah: 11, "ग्यारह": 11,
    barah: 12, baarah: 12, "बारह": 12,
    terah: 13, "तेरह": 13,
    chaudah: 14, "चौदह": 14,
    pandrah: 15, "पंद्रह": 15, "पन्द्रह": 15,
    solah: 16, "सोलह": 16,
    satrah: 17, "सत्रह": 17,
    atharah: 18, attharah: 18, "अठारह": 18, "अट्ठारह": 18,
    unnis: 19, unnees: 19, "उन्नीस": 19,
    bees: 20, bis: 20, "बीस": 20,
    ikkis: 21, ikkees: 21, "इक्कीस": 21,
    bais: 22, baees: 22, "बाईस": 22,
    teis: 23, teees: 23, "तेईस": 23,
    chaubis: 24, chaubees: 24, "चौबीस": 24,
    pachchis: 25, pachees: 25, pachis: 25, "पच्चीस": 25,
    chhabbis: 26, chhabbees: 26, "छब्बीस": 26,
    sattais: 27, sattaees: 27, "सत्ताईस": 27,
    atthais: 28, atthaees: 28, "अट्ठाईस": 28,
    untis: 29, untees: 29, "उनतीस": 29,
    tees: 30, tis: 30, "तीस": 30,
    ikattis: 31, iktees: 31, "इकतीस": 31,
    battis: 32, battees: 32, "बत्तीस": 32,
    taintis: 33, taintees: 33, "तैंतीस": 33,
    chautis: 34, chauntis: 34, chautees: 34, "चौंतीस": 34,
    paintis: 35, paintees: 35, "पैंतीस": 35,
    chhattis: 36, chhattees: 36, "छत्तीस": 36,
    saintis: 37, saintees: 37, "सैंतीस": 37,
    adtis: 38, adtees: 38, "अड़तीस": 38,
    untalis: 39, untaalis: 39, "उनतालीस": 39,
    chalis: 40, chaalis: 40, "चालीस": 40,
    iktalis: 41, iktaalis: 41, "इकतालीस": 41,
    bayalis: 42, bayaalis: 42, "बयालीस": 42,
    taintalis: 43, taintaalis: 43, "तैंतालीस": 43,
    chawalis: 44, chauwalis: 44, chawaalis: 44, "चवालीस": 44,
    paintalis: 45, paintaalis: 45, "पैंतालीस": 45,
    chhiyalis: 46, chhiyaalis: 46, "छियालीस": 46,
    saintalis: 47, saintaalis: 47, "सैंतालीस": 47,
    adtalis: 48, adtaalis: 48, "अड़तालीस": 48,
    unchas: 49, unchaas: 49, "उनचास": 49,
    pachaas: 50, pachas: 50, "पचास": 50,
    ikyavan: 51, ikyaawan: 51, "इक्यावन": 51,
    bavan: 52, baawan: 52, "बावन": 52,
    tirpan: 53, "तिरेपन": 53, "तिरपन": 53,
    chauvan: 54, chauwan: 54, "चौवन": 54,
    pachpan: 55, "पचपन": 55,
    chhappan: 56, "छप्पन": 56,
    sattavan: 57, sattawan: 57, "सत्तावन": 57,
    atthavan: 58, atthawan: 58, "अट्ठावन": 58,
    unsath: 59, "उनसठ": 59,
    saath: 60, sath: 60, "साठ": 60,
    iksath: 61, "इकसठ": 61,
    basath: 62, baasath: 62, "बासठ": 62,
    tirsath: 63, "तिरेसठ": 63, "तिरसठ": 63,
    chausath: 64, "चौंसठ": 64,
    painsath: 65, "पैंसठ": 65,
    chhiyasath: 66, chhiyaasath: 66, "छियासठ": 66,
    sadsath: 67, sarsath: 67, "सड़सठ": 67,
    adsath: 68, arsath: 68, "अड़सठ": 68,
    unhattar: 69, "उनहत्तर": 69,
    sattar: 70, "सत्तर": 70,
    ikhattar: 71, "इकहत्तर": 71,
    bahattar: 72, "बहत्तर": 72,
    tihattar: 73, "तिहत्तर": 73,
    chauhattar: 74, "चौहत्तर": 74,
    pachhattar: 75, "पचहत्तर": 75,
    chhihattar: 76, "छिहत्तर": 76,
    sathattar: 77, satattar: 77, "सतहत्तर": 77,
    athattar: 78, atthattar: 78, "अठहत्तर": 78,
    unasi: 79, unaasi: 79, "उन्यासी": 79, "उनासी": 79,
    assii: 80, assi: 80, asi: 80, "अस्सी": 80,
    ikyasi: 81, ikyaasi: 81, "इक्यासी": 81,
    bayasi: 82, bayaasi: 82, "बयासी": 82,
    tirasi: 83, tiraasi: 83, "तिरासी": 83,
    chaurasi: 84, chauraasi: 84, "चौरासी": 84,
    pachasi: 85, pachaasi: 85, "पचासी": 85,
    chhiyasi: 86, chhiyaasi: 86, "छियासी": 86,
    satasi: 87, sataasi: 87, "सतासी": 87, "सत्तासी": 87,
    athasi: 88, atthaasi: 88, "अठासी": 88, "अट्ठासी": 88,
    nawasi: 89, nawaasi: 89, "नवासी": 89,
    nabbe: 90, "नब्बे": 90,
    ikyanave: 91, ikyaanwe: 91, "इक्यानवे": 91,
    banave: 92, baanwe: 92, "बानवे": 92,
    tiranave: 93, tiraanwe: 93, "तिरानवे": 93,
    chauranave: 94, chauraanwe: 94, "चौरानवे": 94,
    pachanave: 95, pachaanwe: 95, "पचानवे": 95, "पच्यानवे": 95,
    chhiyanave: 96, chhiyaanwe: 96, "छियानवे": 96,
    sattanave: 97, sattaanwe: 97, "सत्तानवे": 97,
    atthanave: 98, atthaanwe: 98, "अट्ठानवे": 98,
    ninyanave: 99, ninyaanwe: 99, "निन्यानवे": 99
  };

  var HINDI_MULTIPLIERS = {
    sau: 100,
    "सौ": 100,
    hazaar: 1000,
    hazar: 1000,
    "हजार": 1000,
    "हज़ार": 1000
  };

  var CONVERSATIONAL_STRIP_TOKENS = {
    customer: true,
    grahak: true,
    naam: true,
    name: true,
    hai: true,
    hain: true,
    ho: true,
    gaya: true,
    kijiye: true,
    karo: true,
    please: true,
    pls: true,
    "कस्टमर": true,
    "ग्राहक": true,
    "नाम": true,
    "है": true,
    "हैं": true,
    "हो": true,
    "गया": true,
    "करो": true,
    "प्लीज": true
  };

  var HINDI_FRACTIONS = {
    dedh: 1.5,
    "डेढ़": 1.5,
    "डेढ": 1.5,
    dhai: 2.5,
    dhaai: 2.5,
    "अढ़ाई": 2.5,
    "ढाई": 2.5
  };

  var HINDI_MODIFIERS = {
    sava: 0.25,
    sawa: 0.25,
    "सवा": 0.25,
    "सव": 0.25,
    sadhe: 0.5,
    saadhe: 0.5,
    sade: 0.5,
    "साढ़े": 0.5,
    "साढे": 0.5,
    "सारे": 0.5,
    "साडे": 0.5,
    paune: -0.25,
    pone: -0.25,
    "पौने": -0.25,
    "पोने": -0.25
  };

  // ---------------------------------------------------------------------------
  // STEP 6 LOOKUP TABLES: Devanagari Transliteration
  // ---------------------------------------------------------------------------

  var DEV_INDEPENDENT_VOWELS = {
    "अ": "a", "आ": "a", "इ": "i", "ई": "i", "उ": "u", "ऊ": "u",
    "ऋ": "ri", "ए": "e", "ऐ": "ai", "ओ": "o", "औ": "au", "ऑ": "o"
  };

  var DEV_MATRAS = {
    "ा": "a", "ि": "i", "ी": "i", "ु": "u", "ू": "u",
    "ृ": "ri", "े": "e", "ै": "ai", "ो": "o", "ौ": "au",
    "ॉ": "o", "ॅ": "e"
  };

  var DEV_CONSONANTS = {
    "क": "k", "ख": "kh", "ग": "g", "घ": "gh", "ङ": "n",
    "च": "ch", "छ": "chh", "ज": "j", "झ": "jh", "ञ": "n",
    "ट": "t", "ठ": "th", "ड": "d", "ढ": "dh", "ण": "n",
    "त": "t", "थ": "th", "द": "d", "ध": "dh", "न": "n",
    "प": "p", "फ": "ph", "ब": "b", "भ": "bh", "म": "m",
    "य": "y", "र": "r", "ल": "l", "व": "v",
    "श": "sh", "ष": "sh", "स": "s", "ह": "h",
    "क़": "k", "ख़": "kh", "ग़": "g", "ज़": "z", "फ़": "f",
    "ड़": "d", "ढ़": "dh"
  };

  // ---------------------------------------------------------------------------
  // HELPER FUNCTIONS
  // ---------------------------------------------------------------------------

  function isDevanagari(str) {
    return /[\u0900-\u097F]/.test(str);
  }

  /**
   * Convert Devanagari digits (०-९) to ASCII digits (0-9).
   */
  function convertDevanagariDigits(str) {
    return str.replace(/[\u0966-\u096F]/g, function (ch) {
      return String(ch.charCodeAt(0) - 0x0966);
    });
  }

  /**
   * STEP 1: Normalise input text and map Roman/Devanagari variants.
   * Returns { normalizedText, tokens, rawTokens }.
   * Each token entry stores { text, raw, isSeparator }.
   */
  function normalizeAndTokenize(inputText) {
    var text = convertDevanagariDigits(String(inputText || ""));

    // Replace currency symbol ₹ and two-word "आर एस" with padded rupaye token before splitting
    text = text.replace(/₹/g, " rupaye ").replace(/आर\s+एस/g, " rupaye ");

    // Lowercase Latin characters while tracking original forms per word later
    var originalClean = text.replace(/,/g, " | ");
    text = text.toLowerCase();

    // Replace commas with padded separator token
    text = text.replace(/,/g, " | ");

    // Protect decimal dots between two digits
    text = text.replace(/(\d)\.(\d)/g, "$1__DECIMAL_DOT__$2");
    originalClean = originalClean.replace(/(\d)\.(\d)/g, "$1__DECIMAL_DOT__$2");

    // Preserve negative sign immediately preceding a digit at start or after whitespace
    text = text.replace(/(^|\s)-(\d)/g, "$1__NEG__$2");
    originalClean = originalClean.replace(/(^|\s)-(\d)/g, "$1__NEG__$2");

    // Delete all other punctuation (?, !, ।, -, standalone dots, etc.)
    text = text.replace(/[?!।.\-"'():;\/\\]/g, " ");
    originalClean = originalClean.replace(/[?!।.\-"'():;\/\\]/g, " ");

    // Restore decimal dots and negative signs
    text = text.replace(/__DECIMAL_DOT__/g, ".").replace(/__NEG__/g, "-");
    originalClean = originalClean.replace(/__DECIMAL_DOT__/g, ".").replace(/__NEG__/g, "-");

    // Split attached digits and letters (e.g. "2kg" -> "2 kg", "rs500" -> "rs 500")
    // Avoid splitting around decimal dot or leading minus on a digit
    text = text.replace(/(\d)([^\d\s.|])/g, "$1 $2");
    text = text.replace(/([^\d\s.|\-])(\d)/g, "$1 $2");
    originalClean = originalClean.replace(/(\d)([^\d\s.|])/g, "$1 $2");
    originalClean = originalClean.replace(/([^\d\s.|\-])(\d)/g, "$1 $2");

    // Pad '|' separator
    text = text.replace(/\|/g, " | ");
    originalClean = originalClean.replace(/\|/g, " | ");

    var lowerParts = text.trim().split(/\s+/).filter(Boolean);
    var origParts = originalClean.trim().split(/\s+/).filter(Boolean);

    var tokens = [];
    var markNextCustomer = false;
    for (var i = 0; i < lowerParts.length; i++) {
      var word = lowerParts[i];
      var rawWord = origParts[i] || word;

      // Remove honorifics
      if (HONORIFICS[word]) {
        continue;
      }

      // Skip "naya"/"new"/"नया" immediately before "customer"/"grahak" so it acts as a customer marker
      if (
        (word === "naya" || word === "new" || word === "नया") &&
        i + 1 < lowerParts.length &&
        (lowerParts[i + 1] === "customer" ||
          lowerParts[i + 1] === "grahak" ||
          lowerParts[i + 1] === "कस्टमर" ||
          lowerParts[i + 1] === "ग्राहक")
      ) {
        continue;
      }

      // Map canonical Roman/Devanagari spelling variants
      if (CANONICAL_TOKEN_MAP[word]) {
        word = CANONICAL_TOKEN_MAP[word];
      } else if (UNIT_MAP[word]) {
        word = UNIT_MAP[word];
      }

      // Strip non-structural conversational filler tokens (preserve "hai" right after "theek"/"thik"/"sahi")
      if (CONVERSATIONAL_STRIP_TOKENS[word]) {
        if (
          word === "customer" ||
          word === "grahak" ||
          word === "कस्टमर" ||
          word === "ग्राहक"
        ) {
          markNextCustomer = true;
        }
        var prevTok = tokens.length > 0 ? tokens[tokens.length - 1].text : "";
        var keepForConfirm = word === "hai" && (prevTok === "theek" || prevTok === "thik" || prevTok === "sahi");
        if (!keepForConfirm) {
          continue;
        }
      }

      tokens.push({
        text: word,
        raw: rawWord,
        isSeparator: word === "|",
        afterCustomerMarker: markNextCustomer
      });
      markNextCustomer = false;
    }

    var normalizedText = tokens.map(function (t) { return t.text; }).join(" ");
    return {
      normalizedText: normalizedText,
      tokens: tokens
    };
  }

  /**
   * Build dynamic product lookup structures from context.products + fallback aliases.
   */
  function buildProductIndex(products) {
    var list = Array.isArray(products) ? products : [];
    var phraseMap = {}; // space-joined alias -> product object
    var maxPhraseLen = 1;

    for (var i = 0; i < list.length; i++) {
      var prod = list[i];
      if (!prod || !prod.name) continue;

      var namesToRegister = [];
      var baseLower = String(prod.name).toLowerCase().trim();
      namesToRegister.push(baseLower);

      if (Array.isArray(prod.aliases)) {
        for (var a = 0; a < prod.aliases.length; a++) {
          if (prod.aliases[a]) {
            namesToRegister.push(String(prod.aliases[a]).toLowerCase().trim());
          }
        }
      }

      // Attach built-in fallback aliases matching the product's canonical name or aliases
      if (FALLBACK_PRODUCT_ALIASES[baseLower]) {
        var fallbacks = FALLBACK_PRODUCT_ALIASES[baseLower];
        for (var f = 0; f < fallbacks.length; f++) {
          namesToRegister.push(fallbacks[f]);
        }
      }

      for (var n = 0; n < namesToRegister.length; n++) {
        var alias = namesToRegister[n];
        if (!alias) continue;
        var wordCount = alias.split(/\s+/).length;
        if (wordCount > maxPhraseLen) maxPhraseLen = wordCount;
        if (!phraseMap[alias]) {
          phraseMap[alias] = prod;
        }
      }
    }

    return {
      phraseMap: phraseMap,
      maxPhraseLen: maxPhraseLen
    };
  }

  /**
   * Check if a product matches starting at token index `idx`.
   * Returns { product, length } or null.
   */
  function matchProductAt(tokens, idx, productIndex) {
    if (idx < 0 || idx >= tokens.length || tokens[idx].isSeparator) {
      return null;
    }

    for (var len = productIndex.maxPhraseLen; len >= 1; len--) {
      if (idx + len > tokens.length) continue;
      var parts = [];
      var valid = true;
      for (var k = 0; k < len; k++) {
        if (tokens[idx + k].isSeparator) {
          valid = false;
          break;
        }
        parts.push(tokens[idx + k].text);
      }
      if (!valid) continue;
      var key = parts.join(" ");
      if (productIndex.phraseMap[key]) {
        return {
          product: productIndex.phraseMap[key],
          length: len
        };
      }
    }
    return null;
  }

  /**
   * Parse an Arabic number string (integer, float, or negative).
   */
  function parseArabicNumber(str) {
    if (/^-?\d+(\.\d+)?$/.test(str)) {
      return parseFloat(str);
    }
    return null;
  }

  /**
   * STEP 2: Attempt to parse a number phrase starting at `startIdx`.
   * Applies compound evaluation rules and the context guard for Hindi words.
   * Returns { value, startIdx, endIdx, isArabic } or null.
   */
  function parseNumberPhraseAt(tokens, startIdx, productIndex) {
    if (startIdx >= tokens.length || tokens[startIdx].isSeparator) {
      return null;
    }

    var total = 0;
    var current = null;
    var pendingMod = null;
    var hasMultiplier = false;
    var hasArabic = false;
    var consumedZero = false;
    var idx = startIdx;

    while (idx < tokens.length) {
      var tok = tokens[idx];
      if (tok.isSeparator) break;
      var w = tok.text;

      // 1. Prefix modifier (sava, sadhe, paune)
      if (HINDI_MODIFIERS.hasOwnProperty(w) && pendingMod === null && current === null) {
        pendingMod = HINDI_MODIFIERS[w];
        idx++;
        continue;
      }

      // 2. Standalone fraction (dedh, dhai)
      if (HINDI_FRACTIONS.hasOwnProperty(w) && current === null && pendingMod === null) {
        current = HINDI_FRACTIONS[w];
        idx++;
        continue;
      }

      // 3. Arabic number
      var arabicVal = parseArabicNumber(w);
      if (arabicVal !== null && current === null) {
        hasArabic = true;
        if (arabicVal === 0) consumedZero = true;
        if (pendingMod !== null) {
          if (arabicVal >= 100 && arabicVal % 100 === 0) {
            var hundredsDigit = parseInt(arabicVal, 10) / 100;
            current = (hundredsDigit + pendingMod) * 100;
          } else {
            current = arabicVal + pendingMod;
          }
          pendingMod = null;
        } else {
          current = arabicVal;
        }
        idx++;
        continue;
      }

      // 4. Hindi base number (0..99)
      if (HINDI_BASE_NUMBERS.hasOwnProperty(w) && current === null) {
        var baseVal = HINDI_BASE_NUMBERS[w];
        if (baseVal === 0) consumedZero = true;
        if (pendingMod !== null) {
          current = baseVal + pendingMod;
          pendingMod = null;
        } else {
          current = baseVal;
        }
        idx++;
        continue;
      }

      // 5. Multiplier (sau, hazaar)
      if (HINDI_MULTIPLIERS.hasOwnProperty(w)) {
        var mult = HINDI_MULTIPLIERS[w];
        hasMultiplier = true;
        if (pendingMod !== null && current === null) {
          current = 1 + pendingMod;
          pendingMod = null;
        } else if (current === null) {
          current = 1;
        }
        total += current * mult;
        current = null;
        idx++;
        continue;
      }

      break;
    }

    // Lonely modifier without a base number or multiplier is not a number
    if (idx === startIdx || (pendingMod !== null && current === null && total === 0)) {
      return null;
    }

    if (current !== null) {
      total += current;
    }

    if (total === 0 && !consumedZero && !hasArabic) {
      return null;
    }

    // Context guard for Hindi number words (when no Arabic digit is in the phrase):
    // Counts as a number ONLY if it contains a multiplier (sau/hazaar) OR is adjacent
    // to a unit, currency (rupaye), ka maal/ka samaan, nakad, udhaar, diye, a product name, or preceded by total/amount.
    if (!hasArabic && !hasMultiplier) {
      var validContext = false;
      if (startIdx > 0 && !tokens[startIdx - 1].isSeparator) {
        var prevWord = tokens[startIdx - 1].text;
        if (prevWord === "total" || prevWord === "amount") {
          validContext = true;
        }
      }
      if (!validContext && idx < tokens.length && !tokens[idx].isSeparator) {
        var nextWord = tokens[idx].text;
        if (
          UNIT_MAP[nextWord] ||
          nextWord === "rupaye" ||
          nextWord === "nakad" ||
          nextWord === "udhaar" ||
          nextWord === "diye" ||
          matchProductAt(tokens, idx, productIndex)
        ) {
          validContext = true;
        } else if (
          nextWord === "ka" &&
          idx + 1 < tokens.length &&
          (tokens[idx + 1].text === "maal" ||
            tokens[idx + 1].text === "samaan" ||
            tokens[idx + 1].text === "saman")
        ) {
          validContext = true;
        }
      }

      if (!validContext) {
        return null;
      }
    }

    return {
      value: total,
      startIdx: startIdx,
      endIdx: idx,
      isArabic: hasArabic
    };
  }

  /**
   * STEP 6 HELPER: Transliterate a Devanagari token character-by-character to Latin.
   */
  function transliterateDevanagari(word) {
    if (!isDevanagari(word)) return word;
    var out = "";
    var chars = Array.from(word);

    for (var i = 0; i < chars.length; i++) {
      var ch = chars[i];
      if (DEV_INDEPENDENT_VOWELS[ch]) {
        out += DEV_INDEPENDENT_VOWELS[ch];
      } else if (DEV_MATRAS[ch]) {
        out += DEV_MATRAS[ch];
      } else if (ch === "्") {
        // Halant suppresses inherent vowel (already not added yet)
      } else if (ch === "ं" || ch === "ँ") {
        out += "n";
      } else if (ch === "़") {
        // Nukta handled by base char or ignored
      } else if (DEV_CONSONANTS[ch]) {
        out += DEV_CONSONANTS[ch];
        // Add implicit 'a' if followed by another consonant (not matra/halant/end)
        var next = chars[i + 1];
        if (next && (DEV_CONSONANTS[next] || next === "ं" || next === "ँ")) {
          out += "a";
        }
      } else {
        out += ch;
      }
    }
    return out;
  }

  /**
   * STEP 6 HELPER: Compute phonetic key for matching spoken tokens and customer names.
   */
  function phoneticKey(word) {
    var latin = transliterateDevanagari(String(word || "").toLowerCase());
    // Collapse double letters (ee->i, oo->u, tt->t, etc.)
    latin = latin.replace(/ee/g, "i").replace(/oo/g, "u");
    latin = latin.replace(/([a-z])\1+/g, "$1");
    // Normalize sh->s, v->w, ph->f, z->j
    latin = latin.replace(/sh/g, "s").replace(/v/g, "w").replace(/ph/g, "f").replace(/z/g, "j");
    if (latin.length <= 1) return latin;
    // Drop vowels (a, e, i, o, u) after the first character
    return latin.charAt(0) + latin.slice(1).replace(/[aeiou]/g, "");
  }

  /**
   * Format spokenName nicely (keep Latin capitalization, capitalize transliterated Devanagari).
   */
  function formatSpokenName(tokenSlice) {
    return tokenSlice
      .map(function (tok) {
        if (isDevanagari(tok.raw)) {
          var lat = transliterateDevanagari(tok.raw);
          return lat.charAt(0).toUpperCase() + lat.slice(1);
        }
        return tok.raw;
      })
      .join(" ");
  }

  /**
   * STEP 6: Match customers dynamically from `context.customers`.
   * Checks 2-word (multi-word) names first, then single-word first/last names.
   */
  function matchCustomers(tokens, usedMask, customers) {
    var custList = Array.isArray(customers) ? customers : [];
    var custInfos = custList.map(function (c) {
      var forms = [String(c.name || "")];
      if (Array.isArray(c.aliases)) {
        for (var al = 0; al < c.aliases.length; al++) {
          if (c.aliases[al]) forms.push(String(c.aliases[al]));
        }
      }
      var formWordKeys = [];
      for (var f = 0; f < forms.length; f++) {
        var fw = forms[f].trim().toLowerCase().split(/\s+/).filter(Boolean);
        if (fw.length > 0) {
          formWordKeys.push(fw.map(phoneticKey));
        }
      }
      var words = String(c.name || "").trim().toLowerCase().split(/\s+/).filter(Boolean);
      return {
        customer: c,
        words: words,
        wordKeys: words.map(phoneticKey),
        formWordKeys: formWordKeys,
        fullKey: phoneticKey(words.join(""))
      };
    });

    // Identify eligible tokens (not already used as number/unit/product, not separator, not reserved)
    function isEligible(idx) {
      if (idx < 0 || idx >= tokens.length) return false;
      if (usedMask[idx] || tokens[idx].isSeparator) return false;
      var w = tokens[idx].text;
      if (RESERVED_KEYWORDS[w] || FILLER_PARTICLES[w] || UNIT_MAP[w]) return false;
      if (parseArabicNumber(w) !== null) return false;
      return true;
    }

    // Pass 1: Full 2-word (or multi-word) customer names first
    for (var i = 0; i < tokens.length - 1; i++) {
      if (!isEligible(i) || !isEligible(i + 1)) continue;
      var k1 = phoneticKey(tokens[i].text);
      var k2 = phoneticKey(tokens[i + 1].text);
      if (!k1 || !k2) continue;

      var twoWordMatches = [];
      for (var c = 0; c < custInfos.length; c++) {
        var info = custInfos[c];
        var matched2 = false;
        for (var fi = 0; fi < info.formWordKeys.length && !matched2; fi++) {
          var fk = info.formWordKeys[fi];
          if (fk.length >= 2) {
            for (var w = 0; w < fk.length - 1; w++) {
              if (fk[w] === k1 && fk[w + 1] === k2) {
                matched2 = true;
                break;
              }
            }
          }
        }
        if (matched2) {
          twoWordMatches.push(info.customer);
        }
      }

      if (twoWordMatches.length > 0) {
        return {
          matched: twoWordMatches.length === 1 ? twoWordMatches[0] : null,
          candidates: twoWordMatches,
          spokenName: formatSpokenName([tokens[i], tokens[i + 1]]),
          startIdx: i,
          endIdx: i + 2
        };
      }
    }

    // Pass 2: Single-word first/last name match
    for (var j = 0; j < tokens.length; j++) {
      if (!isEligible(j)) continue;
      var key = phoneticKey(tokens[j].text);
      if (!key) continue;

      var singleMatches = [];
      for (var ci = 0; ci < custInfos.length; ci++) {
        var cInfo = custInfos[ci];
        var matched1 = false;
        for (var f1 = 0; f1 < cInfo.formWordKeys.length && !matched1; f1++) {
          if (cInfo.formWordKeys[f1].indexOf(key) !== -1) {
            matched1 = true;
          }
        }
        if (matched1) {
          singleMatches.push(cInfo.customer);
        }
      }

      if (singleMatches.length > 0) {
        return {
          matched: singleMatches.length === 1 ? singleMatches[0] : null,
          candidates: singleMatches,
          spokenName: formatSpokenName([tokens[j]]),
          startIdx: j,
          endIdx: j + 1
        };
      }
    }

    return {
      matched: null,
      candidates: [],
      spokenName: "",
      startIdx: -1,
      endIdx: -1
    };
  }

  var AUTOCREATE_EXTRA_NON_NAME_WORDS = {
    gram: true, grams: true, gm: true, ml: true,
    liya: true, liye: true, lena: true, dena: true, karna: true,
    bata: true, dikhao: true, saara: true, poora: true, sab: true, all: true,
    naya: true, "new": true, item: true, rate: true, "@": true,
    kisi: true, koi: true, mera: true, tera: true, uska: true, hamara: true, aapka: true,
    "लिया": true, "लिए": true, "नया": true, "आइटम": true, "रेट": true
  };

  var FALLBACK_PRODUCT_WORD_SET = (function () {
    var set = {};
    var keys = Object.keys(FALLBACK_PRODUCT_ALIASES);
    for (var i = 0; i < keys.length; i++) {
      var list = FALLBACK_PRODUCT_ALIASES[keys[i]];
      for (var j = 0; j < list.length; j++) {
        var parts = String(list[j]).toLowerCase().split(/\s+/);
        for (var p = 0; p < parts.length; p++) {
          if (parts[p]) set[parts[p]] = true;
        }
      }
    }
    return set;
  })();

  function isLettersOnlyWord(raw) {
    if (!raw) return false;
    return /^[A-Za-z]+$/.test(raw) || /^[\u0900-\u0963\u0971-\u097F]+$/.test(raw);
  }

  function isValidAutoEntityWord(tok, idx, usedMask, productIndex, allowProductWord) {
    if (!tok || tok.isSeparator || usedMask[idx]) return false;
    if (!isLettersOnlyWord(tok.raw)) return false;
    var w = tok.text;
    var rawLower = String(tok.raw || "").toLowerCase();
    if (
      RESERVED_KEYWORDS[w] ||
      FILLER_PARTICLES[w] ||
      UNIT_MAP[w] ||
      UNIT_MAP[rawLower] ||
      CANONICAL_TOKEN_MAP[w] ||
      CANONICAL_TOKEN_MAP[rawLower] ||
      UNDO_PHRASE_WORDS[w] ||
      CONVERSATIONAL_STRIP_TOKENS[w] ||
      HONORIFICS[w] ||
      AUTOCREATE_EXTRA_NON_NAME_WORDS[w] ||
      AUTOCREATE_EXTRA_NON_NAME_WORDS[rawLower] ||
      HINDI_BASE_NUMBERS.hasOwnProperty(w) ||
      HINDI_BASE_NUMBERS.hasOwnProperty(rawLower) ||
      HINDI_MULTIPLIERS.hasOwnProperty(w) ||
      HINDI_FRACTIONS.hasOwnProperty(w) ||
      HINDI_MODIFIERS.hasOwnProperty(w) ||
      parseArabicNumber(w) !== null
    ) {
      return false;
    }
    if (!allowProductWord) {
      if ((productIndex && productIndex.phraseMap[w]) || FALLBACK_PRODUCT_WORD_SET[w]) {
        return false;
      }
    }
    return true;
  }

  function formatAutoEntityName(tokenSlice) {
    return tokenSlice
      .map(function (tok) {
        if (isDevanagari(tok.raw)) {
          return tok.raw;
        }
        var w = String(tok.raw || "");
        return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
      })
      .join(" ");
  }

  function findNumberPhraseEndingAt(tokens, endTarget, usedMask, productIndex) {
    if (endTarget <= 0) return null;
    var minStart = Math.max(0, endTarget - 6);
    for (var s = minStart; s < endTarget; s++) {
      if (usedMask[s] || tokens[s].isSeparator) continue;
      var np = parseNumberPhraseAt(tokens, s, productIndex);
      if (np && np.endIdx === endTarget) {
        var anyUsed = false;
        for (var u = np.startIdx; u < np.endIdx; u++) {
          if (usedMask[u] || tokens[u].isSeparator) {
            anyUsed = true;
            break;
          }
        }
        if (!anyUsed) return np;
      }
    }
    return null;
  }

  function extractAutoNewItems(tokens, usedMask, productIndex) {
    var foundItems = [];
    for (var i = 0; i < tokens.length - 1; i++) {
      if (usedMask[i] || tokens[i].isSeparator || usedMask[i + 1] || tokens[i + 1].isSeparator) {
        continue;
      }
      var t0 = tokens[i].text;
      var t1 = tokens[i + 1].text;
      var isMarker =
        ((t0 === "naya" || t0 === "new") && t1 === "item") ||
        (t0 === "नया" && t1 === "आइटम");
      if (!isMarker) continue;

      var markerStart = i;
      var markerEnd = i + 2;

      // Quantity and optional unit immediately before marker
      var unitBefore = null;
      var qtyEndTarget = markerStart;
      if (
        markerStart - 1 >= 0 &&
        !usedMask[markerStart - 1] &&
        !tokens[markerStart - 1].isSeparator &&
        UNIT_MAP[tokens[markerStart - 1].text]
      ) {
        unitBefore = UNIT_MAP[tokens[markerStart - 1].text];
        qtyEndTarget = markerStart - 1;
      }
      var qtyPhrase = findNumberPhraseEndingAt(tokens, qtyEndTarget, usedMask, productIndex);
      if (!qtyPhrase || qtyPhrase.value <= 0) {
        continue;
      }

      // 1 to 3 letter-only item name words after marker
      var nameTokens = [];
      var k = markerEnd;
      while (k < tokens.length && nameTokens.length < 3) {
        if (usedMask[k] || tokens[k].isSeparator) break;
        var wt = tokens[k].text;
        if (wt === "rate" || wt === "रेट" || wt === "@") break;
        if (wt === "ka" && k + 1 < tokens.length && (tokens[k + 1].text === "rate" || tokens[k + 1].text === "रेट")) {
          break;
        }
        if (parseNumberPhraseAt(tokens, k, productIndex) !== null) break;
        if (!isValidAutoEntityWord(tokens[k], k, usedMask, productIndex, true)) break;
        nameTokens.push(tokens[k]);
        k++;
      }
      if (nameTokens.length === 0) continue;

      var itemName = formatAutoEntityName(nameTokens);
      if (itemName.length < 2 || itemName.length > 40) continue;

      // Explicit rate right after item name: "rate", "ka rate", "@", or "<N> rupaye <unit>"
      if (k >= tokens.length || usedMask[k] || tokens[k].isSeparator) continue;
      var rateKeyword = false;
      var numStart = k;
      if (tokens[k].text === "rate" || tokens[k].text === "रेट" || tokens[k].text === "@") {
        rateKeyword = true;
        numStart = k + 1;
      } else if (
        tokens[k].text === "ka" &&
        k + 1 < tokens.length &&
        !tokens[k + 1].isSeparator &&
        (tokens[k + 1].text === "rate" || tokens[k + 1].text === "रेट")
      ) {
        rateKeyword = true;
        numStart = k + 2;
      }

      if (numStart >= tokens.length || usedMask[numStart] || tokens[numStart].isSeparator) continue;
      var ratePhrase = parseNumberPhraseAt(tokens, numStart, productIndex);
      if (!ratePhrase || ratePhrase.value <= 0) continue;

      var rateEnd = ratePhrase.endIdx;
      var hasRupaye = false;
      var rateUnit = null;
      if (rateEnd < tokens.length && !tokens[rateEnd].isSeparator && tokens[rateEnd].text === "rupaye") {
        hasRupaye = true;
        rateEnd++;
      }
      if (rateEnd < tokens.length && !tokens[rateEnd].isSeparator && UNIT_MAP[tokens[rateEnd].text]) {
        rateUnit = UNIT_MAP[tokens[rateEnd].text];
        rateEnd++;
      }

      if (!rateKeyword && !(hasRupaye && rateUnit)) {
        continue;
      }

      var finalUnit = unitBefore || rateUnit || "piece";
      for (var u = qtyPhrase.startIdx; u < rateEnd; u++) {
        usedMask[u] = true;
      }

      foundItems.push({
        productId: null,
        name: itemName,
        qty: qtyPhrase.value,
        unit: finalUnit,
        rate: ratePhrase.value,
        amount: qtyPhrase.value * ratePhrase.value,
        newProduct: {
          name: itemName,
          unit: finalUnit,
          price: ratePhrase.value,
          stock: null
        }
      });

      i = rateEnd - 1;
    }
    return foundItems;
  }

  function detectAutoNewCustomer(tokens, usedMask, productIndex) {
    // 1. Sentence starts with 1 or 2 valid name words immediately before "ko" or "ne"
    if (
      tokens.length >= 3 &&
      !tokens[2].isSeparator &&
      (tokens[2].text === "ko" || tokens[2].text === "ne") &&
      isValidAutoEntityWord(tokens[0], 0, usedMask, productIndex, false) &&
      isValidAutoEntityWord(tokens[1], 1, usedMask, productIndex, false)
    ) {
      var twoName = formatAutoEntityName([tokens[0], tokens[1]]);
      if (twoName.length >= 2 && twoName.length <= 40) {
        return { name: twoName, startIdx: 0, endIdx: 2 };
      }
    }
    if (
      tokens.length >= 2 &&
      !tokens[1].isSeparator &&
      (tokens[1].text === "ko" || tokens[1].text === "ne") &&
      isValidAutoEntityWord(tokens[0], 0, usedMask, productIndex, false)
    ) {
      var oneName = formatAutoEntityName([tokens[0]]);
      if (oneName.length >= 2 && oneName.length <= 40) {
        return { name: oneName, startIdx: 0, endIdx: 1 };
      }
    }

    // 2. Name immediately following "customer", "naya customer", or "grahak"
    for (var i = 0; i < tokens.length; i++) {
      if (!tokens[i].afterCustomerMarker) continue;
      if (!isValidAutoEntityWord(tokens[i], i, usedMask, productIndex, false)) continue;
      if (
        i + 1 < tokens.length &&
        isValidAutoEntityWord(tokens[i + 1], i + 1, usedMask, productIndex, false)
      ) {
        var mTwo = formatAutoEntityName([tokens[i], tokens[i + 1]]);
        if (mTwo.length >= 2 && mTwo.length <= 40) {
          return { name: mTwo, startIdx: i, endIdx: i + 2 };
        }
      }
      var mOne = formatAutoEntityName([tokens[i]]);
      if (mOne.length >= 2 && mOne.length <= 40) {
        return { name: mOne, startIdx: i, endIdx: i + 1 };
      }
    }

    return null;
  }

  // ---------------------------------------------------------------------------
  // MAIN PARSER ENTRYPOINT
  // ---------------------------------------------------------------------------

  function parseCommand(text, context) {
    var ctx = context || {};
    var customers = Array.isArray(ctx.customers) ? ctx.customers : [];
    var products = Array.isArray(ctx.products) ? ctx.products : [];

    // Step 1: Normalise & script mapping
    var norm = normalizeAndTokenize(text);
    var tokens = norm.tokens;
    var normalizedText = norm.normalizedText;

    // Build product lookup index
    var productIndex = buildProductIndex(products);

    // Track which tokens have been recognized/consumed (for customer matching & confidence)
    var usedMask = new Array(tokens.length);
    for (var m = 0; m < tokens.length; m++) usedMask[m] = false;

    // Part A2: Extract explicit "naya item" / "new item" / "नया आइटम" before Step 2 & 3
    var items = extractAutoNewItems(tokens, usedMask, productIndex);

    // Step 2 & 3: Extract number phrases and standalone products in token order
    var numberPhrases = [];
    var productOccurrences = [];

    var cursor = 0;
    while (cursor < tokens.length) {
      if (usedMask[cursor] || tokens[cursor].isSeparator) {
        usedMask[cursor] = true;
        cursor++;
        continue;
      }

      var numRes = parseNumberPhraseAt(tokens, cursor, productIndex);
      if (numRes !== null) {
        numberPhrases.push(numRes);
        for (var u = numRes.startIdx; u < numRes.endIdx; u++) {
          usedMask[u] = true;
        }
        cursor = numRes.endIdx;
        continue;
      }

      var prodRes = matchProductAt(tokens, cursor, productIndex);
      if (prodRes !== null) {
        productOccurrences.push({
          product: prodRes.product,
          startIdx: cursor,
          endIdx: cursor + prodRes.length
        });
        for (var pu = cursor; pu < cursor + prodRes.length; pu++) {
          usedMask[pu] = true;
        }
        cursor += prodRes.length;
        continue;
      }

      cursor++;
    }

    // Step 4: Assign Number Roles (inspect right neighbours first, then left)
    var totalAmount = 0;
    var cashAmount = 0;
    var creditAmount = 0;
    var explicitTotalSpoken = false;
    var explicitCashSpoken = false;
    var explicitCreditSpoken = false;
    var invalidAmountSpoken = false;
    var hasBareAmount = false;
    var overrideTotalAmount = null;

    function prevNonSepTokenIdx(beforeIdx) {
      var p = beforeIdx - 1;
      while (p >= 0 && tokens[p].isSeparator) p--;
      return p;
    }

    for (var nIdx = 0; nIdx < numberPhrases.length; nIdx++) {
      var np = numberPhrases[nIdx];
      var rIdx = np.endIdx;
      var lIdx = np.startIdx - 1;
      var assigned = false;

      if (np.value <= 0) {
        invalidAmountSpoken = true;
      }

      // Check explicit-total phrase immediately preceding this number phrase:
      // sahi total, sahi amount, total sahi, or "total" followed by a number (incl. "total <num> hi/hai")
      var p1 = prevNonSepTokenIdx(np.startIdx);
      var p2 = p1 >= 0 ? prevNonSepTokenIdx(p1) : -1;
      var t1 = p1 >= 0 ? tokens[p1].text : "";
      var t2 = p2 >= 0 ? tokens[p2].text : "";
      var hasExplicitTotalPhraseBefore =
        (t2 === "sahi" && t1 === "total") ||
        (t2 === "sahi" && t1 === "amount") ||
        (t2 === "total" && t1 === "sahi") ||
        t1 === "total";

      if (hasExplicitTotalPhraseBefore) {
        usedMask[p1] = true;
        if (p2 >= 0 && (t2 === "sahi" || t2 === "total")) {
          usedMask[p2] = true;
        }
        if (rIdx < tokens.length && !tokens[rIdx].isSeparator && tokens[rIdx].text === "hi") {
          usedMask[rIdx] = true;
        }
        if (np.value > 0) {
          overrideTotalAmount = np.value;
          totalAmount = np.value;
          explicitTotalSpoken = true;
        }
        assigned = true;
      }

      // --- Right Neighbours Inspection ---
      if (rIdx < tokens.length && !tokens[rIdx].isSeparator) {
        var rTok = tokens[rIdx].text;

        // Rule 4.1a: <number> + <unit> + <product>
        if (UNIT_MAP[rTok]) {
          var unitCanonical = UNIT_MAP[rTok];
          var prodAfterUnit = matchProductAt(tokens, rIdx + 1, productIndex);
          if (prodAfterUnit) {
            usedMask[rIdx] = true;
            items.push({
              productId: prodAfterUnit.product.id,
              name: prodAfterUnit.product.name,
              qty: np.value,
              unit: unitCanonical,
              rate: null,
              amount: 0,
              tokenIdx: prodAfterUnit.startIdx || (rIdx + 1)
            });
            assigned = true;
          } else if (lIdx >= 0) {
            // Check if product is immediately to the left: <product> + <number> + <unit>
            for (var pCheck = 0; pCheck < productOccurrences.length; pCheck++) {
              if (productOccurrences[pCheck].endIdx === np.startIdx) {
                usedMask[rIdx] = true;
                items.push({
                  productId: productOccurrences[pCheck].product.id,
                  name: productOccurrences[pCheck].product.name,
                  qty: np.value,
                  unit: unitCanonical,
                  rate: null,
                  amount: 0,
                  tokenIdx: productOccurrences[pCheck].startIdx
                });
                assigned = true;
                break;
              }
            }
          }
        }

        // Rule 4.1b: <number> + <product> (unit omitted -> default to product.unit)
        if (!assigned) {
          var prodDirect = matchProductAt(tokens, rIdx, productIndex);
          if (prodDirect) {
            items.push({
              productId: prodDirect.product.id,
              name: prodDirect.product.name,
              qty: np.value,
              unit: prodDirect.product.unit,
              rate: null,
              amount: 0,
              tokenIdx: rIdx
            });
            assigned = true;
          }
        }

        // Rule 4.2: <number> + rupaye + <unit> -> rate per unit for preceding/nearest product
        if (!assigned && rTok === "rupaye" && rIdx + 1 < tokens.length && UNIT_MAP[tokens[rIdx + 1].text]) {
          usedMask[rIdx] = true;
          usedMask[rIdx + 1] = true;
          if (items.length > 0) {
            // Attach to nearest preceding item, or nearest item overall
            var targetItem = items[items.length - 1];
            targetItem.rate = np.value;
          }
          assigned = true;
        }

        // Rule 4.3: <number> + ka + (maal | samaan | saman) -> totalAmount
        if (
          !assigned &&
          rTok === "ka" &&
          rIdx + 1 < tokens.length &&
          (tokens[rIdx + 1].text === "maal" ||
            tokens[rIdx + 1].text === "samaan" ||
            tokens[rIdx + 1].text === "saman" ||
            tokens[rIdx + 1].text === "माल" ||
            tokens[rIdx + 1].text === "सामान")
        ) {
          usedMask[rIdx] = true;
          usedMask[rIdx + 1] = true;
          totalAmount = np.value;
          explicitTotalSpoken = true;
          assigned = true;
        }

        // Rule 4.4: <number> + (rupaye)? + nakad -> cashAmount
        if (!assigned) {
          var nakadPos = rTok === "rupaye" ? rIdx + 1 : rIdx;
          if (nakadPos < tokens.length && tokens[nakadPos].text === "nakad") {
            if (rTok === "rupaye") usedMask[rIdx] = true;
            usedMask[nakadPos] = true;
            cashAmount = np.value;
            explicitCashSpoken = true;
            assigned = true;
          }
        }

        // Rule 4.5: <number> + (rupaye)? + udhaar -> creditAmount (+ totalAmount if unset)
        if (!assigned) {
          var udhaarPos = rTok === "rupaye" ? rIdx + 1 : rIdx;
          if (udhaarPos < tokens.length && tokens[udhaarPos].text === "udhaar") {
            if (rTok === "rupaye") usedMask[rIdx] = true;
            usedMask[udhaarPos] = true;
            creditAmount = np.value;
            explicitCreditSpoken = true;
            if (!explicitTotalSpoken && !explicitCashSpoken) {
              totalAmount = np.value;
              explicitTotalSpoken = true;
            }
            assigned = true;
          }
        }

        // Rule 4.6: <number> + (rupaye)? + diye -> totalAmount
        if (!assigned) {
          var diyePos = rTok === "rupaye" ? rIdx + 1 : rIdx;
          if (diyePos < tokens.length && tokens[diyePos].text === "diye") {
            if (rTok === "rupaye") usedMask[rIdx] = true;
            usedMask[diyePos] = true;
            totalAmount = np.value;
            explicitTotalSpoken = true;
            assigned = true;
          }
        }

        // Rule 4.6b: standalone <number> + rupaye with no other role -> totalAmount
        if (!assigned && rTok === "rupaye") {
          usedMask[rIdx] = true;
          totalAmount = np.value;
          explicitTotalSpoken = true;
          assigned = true;
        }
      }

      // --- Left Neighbours Inspection (fallback if no right neighbour matched) ---
      if (!assigned && lIdx >= 0 && !tokens[lIdx].isSeparator) {
        var lTok = tokens[lIdx].text;
        if (lTok === "nakad") {
          usedMask[lIdx] = true;
          cashAmount = np.value;
          explicitCashSpoken = true;
          assigned = true;
        } else if (lTok === "udhaar") {
          usedMask[lIdx] = true;
          creditAmount = np.value;
          explicitCreditSpoken = true;
          if (!explicitTotalSpoken && !explicitCashSpoken) {
            totalAmount = np.value;
            explicitTotalSpoken = true;
          }
          assigned = true;
        }
      }

      // Bare number with no specific role (e.g. "Suresh 500")
      if (!assigned) {
        if (!explicitTotalSpoken) {
          totalAmount = np.value;
          explicitTotalSpoken = true;
        }
        hasBareAmount = true;
      }
    }

    // Helper: check presence of canonical words in tokens
    var nonSepWords = [];
    var wordSet = {};
    for (var ti = 0; ti < tokens.length; ti++) {
      if (!tokens[ti].isSeparator) {
        nonSepWords.push(tokens[ti].text);
        wordSet[tokens[ti].text] = true;
      }
    }

    function hasAny(candidates) {
      for (var c = 0; c < candidates.length; c++) {
        if (wordSet[candidates[c]]) return true;
      }
      return false;
    }

    function hasSequence(seq) {
      for (var i = 0; i <= nonSepWords.length - seq.length; i++) {
        var ok = true;
        for (var j = 0; j < seq.length; j++) {
          if (nonSepWords[i + j] !== seq[j]) {
            ok = false;
            break;
          }
        }
        if (ok) return true;
      }
      return false;
    }

    // Preliminary customer detection (used for query_balance, payment, udhaar, unknown)
    var customerMatch = matchCustomers(tokens, usedMask, customers);
    var hasExistingCustomerRef = customerMatch.matched !== null || customerMatch.candidates.length > 0;
    var newCustomerCand = !hasExistingCustomerRef ? detectAutoNewCustomer(tokens, usedMask, productIndex) : null;
    var hasCustomerRef = hasExistingCustomerRef || Boolean(newCustomerCand);
    var effectiveCustEndIdx = hasExistingCustomerRef
      ? customerMatch.endIdx
      : (newCustomerCand ? newCustomerCand.endIdx : -1);

    // -------------------------------------------------------------------------
    // STEP 5: INTENT DETECTION (Strict Priority Order)
    // -------------------------------------------------------------------------
    var intent = "unknown";
    var warnings = [];
    var needs = [];
    var question = null;

    var hasAnyAmount =
      explicitTotalSpoken || explicitCashSpoken || explicitCreditSpoken || numberPhrases.length > 0;

    // 1. confirm_yes / confirm_no: <= 3 words AND no numbers/amounts
    if (nonSepWords.length > 0 && nonSepWords.length <= 3 && !hasAnyAmount) {
      if (
        wordSet["haan"] ||
        wordSet["ok"] ||
        wordSet["okay"] ||
        wordSet["yes"] ||
        hasSequence(["theek", "hai"]) ||
        hasSequence(["thik", "hai"]) ||
        hasSequence(["sahi", "hai"])
      ) {
        intent = "confirm_yes";
      } else if (wordSet["nahi"] || wordSet["galat"] || wordSet["no"]) {
        intent = "confirm_no";
      }
    }

    // 2. undo: every word belongs to undo phrase set (+ filler words) and includes an undo trigger
    if (intent === "unknown" && nonSepWords.length > 0 && !hasAnyAmount) {
      var allUndoWords = true;
      for (var ui = 0; ui < nonSepWords.length; ui++) {
        var uw = nonSepWords[ui];
        if (!UNDO_PHRASE_WORDS[uw] && !FILLER_PARTICLES[uw]) {
          allUndoWords = false;
          break;
        }
      }
      if (
        allUndoWords &&
        (wordSet["undo"] ||
          wordSet["hatao"] ||
          (wordSet["wapas"] && hasAny(["le", "lo", "kar", "do"])) ||
          (hasAny(["pichhla", "last"]) && wordSet["entry"]))
      ) {
        intent = "undo";
      }
    }

    // 3. Queries
    if (intent === "unknown") {
      // 3a. query_collections
      if (
        (wordSet["kisse"] || wordSet["kaun"] || hasSequence(["kis", "se"])) &&
        hasAny(["paise", "paisa", "पैसे", "पैसा", "udhaar", "baaki", "maangne", "mangne", "lene", "मांगने", "लेने"])
      ) {
        intent = "query_collections";
      }
      // 3b. query_summary
      else if (
        hasAny(["summary", "hisab", "hisaab", "हिसाब"]) ||
        (wordSet["aaj"] && wordSet["ka"] && wordSet["total"])
      ) {
        intent = "query_summary";
      }
      // 3c. query_stock: stock keyword, OR kitna + bacha
      else if (
        wordSet["stock"] ||
        (wordSet["kitna"] && wordSet["bacha"])
      ) {
        intent = "query_stock";
        if (items.length === 0 && productOccurrences.length > 0) {
          for (var po = 0; po < productOccurrences.length; po++) {
            var stockProd = productOccurrences[po].product;
            items.push({
              productId: stockProd.id,
              name: stockProd.name,
              qty: 0,
              unit: stockProd.unit,
              rate: stockProd.price,
              amount: 0
            });
          }
        }
      }
      // 3d. query_balance: kitna + (udhaar | baaki) AND an existing customer name
      else if (wordSet["kitna"] && hasAny(["udhaar", "baaki"]) && hasExistingCustomerRef) {
        intent = "query_balance";
      }
    }

    // 4. Split transaction: 2 or more of totalAmount, cashAmount, creditAmount explicitly present
    if (intent === "unknown") {
      var explicitCount =
        (explicitTotalSpoken ? 1 : 0) +
        (explicitCashSpoken ? 1 : 0) +
        (explicitCreditSpoken ? 1 : 0);
      if (explicitCount >= 2) {
        intent = "udhaar";
      }
    }

    // 5. payment: Customer is followed by "ne" AND items is empty, OR "payment"/"jama" with a customer
    if (intent === "unknown") {
      var hasNeAfterCust =
        hasCustomerRef &&
        items.length === 0 &&
        effectiveCustEndIdx > 0 &&
        effectiveCustEndIdx < tokens.length &&
        tokens[effectiveCustEndIdx].text === "ne";

      if (hasNeAfterCust || (hasCustomerRef && wordSet["payment"])) {
        intent = "payment";
        if (hasNeAfterCust) {
          usedMask[effectiveCustEndIdx] = true;
        }
      }
    }

    // 6. udhaar: word "udhaar" explicitly present OR customer + items present
    if (intent === "unknown") {
      if (wordSet["udhaar"]) {
        intent = "udhaar";
      } else if (hasCustomerRef && items.length > 0) {
        intent = "udhaar";
        if (!wordSet["nakad"] && !wordSet["beche"]) {
          warnings.push("udhaar assumed");
        }
      }
    }

    // 7. cash_sale: contains beche or nakad (with no customer, or no "udhaar")
    if (intent === "unknown") {
      if (hasAny(["beche", "nakad"]) && (!hasCustomerRef || !wordSet["udhaar"])) {
        intent = "cash_sale";
      }
    }

    // 8. Ambiguous customer + amount -> unknown, push "type" to needs
    if (intent === "unknown") {
      if (hasCustomerRef && hasAnyAmount && items.length === 0 && !wordSet["ne"] && !hasAny(["udhaar", "nakad", "beche"])) {
        needs.push("type");
      }
    }

    // -------------------------------------------------------------------------
    // STEP 6: CUSTOMER MATCHING FINALIZATION
    // -------------------------------------------------------------------------
    var skipCustomerIntents = {
      cash_sale: true,
      query_balance: true,
      query_stock: true,
      query_collections: true,
      query_summary: true,
      undo: true,
      confirm_yes: true,
      confirm_no: true
    };
    // Note: query_balance uses existing customerMatch below, never newCustomerCand
    var finalCustomer = {
      matched: null,
      candidates: [],
      spokenName: ""
    };
    var newCustomerName = null;

    if (intent === "query_balance" && customerMatch.startIdx !== -1) {
      for (var qci = customerMatch.startIdx; qci < customerMatch.endIdx; qci++) {
        usedMask[qci] = true;
      }
      finalCustomer.matched = customerMatch.matched;
      finalCustomer.candidates = customerMatch.candidates;
      finalCustomer.spokenName = customerMatch.spokenName;
      if (customerMatch.candidates.length > 1) {
        needs.push("customer");
      }
    } else if (!skipCustomerIntents[intent]) {
      if (customerMatch.startIdx !== -1) {
        for (var ci = customerMatch.startIdx; ci < customerMatch.endIdx; ci++) {
          usedMask[ci] = true;
        }
        finalCustomer.matched = customerMatch.matched;
        finalCustomer.candidates = customerMatch.candidates;
        finalCustomer.spokenName = customerMatch.spokenName;

        if (customerMatch.candidates.length > 1) {
          needs.push("customer");
        }
      } else if (
        newCustomerCand &&
        (intent === "udhaar" ||
          intent === "payment" ||
          (intent === "unknown" && needs.indexOf("type") !== -1))
      ) {
        for (var nci = newCustomerCand.startIdx; nci < newCustomerCand.endIdx; nci++) {
          usedMask[nci] = true;
        }
        finalCustomer.matched = null;
        finalCustomer.candidates = [];
        finalCustomer.spokenName = newCustomerCand.name;
        newCustomerName = newCustomerCand.name;
        warnings.push("naya customer");
      } else if (intent === "udhaar" || intent === "payment") {
        needs.push("customer");
      }
    }

    // -------------------------------------------------------------------------
    // STEP 7: AMOUNTS, ITEMS & VALIDATION
    // -------------------------------------------------------------------------
    var itemsTotal = 0;
    var allRatesPositive = items.length > 0;
    var missingRateProduct = null;

    for (var itIdx = 0; itIdx < items.length; itIdx++) {
      var item = items[itIdx];
      if (item.rate === null || item.rate === undefined) {
        if (intent === "udhaar" || intent === "query_stock") {
          // Look up product.price
          for (var p = 0; p < products.length; p++) {
            if (products[p].id === item.productId) {
              item.rate = products[p].price;
              break;
            }
          }
          if (item.rate === null || item.rate === undefined) item.rate = 0;
        } else {
          // cash_sale (or other) with no spoken rate
          item.rate = 0;
          if (!missingRateProduct) {
            missingRateProduct = item;
          }
          if (needs.indexOf("rate") === -1) {
            needs.push("rate");
          }
        }
      }
      item.amount = item.qty * item.rate;
      itemsTotal += item.amount;
      if (item.rate <= 0) {
        allRatesPositive = false;
      }
      // Clean internal tokenIdx helper property
      delete item.tokenIdx;
    }

    var isSplitMismatch = false;
    var isItemsTotalMismatch = false;

    if (cashAmount > 0 && creditAmount > 0) {
      // Split transaction
      if (totalAmount > 0 && cashAmount + creditAmount !== totalAmount) {
        isSplitMismatch = true;
        if (needs.indexOf("amount") === -1) {
          needs.push("amount");
        }
      } else if (totalAmount === 0) {
        totalAmount = cashAmount + creditAmount;
      }
    } else if (intent === "udhaar") {
      if (!explicitTotalSpoken && totalAmount === 0 && items.length > 0) {
        totalAmount = itemsTotal;
      }
      if (cashAmount > 0 && totalAmount >= cashAmount) {
        creditAmount = totalAmount - cashAmount;
      } else {
        creditAmount = totalAmount;
        cashAmount = 0;
      }
    } else if (intent === "payment") {
      cashAmount = 0;
      creditAmount = 0;
    } else if (intent === "cash_sale") {
      if (!explicitTotalSpoken && totalAmount === 0 && items.length > 0) {
        totalAmount = itemsTotal;
      }
      cashAmount = totalAmount;
      creditAmount = 0;
    }

    // Total Override Rule: explicit user override suppresses mismatch without altering parsed items
    var totalOverridden = false;
    if (overrideTotalAmount !== null && overrideTotalAmount > 0) {
      totalAmount = overrideTotalAmount;
      totalOverridden = true;
      if (intent === "udhaar") {
        creditAmount = totalAmount;
        cashAmount = 0;
      } else if (intent === "cash_sale") {
        cashAmount = totalAmount;
        creditAmount = 0;
      }
      isSplitMismatch = false;
      isItemsTotalMismatch = false;
      needs = [];
      question = null;
      var itemsValDisplay =
        Math.abs(itemsTotal - Math.round(itemsTotal)) < 1e-9
          ? Math.round(itemsTotal)
          : itemsTotal;
      warnings.push("total overridden by user (items ₹" + itemsValDisplay + ")");
    }

    // Total mismatch check (items vs explicitly spoken total)
    if (
      !totalOverridden &&
      items.length > 0 &&
      allRatesPositive &&
      explicitTotalSpoken &&
      totalAmount > 0 &&
      itemsTotal !== totalAmount
    ) {
      isItemsTotalMismatch = true;
      if (needs.indexOf("amount") === -1) {
        needs.push("amount");
      }
    }

    // Zero / negative amount check for transactional intents
    var isTransactional = intent === "udhaar" || intent === "payment" || intent === "cash_sale";
    var rateMissing = needs.indexOf("rate") !== -1;
    if (isTransactional) {
      if (invalidAmountSpoken || (totalAmount <= 0 && !rateMissing)) {
        if (needs.indexOf("amount") === -1) {
          needs.push("amount");
        }
        if (warnings.indexOf("amount invalid") === -1) {
          warnings.push("amount invalid");
        }
      }
    }

    // -------------------------------------------------------------------------
    // STEP 8: QUESTION PRIORITY (Ask at most ONE question)
    // -------------------------------------------------------------------------
    if (isSplitMismatch) {
      question =
        "Cash aur udhaar ka total ₹" +
        Math.round(totalAmount) +
        " nahi ho raha. Sahi amount boliye.";
    } else if (isItemsTotalMismatch) {
      question =
        "Items ka total ₹" +
        Math.round(itemsTotal) +
        " hai, aapne ₹" +
        Math.round(totalAmount) +
        " bola. Sahi total kaunsa hai?";
    } else if (needs.indexOf("customer") !== -1) {
      if (finalCustomer.candidates.length > 1) {
        question =
          "Kaun sa " +
          finalCustomer.spokenName +
          "? " +
          finalCustomer.candidates
            .map(function (c) {
              return c.name;
            })
            .join(" ya ") +
          "?";
      } else {
        question = "Customer ka naam kya hai?";
      }
    } else if (needs.indexOf("type") !== -1) {
      question = "Udhaar ya payment?";
    } else if (needs.indexOf("amount") !== -1) {
      question = "Sahi amount kitna hai?";
    } else if (needs.indexOf("rate") !== -1 && missingRateProduct) {
      question = missingRateProduct.name + " ka rate kitna hai?";
    }

    // -------------------------------------------------------------------------
    // STEP 9: CONFIDENCE SCORING
    // -------------------------------------------------------------------------
    var unrecognizedCount = 0;
    for (var k = 0; k < tokens.length; k++) {
      if (usedMask[k] || tokens[k].isSeparator) continue;
      var tk = tokens[k].text;
      if (FILLER_PARTICLES[tk] || RESERVED_KEYWORDS[tk]) continue;
      unrecognizedCount++;
    }

    var confidence = 1.0 - unrecognizedCount * 0.1 - (newCustomerName ? 0.1 : 0);
    confidence = Math.max(0.0, Math.min(1.0, Math.round(confidence * 100) / 100));

    return {
      intent: intent,
      customer: finalCustomer,
      newCustomerName: newCustomerName,
      items: items,
      itemsTotal: itemsTotal,
      totalAmount: totalAmount,
      totalOverridden: totalOverridden,
      cashAmount: cashAmount,
      creditAmount: creditAmount,
      needs: needs,
      question: question,
      confidence: confidence,
      warnings: warnings,
      normalizedText: normalizedText
    };
  }

  global.VV_Parser = {
    parseCommand: parseCommand,
    phoneticKey: phoneticKey
  };
})(window);

/**
 * Vyapar Vaani - UI Controller & Voice/Ledger Wiring
 *
 * Pure vanilla JavaScript (no ES6 modules, no external libraries).
 * Exposes window.VV_App.
 */
(function (global) {
  "use strict";

  var QUERY_INTENTS = {
    query_balance: true,
    query_stock: true,
    query_collections: true,
    query_summary: true
  };

  var CONFIRM_WORDS = {
    haan: true,
    haa: true,
    han: true,
    ha: true,
    ok: true,
    okay: true,
    yes: true,
    nahi: true,
    nahin: true,
    nai: true,
    no: true,
    galat: true,
    "theek hai": true,
    "thik hai": true,
    "sahi hai": true,
    "shi hai": true,
    "sai hai": true,
    "हाँ": true,
    "हां": true,
    "नहीं": true,
    "नही": true,
    "गलत": true,
    "ठीक है": true,
    "सही है": true
  };

  var els = {};
  var activeTab = "home";
  var lastFinalText = "";
  var questionSourceText = "";
  var collectedUtterances = [];

  function $(id) {
    return document.getElementById(id);
  }

  function escapeHtml(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function formatNumber(val) {
    if (typeof val !== "number" || !isFinite(val)) return "0";
    if (Math.abs(val - Math.round(val)) < 1e-9) {
      return String(Math.round(val));
    }
    return String(Math.round(val * 100) / 100);
  }

  function formatRupees(val) {
    var num = typeof val === "number" && isFinite(val) ? val : 0;
    if (num < 0) {
      return "-₹" + formatNumber(Math.abs(num));
    }
    return "₹" + formatNumber(num);
  }

  function isConfirmationText(text) {
    var cleaned = String(text == null ? "" : text)
      .toLowerCase()
      .replace(/[?!।.,\-"'():;\/\\]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    return Boolean(CONFIRM_WORDS[cleaned]);
  }

  function filterNonConfirmationUtterances(list) {
    var out = [];
    if (!Array.isArray(list)) return out;
    for (var i = 0; i < list.length; i++) {
      var item = String(list[i] == null ? "" : list[i]).trim();
      if (item && !isConfirmationText(item)) {
        out.push(item);
      }
    }
    return out;
  }

  function isCompleteDraft(parsed) {
    if (!parsed) return false;
    var isTx =
      parsed.intent === "udhaar" ||
      parsed.intent === "payment" ||
      parsed.intent === "cash_sale";
    if (!isTx) return false;
    var hasNeeds = Array.isArray(parsed.needs) && parsed.needs.length > 0;
    if (hasNeeds || parsed.question !== null) return false;
    if (parsed.intent !== "cash_sale" && !(parsed.customer && parsed.customer.matched)) {
      return false;
    }
    return typeof parsed.totalAmount === "number" && parsed.totalAmount > 0;
  }

  function setStatusBanner(kind, message) {
    if (!els.feedbackBanner) return;
    if (!message) {
      els.feedbackBanner.hidden = true;
      els.feedbackBanner.textContent = "";
      els.feedbackBanner.className = "banner";
      return;
    }
    els.feedbackBanner.hidden = false;
    els.feedbackBanner.className = "banner banner-" + kind;
    els.feedbackBanner.textContent = message;
  }

  function setFailureNote(count) {
    if (!els.failureNote) return;
    if (!count || count <= 0) {
      els.failureNote.hidden = true;
      els.failureNote.textContent = "";
      return;
    }
    els.failureNote.hidden = false;
    els.failureNote.textContent = "Voice attempt failed: " + count;
  }

  function updateStatePill(state) {
    if (!els.statePill || !els.micBtn) return;
    var labelMap = {
      idle: "Idle",
      listening: "Listening",
      speaking: "Speaking",
      processing: "Processing"
    };
    var s = labelMap[state] ? state : "idle";
    els.statePill.textContent = labelMap[s];
    els.statePill.className = "state-pill state-" + s;

    if (s === "listening") {
      els.micBtn.classList.add("is-listening");
    } else {
      els.micBtn.classList.remove("is-listening");
    }
  }

  function setTranscriptDisplay(text, isInterim) {
    if (!els.transcriptBox) return;
    var value = String(text == null ? "" : text).trim();
    if (!value) {
      els.transcriptBox.textContent = "Tap mic or type below...";
      els.transcriptBox.className = "transcript-box is-placeholder";
      return;
    }
    els.transcriptBox.textContent = value;
    els.transcriptBox.className = isInterim
      ? "transcript-box is-interim"
      : "transcript-box is-final";
  }

  function hideQuestionBanner() {
    if (!els.questionBanner || !els.questionText || !els.questionHelpers) return;
    els.questionBanner.hidden = true;
    els.questionText.textContent = "";
    els.questionHelpers.innerHTML = "";
  }

  function escapeRegex(str) {
    return String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function replaceSpokenName(sourceText, spokenName, fullName) {
    var src = String(sourceText || "").trim();
    if (!src) return fullName;

    if (spokenName) {
      var re = new RegExp(escapeRegex(spokenName), "i");
      if (re.test(src)) {
        return src.replace(re, fullName);
      }

      if (global.VV_Parser && typeof global.VV_Parser.phoneticKey === "function") {
        var spokenParts = spokenName.trim().split(/\s+/);
        var spokenFirstKey = global.VV_Parser.phoneticKey(spokenParts[0]);
        var words = src.split(/(\s+)/);
        var replaced = false;
        for (var i = 0; i < words.length; i++) {
          if (/^\s+$/.test(words[i])) continue;
          var cleanWord = words[i].replace(/[?!।.,\-"'():;\/\\]/g, "");
          if (cleanWord && global.VV_Parser.phoneticKey(cleanWord) === spokenFirstKey) {
            words[i] = fullName;
            replaced = true;
            break;
          }
        }
        if (replaced) {
          return words.join("");
        }
      }
    }

    return fullName + " " + src;
  }

  function addHelperButton(label, sentenceToSend) {
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "helper-btn";
    btn.textContent = label;
    btn.addEventListener("click", function () {
      hideQuestionBanner();
      setTranscriptDisplay(sentenceToSend, false);
      global.VV_Speech.handleTypedInput(sentenceToSend);
    });
    els.questionHelpers.appendChild(btn);
  }

  function showQuestionBanner(questionText, parsed) {
    if (!els.questionBanner || !els.questionText || !els.questionHelpers) return;
    hideConfirmCard();
    els.questionText.textContent = questionText;
    els.questionHelpers.innerHTML = "";

    var cands =
      parsed &&
      parsed.customer &&
      Array.isArray(parsed.customer.candidates)
        ? parsed.customer.candidates
        : [];

    if (cands.length > 1) {
      var spokenName = parsed.customer.spokenName || "";
      for (var i = 0; i < cands.length; i++) {
        var fullSentence = replaceSpokenName(questionSourceText, spokenName, cands[i].name);
        addHelperButton(cands[i].name, fullSentence);
      }
    } else if (questionText === "Customer ka naam kya hai?") {
      var customers = global.VV_Store.getCustomers();
      for (var j = 0; j < customers.length; j++) {
        var prefixedSentence = (customers[j].name + " " + questionSourceText).trim();
        addHelperButton(customers[j].name, prefixedSentence);
      }
    } else if (questionText === "Udhaar ya payment?") {
      var custName =
        (parsed && parsed.customer && parsed.customer.matched && parsed.customer.matched.name) ||
        (parsed && parsed.customer && parsed.customer.spokenName) ||
        "";
      var amt = formatNumber(parsed ? parsed.totalAmount : 0);
      addHelperButton("Udhaar", (custName + " ko " + amt + " rupaye udhaar").trim());
      addHelperButton("Payment", (custName + " ne " + amt + " rupaye diye").trim());
    }

    els.questionBanner.hidden = false;
  }

  function hideConfirmCard() {
    if (!els.confirmCard) return;
    els.confirmCard.hidden = true;
    if (els.confirmBtn) {
      els.confirmBtn.disabled = false;
    }
  }

  function showConfirmCard(draft) {
    if (!els.confirmCard || !draft) return;
    hideQuestionBanner();

    var typeMeta = {
      udhaar: { label: "Udhaar", cls: "badge-udhaar" },
      payment: { label: "Payment", cls: "badge-payment" },
      cash_sale: { label: "Sale", cls: "badge-sale" }
    };
    var meta = typeMeta[draft.intent] || { label: draft.intent, cls: "badge-udhaar" };

    els.confirmTypeBadge.textContent = meta.label;
    els.confirmTypeBadge.className = "badge " + meta.cls;

    if (draft.intent === "cash_sale") {
      els.confirmCustomer.textContent = "Cash sale";
    } else {
      var custName =
        (draft.customer && draft.customer.matched && draft.customer.matched.name) ||
        (draft.customer && draft.customer.spokenName) ||
        "Customer";
      els.confirmCustomer.textContent = custName;
    }

    var items = Array.isArray(draft.items) ? draft.items : [];
    els.confirmItems.innerHTML = "";
    if (items.length > 0) {
      els.confirmItems.hidden = false;
      for (var i = 0; i < items.length; i++) {
        var it = items[i];
        var li = document.createElement("li");
        var desc = formatNumber(it.qty) + " " + it.unit + " " + it.name;
        var priceText = it.rate > 0 ? " @ " + formatRupees(it.rate) : "";
        var amtText = it.amount > 0 ? formatRupees(it.amount) : "";
        li.innerHTML =
          "<span>" + escapeHtml(desc + priceText) + "</span>" +
          "<span>" + escapeHtml(amtText) + "</span>";
        els.confirmItems.appendChild(li);
      }
    } else {
      els.confirmItems.hidden = true;
    }

    els.confirmAmount.textContent = formatRupees(draft.totalAmount);

    if (draft.cashAmount > 0 && draft.creditAmount > 0) {
      els.confirmSplit.hidden = false;
      els.confirmSplit.textContent =
        "Nakad: " + formatRupees(draft.cashAmount) + " | Udhaar: " + formatRupees(draft.creditAmount);
    } else {
      els.confirmSplit.hidden = true;
      els.confirmSplit.textContent = "";
    }

    var warnings = Array.isArray(draft.warnings) ? draft.warnings : [];
    els.confirmWarnings.innerHTML = "";
    if (warnings.length > 0) {
      els.confirmWarnings.hidden = false;
      for (var w = 0; w < warnings.length; w++) {
        var chip = document.createElement("span");
        chip.className = "warning-chip";
        chip.textContent = warnings[w];
        els.confirmWarnings.appendChild(chip);
      }
    } else {
      els.confirmWarnings.hidden = true;
    }

    els.confirmBtn.disabled = false;
    els.confirmCard.hidden = false;
  }

  function renderQuickCommands() {
    if (!els.quickChips || !global.VV_Seed || !Array.isArray(global.VV_Seed.quickCommands)) return;
    els.quickChips.innerHTML = "";
    var list = global.VV_Seed.quickCommands;
    for (var i = 0; i < list.length; i++) {
      (function (cmd) {
        var btn = document.createElement("button");
        btn.type = "button";
        btn.className = "quick-chip";
        btn.textContent = cmd.label;
        btn.title = cmd.text;
        btn.addEventListener("click", function () {
          setTranscriptDisplay(cmd.text, false);
          global.VV_Speech.handleTypedInput(cmd.text);
        });
        els.quickChips.appendChild(btn);
      })(list[i]);
    }
  }

  function formatTxTime(isoString) {
    var d = new Date(isoString);
    if (isNaN(d.getTime())) return "";
    try {
      return d.toLocaleString("en-IN", {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit"
      });
    } catch (e) {
      return d.toISOString().slice(0, 16).replace("T", " ");
    }
  }

  function renderLedger() {
    if (!els.totalUdhaarValue || !els.customerList || !els.recentList) return;

    var totalUdhaar = global.VV_Store.getTotalUdhaar();
    els.totalUdhaarValue.textContent = formatRupees(totalUdhaar);

    var customers = global.VV_Store.getCustomers();
    var customerNameMap = {};
    els.customerList.innerHTML = "";

    for (var i = 0; i < customers.length; i++) {
      var c = customers[i];
      customerNameMap[c.id] = c.name;

      var row = document.createElement("div");
      row.className = "customer-row";

      var badgeCls =
        c.status === "Settled"
          ? "status-settled"
          : (c.status === "Advance" ? "status-advance" : "status-pending");

      row.innerHTML =
        '<div class="customer-info">' +
          '<span class="customer-name">' + escapeHtml(c.name) + "</span>" +
          '<span class="status-badge ' + badgeCls + '">' + escapeHtml(c.status) + "</span>" +
        "</div>" +
        '<div class="customer-balance">' + escapeHtml(formatRupees(c.balance)) + "</div>";

      els.customerList.appendChild(row);
    }

    var transactions = global.VV_Store.getTransactions();
    els.recentList.innerHTML = "";

    if (transactions.length === 0) {
      var empty = document.createElement("div");
      empty.className = "empty-note";
      empty.textContent = "Abhi koi entry nahi hai.";
      els.recentList.appendChild(empty);
      return;
    }

    var txTypeMeta = {
      udhaar: { label: "Udhaar", cls: "badge-udhaar" },
      payment: { label: "Payment", cls: "badge-payment" },
      sale: { label: "Sale", cls: "badge-sale" }
    };

    for (var t = 0; t < transactions.length; t++) {
      var tx = transactions[t];
      var meta = txTypeMeta[tx.type] || { label: tx.type, cls: "badge-udhaar" };
      var who = tx.customerId ? (customerNameMap[tx.customerId] || "Customer") : "Cash sale";
      var warnText =
        Array.isArray(tx.warnings) && tx.warnings.length > 0
          ? tx.warnings.join(" • ")
          : "";

      var itemEl = document.createElement("div");
      itemEl.className = "recent-row";
      itemEl.innerHTML =
        '<div class="recent-main">' +
          '<div class="recent-top">' +
            '<span class="badge ' + meta.cls + '">' + escapeHtml(meta.label) + "</span>" +
            '<span class="recent-who">' + escapeHtml(who) + "</span>" +
            '<span class="recent-amount">' + escapeHtml(formatRupees(tx.totalAmount)) + "</span>" +
          "</div>" +
          '<div class="recent-meta">' +
            '<span class="recent-time">' + escapeHtml(formatTxTime(tx.datetime)) + "</span>" +
            (warnText ? '<span class="recent-warnings">' + escapeHtml(warnText) + "</span>" : "") +
          "</div>" +
        "</div>";

      els.recentList.appendChild(itemEl);
    }
  }

  function switchTab(tabName) {
    activeTab = tabName === "ledger" ? "ledger" : "home";
    var isHome = activeTab === "home";
    els.homeView.hidden = !isHome;
    els.ledgerView.hidden = isHome;
    els.tabHome.classList.toggle("is-active", isHome);
    els.tabLedger.classList.toggle("is-active", !isHome);
    if (!isHome) {
      renderLedger();
    }
  }

  function handleTypedSubmit() {
    var val = els.typedInput.value.trim();
    if (!val) return;
    els.typedInput.value = "";
    setTranscriptDisplay(val, false);
    global.VV_Speech.handleTypedInput(val);
  }

  function initSpeech() {
    global.VV_Speech.init({
      getContext: global.VV_Store.getContext,
      dryRun: false,

      onState: function (newState) {
        updateStatePill(newState);
      },

      onInterim: function (transcript) {
        setTranscriptDisplay(transcript, true);
      },

      onFinal: function (text) {
        lastFinalText = String(text == null ? "" : text).trim();
        setTranscriptDisplay(lastFinalText, false);
        setFailureNote(0);
      },

      onParsed: function (parsed) {
        if (!parsed) return;

        if (parsed.intent === "undo" || QUERY_INTENTS[parsed.intent]) {
          hideQuestionBanner();
          setStatusBanner("neutral", "Yeh feature agle block mein aayega.");
          return;
        }

        if (isCompleteDraft(parsed)) {
          var fromParsed = filterNonConfirmationUtterances(parsed.transcripts);
          if (fromParsed.length > 0) {
            collectedUtterances = fromParsed;
          } else if (lastFinalText && !isConfirmationText(lastFinalText)) {
            collectedUtterances = [lastFinalText];
          } else {
            collectedUtterances = [];
          }
          setStatusBanner("", "");
          showConfirmCard(parsed);
        }
      },

      onReadback: function () {},

      onQuestion: function (questionText, parsed) {
        questionSourceText = lastFinalText || questionSourceText;
        setStatusBanner("", "");
        showQuestionBanner(questionText, parsed);
      },

      onSpeak: function () {},

      onConfirm: function (draft) {
        var result = global.VV_Store.saveConfirmed(draft, collectedUtterances);
        collectedUtterances = [];
        questionSourceText = "";
        hideConfirmCard();
        hideQuestionBanner();

        if (result && result.ok) {
          var msg = result.message;
          if (Array.isArray(result.warnings) && result.warnings.length > 0) {
            msg += " (" + result.warnings.join(", ") + ")";
          }
          setStatusBanner("success", msg);
          renderLedger();
          global.VV_Speech.speak(result.message, { autoRelisten: false });
        } else {
          setStatusBanner("error", (result && result.error) || "Save nahi ho saka.");
        }
      },

      onReject: function () {
        if (els.confirmBtn) {
          els.confirmBtn.disabled = false;
        }
        setStatusBanner("neutral", "Kya galat hai? Dobara boliye ya type karein.");
      },

      onUndo: function () {
        hideQuestionBanner();
        setStatusBanner("neutral", "Yeh feature agle block mein aayega.");
      },

      onManualFallback: function () {
        setStatusBanner("neutral", "Voice samajh nahi aaya. Neeche type karein.");
        if (els.typedInput) {
          els.typedInput.focus();
        }
      },

      onError: function (msg) {
        setStatusBanner("error", msg);
      },

      onFailure: function (count) {
        setFailureNote(count);
      },

      onTiming: function () {}
    });
  }

  function bindEvents() {
    els.tabHome.addEventListener("click", function () {
      switchTab("home");
    });

    els.tabLedger.addEventListener("click", function () {
      switchTab("ledger");
    });

    els.micBtn.addEventListener("click", function () {
      setStatusBanner("", "");
      global.VV_Speech.toggleMic();
    });

    els.confirmBtn.addEventListener("click", function () {
      els.confirmBtn.disabled = true;
      global.VV_Speech.handleTypedInput("haan");
    });

    els.confirmRejectBtn.addEventListener("click", function () {
      global.VV_Speech.handleTypedInput("nahi");
    });

    els.sendBtn.addEventListener("click", function () {
      handleTypedSubmit();
    });

    els.typedInput.addEventListener("keydown", function (e) {
      if (e.key === "Enter") {
        e.preventDefault();
        handleTypedSubmit();
      }
    });

    els.haanBtn.addEventListener("click", function () {
      global.VV_Speech.handleTypedInput("haan");
    });

    els.nahiBtn.addEventListener("click", function () {
      global.VV_Speech.handleTypedInput("nahi");
    });

    els.resetDemoBtn.addEventListener("click", function () {
      if (!global.confirm("Reset demo data? All saved transactions will be cleared.")) {
        return;
      }
      global.VV_Store.resetDemoData();
      global.VV_Speech.reset();
      lastFinalText = "";
      questionSourceText = "";
      collectedUtterances = [];
      hideQuestionBanner();
      hideConfirmCard();
      setStatusBanner("", "");
      setFailureNote(0);
      setTranscriptDisplay("", false);
      renderLedger();
    });
  }

  function cacheDom() {
    els.statePill = $("state-pill");
    els.homeView = $("home-view");
    els.ledgerView = $("ledger-view");
    els.transcriptBox = $("transcript-box");
    els.micBtn = $("mic-btn");
    els.questionBanner = $("question-banner");
    els.questionText = $("question-text");
    els.questionHelpers = $("question-helpers");
    els.confirmCard = $("confirm-card");
    els.confirmTypeBadge = $("confirm-type-badge");
    els.confirmCustomer = $("confirm-customer");
    els.confirmItems = $("confirm-items");
    els.confirmAmount = $("confirm-amount");
    els.confirmSplit = $("confirm-split");
    els.confirmWarnings = $("confirm-warnings");
    els.confirmBtn = $("confirm-btn");
    els.confirmRejectBtn = $("confirm-reject-btn");
    els.feedbackBanner = $("feedback-banner");
    els.failureNote = $("failure-note");
    els.typedInput = $("typed-input");
    els.sendBtn = $("send-btn");
    els.haanBtn = $("haan-btn");
    els.nahiBtn = $("nahi-btn");
    els.quickChips = $("quick-chips");
    els.totalUdhaarValue = $("total-udhaar-value");
    els.customerList = $("customer-list");
    els.recentList = $("recent-list");
    els.resetDemoBtn = $("reset-demo-btn");
    els.tabHome = $("tab-home");
    els.tabLedger = $("tab-ledger");
  }

  function init() {
    cacheDom();
    global.VV_Store.init();
    initSpeech();
    renderQuickCommands();
    renderLedger();
    bindEvents();
    updateStatePill(global.VV_Speech.getState());
    setTranscriptDisplay("", false);
  }

  global.VV_App = {
    init: init,
    switchTab: switchTab,
    renderLedger: renderLedger
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})(window);

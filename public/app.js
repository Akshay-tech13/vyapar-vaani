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

  var IDLE_PROMPT_MS = 15000;
  var OWNER_PROFILE_STORAGE_KEY = "vv_owner_profile_v1";
  var OWNER_PROFILE_DEFAULTS = {
    shopName: "Meri Dukaan",
    ownerName: "",
    mobile: ""
  };

  var els = {};
  var activeTab = "home";
  var lastFinalText = "";
  var questionSourceText = "";
  var collectedUtterances = [];
  var lastConfirmDraft = null;

  var isEditMode = false;
  var editOriginalDraft = null;
  var editDraft = null;
  var editUtterances = [];
  var editIsSplit = false;
  var editTotalManuallyEdited = false;

  var idleTimer = null;
  var answerCardEl = null;
  var isUndoMode = false;
  var undoCardEl = null;
  var lastQuestionText = "";
  var lastQuestionParsed = null;
  var manualType = "udhaar";
  var manualRows = [{ productId: "", qty: "", rate: "" }];
  var historyFilter = "all";
  var expandedCustomerIds = {};
  var historyItemsExpanded = false;
  var manualAddItemCtrl = null;
  var historyAddItemCtrl = null;
  var ownerSheetLastFocusEl = null;
  var ownerSaveStatusTimer = null;
  var sessionDukaanId = "";
  var listeningTimerId = null;
  var listeningSeconds = 0;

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

  function round2(val) {
    var num = typeof val === "number" ? val : parseFloat(val);
    if (!isFinite(num)) return 0;
    return Math.round((num + (num >= 0 ? 1e-12 : -1e-12)) * 100) / 100;
  }

  function formatNumber(val) {
    if (typeof val !== "number" || !isFinite(val)) return "0";
    var rounded = round2(val);
    if (rounded === 0) return "0";
    if (Math.abs(rounded - Math.round(rounded)) < 1e-9) {
      var whole = Math.round(rounded);
      return whole === 0 ? "0" : String(whole);
    }
    return String(rounded);
  }

  function formatRupees(val) {
    var num = round2(typeof val === "number" && isFinite(val) ? val : 0);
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
    var hasMatchedCust = Boolean(parsed.customer && parsed.customer.matched);
    var hasNewCust = typeof parsed.newCustomerName === "string" && parsed.newCustomerName.trim().length > 0;
    if (parsed.intent !== "cash_sale" && !hasMatchedCust && !hasNewCust) {
      return false;
    }
    return typeof parsed.totalAmount === "number" && parsed.totalAmount > 0;
  }

  function setStatusBanner(kind, message, udhaarTxId) {
    if (!els.feedbackBanner) return;
    var textTarget = els.feedbackBannerText || els.feedbackBanner;
    if (!message) {
      els.feedbackBanner.hidden = true;
      textTarget.textContent = "";
      els.feedbackBanner.className = "banner";
      if (global.VV_ProofUI) {
        global.VV_ProofUI.syncHomeVerifyButton(null);
      }
      return;
    }
    els.feedbackBanner.hidden = false;
    els.feedbackBanner.className = "banner banner-" + kind;
    textTarget.textContent = message;
    if (global.VV_ProofUI) {
      var nextTxId = kind === "success" ? (udhaarTxId !== undefined ? udhaarTxId : null) : null;
      global.VV_ProofUI.syncHomeVerifyButton(nextTxId);
    }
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

  function clearIdlePrompt() {
    if (idleTimer !== null) {
      clearTimeout(idleTimer);
      idleTimer = null;
    }
    if (els.confirmCard) {
      els.confirmCard.classList.remove("is-idle-warning");
    }
    if (els.confirmIdlePrompt) {
      els.confirmIdlePrompt.hidden = true;
    }
  }

  function startIdlePrompt() {
    clearIdlePrompt();
    if (isEditMode || !els.confirmCard || els.confirmCard.hidden) return;
    idleTimer = setTimeout(function () {
      idleTimer = null;
      if (isEditMode || !els.confirmCard || els.confirmCard.hidden || els.confirmReadonly.hidden) {
        return;
      }
      els.confirmCard.classList.add("is-idle-warning");
      if (els.confirmIdlePrompt) {
        els.confirmIdlePrompt.hidden = false;
      }
    }, IDLE_PROMPT_MS);
  }

  function setHomeInputsDisabled(disabled) {
    var flag = Boolean(disabled);
    if (els.micBtn) els.micBtn.disabled = flag;
    if (els.typedInput) els.typedInput.disabled = flag;
    if (els.sendBtn) els.sendBtn.disabled = flag;
    if (els.openManualBtn) els.openManualBtn.disabled = flag;
    if (els.quickChips) {
      var chips = els.quickChips.querySelectorAll("button.quick-chip");
      for (var i = 0; i < chips.length; i++) {
        chips[i].disabled = flag;
      }
    }
  }

  function hideQuestionBanner() {
    lastQuestionText = "";
    lastQuestionParsed = null;
    if (!els.questionBanner || !els.questionText || !els.questionHelpers) return;
    els.questionBanner.hidden = true;
    els.questionText.textContent = "";
    els.questionHelpers.innerHTML = "";
  }

  function isConfirmCardVisible() {
    return Boolean(
      els.confirmCard &&
      !els.confirmCard.hidden &&
      !isEditMode &&
      els.confirmReadonly &&
      !els.confirmReadonly.hidden
    );
  }

  function hideAnswerCard() {
    if (answerCardEl && answerCardEl.parentNode) {
      answerCardEl.parentNode.removeChild(answerCardEl);
    }
    answerCardEl = null;
  }

  function showAnswerCard(text, buildExtra) {
    hideAnswerCard();
    if (!els.homeView) return;

    var card = document.createElement("div");
    card.className = "answer-card";
    card.setAttribute("role", "status");
    card.setAttribute("aria-live", "polite");

    var head = document.createElement("div");
    head.className = "answer-card-head";

    var label = document.createElement("span");
    label.className = "answer-label";
    label.textContent = "Jawab";

    var closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "answer-close-btn";
    closeBtn.setAttribute("aria-label", "Jawab band karein");
    closeBtn.textContent = "×";
    closeBtn.addEventListener("click", function () {
      if (isEditMode || isUndoMode) return;
      if (isConfirmCardVisible()) {
        setStatusBanner("neutral", "Pehle current entry confirm ya cancel karein.");
        return;
      }
      hideAnswerCard();
    });

    head.appendChild(label);
    head.appendChild(closeBtn);
    card.appendChild(head);

    var body = document.createElement("div");
    body.className = "answer-text";
    body.textContent = text;
    card.appendChild(body);

    if (typeof buildExtra === "function") {
      buildExtra(card);
    }

    if (els.feedbackBanner && els.feedbackBanner.parentNode === els.homeView) {
      els.homeView.insertBefore(card, els.feedbackBanner);
    } else {
      els.homeView.appendChild(card);
    }
    answerCardEl = card;
  }

  function closeUndoCard() {
    if (undoCardEl && undoCardEl.parentNode) {
      undoCardEl.parentNode.removeChild(undoCardEl);
    }
    undoCardEl = null;
    isUndoMode = false;
    setHomeInputsDisabled(false);
    updateStatePill(global.VV_Speech.getState());
  }

  function handleUndoCommand() {
    if (isEditMode || isUndoMode) return;
    if (isConfirmCardVisible()) {
      setStatusBanner("neutral", "Pehle current entry confirm ya cancel karein.");
      return;
    }

    clearIdlePrompt();
    hideAnswerCard();
    hideQuestionBanner();
    closeManualForm();
    setStatusBanner("", "");

    var txs = global.VV_Store.getTransactions().slice().reverse();
    var eventsByTxId = {};
    for (var i = 0; i < txs.length; i++) {
      eventsByTxId[txs[i].id] = global.VV_Store.getProofEvents(txs[i].id);
    }

    var target = global.VV_Query.undoTarget(txs, eventsByTxId);
    if (!target.ok) {
      setStatusBanner("neutral", target.message);
      global.VV_Speech.speak(target.message, { autoRelisten: false });
      return;
    }

    var tx = target.tx;
    var who = "Cash sale";
    if (tx.customerId) {
      var customers = global.VV_Store.getCustomers();
      who = "Customer";
      for (var c = 0; c < customers.length; c++) {
        if (customers[c].id === tx.customerId) {
          who = customers[c].name;
          break;
        }
      }
    }

    var typeMap = {
      udhaar: "Udhaar",
      payment: "Payment",
      sale: "Cash Sale"
    };
    var typeLabel = typeMap[tx.type] || tx.type;
    var amtText = "₹" + global.VV_Query.formatAmount(tx.totalAmount);
    var timeText = formatTxTime(tx.datetime);
    var promptText = "Ye entry hataein? " + who + " " + amtText + " " + typeLabel + " (" + timeText + ")";

    global.VV_Speech.stopListening();
    global.VV_Speech.cancelSpeech();
    global.VV_Speech.clearDraft();

    isUndoMode = true;
    setHomeInputsDisabled(true);
    updateStatePill("idle");

    var card = document.createElement("div");
    card.className = "undo-card";
    card.setAttribute("role", "region");
    card.setAttribute("aria-live", "polite");

    var msgEl = document.createElement("div");
    msgEl.className = "undo-prompt-text";
    msgEl.textContent = promptText;
    card.appendChild(msgEl);

    var actionsEl = document.createElement("div");
    actionsEl.className = "confirm-actions";

    var yesBtn = document.createElement("button");
    yesBtn.type = "button";
    yesBtn.className = "btn btn-primary btn-confirm";
    yesBtn.textContent = "Haan, hatao";

    var noBtn = document.createElement("button");
    noBtn.type = "button";
    noBtn.className = "btn btn-outline btn-reject";
    noBtn.textContent = "Rehne do";

    yesBtn.addEventListener("click", function () {
      yesBtn.disabled = true;
      noBtn.disabled = true;
      var res = global.VV_Store.reverseTransaction(tx.id);
      closeUndoCard();
      if (res && res.ok) {
        setStatusBanner("success", "Entry hata di gayi.", null);
        renderLedger();
        renderHistory();
        global.VV_Speech.speak("Entry hata di gayi.", { autoRelisten: false });
      } else {
        setStatusBanner("error", (res && res.error) || "Entry hata nahi sakte.");
      }
    });

    noBtn.addEventListener("click", function () {
      closeUndoCard();
      setStatusBanner("", "");
    });

    actionsEl.appendChild(yesBtn);
    actionsEl.appendChild(noBtn);
    card.appendChild(actionsEl);

    if (els.feedbackBanner && els.feedbackBanner.parentNode === els.homeView) {
      els.homeView.insertBefore(card, els.feedbackBanner);
    } else {
      els.homeView.appendChild(card);
    }
    undoCardEl = card;
  }

  function isBlockedByConfirmCardForText(text) {
    if (!isConfirmCardVisible() || !global.VV_Parser || !global.VV_Store) return false;
    var parsed = global.VV_Parser.parseCommand(text, global.VV_Store.getContext());
    if (parsed && (parsed.intent === "undo" || QUERY_INTENTS[parsed.intent])) {
      setStatusBanner("neutral", "Pehle current entry confirm ya cancel karein.");
      return true;
    }
    return false;
  }

  function handleQueryResult(parsed) {
    if (!parsed || !global.VV_Query) return;
    if ((Array.isArray(parsed.needs) && parsed.needs.length > 0) || parsed.question !== null) {
      return;
    }

    clearIdlePrompt();
    hideQuestionBanner();
    closeManualForm();
    setStatusBanner("", "");

    var answerText = "";
    if (parsed.intent === "query_balance") {
      var matchedId =
        parsed.customer && parsed.customer.matched && parsed.customer.matched.id
          ? parsed.customer.matched.id
          : null;
      var foundCustomer = null;
      if (matchedId) {
        var customers = global.VV_Store.getCustomers();
        for (var i = 0; i < customers.length; i++) {
          if (customers[i].id === matchedId) {
            foundCustomer = customers[i];
            break;
          }
        }
      }
      answerText = foundCustomer
        ? global.VV_Query.balanceAnswer(foundCustomer.name, foundCustomer.balance)
        : "Customer ka naam samajh nahi aaya.";
      showAnswerCard(answerText);
      global.VV_Speech.speak(answerText, { autoRelisten: false });
      return;
    }

    if (parsed.intent === "query_stock") {
      var products = global.VV_Store.getProducts();
      var hasParsedItem = Array.isArray(parsed.items) && parsed.items.length > 0;
      if (!hasParsedItem) {
        var overview = global.VV_Query.stockOverview(products);
        showAnswerCard(overview.text, function (card) {
          if (!overview.rows || overview.rows.length === 0) return;
          var ul = document.createElement("ul");
          ul.className = "answer-collections-list";
          for (var r = 0; r < overview.rows.length; r++) {
            var row = overview.rows[r];
            var li = document.createElement("li");
            li.className = "answer-collections-row";

            var left = document.createElement("div");
            left.className = "answer-collections-left";
            var nameSpan = document.createElement("span");
            nameSpan.className = "answer-collections-name";
            nameSpan.textContent = row.name;
            left.appendChild(nameSpan);
            if (row.low) {
              var lowBadge = document.createElement("span");
              lowBadge.className = "badge proof-badge proof-badge-amber";
              lowBadge.textContent = "Kam stock";
              left.appendChild(lowBadge);
            }

            var right = document.createElement("div");
            right.className = "answer-collections-right";
            var qtySpan = document.createElement("span");
            qtySpan.className = "answer-collections-amount";
            qtySpan.textContent =
              global.VV_Query.formatAmount(row.stock) + (row.unit ? " " + row.unit : "");
            right.appendChild(qtySpan);

            li.appendChild(left);
            li.appendChild(right);
            ul.appendChild(li);
          }
          card.appendChild(ul);
        });
        global.VV_Speech.speak(overview.text, { autoRelisten: false });
        return;
      }

      var itemProdId = parsed.items[0].productId || null;
      var foundProd = null;
      if (itemProdId) {
        for (var p = 0; p < products.length; p++) {
          if (products[p].id === itemProdId) {
            foundProd = products[p];
            break;
          }
        }
      }
      answerText = global.VV_Query.stockAnswer(foundProd);
      showAnswerCard(answerText);
      global.VV_Speech.speak(answerText, { autoRelisten: false });
      return;
    }

    if (parsed.intent === "query_summary") {
      var txs = global.VV_Store.getTransactions().slice().reverse();
      var allProducts = global.VV_Store.getProducts();
      var disputedIds = [];
      for (var t = 0; t < txs.length; t++) {
        if (txs[t].type === "udhaar" && global.VV_Store.getProofStatus(txs[t].id) === "disputed") {
          disputedIds.push(txs[t].id);
        }
      }
      var summary = global.VV_Query.summaryFor(txs, allProducts, new Date(), disputedIds);
      showAnswerCard(summary.text);
      global.VV_Speech.speak(summary.text, { autoRelisten: false });
      return;
    }

    if (parsed.intent === "query_collections") {
      var colTxs = global.VV_Store.getTransactions().slice().reverse();
      var colCustomers = global.VV_Store.getCustomers();
      var colDisputedIds = [];
      for (var ct = 0; ct < colTxs.length; ct++) {
        if (colTxs[ct].type === "udhaar" && global.VV_Store.getProofStatus(colTxs[ct].id) === "disputed") {
          colDisputedIds.push(colTxs[ct].id);
        }
      }
      var col = global.VV_Query.collectionsFor(colTxs, colCustomers, new Date(), colDisputedIds, 5);
      if (col.rows.length === 0) {
        showAnswerCard(col.text);
      } else {
        showAnswerCard("Pending udhaar", function (card) {
          var ul = document.createElement("ul");
          ul.className = "answer-collections-list";
          for (var r = 0; r < col.rows.length; r++) {
            var row = col.rows[r];
            var li = document.createElement("li");
            li.className = "answer-collections-row";

            var left = document.createElement("div");
            left.className = "answer-collections-left";
            var nameSpan = document.createElement("span");
            nameSpan.className = "answer-collections-name";
            nameSpan.textContent = row.name;
            left.appendChild(nameSpan);
            if (row.disputed) {
              var dispBadge = document.createElement("span");
              dispBadge.className = "badge proof-badge proof-badge-amber";
              dispBadge.textContent = "Disputed";
              left.appendChild(dispBadge);
            }

            var right = document.createElement("div");
            right.className = "answer-collections-right";
            var amtSpan = document.createElement("span");
            amtSpan.className = "answer-collections-amount";
            amtSpan.textContent = "₹" + global.VV_Query.formatAmount(row.balance);
            var daysSpan = document.createElement("span");
            daysSpan.className = "answer-collections-days";
            daysSpan.textContent = row.days + " din";
            right.appendChild(amtSpan);
            right.appendChild(daysSpan);

            li.appendChild(left);
            li.appendChild(right);
            ul.appendChild(li);
          }
          card.appendChild(ul);

          if (col.more > 0) {
            var moreEl = document.createElement("div");
            moreEl.className = "answer-collections-more";
            moreEl.textContent = "Aur " + col.more + " customers pending hain.";
            card.appendChild(moreEl);
          }
        });
      }
      global.VV_Speech.speak(col.text, { autoRelisten: false });
    }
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

  function addHelperButton(label, sentenceToSend, extraClass) {
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = extraClass ? "helper-btn " + extraClass : "helper-btn";
    btn.textContent = label;
    btn.addEventListener("click", function () {
      if (isEditMode || isUndoMode) return;
      clearIdlePrompt();
      hideAnswerCard();
      hideQuestionBanner();
      setTranscriptDisplay(sentenceToSend, false);
      global.VV_Speech.handleTypedInput(sentenceToSend);
    });
    els.questionHelpers.appendChild(btn);
  }

  function appendSplitSummaryLine(container, labelText, valueText, extraClass) {
    var row = document.createElement("div");
    row.className = extraClass ? "split-helper-line " + extraClass : "split-helper-line";
    var lbl = document.createElement("span");
    lbl.className = "split-helper-label";
    lbl.textContent = labelText;
    var val = document.createElement("span");
    val.className = "split-helper-val";
    val.textContent = valueText;
    row.appendChild(lbl);
    row.appendChild(val);
    container.appendChild(row);
  }

  function renderSplitHelper(parsed, splitSuggestion) {
    var summary = document.createElement("div");
    summary.className = "split-helper-summary";

    var items = Array.isArray(parsed && parsed.items) ? parsed.items : [];
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      var itemDesc = [formatNumber(it.qty), String(it.unit || "").trim(), String(it.name || "").trim()]
        .filter(Boolean)
        .join(" ");
      var itemAmt =
        typeof it.amount === "number" && isFinite(it.amount)
          ? it.amount
          : round2(it.qty * it.rate);
      appendSplitSummaryLine(summary, itemDesc + " ", formatRupees(itemAmt), "split-helper-item");
    }

    appendSplitSummaryLine(summary, "Total ", formatRupees(splitSuggestion.itemsTotal), "split-helper-total");
    appendSplitSummaryLine(summary, "Cash (auto) ", formatRupees(splitSuggestion.cashAmount));
    appendSplitSummaryLine(summary, "Udhaar ", formatRupees(splitSuggestion.creditAmount));

    var caption = document.createElement("div");
    caption.className = "split-helper-caption";
    caption.textContent = "Rate store ka hai. Sahi lage to chunein.";
    summary.appendChild(caption);

    els.questionHelpers.appendChild(summary);

    var primaryLabel =
      "Cash " + formatRupees(splitSuggestion.cashAmount) +
      " + Udhaar " + formatRupees(splitSuggestion.creditAmount);
    var secondaryLabel = "Pura " + formatRupees(splitSuggestion.itemsTotal) + " udhaar";

    addHelperButton(primaryLabel, splitSuggestion.splitSentence, "helper-btn-primary");
    addHelperButton(secondaryLabel, splitSuggestion.fullSentence);
  }

  function showQuestionBanner(questionText, parsed) {
    if (!els.questionBanner || !els.questionText || !els.questionHelpers) return;
    hideAnswerCard();
    hideConfirmCard();
    lastQuestionText = questionText || "";
    lastQuestionParsed = parsed || null;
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
    } else if (global.VV_Split && typeof global.VV_Split.suggestSplit === "function") {
      var splitSuggestion = global.VV_Split.suggestSplit(parsed);
      if (splitSuggestion) {
        renderSplitHelper(parsed, splitSuggestion);
      }
    }

    els.questionBanner.hidden = false;
  }

  function hideConfirmCard() {
    clearIdlePrompt();
    if (!els.confirmCard) return;
    els.confirmCard.hidden = true;
    if (els.confirmAutoBadges) {
      els.confirmAutoBadges.innerHTML = "";
      els.confirmAutoBadges.hidden = true;
    }
    if (els.confirmSimilarGuard) {
      els.confirmSimilarGuard.hidden = true;
    }
    if (els.confirmSimilarText) {
      els.confirmSimilarText.textContent = "";
    }
    if (els.confirmSimilarActions) {
      els.confirmSimilarActions.innerHTML = "";
    }
    if (els.confirmReadonly) els.confirmReadonly.hidden = false;
    if (els.editModeView) els.editModeView.hidden = true;
    if (els.confirmBtn) els.confirmBtn.disabled = false;
    if (els.editSaveBtn) els.editSaveBtn.disabled = false;
  }

  function buildConfirmWarnings(draft) {
    var list = [];
    var raw = Array.isArray(draft.warnings) ? draft.warnings : [];
    for (var i = 0; i < raw.length; i++) {
      var w = String(raw[i] || "").trim();
      if (w && list.indexOf(w) === -1) {
        list.push(w);
      }
    }

    var items = Array.isArray(draft.items) ? draft.items : [];
    if (items.length > 0) {
      var products = global.VV_Store.getProducts();
      var productMap = {};
      for (var p = 0; p < products.length; p++) {
        productMap[products[p].id] = products[p];
      }
      for (var k = 0; k < items.length; k++) {
        var it = items[k];
        var prod = it && it.productId ? productMap[it.productId] : null;
        if (!prod) continue;
        var spokenUnit = String(it.unit || "").toLowerCase().trim();
        var prodUnit = String(prod.unit || "").toLowerCase().trim();
        if (spokenUnit && prodUnit && spokenUnit !== prodUnit) {
          var unitWarn = "Unit: " + prod.name + " " + prod.unit + " mein bikta hai";
          if (list.indexOf(unitWarn) === -1) {
            list.push(unitWarn);
          }
        }
      }
    }

    return list;
  }

  function showConfirmCard(draft) {
    if (!els.confirmCard || !draft || isEditMode || isUndoMode) return;
    hideAnswerCard();
    hideQuestionBanner();
    lastConfirmDraft = draft;

    var typeMeta = {
      udhaar: { label: "Udhaar", cls: "badge-udhaar" },
      payment: { label: "Payment", cls: "badge-payment" },
      cash_sale: { label: "Cash Sale", cls: "badge-sale" }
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

    if (els.confirmAutoBadges) {
      els.confirmAutoBadges.innerHTML = "";
      var hasNewCustBadge =
        draft.intent !== "cash_sale" &&
        !(draft.customer && draft.customer.matched && draft.customer.matched.id) &&
        typeof draft.newCustomerName === "string" &&
        draft.newCustomerName.trim();
      var badgeCount = 0;

      if (hasNewCustBadge) {
        var newCustChip = document.createElement("span");
        newCustChip.className = "auto-chip auto-chip-customer";
        newCustChip.textContent = "Naya customer: " + draft.newCustomerName.trim();
        els.confirmAutoBadges.appendChild(newCustChip);
        badgeCount += 1;
      }

      for (var bi = 0; bi < items.length; bi++) {
        var bItem = items[bi];
        if (bItem && bItem.newProduct && typeof bItem.newProduct === "object") {
          var newItemChip = document.createElement("span");
          newItemChip.className = "auto-chip auto-chip-item";
          newItemChip.textContent =
            "Naya item: " +
            bItem.newProduct.name +
            " " +
            formatRupees(bItem.newProduct.price) +
            "/" +
            bItem.newProduct.unit;
          els.confirmAutoBadges.appendChild(newItemChip);
          badgeCount += 1;
        }
      }
      els.confirmAutoBadges.hidden = badgeCount === 0;
    }

    if (els.confirmSimilarGuard && els.confirmSimilarText && els.confirmSimilarActions) {
      els.confirmSimilarText.textContent = "";
      els.confirmSimilarActions.innerHTML = "";
      els.confirmSimilarGuard.hidden = true;

      var newCustForSim =
        draft.intent !== "cash_sale" &&
        !(draft.customer && draft.customer.matched && draft.customer.matched.id) &&
        typeof draft.newCustomerName === "string" &&
        draft.newCustomerName.trim()
          ? draft.newCustomerName.trim()
          : "";

      if (newCustForSim && global.VV_Entity && typeof global.VV_Entity.similarCustomers === "function") {
        var sims = global.VV_Entity.similarCustomers(newCustForSim, global.VV_Store.getCustomers());
        if (sims.length > 0) {
          var simNames = [];
          for (var si = 0; si < sims.length; si++) {
            simNames.push(sims[si].name);
          }
          els.confirmSimilarText.textContent =
            "Ye naam " + simNames.join(" / ") + " jaisa hai. Kya inme se kisi ka matlab tha?";

          for (var sj = 0; sj < sims.length; sj++) {
            (function (simCust) {
              var simBtn = document.createElement("button");
              simBtn.type = "button";
              simBtn.className = "helper-btn similar-cust-btn";
              simBtn.textContent = simCust.name;
              simBtn.addEventListener("click", function () {
                if (isEditMode || isUndoMode) return;
                clearIdlePrompt();
                var nextDraft = deepClone(draft);
                nextDraft.customer = {
                  matched: { id: simCust.id, name: simCust.name },
                  candidates: [],
                  spokenName: simCust.name
                };
                nextDraft.newCustomerName = null;
                if (Array.isArray(nextDraft.warnings)) {
                  nextDraft.warnings = nextDraft.warnings.filter(function (w) {
                    return w !== "naya customer";
                  });
                }
                if (!Array.isArray(nextDraft.transcripts) || nextDraft.transcripts.length === 0) {
                  nextDraft.transcripts = collectedUtterances.slice();
                }
                global.VV_Speech.presentDraft(nextDraft);
              });
              els.confirmSimilarActions.appendChild(simBtn);
            })(sims[sj]);
          }
          els.confirmSimilarGuard.hidden = false;
        }
      }
    }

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

    var warnings = buildConfirmWarnings(draft);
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
    els.confirmReadonly.hidden = false;
    els.editModeView.hidden = true;
    els.confirmCard.hidden = false;
    startIdlePrompt();
  }

  function setEditError(message) {
    if (!els.editError) return;
    if (!message) {
      els.editError.hidden = true;
      els.editError.textContent = "";
      return;
    }
    els.editError.hidden = false;
    els.editError.textContent = message;
  }

  function populateCustomerSelect(selectEl, selectedId, placeholderText, newCustomerName) {
    if (!selectEl) return;
    var customers = global.VV_Store.getCustomers();
    selectEl.innerHTML = "";
    if (typeof newCustomerName === "string" && newCustomerName.trim()) {
      var newOpt = document.createElement("option");
      newOpt.value = "__NEW__";
      newOpt.textContent = "Naya: " + newCustomerName.trim();
      selectEl.appendChild(newOpt);
    }
    var placeholderOpt = document.createElement("option");
    placeholderOpt.value = "";
    placeholderOpt.textContent = placeholderText || "-- Customer chuniye --";
    selectEl.appendChild(placeholderOpt);

    for (var i = 0; i < customers.length; i++) {
      var opt = document.createElement("option");
      opt.value = customers[i].id;
      opt.textContent = customers[i].name;
      selectEl.appendChild(opt);
    }
    selectEl.value = selectedId || "";
  }

  function collectUnitOptions(currentUnit) {
    var products = global.VV_Store.getProducts();
    var units = [];
    for (var i = 0; i < products.length; i++) {
      var u = String(products[i].unit || "").trim();
      if (u && units.indexOf(u) === -1) {
        units.push(u);
      }
    }
    var cur = String(currentUnit || "").trim();
    if (cur && units.indexOf(cur) === -1) {
      units.push(cur);
    }
    return units;
  }

  function updateEditItemsHint() {
    if (!els.editItemsTotalHint || !editDraft) return;
    var items = Array.isArray(editDraft.items) ? editDraft.items : [];
    if (items.length === 0) {
      els.editItemsTotalHint.hidden = true;
      els.editItemsTotalHint.textContent = "";
      return;
    }
    var sum = global.VV_Edit.itemsSum(items);
    if (editTotalManuallyEdited || Math.abs(round2(editDraft.totalAmount) - sum) > 1e-6) {
      els.editItemsTotalHint.hidden = false;
      els.editItemsTotalHint.textContent = "Items ka total " + formatRupees(sum) + " hai";
    } else {
      els.editItemsTotalHint.hidden = true;
      els.editItemsTotalHint.textContent = "";
    }
  }

  function renderEditItems() {
    if (!els.editItemsWrap || !els.editItemsList || !editDraft) return;
    var items = Array.isArray(editDraft.items) ? editDraft.items : [];
    els.editItemsList.innerHTML = "";

    if (editDraft.intent === "payment" || items.length === 0) {
      els.editItemsWrap.hidden = true;
      return;
    }

    els.editItemsWrap.hidden = false;
    for (var i = 0; i < items.length; i++) {
      (function (idx) {
        var it = items[idx];
        var row = document.createElement("div");
        row.className = "edit-item-row";

        var top = document.createElement("div");
        top.className = "edit-item-top";
        var isNewItem = Boolean(it && it.newProduct && typeof it.newProduct === "object");

        var titleWrap = document.createElement("div");
        titleWrap.className = "edit-item-title-wrap";
        var nameSpan = document.createElement("span");
        nameSpan.textContent = it.name || ("Item " + (idx + 1));
        titleWrap.appendChild(nameSpan);
        if (isNewItem) {
          var newChip = document.createElement("span");
          newChip.className = "auto-chip auto-chip-item";
          newChip.textContent = "Naya item";
          titleWrap.appendChild(newChip);
        }

        var amtSpan = document.createElement("span");
        amtSpan.className = "edit-item-amount";
        amtSpan.textContent = formatRupees(it.amount);
        top.appendChild(titleWrap);
        top.appendChild(amtSpan);

        if (isNewItem) {
          var roMeta = document.createElement("div");
          roMeta.className = "edit-item-readonly-meta";
          roMeta.textContent =
            formatNumber(it.qty) + " " + it.unit + " × " + formatRupees(it.rate) + "/" + it.unit;
          row.appendChild(top);
          row.appendChild(roMeta);
          els.editItemsList.appendChild(row);
          return;
        }

        var inputs = document.createElement("div");
        inputs.className = "edit-item-inputs";

        // Qty
        var qtyField = document.createElement("div");
        qtyField.className = "form-field";
        var qtyLbl = document.createElement("label");
        qtyLbl.className = "field-label";
        qtyLbl.textContent = "Qty";
        var qtyInput = document.createElement("input");
        qtyInput.type = "number";
        qtyInput.step = "any";
        qtyInput.min = "0";
        qtyInput.className = "field-control";
        qtyInput.value = formatNumber(it.qty);
        qtyField.appendChild(qtyLbl);
        qtyField.appendChild(qtyInput);

        // Unit
        var unitField = document.createElement("div");
        unitField.className = "form-field";
        var unitLbl = document.createElement("label");
        unitLbl.className = "field-label";
        unitLbl.textContent = "Unit";
        var unitSel = document.createElement("select");
        unitSel.className = "field-control";
        var unitOpts = collectUnitOptions(it.unit);
        for (var u = 0; u < unitOpts.length; u++) {
          var opt = document.createElement("option");
          opt.value = unitOpts[u];
          opt.textContent = unitOpts[u];
          unitSel.appendChild(opt);
        }
        unitSel.value = String(it.unit || "");
        unitField.appendChild(unitLbl);
        unitField.appendChild(unitSel);

        // Rate
        var rateField = document.createElement("div");
        rateField.className = "form-field";
        var rateLbl = document.createElement("label");
        rateLbl.className = "field-label";
        rateLbl.textContent = "Rate (₹)";
        var rateInput = document.createElement("input");
        rateInput.type = "number";
        rateInput.step = "any";
        rateInput.min = "0";
        rateInput.className = "field-control";
        rateInput.value = formatNumber(it.rate);
        rateField.appendChild(rateLbl);
        rateField.appendChild(rateInput);

        function onQtyOrRateChange() {
          var qVal = parseFloat(qtyInput.value);
          var rVal = parseFloat(rateInput.value);
          var currentItem = editDraft.items[idx];
          var nextItem = global.VV_Edit.recalcItem({
            productId: currentItem.productId,
            name: currentItem.name,
            qty: isFinite(qVal) && qVal >= 0 ? qVal : 0,
            unit: currentItem.unit,
            rate: isFinite(rVal) && rVal >= 0 ? rVal : 0,
            amount: currentItem.amount
          });
          editDraft.items[idx] = nextItem;
          amtSpan.textContent = formatRupees(nextItem.amount);

          var sum = global.VV_Edit.itemsSum(editDraft.items);
          editDraft.itemsTotal = sum;
          if (!editTotalManuallyEdited && !editIsSplit) {
            editDraft.totalAmount = sum;
            els.editTotal.value = formatNumber(sum);
            if (editDraft.intent === "udhaar") {
              editDraft.creditAmount = sum;
              editDraft.cashAmount = 0;
            } else if (editDraft.intent === "cash_sale") {
              editDraft.cashAmount = sum;
              editDraft.creditAmount = 0;
            }
          }
          updateEditItemsHint();
          setEditError("");
        }

        qtyInput.addEventListener("input", onQtyOrRateChange);
        rateInput.addEventListener("input", onQtyOrRateChange);

        unitSel.addEventListener("change", function () {
          // Changing unit must NOT change rate or amount
          editDraft.items[idx].unit = unitSel.value;
          setEditError("");
        });

        inputs.appendChild(qtyField);
        inputs.appendChild(unitField);
        inputs.appendChild(rateField);

        row.appendChild(top);
        row.appendChild(inputs);
        els.editItemsList.appendChild(row);
      })(i);
    }
  }

  function renderEditFields() {
    if (!editDraft) return;
    els.editType.value = editDraft.intent || "udhaar";

    var hideCustomer = editDraft.intent === "cash_sale";
    els.editCustomerWrap.hidden = hideCustomer;
    if (!hideCustomer) {
      var editNewCustName =
        typeof editDraft.newCustomerName === "string" && editDraft.newCustomerName.trim()
          ? editDraft.newCustomerName.trim()
          : (editOriginalDraft && typeof editOriginalDraft.newCustomerName === "string"
            ? editOriginalDraft.newCustomerName.trim()
            : "");
      var hasNewActive =
        typeof editDraft.newCustomerName === "string" && editDraft.newCustomerName.trim().length > 0;
      var selectedCustId =
        editDraft.customer && editDraft.customer.matched && editDraft.customer.matched.id
          ? editDraft.customer.matched.id
          : (hasNewActive ? "__NEW__" : "");
      populateCustomerSelect(els.editCustomer, selectedCustId, "-- Customer chuniye --", editNewCustName);
    }

    renderEditItems();

    els.editTotal.value = formatNumber(editDraft.totalAmount);
    updateEditItemsHint();

    var showSplit = editIsSplit && editDraft.intent === "udhaar";
    els.editSplitWrap.hidden = !showSplit;
    if (showSplit) {
      els.editCash.value = formatNumber(editDraft.cashAmount);
      els.editCredit.value = formatNumber(editDraft.creditAmount);
    }
  }

  function openEditMode(sourceDraft) {
    if (!sourceDraft) return;

    // Exact required order: a -> b -> c -> d -> e
    global.VV_Speech.cancelSpeech();
    global.VV_Speech.stopListening();
    global.VV_Speech.clearDraft();

    editOriginalDraft = deepClone(sourceDraft);
    editDraft = deepClone(sourceDraft);
    isEditMode = true;

    setHomeInputsDisabled(true);
    clearIdlePrompt();

    editUtterances =
      collectedUtterances.length > 0
        ? collectedUtterances.slice()
        : filterNonConfirmationUtterances(editOriginalDraft.transcripts);
    editIsSplit =
      editOriginalDraft.intent === "udhaar" &&
      Number(editOriginalDraft.cashAmount) > 0 &&
      Number(editOriginalDraft.creditAmount) > 0;
    editTotalManuallyEdited = Boolean(editOriginalDraft.totalOverridden);

    closeManualForm();
    hideAnswerCard();
    hideQuestionBanner();
    setStatusBanner("", "");
    setEditError("");

    if (els.editSaveBtn) els.editSaveBtn.disabled = false;
    if (els.confirmReadonly) els.confirmReadonly.hidden = true;
    if (els.editModeView) els.editModeView.hidden = false;
    if (els.confirmCard) els.confirmCard.hidden = false;

    renderEditFields();
    updateStatePill("idle");
  }

  function exitEditMode() {
    isEditMode = false;
    editOriginalDraft = null;
    editDraft = null;
    editUtterances = [];
    editIsSplit = false;
    editTotalManuallyEdited = false;
    setEditError("");
    hideConfirmCard();
    setHomeInputsDisabled(false);
    updateStatePill(global.VV_Speech.getState());
  }

  function addUniqueWarningToList(list, warning) {
    var w = String(warning || "").trim();
    if (w && list.indexOf(w) === -1) {
      list.push(w);
    }
  }

  function saveDraftWithAutoCreate(sourceDraft, utterances, editNote) {
    if (!sourceDraft || typeof sourceDraft !== "object") {
      return { ok: false, phase: "save", createdCustomer: null, createdProducts: [], error: "Invalid draft." };
    }

    var newCustName =
      sourceDraft.intent !== "cash_sale" &&
      !(sourceDraft.customer && sourceDraft.customer.matched && sourceDraft.customer.matched.id) &&
      typeof sourceDraft.newCustomerName === "string" &&
      sourceDraft.newCustomerName.trim()
        ? sourceDraft.newCustomerName.trim()
        : null;

    var srcItems = Array.isArray(sourceDraft.items) ? sourceDraft.items : [];
    var hasNewProd = false;
    for (var chk = 0; chk < srcItems.length; chk++) {
      if (srcItems[chk] && srcItems[chk].newProduct && typeof srcItems[chk].newProduct === "object") {
        hasNewProd = true;
        break;
      }
    }

    if (!newCustName && !hasNewProd) {
      var plainDraft = deepClone(sourceDraft);
      if (Object.prototype.hasOwnProperty.call(plainDraft, "newCustomerName")) {
        delete plainDraft.newCustomerName;
      }
      var plainRes = global.VV_Store.saveConfirmed(plainDraft, utterances, editNote);
      return {
        ok: Boolean(plainRes && plainRes.ok),
        phase: "save",
        result: plainRes,
        createdCustomer: null,
        createdProducts: [],
        error: (plainRes && plainRes.error) || "Save nahi ho saka."
      };
    }

    var createdCustomer = null;
    var createdProducts = [];
    var createdProdByIdx = {};

    if (newCustName) {
      var custRes = global.VV_Store.addCustomer(newCustName);
      if (!custRes || !custRes.ok || !custRes.customer) {
        return {
          ok: false,
          phase: "create",
          createdCustomer: null,
          createdProducts: [],
          error: (custRes && custRes.error) || "Customer add nahi ho saka."
        };
      }
      createdCustomer = custRes.customer;
    }

    for (var i = 0; i < srcItems.length; i++) {
      var it = srcItems[i];
      if (!it || !it.newProduct || typeof it.newProduct !== "object") continue;
      var np = it.newProduct;
      var prodRes = global.VV_Store.addProduct({
        name: np.name,
        unit: np.unit,
        price: np.price,
        stock: undefined
      });
      if (!prodRes || !prodRes.ok || !prodRes.product) {
        return {
          ok: false,
          phase: "create",
          createdCustomer: createdCustomer,
          createdProducts: createdProducts,
          error: (prodRes && prodRes.error) || "Item add nahi ho saka."
        };
      }
      createdProdByIdx[i] = prodRes.product;
      createdProducts.push(prodRes.product);
    }

    var draftToSave = deepClone(sourceDraft);
    draftToSave.warnings = Array.isArray(draftToSave.warnings) ? draftToSave.warnings.slice() : [];

    if (createdCustomer) {
      draftToSave.customer = {
        matched: { id: createdCustomer.id, name: createdCustomer.name },
        candidates: [],
        spokenName: createdCustomer.name
      };
      addUniqueWarningToList(draftToSave.warnings, "naya customer");
    }
    if (Object.prototype.hasOwnProperty.call(draftToSave, "newCustomerName")) {
      delete draftToSave.newCustomerName;
    }

    var nextItems = Array.isArray(draftToSave.items) ? draftToSave.items : [];
    for (var k = 0; k < nextItems.length; k++) {
      var itemCopy = nextItems[k];
      if (!itemCopy || typeof itemCopy !== "object") continue;
      if (createdProdByIdx[k]) {
        var createdProd = createdProdByIdx[k];
        itemCopy.productId = createdProd.id;
        itemCopy.name = createdProd.name;
        addUniqueWarningToList(draftToSave.warnings, "naya item: " + createdProd.name);
      }
      if (Object.prototype.hasOwnProperty.call(itemCopy, "newProduct")) {
        delete itemCopy.newProduct;
      }
    }

    var saveRes = global.VV_Store.saveConfirmed(draftToSave, utterances, editNote);
    return {
      ok: Boolean(saveRes && saveRes.ok),
      phase: "save",
      result: saveRes,
      createdCustomer: createdCustomer,
      createdProducts: createdProducts,
      error: (saveRes && saveRes.error) || "Save nahi ho saka."
    };
  }

  function buildSuccessBannerText(outcome) {
    var result = outcome.result;
    var msg = result.message;
    if (Array.isArray(result.warnings) && result.warnings.length > 0) {
      msg += " (" + result.warnings.join(", ") + ")";
    }
    if (outcome.createdCustomer) {
      msg += " Naya customer " + outcome.createdCustomer.name + " add hua.";
    }
    if (Array.isArray(outcome.createdProducts)) {
      for (var i = 0; i < outcome.createdProducts.length; i++) {
        msg += " Naya item " + outcome.createdProducts[i].name + " add hua.";
      }
    }
    return msg;
  }

  function handleEditSave() {
    if (!isEditMode || !editDraft) return;
    els.editSaveBtn.disabled = true;
    setEditError("");

    var check = global.VV_Edit.validate(editDraft);
    if (!check.ok) {
      setEditError(check.message);
      els.editSaveBtn.disabled = false;
      return;
    }

    var cleanWarnings = [];
    if (Array.isArray(editDraft.warnings)) {
      for (var w = 0; w < editDraft.warnings.length; w++) {
        var wt = String(editDraft.warnings[w] || "").trim();
        if (wt && cleanWarnings.indexOf(wt) === -1) {
          cleanWarnings.push(wt);
        }
      }
    }
    if (cleanWarnings.indexOf("manually edited") === -1) {
      cleanWarnings.push("manually edited");
    }

    var newDraft = {
      intent: editDraft.intent,
      customer: deepClone(editDraft.customer),
      items: deepClone(editDraft.items),
      itemsTotal: global.VV_Edit.itemsSum(editDraft.items),
      totalAmount: round2(editDraft.totalAmount),
      totalOverridden: Boolean(editDraft.totalOverridden),
      cashAmount: round2(editDraft.cashAmount),
      creditAmount: round2(editDraft.creditAmount),
      needs: [],
      question: null,
      warnings: cleanWarnings
    };
    if (
      editDraft.intent !== "cash_sale" &&
      !(editDraft.customer && editDraft.customer.matched && editDraft.customer.matched.id) &&
      typeof editDraft.newCustomerName === "string" &&
      editDraft.newCustomerName.trim()
    ) {
      newDraft.newCustomerName = editDraft.newCustomerName.trim();
    }

    var editNote = global.VV_Edit.buildEditNote(editOriginalDraft, newDraft);
    var utterancesToSave = editUtterances.slice();

    try {
      var outcome = saveDraftWithAutoCreate(newDraft, utterancesToSave, editNote);
      var createdAny = Boolean(outcome.createdCustomer || (outcome.createdProducts && outcome.createdProducts.length > 0));

      if (outcome.phase === "create" && !createdAny) {
        setEditError(outcome.error);
        els.editSaveBtn.disabled = false;
        return;
      }

      collectedUtterances = [];
      questionSourceText = "";
      lastConfirmDraft = null;
      exitEditMode();

      if (createdAny) {
        renderLedger();
        renderHistory();
        renderManualItemRows();
      }

      if (outcome.ok && outcome.result && outcome.result.ok) {
        var result = outcome.result;
        var editUdhaarId = result.transaction && result.transaction.type === "udhaar" ? result.transaction.id : null;
        setStatusBanner("success", buildSuccessBannerText(outcome), editUdhaarId);
        renderLedger();
        renderHistory();
        global.VV_Speech.speak(result.message, { autoRelisten: false });
      } else if (createdAny) {
        setStatusBanner("error", "Naya customer/item ban gaya, entry save nahi hui. " + outcome.error);
      } else {
        setStatusBanner("error", outcome.error || "Save nahi ho saka.");
      }
    } catch (err) {
      exitEditMode();
      setStatusBanner("error", (err && err.message) || "Save nahi ho saka.");
    }
  }

  function setInlineError(errorEl, message) {
    if (!errorEl) return;
    if (!message) {
      errorEl.hidden = true;
      errorEl.textContent = "";
      return;
    }
    errorEl.hidden = false;
    errorEl.textContent = message;
  }

  function setManualError(message) {
    setInlineError(els.manualError, message);
  }

  function openLedgerAddCustomer() {
    if (!els.addCustomerCard) return;
    if (els.addCustomerName) els.addCustomerName.value = "";
    setInlineError(els.addCustomerError, "");
    els.addCustomerCard.hidden = false;
    if (els.addCustomerName) els.addCustomerName.focus();
  }

  function closeLedgerAddCustomer() {
    if (!els.addCustomerCard) return;
    els.addCustomerCard.hidden = true;
    if (els.addCustomerName) els.addCustomerName.value = "";
    setInlineError(els.addCustomerError, "");
  }

  function openManualAddCustomer() {
    if (!els.manualAddCustomerBox) return;
    if (els.manualAddCustomerName) els.manualAddCustomerName.value = "";
    setInlineError(els.manualAddCustomerError, "");
    els.manualAddCustomerBox.hidden = false;
    if (els.manualAddCustomerName) els.manualAddCustomerName.focus();
  }

  function closeManualAddCustomer() {
    if (!els.manualAddCustomerBox) return;
    els.manualAddCustomerBox.hidden = true;
    if (els.manualAddCustomerName) els.manualAddCustomerName.value = "";
    setInlineError(els.manualAddCustomerError, "");
  }

  function refreshCustomerDependents(preferredCustomerId) {
    renderLedger();
    renderHistory();
    if (els.manualCustomer) {
      var keepId = preferredCustomerId || els.manualCustomer.value || "";
      var placeholder = manualType === "cash_sale" ? "-- Optional (koi nahi) --" : "-- Customer chuniye --";
      populateCustomerSelect(els.manualCustomer, keepId, placeholder);
    }
    if (isEditMode && els.editCustomer) {
      var keepEditNewName =
        editDraft && typeof editDraft.newCustomerName === "string" && editDraft.newCustomerName.trim()
          ? editDraft.newCustomerName.trim()
          : (editOriginalDraft && typeof editOriginalDraft.newCustomerName === "string"
            ? editOriginalDraft.newCustomerName.trim()
            : "");
      populateCustomerSelect(els.editCustomer, els.editCustomer.value || "", "-- Customer chuniye --", keepEditNewName);
    }
    if (els.questionBanner && !els.questionBanner.hidden && lastQuestionText === "Customer ka naam kya hai?") {
      showQuestionBanner(lastQuestionText, lastQuestionParsed);
    }
  }

  function submitAddCustomer(nameInputEl, errorEl, targetBanner, afterSave) {
    if (!nameInputEl) return;
    var res = global.VV_Store.addCustomer(nameInputEl.value);
    if (!res || !res.ok) {
      setInlineError(errorEl, (res && res.error) || "Customer add nahi ho saka.");
      return;
    }

    var added = res.customer;
    var msg = added.name + " add ho gaya.";
    if (typeof afterSave === "function") {
      afterSave(added);
    }
    refreshCustomerDependents(targetBanner === "home" ? added.id : "");

    if (targetBanner === "ledger" && els.ledgerBanner) {
      els.ledgerBanner.hidden = false;
      els.ledgerBanner.className = "banner banner-success";
      els.ledgerBanner.textContent = msg;
    } else {
      setStatusBanner("success", msg, null);
    }
  }

  function showBannerEl(bannerEl, kind, message) {
    if (!bannerEl) return;
    if (!message) {
      bannerEl.hidden = true;
      bannerEl.textContent = "";
      bannerEl.className = "banner";
      return;
    }
    bannerEl.hidden = false;
    bannerEl.className = "banner banner-" + kind;
    bannerEl.textContent = message;
  }

  function refreshProductDependents() {
    renderLedger();
    renderHistory();
    renderManualItemRows();
  }

  function getAllowedItemUnits() {
    var base =
      global.VV_Entity && Array.isArray(global.VV_Entity.ALLOWED_UNITS)
        ? global.VV_Entity.ALLOWED_UNITS.slice()
        : ["kg", "gram", "litre", "ml", "packet", "piece", "dozen"];
    var products = global.VV_Store.getProducts();
    for (var i = 0; i < products.length; i++) {
      var u = String(products[i].unit || "").trim().toLowerCase();
      if (u && base.indexOf(u) === -1) {
        base.push(u);
      }
    }
    return base;
  }

  function createAddItemController(containerEl, idPrefix, onSaved) {
    if (!containerEl) return null;
    containerEl.innerHTML = "";

    function makeField(labelText, inputEl, hintText) {
      var wrap = document.createElement("div");
      wrap.className = "form-field";
      var lbl = document.createElement("label");
      lbl.className = "field-label";
      lbl.setAttribute("for", inputEl.id);
      lbl.textContent = labelText;
      wrap.appendChild(lbl);
      wrap.appendChild(inputEl);
      if (hintText) {
        var hint = document.createElement("div");
        hint.className = "field-hint item-stock-hint";
        hint.textContent = hintText;
        wrap.appendChild(hint);
      }
      return wrap;
    }

    var nameInput = document.createElement("input");
    nameInput.id = idPrefix + "-item-name";
    nameInput.type = "text";
    nameInput.maxLength = 40;
    nameInput.className = "field-control";
    nameInput.placeholder = "Item ka naam";
    nameInput.autocomplete = "off";

    var unitSelect = document.createElement("select");
    unitSelect.id = idPrefix + "-item-unit";
    unitSelect.className = "field-control";

    function populateUnits(keepValue) {
      var units = getAllowedItemUnits();
      unitSelect.innerHTML = "";
      for (var i = 0; i < units.length; i++) {
        var opt = document.createElement("option");
        opt.value = units[i];
        opt.textContent = units[i];
        unitSelect.appendChild(opt);
      }
      unitSelect.value = keepValue || (units.length > 0 ? units[0] : "");
    }
    populateUnits("");

    var priceInput = document.createElement("input");
    priceInput.id = idPrefix + "-item-price";
    priceInput.type = "number";
    priceInput.step = "any";
    priceInput.min = "0";
    priceInput.className = "field-control";
    priceInput.placeholder = "0";

    var stockInput = document.createElement("input");
    stockInput.id = idPrefix + "-item-stock";
    stockInput.type = "number";
    stockInput.step = "any";
    stockInput.min = "0";
    stockInput.className = "field-control";
    stockInput.placeholder = "Khali chhodein";

    var grid = document.createElement("div");
    grid.className = "inline-item-grid";
    grid.appendChild(makeField("Unit", unitSelect));
    grid.appendChild(makeField("Rate (₹ per unit)", priceInput));

    var errorEl = document.createElement("div");
    errorEl.id = idPrefix + "-item-error";
    errorEl.className = "banner banner-error";
    errorEl.hidden = true;

    var actions = document.createElement("div");
    actions.className = "confirm-actions";

    var saveBtn = document.createElement("button");
    saveBtn.id = idPrefix + "-item-save-btn";
    saveBtn.type = "button";
    saveBtn.className = "btn btn-primary btn-sm";
    saveBtn.textContent = "Save";
    saveBtn.disabled = false;

    var cancelBtn = document.createElement("button");
    cancelBtn.id = idPrefix + "-item-cancel-btn";
    cancelBtn.type = "button";
    cancelBtn.className = "btn btn-outline btn-sm";
    cancelBtn.textContent = "Cancel";

    actions.appendChild(saveBtn);
    actions.appendChild(cancelBtn);

    containerEl.appendChild(makeField("Item ka naam", nameInput));
    containerEl.appendChild(grid);
    containerEl.appendChild(
      makeField("Opening stock (optional)", stockInput, "Khali chhodein to stock track nahi hoga")
    );
    containerEl.appendChild(errorEl);
    containerEl.appendChild(actions);

    function currentPayload() {
      return {
        name: nameInput.value,
        unit: unitSelect.value,
        price: priceInput.value,
        stock: stockInput.value
      };
    }

    function runLiveValidation() {
      var p = currentPayload();
      if (!String(p.name).trim() && !String(p.price).trim() && !String(p.stock).trim()) {
        setInlineError(errorEl, "");
        return;
      }
      if (!global.VV_Entity || typeof global.VV_Entity.validateNewProduct !== "function") {
        return;
      }
      var check = global.VV_Entity.validateNewProduct(p, global.VV_Store.getProducts());
      setInlineError(errorEl, check.ok ? "" : check.message);
    }

    function resetFields() {
      nameInput.value = "";
      populateUnits("");
      priceInput.value = "";
      stockInput.value = "";
      setInlineError(errorEl, "");
      saveBtn.disabled = false;
    }

    function close() {
      containerEl.hidden = true;
      resetFields();
    }

    function open() {
      if (isEditMode || isUndoMode) return;
      resetFields();
      saveBtn.disabled = false;
      containerEl.hidden = false;
      nameInput.focus();
    }

    function handleSubmit() {
      if (isEditMode || isUndoMode || saveBtn.disabled) return;
      saveBtn.disabled = true;
      setInlineError(errorEl, "");

      var payload = currentPayload();
      if (global.VV_Entity && typeof global.VV_Entity.validateNewProduct === "function") {
        var check = global.VV_Entity.validateNewProduct(payload, global.VV_Store.getProducts());
        if (!check || !check.ok) {
          setInlineError(errorEl, (check && check.message) || "Sahi item details daalein.");
          saveBtn.disabled = false;
          return;
        }
      }

      var res = global.VV_Store.addProduct(payload);
      if (!res || !res.ok) {
        setInlineError(errorEl, (res && res.error) || "Item add nahi ho saka.");
        saveBtn.disabled = false;
        return;
      }

      var added = res.product;
      close();
      if (typeof onSaved === "function") {
        onSaved(added);
      }
    }

    nameInput.addEventListener("input", runLiveValidation);
    unitSelect.addEventListener("input", runLiveValidation);
    unitSelect.addEventListener("change", runLiveValidation);
    priceInput.addEventListener("input", runLiveValidation);
    stockInput.addEventListener("input", runLiveValidation);

    function onEnterSubmit(e) {
      if (e.key === "Enter") {
        e.preventDefault();
        handleSubmit();
      }
    }
    nameInput.addEventListener("keydown", onEnterSubmit);
    priceInput.addEventListener("keydown", onEnterSubmit);
    stockInput.addEventListener("keydown", onEnterSubmit);

    saveBtn.addEventListener("click", handleSubmit);
    cancelBtn.addEventListener("click", function () {
      if (isEditMode || isUndoMode) return;
      close();
    });

    return {
      open: open,
      close: close,
      isOpen: function () { return !containerEl.hidden; }
    };
  }

  function closeManualAddItem() {
    if (manualAddItemCtrl) {
      manualAddItemCtrl.close();
    }
  }

  function closeHistoryAddItem() {
    if (historyAddItemCtrl) {
      historyAddItemCtrl.close();
    }
  }

  function isRowEmpty(row) {
    if (!row) return true;
    var pid = String(row.productId || "").trim();
    var q = String(row.qty == null ? "" : row.qty).trim();
    var r = String(row.rate == null ? "" : row.rate).trim();
    return !pid && !q && !r;
  }

  function areAllManualRowsEmpty() {
    for (var i = 0; i < manualRows.length; i++) {
      if (!isRowEmpty(manualRows[i])) return false;
    }
    return true;
  }

  function formatManualLiveTotal(total) {
    if (global.VV_Proof && typeof global.VV_Proof.formatAmount === "function") {
      return "Total: ₹" + global.VV_Proof.formatAmount(total);
    }
    return "Total: " + formatRupees(total);
  }

  function updateManualLiveTotalAndVisibility() {
    var isPayment = manualType === "payment";
    var isCashSale = manualType === "cash_sale";

    if (els.manualCustomerLabel) {
      els.manualCustomerLabel.textContent = isCashSale ? "Customer (optional)" : "Customer";
    }
    if (els.manualItemsWrap) {
      els.manualItemsWrap.hidden = isPayment;
    }

    var products = global.VV_Store.getProducts();
    var total = 0;
    if (!isPayment && global.VV_Manual) {
      var norm = global.VV_Manual.normalizeRows(manualRows, products);
      total = norm.total;
    }

    if (els.manualLiveTotal) {
      els.manualLiveTotal.textContent = formatManualLiveTotal(total);
    }

    if (els.manualAmountWrap) {
      els.manualAmountWrap.hidden = !isPayment && !areAllManualRowsEmpty();
    }

    if (els.manualAddRowBtn) {
      var maxRows = global.VV_Manual ? global.VV_Manual.MAX_ROWS : 10;
      els.manualAddRowBtn.disabled = manualRows.length >= maxRows;
    }
  }

  function setManualType(nextType) {
    var t = nextType === "payment" || nextType === "cash_sale" ? nextType : "udhaar";
    manualType = t;

    if (els.manualTypeGroup) {
      var btns = els.manualTypeGroup.querySelectorAll(".manual-type-btn");
      for (var i = 0; i < btns.length; i++) {
        var btnType = btns[i].getAttribute("data-manual-type");
        var active = btnType === t;
        btns[i].classList.toggle("is-active", active);
        btns[i].setAttribute("aria-pressed", active ? "true" : "false");
      }
    }

    if (els.manualCustomer) {
      var prevCust = els.manualCustomer.value;
      var placeholder = t === "cash_sale" ? "-- Optional (koi nahi) --" : "-- Customer chuniye --";
      populateCustomerSelect(els.manualCustomer, prevCust, placeholder);
    }

    updateManualLiveTotalAndVisibility();
    setManualError("");
  }

  function renderManualItemRows() {
    if (!els.manualItemsList) return;
    var products = global.VV_Store.getProducts();
    var productPriceMap = {};
    for (var p = 0; p < products.length; p++) {
      productPriceMap[products[p].id] = products[p].price;
    }

    els.manualItemsList.innerHTML = "";
    var showRemove = manualRows.length > 1;

    for (var i = 0; i < manualRows.length; i++) {
      (function (idx) {
        var rowState = manualRows[idx];
        var rowEl = document.createElement("div");
        rowEl.className = "manual-item-row";

        var topEl = document.createElement("div");
        topEl.className = "manual-item-top";

        var selectEl = document.createElement("select");
        selectEl.className = "field-control manual-item-select";
        selectEl.setAttribute("aria-label", "Item " + (idx + 1));

        var blankOpt = document.createElement("option");
        blankOpt.value = "";
        blankOpt.textContent = "-- Item chuniye --";
        selectEl.appendChild(blankOpt);

        for (var j = 0; j < products.length; j++) {
          var prod = products[j];
          var opt = document.createElement("option");
          opt.value = prod.id;
          opt.textContent = prod.name + " (" + formatRupees(prod.price) + "/" + prod.unit + ")";
          selectEl.appendChild(opt);
        }
        selectEl.value = rowState.productId || "";
        topEl.appendChild(selectEl);

        if (showRemove) {
          var removeBtn = document.createElement("button");
          removeBtn.type = "button";
          removeBtn.className = "manual-remove-row-btn";
          removeBtn.textContent = "Remove";
          removeBtn.addEventListener("click", function () {
            if (manualRows.length <= 1) return;
            manualRows.splice(idx, 1);
            renderManualItemRows();
            updateManualLiveTotalAndVisibility();
            setManualError("");
          });
          topEl.appendChild(removeBtn);
        }

        var numsEl = document.createElement("div");
        numsEl.className = "manual-item-nums";

        var qtyWrap = document.createElement("div");
        qtyWrap.className = "form-field";
        var qtyLbl = document.createElement("label");
        qtyLbl.className = "field-label";
        qtyLbl.textContent = "Qty";
        var qtyInput = document.createElement("input");
        qtyInput.type = "number";
        qtyInput.step = "any";
        qtyInput.min = "0";
        qtyInput.className = "field-control manual-row-qty";
        qtyInput.placeholder = "1";
        qtyInput.value = rowState.qty != null ? String(rowState.qty) : "";
        qtyWrap.appendChild(qtyLbl);
        qtyWrap.appendChild(qtyInput);

        var rateWrap = document.createElement("div");
        rateWrap.className = "form-field";
        var rateLbl = document.createElement("label");
        rateLbl.className = "field-label";
        rateLbl.textContent = "Rate (₹, optional)";
        var rateInput = document.createElement("input");
        rateInput.type = "number";
        rateInput.step = "any";
        rateInput.min = "0";
        rateInput.className = "field-control manual-row-rate";
        rateInput.placeholder =
          rowState.productId && productPriceMap[rowState.productId] !== undefined
            ? formatNumber(productPriceMap[rowState.productId])
            : "Store rate";
        rateInput.value = rowState.rate != null ? String(rowState.rate) : "";
        rateWrap.appendChild(rateLbl);
        rateWrap.appendChild(rateInput);

        selectEl.addEventListener("change", function () {
          manualRows[idx].productId = selectEl.value;
          rateInput.placeholder =
            selectEl.value && productPriceMap[selectEl.value] !== undefined
              ? formatNumber(productPriceMap[selectEl.value])
              : "Store rate";
          updateManualLiveTotalAndVisibility();
          setManualError("");
        });

        qtyInput.addEventListener("input", function () {
          manualRows[idx].qty = qtyInput.value;
          updateManualLiveTotalAndVisibility();
          setManualError("");
        });

        rateInput.addEventListener("input", function () {
          manualRows[idx].rate = rateInput.value;
          updateManualLiveTotalAndVisibility();
          setManualError("");
        });

        numsEl.appendChild(qtyWrap);
        numsEl.appendChild(rateWrap);

        rowEl.appendChild(topEl);
        rowEl.appendChild(numsEl);
        els.manualItemsList.appendChild(rowEl);
      })(i);
    }

    updateManualLiveTotalAndVisibility();
  }

  function addManualItemRow() {
    var maxRows = global.VV_Manual ? global.VV_Manual.MAX_ROWS : 10;
    if (manualRows.length >= maxRows) return;
    manualRows.push({ productId: "", qty: "", rate: "" });
    renderManualItemRows();
    setManualError("");
  }

  function openManualForm(prefillDraft) {
    if (!els.manualFormCard || isEditMode || isUndoMode) return;
    hideAnswerCard();
    closeManualAddCustomer();
    closeManualAddItem();

    var typeVal = "udhaar";
    var custId = "";
    var rowsVal = [{ productId: "", qty: "", rate: "" }];
    var amtVal = "";

    if (prefillDraft && typeof prefillDraft === "object") {
      if (
        prefillDraft.intent === "udhaar" ||
        prefillDraft.intent === "payment" ||
        prefillDraft.intent === "cash_sale"
      ) {
        typeVal = prefillDraft.intent;
      }
      if (prefillDraft.customer && prefillDraft.customer.matched && prefillDraft.customer.matched.id) {
        custId = prefillDraft.customer.matched.id;
      }
      if (Array.isArray(prefillDraft.items) && prefillDraft.items.length > 0) {
        var maxRows = global.VV_Manual ? global.VV_Manual.MAX_ROWS : 10;
        var limit = Math.min(prefillDraft.items.length, maxRows);
        rowsVal = [];
        for (var i = 0; i < limit; i++) {
          var it = prefillDraft.items[i] || {};
          rowsVal.push({
            productId: it.productId || "",
            qty: it.qty > 0 ? formatNumber(it.qty) : "",
            rate: it.rate > 0 ? formatNumber(it.rate) : ""
          });
        }
      } else if (typeof prefillDraft.totalAmount === "number" && prefillDraft.totalAmount > 0) {
        amtVal = formatNumber(prefillDraft.totalAmount);
      }
    }

    manualRows = rowsVal;
    if (els.manualAmount) els.manualAmount.value = amtVal;
    setManualType(typeVal);
    if (els.manualCustomer) {
      var placeholder = typeVal === "cash_sale" ? "-- Optional (koi nahi) --" : "-- Customer chuniye --";
      populateCustomerSelect(els.manualCustomer, custId, placeholder);
    }
    renderManualItemRows();
    setManualError("");
    if (els.manualSaveBtn) els.manualSaveBtn.disabled = false;
    els.manualFormCard.hidden = false;
  }

  function closeManualForm() {
    if (!els.manualFormCard) return;
    els.manualFormCard.hidden = true;
    closeManualAddCustomer();
    closeManualAddItem();
    setManualError("");
    if (els.manualSaveBtn) els.manualSaveBtn.disabled = false;
  }

  function handleManualSave() {
    if (!els.manualFormCard || !global.VV_Manual) return;
    els.manualSaveBtn.disabled = true;
    setManualError("");

    var form = {
      type: manualType,
      customerId: els.manualCustomer ? els.manualCustomer.value : "",
      rows: manualRows.slice(),
      amount: els.manualAmount ? els.manualAmount.value : ""
    };

    var products = global.VV_Store.getProducts();
    var customers = global.VV_Store.getCustomers();
    var check = global.VV_Manual.validateForm(form, products, customers);

    if (!check.ok) {
      setManualError(check.message);
      els.manualSaveBtn.disabled = false;
      return;
    }

    var draft = global.VV_Manual.buildDraft(form, products, customers);
    var editCheck = global.VV_Edit.validate(draft);
    if (!editCheck.ok) {
      setManualError(editCheck.message);
      els.manualSaveBtn.disabled = false;
      return;
    }

    closeManualForm();
    global.VV_Speech.presentDraft(draft);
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
          if (isEditMode || isUndoMode) return;
          if (isBlockedByConfirmCardForText(cmd.text)) return;
          clearIdlePrompt();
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

  function getInitials(name) {
    var clean = String(name == null ? "" : name).trim();
    if (!clean) return "?";
    var parts = clean.split(/\s+/);
    var out = "";
    for (var i = 0; i < parts.length && out.length < 2; i++) {
      if (parts[i]) {
        out += parts[i].charAt(0).toUpperCase();
      }
    }
    return out || "?";
  }

  function getAvatarColorClass(name) {
    var clean = String(name == null ? "" : name).trim().toLowerCase();
    var hash = 5381;
    for (var i = 0; i < clean.length; i++) {
      hash = ((hash << 5) - hash) + clean.charCodeAt(i);
      hash = hash & 0x7fffffff;
    }
    return "avatar-color-" + (Math.abs(hash) % 8);
  }

  function createEmptyStateSvg(kind) {
    var ns = "http://www.w3.org/2000/svg";
    var svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 64 64");
    svg.setAttribute("width", "56");
    svg.setAttribute("height", "56");
    svg.setAttribute("fill", "none");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("class", "empty-state-illustration");

    var book = document.createElementNS(ns, "rect");
    book.setAttribute("x", "12");
    book.setAttribute("y", "10");
    book.setAttribute("width", "40");
    book.setAttribute("height", "44");
    book.setAttribute("rx", "6");
    book.setAttribute("stroke", "currentColor");
    book.setAttribute("stroke-width", "2.5");
    svg.appendChild(book);

    var spine = document.createElementNS(ns, "line");
    spine.setAttribute("x1", "20");
    spine.setAttribute("y1", "10");
    spine.setAttribute("x2", "20");
    spine.setAttribute("y2", "54");
    spine.setAttribute("stroke", "currentColor");
    spine.setAttribute("stroke-width", "2");
    svg.appendChild(spine);

    var mark = document.createElementNS(ns, "path");
    if (kind === "ledger") {
      mark.setAttribute("d", "M28 33l5 5 11-12");
    } else {
      mark.setAttribute("d", "M28 26h14M28 33h14M28 40h9");
    }
    mark.setAttribute("stroke", "currentColor");
    mark.setAttribute("stroke-width", "2.5");
    mark.setAttribute("stroke-linecap", "round");
    mark.setAttribute("stroke-linejoin", "round");
    svg.appendChild(mark);
    return svg;
  }

  function createEmptyStateBox(text, svgKind) {
    var empty = document.createElement("div");
    empty.className = "empty-note empty-state";
    empty.appendChild(createEmptyStateSvg(svgKind));
    var label = document.createElement("div");
    label.className = "empty-state-text";
    label.textContent = text;
    empty.appendChild(label);
    return empty;
  }

  function renderLedger() {
    if (!els.totalUdhaarValue || !els.customerList) return;

    var customers = global.VV_Store.getCustomers();
    var debt = global.VV_Ledger
      ? global.VV_Ledger.debtRows(customers)
      : { rows: [], total: global.VV_Store.getTotalUdhaar() };

    els.totalUdhaarValue.textContent = formatRupees(debt.total);
    els.customerList.innerHTML = "";

    if (debt.rows.length === 0) {
      els.customerList.appendChild(createEmptyStateBox("Abhi kisi ka udhaar baaki nahi hai.", "ledger"));
    } else {
      for (var i = 0; i < debt.rows.length; i++) {
        var c = debt.rows[i];
        var row = document.createElement("div");
        row.className = "customer-row";

        var avatarEl = document.createElement("span");
        avatarEl.className = "customer-avatar " + getAvatarColorClass(c.name);
        avatarEl.setAttribute("aria-hidden", "true");
        avatarEl.textContent = getInitials(c.name);

        var infoEl = document.createElement("div");
        infoEl.className = "customer-info";

        var nameEl = document.createElement("span");
        nameEl.className = "customer-name";
        nameEl.textContent = c.name;
        infoEl.appendChild(nameEl);

        var statusBadge = document.createElement("span");
        statusBadge.className = "status-badge status-pending";
        statusBadge.textContent = "Pending";
        infoEl.appendChild(statusBadge);

        var balEl = document.createElement("div");
        balEl.className = "customer-balance";
        balEl.textContent = formatRupees(c.balance);

        row.appendChild(avatarEl);
        row.appendChild(infoEl);
        row.appendChild(balEl);
        els.customerList.appendChild(row);
      }
    }

    if (global.VV_ProofUI) {
      global.VV_ProofUI.renderDisputes();
      global.VV_ProofUI.syncHomeVerifyButton();
    }
  }

  function renderFallbackHistoryRows(container, transactions, customerNameMap) {
    container.innerHTML = "";
    if (!transactions || transactions.length === 0) {
      var empty = document.createElement("div");
      empty.className = "empty-note";
      empty.textContent = "Abhi koi entry nahi hai.";
      container.appendChild(empty);
      return;
    }

    var txTypeMeta = {
      udhaar: { label: "Udhaar", cls: "badge-udhaar" },
      payment: { label: "Payment", cls: "badge-payment" },
      sale: { label: "Cash Sale", cls: "badge-sale" },
      correction: { label: "Correction", cls: "badge-correction" },
      reversal: { label: "Reversed entry", cls: "badge-reversal" }
    };

    for (var t = 0; t < transactions.length; t++) {
      var tx = transactions[t];
      var meta = txTypeMeta[tx.type] || { label: tx.type, cls: "badge-udhaar" };
      var who = tx.customerId ? (customerNameMap[tx.customerId] || "Customer") : "Cash sale";
      var warnText =
        Array.isArray(tx.warnings) && tx.warnings.length > 0
          ? tx.warnings.join(" • ")
          : "";
      var isReversed = tx.status === "reversed" || Boolean(tx.isReversed);

      var itemEl = document.createElement("div");
      itemEl.className = isReversed ? "recent-row recent-row-reversed" : "recent-row";

      var mainEl = document.createElement("div");
      mainEl.className = "recent-main";

      var topEl = document.createElement("div");
      topEl.className = "recent-top";

      var typeBadge = document.createElement("span");
      typeBadge.className = "badge " + meta.cls;
      typeBadge.textContent = meta.label;
      topEl.appendChild(typeBadge);

      var whoEl = document.createElement("span");
      whoEl.className = "recent-who";
      whoEl.textContent = who;
      topEl.appendChild(whoEl);

      if (isReversed) {
        var revBadge = document.createElement("span");
        revBadge.className = "badge badge-reversed";
        revBadge.textContent = "Reversed";
        topEl.appendChild(revBadge);
      }

      var amtEl = document.createElement("span");
      amtEl.className = "recent-amount";
      amtEl.textContent = formatRupees(tx.totalAmount);
      topEl.appendChild(amtEl);

      mainEl.appendChild(topEl);

      var metaEl = document.createElement("div");
      metaEl.className = "recent-meta";

      var timeEl = document.createElement("span");
      timeEl.className = "recent-time";
      timeEl.textContent = formatTxTime(tx.datetime);
      metaEl.appendChild(timeEl);

      if (warnText) {
        var warnEl = document.createElement("span");
        warnEl.className = "recent-warnings";
        warnEl.textContent = warnText;
        metaEl.appendChild(warnEl);
      }
      mainEl.appendChild(metaEl);

      if (tx.editNote) {
        var noteEl = document.createElement("div");
        noteEl.className = "recent-edit-note";
        noteEl.textContent = tx.editNote;
        mainEl.appendChild(noteEl);
      }

      itemEl.appendChild(mainEl);
      container.appendChild(itemEl);
    }
  }

  function syncHistoryFilterChips() {
    if (!els.historyFilters) return;
    var chips = els.historyFilters.querySelectorAll(".filter-chip");
    for (var i = 0; i < chips.length; i++) {
      var mode = chips[i].getAttribute("data-history-filter") || "all";
      var active = mode === historyFilter;
      chips[i].classList.toggle("is-active", active);
      chips[i].setAttribute("aria-pressed", active ? "true" : "false");
    }
  }

  function renderHistory() {
    if (!els.historyList || !global.VV_Ledger) return;

    syncHistoryFilterChips();

    var customers = global.VV_Store.getCustomers();
    var customerNameMap = {};
    for (var cIdx = 0; cIdx < customers.length; cIdx++) {
      customerNameMap[customers[cIdx].id] = customers[cIdx].name;
    }

    var txsChrono = global.VV_Store.getTransactions().slice().reverse();
    var disputedIds = [];
    for (var tIdx = 0; tIdx < txsChrono.length; tIdx++) {
      var txItem = txsChrono[tIdx];
      if (txItem.type === "udhaar" && global.VV_Store.getProofStatus(txItem.id) === "disputed") {
        disputedIds.push(txItem.id);
      }
    }

    var summary = global.VV_Ledger.historySummary(customers, txsChrono);
    if (els.historyTotalUdhaar) {
      els.historyTotalUdhaar.textContent = "Udhaar " + formatRupees(summary.totals.udhaar);
    }
    if (els.historyTotalPayment) {
      els.historyTotalPayment.textContent = "Payment " + formatRupees(summary.totals.payments);
    }
    if (els.historyTotalBaaki) {
      els.historyTotalBaaki.textContent = "Baaki " + formatRupees(summary.totals.baaki);
    }

    els.historyList.innerHTML = "";
    var renderedCards = 0;

    for (var i = 0; i < summary.rows.length; i++) {
      (function (row) {
        var st = global.VV_Ledger.statement(txsChrono, row.customerId);
        var filtered = global.VV_Ledger.filterEntries(st.entries, historyFilter, disputedIds);

        if (historyFilter !== "all" && filtered.length === 0) {
          return;
        }

        renderedCards += 1;
        var isExpanded = Boolean(expandedCustomerIds[row.customerId]);

        var card = document.createElement("div");
        card.className = "history-card";

        var headerBtn = document.createElement("button");
        headerBtn.type = "button";
        headerBtn.className = "history-card-header";
        headerBtn.setAttribute("aria-expanded", isExpanded ? "true" : "false");

        var topRow = document.createElement("div");
        topRow.className = "history-card-top";

        var titleWrap = document.createElement("div");
        titleWrap.className = "history-card-title";

        var avatarEl = document.createElement("span");
        avatarEl.className = "customer-avatar " + getAvatarColorClass(row.name);
        avatarEl.setAttribute("aria-hidden", "true");
        avatarEl.textContent = getInitials(row.name);

        var nameEl = document.createElement("span");
        nameEl.className = "customer-name";
        nameEl.textContent = row.name;

        var badgeLabel =
          row.status === "settled"
            ? "Settled"
            : (row.status === "advance" ? "Advance" : "Pending");
        var badgeCls =
          row.status === "settled"
            ? "status-settled"
            : (row.status === "advance" ? "status-advance" : "status-pending");

        var statusBadge = document.createElement("span");
        statusBadge.className = "status-badge " + badgeCls;
        statusBadge.textContent = badgeLabel;

        titleWrap.appendChild(avatarEl);
        titleWrap.appendChild(nameEl);
        titleWrap.appendChild(statusBadge);

        var chevronEl = document.createElement("span");
        chevronEl.className = "history-card-chevron";
        chevronEl.setAttribute("aria-hidden", "true");
        chevronEl.textContent = "▸";

        topRow.appendChild(titleWrap);
        topRow.appendChild(chevronEl);

        var statsEl = document.createElement("div");
        statsEl.className = "history-card-stats";
        var balPart =
          row.status === "advance"
            ? "Advance " + formatRupees(Math.abs(row.balance))
            : "Baaki " + formatRupees(row.balance);

        var udhaarStat = document.createElement("span");
        udhaarStat.className = "history-stat history-stat-udhaar";
        udhaarStat.textContent = "Udhaar " + formatRupees(row.udhaarTotal);

        var paymentStat = document.createElement("span");
        paymentStat.className = "history-stat history-stat-payment";
        paymentStat.textContent = "Payment " + formatRupees(row.paymentsTotal);

        var baakiStat = document.createElement("span");
        baakiStat.className = "history-stat history-stat-baaki" + (row.balance > 0 ? " is-pending" : "");
        baakiStat.textContent = balPart;

        statsEl.appendChild(udhaarStat);
        statsEl.appendChild(paymentStat);
        statsEl.appendChild(baakiStat);

        headerBtn.appendChild(topRow);
        headerBtn.appendChild(statsEl);

        var entriesEl = document.createElement("div");
        entriesEl.className = "history-card-entries";
        entriesEl.hidden = !isExpanded;

        if (isExpanded) {
          if (global.VV_ProofUI) {
            global.VV_ProofUI.renderRecentRows(entriesEl, filtered, customerNameMap);
          } else {
            renderFallbackHistoryRows(entriesEl, filtered, customerNameMap);
          }
        }

        headerBtn.addEventListener("click", function () {
          if (isEditMode || isUndoMode) return;
          expandedCustomerIds[row.customerId] = !expandedCustomerIds[row.customerId];
          renderHistory();
        });

        card.appendChild(headerBtn);
        card.appendChild(entriesEl);
        els.historyList.appendChild(card);
      })(summary.rows[i]);
    }

    if (renderedCards === 0) {
      var emptyCard = document.createElement("div");
      emptyCard.className = "card-list";
      emptyCard.appendChild(createEmptyStateBox("Abhi koi entry nahi hai.", "history"));
      els.historyList.appendChild(emptyCard);
    }

    renderHistoryItems();
  }

  function renderHistoryItems() {
    if (!els.historyItemsCard || !els.historyItemsList) return;
    var products = global.VV_Store.getProducts();

    if (els.historyItemsCount) {
      els.historyItemsCount.textContent = String(products.length);
    }
    if (els.historyItemsToggle) {
      els.historyItemsToggle.setAttribute("aria-expanded", historyItemsExpanded ? "true" : "false");
    }
    if (els.historyItemsBody) {
      els.historyItemsBody.hidden = !historyItemsExpanded;
    }

    els.historyItemsList.innerHTML = "";
    if (products.length === 0) {
      var empty = document.createElement("div");
      empty.className = "empty-note";
      empty.textContent = "Abhi koi item nahi hai.";
      els.historyItemsList.appendChild(empty);
      return;
    }

    for (var i = 0; i < products.length; i++) {
      var prod = products[i];
      var row = document.createElement("div");
      row.className = "history-item-row";

      var main = document.createElement("div");
      main.className = "history-item-main";

      var nameEl = document.createElement("div");
      nameEl.className = "history-item-name";
      nameEl.textContent = prod.name;
      main.appendChild(nameEl);

      var metaEl = document.createElement("div");
      metaEl.className = "history-item-meta";
      metaEl.textContent =
        prod.unit + " • ₹" + formatNumber(prod.price) + "/" + prod.unit;
      main.appendChild(metaEl);

      var right = document.createElement("div");
      right.className = "history-item-right";

      if (prod.tracked === false) {
        var notTrackedBadge = document.createElement("span");
        notTrackedBadge.className = "badge proof-badge-grey";
        notTrackedBadge.textContent = "Not tracked";
        right.appendChild(notTrackedBadge);
      } else {
        var isLow =
          typeof prod.reorderLevel === "number" &&
          isFinite(prod.reorderLevel) &&
          prod.stock <= prod.reorderLevel;
        var stockEl = document.createElement("span");
        stockEl.className = "history-item-stock" + (isLow ? " is-low" : "");
        stockEl.textContent = "Stock: " + formatNumber(prod.stock) + " " + prod.unit;
        right.appendChild(stockEl);
      }

      row.appendChild(main);
      row.appendChild(right);
      els.historyItemsList.appendChild(row);
    }
  }

  function switchTab(tabName) {
    if (tabName === "ledger" || tabName === "history" || tabName === "disputes") {
      activeTab = tabName;
    } else {
      activeTab = "home";
    }
    var isHome = activeTab === "home";
    var isLedger = activeTab === "ledger";
    var isHistory = activeTab === "history";
    var isDisputes = activeTab === "disputes";

    if (global.VV_ProofUI) {
      global.VV_ProofUI.hideEvidence();
      global.VV_ProofUI.clearLedgerBanner();
    }

    els.homeView.hidden = !isHome;
    els.ledgerView.hidden = !isLedger;
    if (els.historyView) els.historyView.hidden = !isHistory;
    if (els.disputesView) els.disputesView.hidden = !isDisputes;

    els.tabHome.classList.toggle("is-active", isHome);
    els.tabLedger.classList.toggle("is-active", isLedger);
    if (els.tabHistory) els.tabHistory.classList.toggle("is-active", isHistory);
    if (els.tabDisputes) els.tabDisputes.classList.toggle("is-active", isDisputes);

    if (isHome && global.VV_ProofUI) {
      global.VV_ProofUI.syncHomeVerifyButton();
    } else if (isLedger) {
      renderLedger();
    } else if (isHistory) {
      renderHistory();
    } else if (isDisputes && global.VV_ProofUI) {
      global.VV_ProofUI.renderDisputes();
    }
  }

  function handleTypedSubmit() {
    if (isEditMode || isUndoMode) return;
    var val = els.typedInput.value.trim();
    if (!val) return;
    if (isBlockedByConfirmCardForText(val)) return;
    clearIdlePrompt();
    els.typedInput.value = "";
    setTranscriptDisplay(val, false);
    global.VV_Speech.handleTypedInput(val);
  }

  function initSpeech() {
    global.VV_Speech.init({
      getContext: global.VV_Store.getContext,
      dryRun: false,

      onState: function (newState) {
        if (isEditMode || isUndoMode) {
          updateStatePill("idle");
          return;
        }
        updateStatePill(newState);
      },

      onInterim: function (transcript) {
        if (isEditMode || isUndoMode) return;
        setTranscriptDisplay(transcript, true);
      },

      onFinal: function (text) {
        if (isEditMode || isUndoMode) return;
        lastFinalText = String(text == null ? "" : text).trim();
        setTranscriptDisplay(lastFinalText, false);
        setFailureNote(0);
      },

      onParsed: function (parsed, source) {
        if (isEditMode || isUndoMode) return;
        if (!parsed) return;

        if (parsed.intent === "undo") {
          handleUndoCommand();
          return;
        }

        if (QUERY_INTENTS[parsed.intent]) {
          if (isConfirmCardVisible()) {
            if ((Array.isArray(parsed.needs) && parsed.needs.length > 0) || parsed.question !== null) {
              setTimeout(function () {
                global.VV_Speech.cancelSpeech();
                global.VV_Speech.stopListening();
              }, 0);
            }
            setStatusBanner("neutral", "Pehle current entry confirm ya cancel karein.");
            return;
          }
          handleQueryResult(parsed);
          return;
        }

        hideAnswerCard();

        if (isCompleteDraft(parsed)) {
          if (source === "manual") {
            var fromManualParsed = filterNonConfirmationUtterances(parsed.transcripts);
            collectedUtterances = fromManualParsed.length > 0 ? fromManualParsed : ["Manual entry"];
          } else {
            var fromParsed = filterNonConfirmationUtterances(parsed.transcripts);
            if (fromParsed.length > 0) {
              collectedUtterances = fromParsed;
            } else if (lastFinalText && !isConfirmationText(lastFinalText)) {
              collectedUtterances = [lastFinalText];
            } else {
              collectedUtterances = [];
            }
          }
          setStatusBanner("", "");
          showConfirmCard(parsed);
        }
      },

      onReadback: function () {
        if (isEditMode || isUndoMode) return;
      },

      onQuestion: function (questionText, parsed) {
        if (isEditMode || isUndoMode) return;
        if (parsed && QUERY_INTENTS[parsed.intent] && isConfirmCardVisible()) {
          setTimeout(function () {
            global.VV_Speech.cancelSpeech();
            global.VV_Speech.stopListening();
          }, 0);
          return;
        }
        clearIdlePrompt();
        questionSourceText = lastFinalText || questionSourceText;
        setStatusBanner("", "");
        showQuestionBanner(questionText, parsed);
      },

      onSpeak: function () {
        if (isEditMode || isUndoMode) {
          setTimeout(function () {
            if (isEditMode || isUndoMode) {
              global.VV_Speech.cancelSpeech();
              global.VV_Speech.stopListening();
            }
          }, 0);
        }
      },

      onConfirm: function (draft) {
        if (isEditMode || isUndoMode) return;
        if (els.confirmBtn) els.confirmBtn.disabled = true;
        clearIdlePrompt();
        hideAnswerCard();
        var utterancesToSave = collectedUtterances.slice();
        var outcome = saveDraftWithAutoCreate(draft, utterancesToSave, null);
        var createdAny = Boolean(outcome.createdCustomer || (outcome.createdProducts && outcome.createdProducts.length > 0));
        collectedUtterances = [];
        questionSourceText = "";
        lastConfirmDraft = null;
        hideConfirmCard();
        hideQuestionBanner();

        if (createdAny) {
          renderLedger();
          renderHistory();
          renderManualItemRows();
        }

        if (outcome.ok && outcome.result && outcome.result.ok) {
          var result = outcome.result;
          var confirmUdhaarId = result.transaction && result.transaction.type === "udhaar" ? result.transaction.id : null;
          setStatusBanner("success", buildSuccessBannerText(outcome), confirmUdhaarId);
          renderLedger();
          renderHistory();
          global.VV_Speech.speak(result.message, { autoRelisten: false });
        } else if (outcome.phase === "save" && createdAny) {
          setStatusBanner("error", "Naya customer/item ban gaya, entry save nahi hui. " + outcome.error);
        } else {
          setStatusBanner("error", outcome.error || "Save nahi ho saka.");
        }
      },

      onReject: function (rejectedDraft) {
        if (isEditMode || isUndoMode) return;
        var draftToEdit = rejectedDraft || global.VV_Speech.getDraft() || lastConfirmDraft;
        openEditMode(draftToEdit);
        // speech.js speaks "Kya galat hai? Theek kar dijiye." right after onReject returns;
        // cancel it and clear relisten so the mic cannot restart while in edit mode.
        setTimeout(function () {
          if (isEditMode) {
            global.VV_Speech.cancelSpeech();
            global.VV_Speech.stopListening();
          }
        }, 0);
      },

      onUndo: function () {
        handleUndoCommand();
      },

      onManualFallback: function (prefillDraft) {
        if (isEditMode || isUndoMode) return;
        clearIdlePrompt();
        hideAnswerCard();
        hideQuestionBanner();
        hideConfirmCard();
        setStatusBanner("neutral", "Awaz clear nahi aa rahi. Type karein ya Manual entry use karein.");
        openManualForm(prefillDraft || null);
      },

      onError: function (msg) {
        if (isEditMode || isUndoMode) return;
        setStatusBanner("error", msg);
      },

      onFailure: function (count) {
        if (isEditMode || isUndoMode) return;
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

    if (els.tabHistory) {
      els.tabHistory.addEventListener("click", function () {
        switchTab("history");
      });
    }

    if (els.historyFilters) {
      var filterBtns = els.historyFilters.querySelectorAll(".filter-chip");
      for (var fb = 0; fb < filterBtns.length; fb++) {
        (function (btn) {
          btn.addEventListener("click", function () {
            if (isEditMode || isUndoMode) return;
            historyFilter = btn.getAttribute("data-history-filter") || "all";
            renderHistory();
          });
        })(filterBtns[fb]);
      }
    }

    if (els.tabDisputes) {
      els.tabDisputes.addEventListener("click", function () {
        switchTab("disputes");
      });
    }

    els.micBtn.addEventListener("click", function () {
      if (isEditMode || isUndoMode) return;
      clearIdlePrompt();
      setStatusBanner("", "");
      global.VV_Speech.toggleMic();
    });

    els.confirmBtn.addEventListener("click", function () {
      if (isEditMode || isUndoMode) return;
      els.confirmBtn.disabled = true;
      clearIdlePrompt();
      global.VV_Speech.handleTypedInput("haan");
    });

    els.confirmEditBtn.addEventListener("click", function () {
      if (isEditMode || isUndoMode) return;
      var currentDraft = global.VV_Speech.getDraft() || lastConfirmDraft;
      openEditMode(currentDraft);
    });

    els.confirmRejectBtn.addEventListener("click", function () {
      if (isEditMode || isUndoMode) return;
      clearIdlePrompt();
      if (global.VV_Speech.getMode() === "confirm") {
        global.VV_Speech.handleTypedInput("nahi");
      } else {
        openEditMode(global.VV_Speech.getDraft() || lastConfirmDraft);
      }
    });

    els.editType.addEventListener("change", function () {
      if (!isEditMode || !editDraft) return;
      editDraft = global.VV_Edit.applyType(editDraft, els.editType.value);
      if (editDraft.intent !== "udhaar") {
        editIsSplit = false;
      } else {
        editIsSplit = Number(editDraft.cashAmount) > 0 && Number(editDraft.creditAmount) > 0;
      }
      setEditError("");
      renderEditFields();
    });

    els.editCustomer.addEventListener("change", function () {
      if (!isEditMode || !editDraft) return;
      var custId = els.editCustomer.value;
      if (custId === "__NEW__") {
        var newOptName =
          (typeof editDraft.newCustomerName === "string" && editDraft.newCustomerName.trim()) ||
          (editOriginalDraft && typeof editOriginalDraft.newCustomerName === "string"
            ? editOriginalDraft.newCustomerName.trim()
            : "");
        editDraft.newCustomerName = newOptName || null;
        editDraft.customer = {
          matched: null,
          candidates: [],
          spokenName: newOptName || ""
        };
        setEditError("");
        return;
      }
      editDraft.newCustomerName = null;
      if (Array.isArray(editDraft.warnings)) {
        editDraft.warnings = editDraft.warnings.filter(function (w) {
          return w !== "naya customer";
        });
      }
      var customers = global.VV_Store.getCustomers();
      var found = null;
      for (var i = 0; i < customers.length; i++) {
        if (customers[i].id === custId) {
          found = { id: customers[i].id, name: customers[i].name };
          break;
        }
      }
      editDraft.customer = {
        matched: found,
        candidates: [],
        spokenName: found ? found.name : ""
      };
      setEditError("");
    });

    els.editTotal.addEventListener("input", function () {
      if (!isEditMode || !editDraft) return;
      var val = parseFloat(els.editTotal.value);
      editDraft.totalAmount = isFinite(val) ? val : 0;

      if (Array.isArray(editDraft.items) && editDraft.items.length > 0) {
        var sum = global.VV_Edit.itemsSum(editDraft.items);
        editDraft.itemsTotal = sum;
        editDraft.totalOverridden = true;
        editTotalManuallyEdited = true;
        updateEditItemsHint();
      }

      if (!editIsSplit) {
        if (editDraft.intent === "udhaar") {
          editDraft.creditAmount = editDraft.totalAmount;
          editDraft.cashAmount = 0;
        } else if (editDraft.intent === "cash_sale") {
          editDraft.cashAmount = editDraft.totalAmount;
          editDraft.creditAmount = 0;
        }
      }
      setEditError("");
    });

    function onSplitInput() {
      if (!isEditMode || !editDraft) return;
      var cVal = parseFloat(els.editCash.value);
      var crVal = parseFloat(els.editCredit.value);
      editDraft.cashAmount = isFinite(cVal) ? cVal : 0;
      editDraft.creditAmount = isFinite(crVal) ? crVal : 0;
      var check = global.VV_Edit.validate(editDraft);
      if (!check.ok && check.message.indexOf("Cash aur udhaar ka total") === 0) {
        setEditError(check.message);
      } else {
        setEditError("");
      }
    }

    els.editCash.addEventListener("input", onSplitInput);
    els.editCredit.addEventListener("input", onSplitInput);

    els.editSaveBtn.addEventListener("click", handleEditSave);

    els.editCancelBtn.addEventListener("click", function () {
      if (!isEditMode) return;
      exitEditMode();
      setStatusBanner("", "");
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

    els.openManualBtn.addEventListener("click", function () {
      if (isEditMode || isUndoMode) return;
      openManualForm(null);
    });

    if (els.manualTypeGroup) {
      var typeBtns = els.manualTypeGroup.querySelectorAll(".manual-type-btn");
      for (var tb = 0; tb < typeBtns.length; tb++) {
        (function (btn) {
          btn.addEventListener("click", function () {
            setManualType(btn.getAttribute("data-manual-type"));
          });
        })(typeBtns[tb]);
      }
    }

    if (els.manualCustomer) {
      els.manualCustomer.addEventListener("change", function () {
        setManualError("");
      });
    }

    if (els.manualAddRowBtn) {
      els.manualAddRowBtn.addEventListener("click", addManualItemRow);
    }

    if (els.manualAmount) {
      els.manualAmount.addEventListener("input", function () {
        setManualError("");
      });
    }

    els.manualSaveBtn.addEventListener("click", handleManualSave);
    els.manualCloseBtn.addEventListener("click", closeManualForm);

    if (els.manualNewCustomerBtn) {
      els.manualNewCustomerBtn.addEventListener("click", openManualAddCustomer);
    }
    if (els.manualNewItemBtn) {
      els.manualNewItemBtn.addEventListener("click", function () {
        if (isEditMode || isUndoMode || !manualAddItemCtrl) return;
        manualAddItemCtrl.open();
      });
    }
    if (els.historyItemsToggle) {
      els.historyItemsToggle.addEventListener("click", function () {
        if (isEditMode || isUndoMode) return;
        historyItemsExpanded = !historyItemsExpanded;
        renderHistoryItems();
      });
    }
    if (els.historyNewItemBtn) {
      els.historyNewItemBtn.addEventListener("click", function () {
        if (isEditMode || isUndoMode || !historyAddItemCtrl) return;
        if (!historyItemsExpanded) {
          historyItemsExpanded = true;
          renderHistoryItems();
        }
        historyAddItemCtrl.open();
      });
    }
    if (els.manualAddCustomerCancelBtn) {
      els.manualAddCustomerCancelBtn.addEventListener("click", closeManualAddCustomer);
    }
    if (els.manualAddCustomerSaveBtn) {
      els.manualAddCustomerSaveBtn.addEventListener("click", function () {
        submitAddCustomer(
          els.manualAddCustomerName,
          els.manualAddCustomerError,
          "home",
          function () {
            closeManualAddCustomer();
          }
        );
      });
    }
    if (els.manualAddCustomerName) {
      els.manualAddCustomerName.addEventListener("keydown", function (e) {
        if (e.key === "Enter") {
          e.preventDefault();
          els.manualAddCustomerSaveBtn.click();
        }
      });
    }

    if (els.openAddCustomerBtn) {
      els.openAddCustomerBtn.addEventListener("click", openLedgerAddCustomer);
    }
    if (els.addCustomerCancelBtn) {
      els.addCustomerCancelBtn.addEventListener("click", closeLedgerAddCustomer);
    }
    if (els.addCustomerSaveBtn) {
      els.addCustomerSaveBtn.addEventListener("click", function () {
        submitAddCustomer(
          els.addCustomerName,
          els.addCustomerError,
          "ledger",
          function () {
            closeLedgerAddCustomer();
          }
        );
      });
    }
    if (els.addCustomerName) {
      els.addCustomerName.addEventListener("keydown", function (e) {
        if (e.key === "Enter") {
          e.preventDefault();
          els.addCustomerSaveBtn.click();
        }
      });
    }

    function performDemoReset() {
      if (!global.confirm("Reset demo data? All saved transactions and added customers will be cleared.")) {
        return false;
      }
      if (isEditMode) {
        exitEditMode();
      }
      if (isUndoMode) {
        closeUndoCard();
      }
      global.VV_Store.resetDemoData();
      global.VV_Speech.reset();
      lastFinalText = "";
      questionSourceText = "";
      collectedUtterances = [];
      lastConfirmDraft = null;
      clearIdlePrompt();
      hideAnswerCard();
      hideQuestionBanner();
      hideConfirmCard();
      closeManualForm();
      closeLedgerAddCustomer();
      closeHistoryAddItem();
      setStatusBanner("", "");
      showBannerEl(els.historyBanner, "", "");
      if (global.VV_ProofUI) {
        global.VV_ProofUI.resetUi();
      }
      setFailureNote(0);
      setTranscriptDisplay("", false);
      historyFilter = "all";
      expandedCustomerIds = {};
      historyItemsExpanded = false;
      renderLedger();
      renderHistory();
      renderManualItemRows();
      return true;
    }

    els.resetDemoBtn.addEventListener("click", performDemoReset);

    if (els.ownerResetDemoBtn) {
      els.ownerResetDemoBtn.addEventListener("click", function () {
        if (performDemoReset()) {
          closeOwnerSheet();
        }
      });
    }

    if (els.ownerProfileBtn) {
      els.ownerProfileBtn.addEventListener("click", function () {
        openOwnerSheet(els.ownerProfileBtn);
      });
    }

    if (els.ownerSheetCloseBtn) {
      els.ownerSheetCloseBtn.addEventListener("click", closeOwnerSheet);
    }

    if (els.ownerSheetBackdrop) {
      els.ownerSheetBackdrop.addEventListener("click", function (e) {
        if (e.target === els.ownerSheetBackdrop) {
          closeOwnerSheet();
        }
      });
    }

    if (els.ownerSaveBtn) {
      els.ownerSaveBtn.addEventListener("click", handleOwnerProfileSave);
    }

    if (els.ownerMobileInput) {
      els.ownerMobileInput.addEventListener("input", function () {
        setOwnerMobileError("");
      });
    }

    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && els.ownerSheetBackdrop && !els.ownerSheetBackdrop.hidden) {
        e.preventDefault();
        closeOwnerSheet();
      }
    });
  }

  function generateDukaanId() {
    if (!sessionDukaanId) {
      sessionDukaanId = "VV-" + String(Math.floor(1000 + Math.random() * 9000));
    }
    return sessionDukaanId;
  }

  function normalizeOwnerProfile(raw) {
    var obj = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
    var shop = typeof obj.shopName === "string" ? obj.shopName.trim().slice(0, 40) : "";
    var owner = typeof obj.ownerName === "string" ? obj.ownerName.trim().slice(0, 40) : "";
    var mobile = typeof obj.mobile === "string" ? obj.mobile.trim() : "";
    if (mobile && !/^\d{10}$/.test(mobile)) {
      mobile = "";
    }
    var dukaanId = typeof obj.dukaanId === "string" && /^VV-\d{4}$/.test(obj.dukaanId)
      ? obj.dukaanId
      : generateDukaanId();
    var saved = typeof obj.saved === "boolean"
      ? obj.saved
      : Boolean(shop || owner || mobile);
    return {
      shopName: shop || OWNER_PROFILE_DEFAULTS.shopName,
      ownerName: owner,
      mobile: mobile,
      dukaanId: dukaanId,
      saved: saved
    };
  }

  function loadOwnerProfile() {
    try {
      var raw = global.localStorage.getItem(OWNER_PROFILE_STORAGE_KEY);
      if (!raw) {
        var fresh = normalizeOwnerProfile({ dukaanId: generateDukaanId(), saved: false });
        saveOwnerProfileStorage(fresh);
        return fresh;
      }
      var parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return normalizeOwnerProfile({ dukaanId: generateDukaanId(), saved: false });
      }
      var hadValidId = typeof parsed.dukaanId === "string" && /^VV-\d{4}$/.test(parsed.dukaanId);
      var norm = normalizeOwnerProfile(parsed);
      if (!hadValidId) {
        saveOwnerProfileStorage(norm);
      }
      return norm;
    } catch (e) {
      return normalizeOwnerProfile({ dukaanId: generateDukaanId(), saved: false });
    }
  }

  function saveOwnerProfileStorage(profile) {
    try {
      global.localStorage.setItem(OWNER_PROFILE_STORAGE_KEY, JSON.stringify(profile));
      return true;
    } catch (e) {
      return false;
    }
  }

  function renderOwnerSheetHero(profile) {
    var p = normalizeOwnerProfile(profile);
    var avatarInitials = p.ownerName
      ? getInitials(p.ownerName)
      : (p.saved && p.shopName ? getInitials(p.shopName) : "+");
    if (els.ownerSheetAvatar) {
      els.ownerSheetAvatar.textContent = avatarInitials;
    }
    if (els.ownerSheetShopDisplay) {
      els.ownerSheetShopDisplay.textContent = p.shopName || OWNER_PROFILE_DEFAULTS.shopName;
    }
    if (els.ownerSheetOwnerDisplay) {
      els.ownerSheetOwnerDisplay.textContent = p.ownerName || "";
    }
    if (els.ownerSheetDukaanId) {
      els.ownerSheetDukaanId.textContent = "Dukaan ID: " + p.dukaanId;
    }
  }

  function renderOwnerProfileHeader(profile) {
    if (!els.ownerProfileBtn) return;
    var p = normalizeOwnerProfile(profile);
    var avatarEl = els.ownerProfileBtn.querySelector(".owner-chip-avatar");
    var labelEl = els.ownerProfileBtn.querySelector(".owner-chip-label");
    var dotEl = els.ownerProfileBtn.querySelector(".owner-chip-dot");

    var initials = p.ownerName
      ? getInitials(p.ownerName)
      : (p.saved && p.shopName ? getInitials(p.shopName) : "+");
    var labelText = p.saved ? (p.shopName || OWNER_PROFILE_DEFAULTS.shopName) : "Profile banayein";

    if (avatarEl && labelEl) {
      avatarEl.textContent = initials;
      labelEl.textContent = labelText;
      if (dotEl) {
        dotEl.hidden = Boolean(p.saved);
      }
    } else {
      els.ownerProfileBtn.textContent = labelText;
    }
    els.ownerProfileBtn.title = labelText;
    renderOwnerSheetHero(p);
  }

  function setOwnerMobileError(message) {
    setInlineError(els.ownerMobileError, message);
  }

  function clearOwnerSaveStatus() {
    if (ownerSaveStatusTimer !== null) {
      clearTimeout(ownerSaveStatusTimer);
      ownerSaveStatusTimer = null;
    }
    if (els.ownerSaveStatus) {
      els.ownerSaveStatus.hidden = true;
      els.ownerSaveStatus.textContent = "";
    }
  }

  function showOwnerSaveStatus(message) {
    clearOwnerSaveStatus();
    if (!els.ownerSaveStatus || !message) return;
    els.ownerSaveStatus.hidden = false;
    els.ownerSaveStatus.textContent = message;
    ownerSaveStatusTimer = setTimeout(function () {
      ownerSaveStatusTimer = null;
      if (els.ownerSaveStatus) {
        els.ownerSaveStatus.hidden = true;
        els.ownerSaveStatus.textContent = "";
      }
    }, 2000);
  }

  function setMainContentHiddenForSheet(hiddenFlag) {
    if (els.appShell) {
      if (hiddenFlag) els.appShell.setAttribute("aria-hidden", "true");
      else els.appShell.removeAttribute("aria-hidden");
    }
    if (els.appMain) {
      if (hiddenFlag) els.appMain.setAttribute("aria-hidden", "true");
      else els.appMain.removeAttribute("aria-hidden");
    }
  }

  function openOwnerSheet(triggerEl) {
    if (!els.ownerSheetBackdrop || !els.ownerSheet) return;
    ownerSheetLastFocusEl = triggerEl || document.activeElement;
    var profile = loadOwnerProfile();
    if (els.ownerShopInput) els.ownerShopInput.value = profile.shopName;
    if (els.ownerNameInput) els.ownerNameInput.value = profile.ownerName;
    if (els.ownerMobileInput) els.ownerMobileInput.value = profile.mobile;
    renderOwnerSheetHero(profile);
    setOwnerMobileError("");
    clearOwnerSaveStatus();
    if (els.ownerSaveBtn) els.ownerSaveBtn.disabled = false;
    setMainContentHiddenForSheet(true);
    els.ownerSheetBackdrop.hidden = false;
    els.ownerSheet.focus();
  }

  function closeOwnerSheet() {
    if (!els.ownerSheetBackdrop || els.ownerSheetBackdrop.hidden) return;
    els.ownerSheetBackdrop.hidden = true;
    setMainContentHiddenForSheet(false);
    setOwnerMobileError("");
    clearOwnerSaveStatus();
    var focusTarget = ownerSheetLastFocusEl || els.ownerProfileBtn;
    ownerSheetLastFocusEl = null;
    if (focusTarget && typeof focusTarget.focus === "function" && document.body.contains(focusTarget)) {
      focusTarget.focus();
    }
  }

  function handleOwnerProfileSave() {
    if (!els.ownerSaveBtn) return;
    els.ownerSaveBtn.disabled = true;
    setOwnerMobileError("");
    clearOwnerSaveStatus();

    var shopRaw = els.ownerShopInput ? els.ownerShopInput.value.trim().slice(0, 40) : "";
    var ownerRaw = els.ownerNameInput ? els.ownerNameInput.value.trim().slice(0, 40) : "";
    var mobileRaw = els.ownerMobileInput ? els.ownerMobileInput.value.trim() : "";

    if (mobileRaw !== "" && !/^\d{10}$/.test(mobileRaw)) {
      setOwnerMobileError("10 digit ka mobile number daalein.");
      els.ownerSaveBtn.disabled = false;
      return;
    }

    var currentProfile = loadOwnerProfile();
    var nextProfile = {
      shopName: shopRaw || OWNER_PROFILE_DEFAULTS.shopName,
      ownerName: ownerRaw,
      mobile: mobileRaw,
      dukaanId: currentProfile.dukaanId || generateDukaanId(),
      saved: true
    };

    saveOwnerProfileStorage(nextProfile);
    if (els.ownerShopInput) els.ownerShopInput.value = nextProfile.shopName;
    if (els.ownerNameInput) els.ownerNameInput.value = nextProfile.ownerName;
    if (els.ownerMobileInput) els.ownerMobileInput.value = nextProfile.mobile;
    renderOwnerProfileHeader(nextProfile);
    showOwnerSaveStatus("Profile save ho gaya.");
    els.ownerSaveBtn.disabled = false;
  }

  function cacheDom() {
    els.appShell = document.querySelector(".app-shell");
    els.appMain = document.querySelector(".app-main");
    els.ownerProfileBtn = $("owner-profile-btn");
    els.ownerSheetBackdrop = $("owner-sheet-backdrop");
    els.ownerSheet = $("owner-sheet");
    els.ownerSheetCloseBtn = $("owner-sheet-close-btn");
    els.ownerShopInput = $("owner-shop-input");
    els.ownerNameInput = $("owner-name-input");
    els.ownerMobileInput = $("owner-mobile-input");
    els.ownerMobileError = $("owner-mobile-error");
    els.ownerSaveStatus = $("owner-save-status");
    els.ownerSaveBtn = $("owner-save-btn");
    els.ownerSheetAvatar = $("owner-sheet-avatar");
    els.ownerSheetShopDisplay = $("owner-sheet-shop-display");
    els.ownerSheetOwnerDisplay = $("owner-sheet-owner-display");
    els.ownerSheetDukaanId = $("owner-sheet-dukaan-id");
    els.ownerResetDemoBtn = $("owner-reset-demo-btn");
    els.voicePanel = $("voice-panel");
    els.transcriptLabel = $("transcript-label");
    els.totalUdhaarSub = $("total-udhaar-sub");
    els.statePill = $("state-pill");
    els.homeView = $("home-view");
    els.ledgerView = $("ledger-view");
    els.historyView = $("history-view");
    els.disputesView = $("disputes-view");
    els.evidenceView = $("evidence-view");
    els.ledgerBanner = $("ledger-banner");
    els.historyBanner = $("history-banner");
    els.historyTotalUdhaar = $("history-total-udhaar");
    els.historyTotalPayment = $("history-total-payment");
    els.historyTotalBaaki = $("history-total-baaki");
    els.historyFilters = $("history-filters");
    els.historyList = $("history-list");
    els.historyItemsCard = $("history-items-card");
    els.historyItemsToggle = $("history-items-toggle");
    els.historyItemsCount = $("history-items-count");
    els.historyItemsBody = $("history-items-body");
    els.historyNewItemBtn = $("history-new-item-btn");
    els.historyAddItemBox = $("history-add-item-box");
    els.historyItemsList = $("history-items-list");
    els.disputesList = $("disputes-list");
    els.transcriptBox = $("transcript-box");
    els.micBtn = $("mic-btn");
    els.questionBanner = $("question-banner");
    els.questionText = $("question-text");
    els.questionHelpers = $("question-helpers");
    els.confirmIdlePrompt = $("confirm-idle-prompt");
    els.confirmCard = $("confirm-card");
    els.confirmReadonly = $("confirm-readonly");
    els.confirmTypeBadge = $("confirm-type-badge");
    els.confirmCustomer = $("confirm-customer");
    els.confirmAutoBadges = $("confirm-auto-badges");
    els.confirmSimilarGuard = $("confirm-similar-guard");
    els.confirmSimilarText = $("confirm-similar-text");
    els.confirmSimilarActions = $("confirm-similar-actions");
    els.confirmItems = $("confirm-items");
    els.confirmAmount = $("confirm-amount");
    els.confirmSplit = $("confirm-split");
    els.confirmWarnings = $("confirm-warnings");
    els.confirmBtn = $("confirm-btn");
    els.confirmEditBtn = $("confirm-edit-btn");
    els.confirmRejectBtn = $("confirm-reject-btn");
    els.editModeView = $("edit-mode-view");
    els.editType = $("edit-type");
    els.editCustomerWrap = $("edit-customer-wrap");
    els.editCustomer = $("edit-customer");
    els.editItemsWrap = $("edit-items-wrap");
    els.editItemsList = $("edit-items-list");
    els.editTotal = $("edit-total");
    els.editItemsTotalHint = $("edit-items-total-hint");
    els.editSplitWrap = $("edit-split-wrap");
    els.editCash = $("edit-cash");
    els.editCredit = $("edit-credit");
    els.editError = $("edit-error");
    els.editSaveBtn = $("edit-save-btn");
    els.editCancelBtn = $("edit-cancel-btn");
    els.feedbackBanner = $("feedback-banner");
    els.feedbackBannerText = $("feedback-banner-text");
    els.homeVerifyBtn = $("home-verify-btn");
    els.failureNote = $("failure-note");
    els.typedInput = $("typed-input");
    els.sendBtn = $("send-btn");
    els.quickChips = $("quick-chips");
    els.openManualBtn = $("open-manual-btn");
    els.manualFormCard = $("manual-form-card");
    els.manualTypeGroup = $("manual-type-group");
    els.manualCustomerWrap = $("manual-customer-wrap");
    els.manualCustomerLabel = $("manual-customer-label");
    els.manualCustomer = $("manual-customer");
    els.manualNewCustomerBtn = $("manual-new-customer-btn");
    els.manualAddCustomerBox = $("manual-add-customer-box");
    els.manualAddCustomerName = $("manual-add-customer-name");
    els.manualAddCustomerError = $("manual-add-customer-error");
    els.manualAddCustomerSaveBtn = $("manual-add-customer-save-btn");
    els.manualAddCustomerCancelBtn = $("manual-add-customer-cancel-btn");
    els.manualItemsWrap = $("manual-items-wrap");
    els.manualItemsList = $("manual-items-list");
    els.manualAddRowBtn = $("manual-add-row-btn");
    els.manualLiveTotal = $("manual-live-total");
    els.manualNewItemBtn = $("manual-new-item-btn");
    els.manualAddItemBox = $("manual-add-item-box");
    els.manualAmountWrap = $("manual-amount-wrap");
    els.manualAmount = $("manual-amount");
    els.manualError = $("manual-error");
    els.manualSaveBtn = $("manual-save-btn");
    els.manualCloseBtn = $("manual-close-btn");
    els.openAddCustomerBtn = $("open-add-customer-btn");
    els.addCustomerCard = $("add-customer-card");
    els.addCustomerName = $("add-customer-name");
    els.addCustomerError = $("add-customer-error");
    els.addCustomerSaveBtn = $("add-customer-save-btn");
    els.addCustomerCancelBtn = $("add-customer-cancel-btn");
    els.totalUdhaarValue = $("total-udhaar-value");
    els.customerList = $("customer-list");
    els.resetDemoBtn = $("reset-demo-btn");
    els.tabHome = $("tab-home");
    els.tabLedger = $("tab-ledger");
    els.tabHistory = $("tab-history");
    els.tabDisputes = $("tab-disputes");
    els.proofSheetBackdrop = $("proof-sheet-backdrop");
    els.proofSheet = $("proof-sheet");
    els.proofSheetMessage = $("proof-sheet-message");
    els.proofSheetError = $("proof-sheet-error");
    els.proofSheetActions = $("proof-sheet-actions");
    els.proofSheetDisputeStep = $("proof-sheet-dispute-step");
    els.proofDisputeNote = $("proof-dispute-note");
    els.proofDisputeSubmitBtn = $("proof-dispute-submit-btn");
    els.proofDisputeBackBtn = $("proof-dispute-back-btn");
    els.proofSheetCloseBtn = $("proof-sheet-close-btn");
  }

  function formatListeningCounter(sec) {
    var s = typeof sec === "number" && sec >= 0 ? Math.floor(sec) : 0;
    var mins = Math.floor(s / 60);
    var rem = s % 60;
    return mins + ":" + (rem < 10 ? "0" + rem : String(rem));
  }

  function stopListeningVisualTimer() {
    if (listeningTimerId !== null) {
      clearInterval(listeningTimerId);
      listeningTimerId = null;
    }
    listeningSeconds = 0;
  }

  function syncVoicePanelVisualState() {
    if (!els.voicePanel || !els.statePill) return;
    var cls = els.statePill.classList;
    var state = "idle";
    if (cls.contains("state-listening")) {
      state = "listening";
    } else if (cls.contains("state-speaking")) {
      state = "speaking";
    } else if (cls.contains("state-processing")) {
      state = "processing";
    }

    var wasListening = els.voicePanel.classList.contains("is-listening");
    els.voicePanel.classList.remove("is-idle", "is-listening", "is-speaking", "is-processing");
    els.voicePanel.classList.add("is-" + state);

    if (state === "listening") {
      if (!wasListening || listeningTimerId === null) {
        stopListeningVisualTimer();
        if (els.transcriptLabel) {
          els.transcriptLabel.textContent = "Sun raha hoon... 0:00";
        }
        listeningTimerId = setInterval(function () {
          listeningSeconds += 1;
          if (els.transcriptLabel) {
            els.transcriptLabel.textContent = "Sun raha hoon... " + formatListeningCounter(listeningSeconds);
          }
        }, 1000);
      }
    } else {
      stopListeningVisualTimer();
      if (els.transcriptLabel) {
        if (state === "speaking") {
          els.transcriptLabel.textContent = "Bol raha hoon...";
        } else if (state === "processing") {
          els.transcriptLabel.textContent = "Processing...";
        } else {
          els.transcriptLabel.textContent = "LIVE TRANSCRIPT";
        }
      }
    }
  }

  function initVoicePanelVisualObserver() {
    syncVoicePanelVisualState();
    if (typeof MutationObserver === "undefined" || !els.statePill) return;
    var observer = new MutationObserver(syncVoicePanelVisualState);
    observer.observe(els.statePill, { attributes: true, attributeFilter: ["class"] });
  }

  function syncLedgerSubLine() {
    if (!els.totalUdhaarSub || !els.customerList) return;
    var count = els.customerList.querySelectorAll(".customer-row").length;
    els.totalUdhaarSub.textContent =
      count === 0
        ? "Sab hisaab clear hai"
        : count + (count === 1 ? " customer ka udhaar baaki" : " customers ka udhaar baaki");
  }

  function initLedgerSubObserver() {
    syncLedgerSubLine();
    if (typeof MutationObserver === "undefined" || !els.customerList) return;
    var observer = new MutationObserver(syncLedgerSubLine);
    observer.observe(els.customerList, { childList: true });
  }

  function decorateDisputeAvatars() {
    if (!els.disputesList) return;
    var rows = els.disputesList.querySelectorAll(".dispute-row");
    for (var i = 0; i < rows.length; i++) {
      var top = rows[i].querySelector(".dispute-row-top");
      if (!top || top.querySelector(".customer-avatar")) continue;
      var custEl = top.querySelector(".dispute-customer");
      var custName = custEl ? custEl.textContent : "Customer";
      var avatarEl = document.createElement("span");
      avatarEl.className = "customer-avatar dispute-avatar " + getAvatarColorClass(custName);
      avatarEl.setAttribute("aria-hidden", "true");
      avatarEl.textContent = getInitials(custName);
      top.insertBefore(avatarEl, top.firstChild);
    }
  }

  function initDisputesAvatarObserver() {
    decorateDisputeAvatars();
    if (typeof MutationObserver === "undefined" || !els.disputesList) return;
    var observer = new MutationObserver(decorateDisputeAvatars);
    observer.observe(els.disputesList, { childList: true });
  }

  function init() {
    cacheDom();
    global.VV_Store.init();
    if (global.VV_ProofUI) {
      global.VV_ProofUI.init({
        els: els,
        getActiveTab: function () { return activeTab; },
        switchTab: switchTab,
        renderLedger: renderLedger,
        renderHistory: renderHistory,
        setStatusBanner: setStatusBanner,
        formatTxTime: formatTxTime
      });
    }
    initSpeech();
    manualAddItemCtrl = createAddItemController(els.manualAddItemBox, "manual", function (added) {
      var targetIdx = -1;
      for (var i = 0; i < manualRows.length; i++) {
        if (!String(manualRows[i].productId || "").trim()) {
          targetIdx = i;
          break;
        }
      }
      var rateStr = formatNumber(added.price);
      if (targetIdx !== -1) {
        manualRows[targetIdx].productId = added.id;
        manualRows[targetIdx].rate = rateStr;
      } else {
        var maxRows = global.VV_Manual ? global.VV_Manual.MAX_ROWS : 10;
        if (manualRows.length < maxRows) {
          manualRows.push({ productId: added.id, qty: "", rate: rateStr });
        } else {
          manualRows[manualRows.length - 1].productId = added.id;
          manualRows[manualRows.length - 1].rate = rateStr;
        }
      }
      refreshProductDependents();
      setManualError("");
      setStatusBanner("success", "Naya item " + added.name + " add hua.", null);
    });
    historyAddItemCtrl = createAddItemController(els.historyAddItemBox, "history", function (added) {
      refreshProductDependents();
      showBannerEl(els.historyBanner, "success", "Naya item " + added.name + " add hua.");
    });
    renderQuickCommands();
    renderLedger();
    renderHistory();
    bindEvents();
    renderOwnerProfileHeader(loadOwnerProfile());
    initVoicePanelVisualObserver();
    initLedgerSubObserver();
    initDisputesAvatarObserver();
    updateStatePill(global.VV_Speech.getState());
    setTranscriptDisplay("", false);
  }

  global.VV_App = {
    init: init,
    switchTab: switchTab,
    renderLedger: renderLedger,
    renderHistory: renderHistory
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})(window);

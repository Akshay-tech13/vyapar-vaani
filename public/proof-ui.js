/**
 * Vyapar Vaani - Proof, Verification Sheet, Disputes & Evidence UI
 *
 * Pure vanilla JavaScript (no ES6 modules, no external libraries).
 * Exposes window.VV_ProofUI.
 */
(function (global) {
  "use strict";

  var hooks = null;
  var currentSheetTxId = null;
  var sheetLastFocusEl = null;
  var evidenceTxId = null;
  var evidenceReturnTab = "ledger";
  var evidenceLastFocusEl = null;
  var correctionFormOpen = false;
  var correctionDraftAmount = "";
  var correctionDraftReason = "";
  var lastHomeTxId = null;

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function clearNode(node) {
    if (!node) return;
    while (node.firstChild) {
      node.removeChild(node.firstChild);
    }
  }

  function formatRupeesAmount(val) {
    var num = typeof val === "number" && isFinite(val) ? val : 0;
    var formatted = global.VV_Proof.formatAmount(Math.abs(num));
    if (num < 0) return "-₹" + formatted;
    return "₹" + formatted;
  }

  function formatSignedRupees(val) {
    var num = typeof val === "number" && isFinite(val) ? val : 0;
    var formatted = global.VV_Proof.formatAmount(Math.abs(num));
    if (num < 0) return "-₹" + formatted;
    if (num > 0) return "+₹" + formatted;
    return "₹0";
  }

  function formatSignedNumber(val) {
    var num = typeof val === "number" && isFinite(val) ? val : 0;
    var formatted = global.VV_Proof.formatAmount(Math.abs(num));
    if (num < 0) return "-" + formatted;
    if (num > 0) return "+" + formatted;
    return "0";
  }

  function formatTxTime(isoString) {
    if (hooks && typeof hooks.formatTxTime === "function") {
      return hooks.formatTxTime(isoString);
    }
    var d = new Date(isoString);
    if (isNaN(d.getTime())) return "";
    return d.toISOString().slice(0, 16).replace("T", " ");
  }

  function getCustomersMap() {
    var list = global.VV_Store.getCustomers();
    var map = {};
    for (var i = 0; i < list.length; i++) {
      map[list[i].id] = list[i];
    }
    return map;
  }

  function findTxById(txId) {
    if (!txId) return null;
    var txs = global.VV_Store.getTransactions();
    for (var i = 0; i < txs.length; i++) {
      if (txs[i].id === txId) return txs[i];
    }
    return null;
  }

  function findSavedCorrectionForOriginal(originalId) {
    if (!originalId) return null;
    var txs = global.VV_Store.getTransactions();
    for (var i = 0; i < txs.length; i++) {
      if (
        txs[i].type === "correction" &&
        txs[i].status === "saved" &&
        txs[i].linkedTransactionId === originalId
      ) {
        return txs[i];
      }
    }
    return null;
  }

  function createProofBadge(status) {
    var info = global.VV_Proof.badgeFor(status);
    return el("span", "badge proof-badge proof-badge-" + info.tone, info.label);
  }

  function setBannerEl(bannerEl, textEl, kind, message) {
    if (!bannerEl) return;
    if (!message) {
      bannerEl.hidden = true;
      if (textEl) textEl.textContent = "";
      else bannerEl.textContent = "";
      bannerEl.className = "banner";
      return;
    }
    bannerEl.hidden = false;
    bannerEl.className = "banner banner-" + kind;
    if (textEl) textEl.textContent = message;
    else bannerEl.textContent = message;
  }

  function showProofActionBanner(message) {
    if (!hooks) return;
    var tab = hooks.getActiveTab();
    if (tab === "home" && hooks.els.feedbackBanner) {
      hooks.setStatusBanner("success", message, lastHomeTxId);
    } else if (tab === "history" && hooks.els.historyBanner) {
      setBannerEl(hooks.els.historyBanner, null, "success", message);
    } else if (hooks.els.ledgerBanner) {
      setBannerEl(hooks.els.ledgerBanner, null, "success", message);
    }
  }

  function clearLedgerBanner() {
    if (hooks && hooks.els.ledgerBanner) {
      setBannerEl(hooks.els.ledgerBanner, null, "", "");
    }
    if (hooks && hooks.els.historyBanner) {
      setBannerEl(hooks.els.historyBanner, null, "", "");
    }
  }

  function syncHomeVerifyButton(txId) {
    if (txId !== undefined) {
      lastHomeTxId = txId;
    }
    if (!hooks || !hooks.els.homeVerifyBtn) return;
    var btn = hooks.els.homeVerifyBtn;
    if (!lastHomeTxId || hooks.els.feedbackBanner.hidden) {
      btn.hidden = true;
      return;
    }
    var tx = findTxById(lastHomeTxId);
    if (!tx) {
      btn.hidden = true;
      return;
    }
    var status = global.VV_Store.getProofStatus(tx.id);
    if (global.VV_Proof.canVerify(tx, status)) {
      btn.hidden = false;
    } else {
      btn.hidden = true;
    }
  }

  function refreshAll() {
    if (hooks && typeof hooks.renderLedger === "function") {
      hooks.renderLedger();
    }
    if (hooks && typeof hooks.renderHistory === "function") {
      hooks.renderHistory();
    }
    renderDisputes();
    syncHomeVerifyButton();
    if (evidenceTxId && hooks && hooks.els.evidenceView && !hooks.els.evidenceView.hidden) {
      renderEvidenceView();
    }
  }

  function renderRecentRows(container, transactions, customerNameMap) {
    if (!container) return;
    clearNode(container);

    if (!transactions || transactions.length === 0) {
      container.appendChild(el("div", "empty-note", "Abhi koi entry nahi hai."));
      return;
    }

    var txTypeMeta = {
      udhaar: { label: "Udhaar", cls: "badge-udhaar" },
      payment: { label: "Payment", cls: "badge-payment" },
      sale: { label: "Cash Sale", cls: "badge-sale" },
      correction: { label: "Correction", cls: "badge-correction" },
      reversal: { label: "Reversed entry", cls: "badge-reversal" }
    };

    for (var i = 0; i < transactions.length; i++) {
      var tx = transactions[i];
      var meta = txTypeMeta[tx.type] || { label: tx.type, cls: "badge-udhaar" };
      var who = tx.customerId ? (customerNameMap[tx.customerId] || "Customer") : "Cash sale";
      var warnText =
        Array.isArray(tx.warnings) && tx.warnings.length > 0
          ? tx.warnings.join(" • ")
          : "";

      var isOpening = global.VV_Proof.isOpeningEntry(tx);
      var isReversed = tx.status === "reversed";
      var showProof = !isOpening && !isReversed && (tx.type === "udhaar" || tx.type === "correction");
      var proofStatus = showProof ? global.VV_Store.getProofStatus(tx.id) : null;

      var row = el("div", isReversed ? "recent-row recent-row-reversed" : "recent-row");
      var main = el("div", "recent-main");

      var top = el("div", "recent-top");
      top.appendChild(el("span", "badge " + meta.cls, meta.label));
      top.appendChild(el("span", "recent-who", who));
      if (isReversed) {
        top.appendChild(el("span", "badge badge-reversed", "Reversed"));
      } else if (showProof) {
        top.appendChild(createProofBadge(proofStatus));
      }
      var amtText =
        tx.type === "correction"
          ? formatSignedRupees(tx.balanceEffect)
          : formatRupeesAmount(tx.totalAmount);
      top.appendChild(el("span", "recent-amount", amtText));
      main.appendChild(top);

      var metaRow = el("div", "recent-meta");
      metaRow.appendChild(el("span", "recent-time", formatTxTime(tx.datetime)));
      if (isOpening) {
        metaRow.appendChild(el("span", "recent-opening-label", "Opening balance"));
      }
      if (warnText) {
        metaRow.appendChild(el("span", "recent-warnings", warnText));
      }
      main.appendChild(metaRow);

      if (tx.editNote) {
        main.appendChild(el("div", "recent-edit-note", tx.editNote));
      }

      if (showProof) {
        var canVer = global.VV_Proof.canVerify(tx, proofStatus);
        var canEv = proofStatus !== "pending";
        if (canVer || canEv) {
          var actions = el("div", "recent-actions");
          if (canVer) {
            (function (targetId) {
              var vBtn = el("button", "btn btn-outline btn-sm", "Verify");
              vBtn.type = "button";
              vBtn.addEventListener("click", function () {
                openVerificationSheet(targetId, vBtn);
              });
              actions.appendChild(vBtn);
            })(tx.id);
          }
          if (canEv) {
            (function (targetId) {
              var eBtn = el("button", "btn btn-outline btn-sm", "Evidence");
              eBtn.type = "button";
              eBtn.addEventListener("click", function () {
                var retTab = (hooks && typeof hooks.getActiveTab === "function" && hooks.getActiveTab()) || "history";
                openEvidence(targetId, retTab, eBtn);
              });
              actions.appendChild(eBtn);
            })(tx.id);
          }
          main.appendChild(actions);
        }
      }

      row.appendChild(main);
      container.appendChild(row);
    }
  }

  function getDisputedTransactions() {
    var txs = global.VV_Store.getTransactions();
    var disputed = [];
    for (var i = 0; i < txs.length; i++) {
      var tx = txs[i];
      if (tx.type !== "udhaar") continue;
      var events = global.VV_Store.getProofEvents(tx.id);
      var hadDispute = false;
      for (var j = 0; j < events.length; j++) {
        if (events[j].type === "customer_disputed") {
          hadDispute = true;
          break;
        }
      }
      if (!hadDispute) continue;
      var status = global.VV_Store.getProofStatus(tx.id);
      var timeMs = Date.parse(tx.datetime);
      disputed.push({
        tx: tx,
        status: status,
        isOpen: status === "disputed" || status === "resolvedWithCorrection",
        timeMs: isFinite(timeMs) ? timeMs : 0
      });
    }

    disputed.sort(function (a, b) {
      if (a.isOpen !== b.isOpen) {
        return a.isOpen ? -1 : 1;
      }
      return b.timeMs - a.timeMs;
    });

    return disputed;
  }

  function renderDisputes() {
    if (!hooks || !hooks.els.disputesList) return;
    var container = hooks.els.disputesList;
    clearNode(container);

    var items = getDisputedTransactions();
    if (items.length === 0) {
      container.appendChild(
        el(
          "div",
          "empty-note",
          "Abhi koi dispute nahi hai. Ledger me kisi udhaar par Verify dabakar Galat chunein."
        )
      );
      return;
    }

    var custMap = getCustomersMap();
    for (var i = 0; i < items.length; i++) {
      (function (entry) {
        var tx = entry.tx;
        var custName = tx.customerId && custMap[tx.customerId] ? custMap[tx.customerId].name : "Customer";
        var rowBtn = el("button", "dispute-row");
        rowBtn.type = "button";

        var top = el("div", "dispute-row-top");
        top.appendChild(el("span", "dispute-customer", custName));
        top.appendChild(el("span", "dispute-amount", formatRupeesAmount(tx.totalAmount)));
        rowBtn.appendChild(top);

        var bottom = el("div", "dispute-row-bottom");
        bottom.appendChild(el("span", "recent-time", formatTxTime(tx.datetime)));
        bottom.appendChild(createProofBadge(entry.status));
        rowBtn.appendChild(bottom);

        rowBtn.addEventListener("click", function () {
          openEvidence(tx.id, "disputes", rowBtn);
        });
        container.appendChild(rowBtn);
      })(items[i]);
    }
  }

  function setSheetError(msg) {
    if (!hooks || !hooks.els.proofSheetError) return;
    setBannerEl(hooks.els.proofSheetError, null, msg ? "error" : "", msg || "");
  }

  function showSheetStep1(tx) {
    var els = hooks.els;
    els.proofSheetDisputeStep.hidden = true;
    els.proofSheetActions.hidden = false;
    els.proofDisputeNote.value = "";
    setSheetError("");
    clearNode(els.proofSheetActions);

    var status = global.VV_Store.getProofStatus(tx.id);

    if (tx.type === "correction") {
      var corrSahiBtn = el("button", "btn btn-success", "Sahi");
      corrSahiBtn.type = "button";
      corrSahiBtn.addEventListener("click", function () {
        corrSahiBtn.disabled = true;
        setSheetError("");
        var res = global.VV_Store.addProofEvent(tx.id, "correction_confirmed", "");
        if (!res || !res.ok) {
          setSheetError((res && res.error) || "Action fail ho gaya.");
          corrSahiBtn.disabled = false;
          return;
        }
        closeVerificationSheet();
        showProofActionBanner("Customer ne Sahi bola.");
        refreshAll();
      });
      els.proofSheetActions.appendChild(corrSahiBtn);
      return;
    }

    var sahiBtn = el("button", "btn btn-success", "Sahi");
    sahiBtn.type = "button";
    sahiBtn.addEventListener("click", function () {
      sahiBtn.disabled = true;
      if (galatBtn) galatBtn.disabled = true;
      setSheetError("");
      var res = global.VV_Store.addProofEvent(tx.id, "customer_confirmed", "");
      if (!res || !res.ok) {
        setSheetError((res && res.error) || "Action fail ho gaya.");
        sahiBtn.disabled = false;
        if (galatBtn) galatBtn.disabled = false;
        return;
      }
      closeVerificationSheet();
      showProofActionBanner("Customer ne Sahi bola.");
      refreshAll();
    });
    els.proofSheetActions.appendChild(sahiBtn);

    var galatBtn = null;
    if (global.VV_Proof.canDispute(tx, status)) {
      galatBtn = el("button", "btn btn-outline-danger", "Galat");
      galatBtn.type = "button";
      galatBtn.addEventListener("click", function () {
        setSheetError("");
        els.proofSheetActions.hidden = true;
        els.proofSheetDisputeStep.hidden = false;
        els.proofDisputeSubmitBtn.disabled = false;
        els.proofDisputeNote.focus();
      });
      els.proofSheetActions.appendChild(galatBtn);
    }
  }

  function openVerificationSheet(txId, triggerEl) {
    if (!hooks) return;
    var tx = findTxById(txId);
    if (!tx) return;

    var status = global.VV_Store.getProofStatus(tx.id);
    if (!global.VV_Proof.canVerify(tx, status)) return;

    var custMap = getCustomersMap();
    var cust = tx.customerId ? custMap[tx.customerId] : null;
    var custName = cust ? cust.name : "";
    var custBalance = cust ? cust.balance : 0;

    var msg = global.VV_Proof.buildVerificationMessage(tx, custName, custBalance);
    if (!msg) return;

    currentSheetTxId = tx.id;
    sheetLastFocusEl = triggerEl || document.activeElement;

    hooks.els.proofSheetMessage.textContent = msg;
    showSheetStep1(tx);
    hooks.els.proofSheetBackdrop.hidden = false;
    hooks.els.proofSheet.focus();
  }

  function closeVerificationSheet() {
    if (!hooks || !hooks.els.proofSheetBackdrop) return;
    if (hooks.els.proofSheetBackdrop.hidden) return;
    hooks.els.proofSheetBackdrop.hidden = true;
    currentSheetTxId = null;
    setSheetError("");
    var focusTarget = sheetLastFocusEl;
    sheetLastFocusEl = null;
    if (focusTarget && typeof focusTarget.focus === "function" && document.body.contains(focusTarget)) {
      focusTarget.focus();
    }
  }

  function hideEvidence() {
    evidenceTxId = null;
    correctionFormOpen = false;
    correctionDraftAmount = "";
    correctionDraftReason = "";
    if (hooks && hooks.els.evidenceView) {
      hooks.els.evidenceView.hidden = true;
      clearNode(hooks.els.evidenceView);
    }
  }

  function openEvidence(txId, returnTab, triggerEl) {
    if (!hooks) return;
    var tx = findTxById(txId);
    if (!tx) return;

    // Addition 1: on a correction row, open its original udhaar's evidence view
    if (tx.type === "correction") {
      tx = findTxById(tx.linkedTransactionId);
      if (!tx) return;
    }

    evidenceTxId = tx.id;
    evidenceReturnTab = returnTab || hooks.getActiveTab() || "ledger";
    evidenceLastFocusEl = triggerEl || document.activeElement;
    correctionFormOpen = false;
    correctionDraftAmount = "";
    correctionDraftReason = "";

    hooks.els.homeView.hidden = true;
    hooks.els.ledgerView.hidden = true;
    if (hooks.els.historyView) hooks.els.historyView.hidden = true;
    hooks.els.disputesView.hidden = true;
    hooks.els.evidenceView.hidden = false;

    renderEvidenceView();
  }

  function closeEvidence() {
    var targetTab = evidenceReturnTab || "ledger";
    var focusEl = evidenceLastFocusEl;
    evidenceLastFocusEl = null;
    hideEvidence();
    if (hooks && typeof hooks.switchTab === "function") {
      hooks.switchTab(targetTab);
    }
    if (focusEl && typeof focusEl.focus === "function" && document.body.contains(focusEl)) {
      focusEl.focus();
    }
  }

  function renderEvidenceView() {
    if (!hooks || !hooks.els.evidenceView || !evidenceTxId) return;
    var container = hooks.els.evidenceView;
    clearNode(container);

    var orig = findTxById(evidenceTxId);
    if (!orig) {
      closeEvidence();
      return;
    }

    var custMap = getCustomersMap();
    var cust = orig.customerId ? custMap[orig.customerId] : null;
    var customerName = cust ? cust.name : "Customer";
    var customerLiveBalance = cust ? cust.balance : 0;

    var events = global.VV_Store.getProofEvents(orig.id);
    var correctionTx = findSavedCorrectionForOriginal(orig.id);
    var ev = global.VV_Proof.evidenceFor(orig, events, correctionTx, customerName);

    var topbar = el("div", "evidence-topbar");
    var backBtn = el("button", "btn btn-outline btn-sm", "Wapas");
    backBtn.type = "button";
    backBtn.addEventListener("click", closeEvidence);
    topbar.appendChild(backBtn);
    topbar.appendChild(el("h2", "evidence-title", "Evidence"));
    container.appendChild(topbar);

    var card = el("div", "evidence-card");

    // 1. Status badge
    var statusRow = el("div", "evidence-status-row");
    statusRow.appendChild(createProofBadge(ev.status));
    card.appendChild(statusRow);

    // 2. Customer
    var custRow = el("div", "evidence-kv");
    custRow.appendChild(el("span", "evidence-k", "Customer"));
    custRow.appendChild(el("span", "evidence-v", ev.customer));
    card.appendChild(custRow);

    // 3. Date and time
    var dtRow = el("div", "evidence-kv");
    dtRow.appendChild(el("span", "evidence-k", "Date & time"));
    dtRow.appendChild(el("span", "evidence-v", formatTxTime(ev.datetime)));
    card.appendChild(dtRow);

    // 4. Type
    var typeLabelMap = { udhaar: "Udhaar", payment: "Payment", sale: "Cash Sale" };
    var typeRow = el("div", "evidence-kv");
    typeRow.appendChild(el("span", "evidence-k", "Type"));
    typeRow.appendChild(el("span", "evidence-v", typeLabelMap[ev.type] || String(ev.type || "")));
    card.appendChild(typeRow);

    // 5. Items
    var itemsBlock = el("div", "evidence-section");
    itemsBlock.appendChild(el("div", "evidence-section-title", "Items"));
    if (!ev.items || ev.items.length === 0) {
      itemsBlock.appendChild(el("div", "evidence-muted", "No items"));
    } else {
      var ul = el("ul", "evidence-items");
      for (var i = 0; i < ev.items.length; i++) {
        var it = ev.items[i];
        var li = el("li");
        var leftText =
          (it.name || "Item") +
          " — " +
          global.VV_Proof.formatAmount(it.qty) +
          (it.unit ? " " + it.unit : "") +
          " @ ₹" +
          global.VV_Proof.formatAmount(it.rate);
        li.appendChild(el("span", "", leftText));
        li.appendChild(el("span", "", "₹" + global.VV_Proof.formatAmount(it.amount)));
        ul.appendChild(li);
      }
      itemsBlock.appendChild(ul);
    }
    card.appendChild(itemsBlock);

    // 6. Totals
    var totalsBlock = el("div", "evidence-section");
    totalsBlock.appendChild(el("div", "evidence-section-title", "Totals"));
    var totalsRow = el("div", "evidence-totals");
    totalsRow.appendChild(el("span", "", "Total: ₹" + global.VV_Proof.formatAmount(ev.totalAmount)));
    totalsRow.appendChild(el("span", "", "Cash: ₹" + global.VV_Proof.formatAmount(ev.cashAmount)));
    totalsRow.appendChild(el("span", "", "Credit: ₹" + global.VV_Proof.formatAmount(ev.creditAmount)));
    totalsBlock.appendChild(totalsRow);
    card.appendChild(totalsBlock);

    // 7. What was said
    var saidBlock = el("div", "evidence-section");
    saidBlock.appendChild(el("div", "evidence-section-title", "What was said"));
    if (!ev.utterances || ev.utterances.length === 0) {
      saidBlock.appendChild(el("div", "evidence-muted", "No transcript"));
    } else {
      for (var u = 0; u < ev.utterances.length; u++) {
        saidBlock.appendChild(el("div", "evidence-utterance", ev.utterances[u]));
      }
    }
    card.appendChild(saidBlock);

    // 8. editNote if any
    if (ev.editNote) {
      var editBlock = el("div", "evidence-section");
      editBlock.appendChild(el("div", "evidence-section-title", "Edit note"));
      editBlock.appendChild(el("div", "evidence-muted", ev.editNote));
      card.appendChild(editBlock);
    }

    // 9. warnings as chips
    if (ev.warnings && ev.warnings.length > 0) {
      var warnBlock = el("div", "evidence-section");
      warnBlock.appendChild(el("div", "evidence-section-title", "Warnings"));
      var warnWrap = el("div", "confirm-warnings");
      for (var w = 0; w < ev.warnings.length; w++) {
        warnWrap.appendChild(el("span", "warning-chip", ev.warnings[w]));
      }
      warnBlock.appendChild(warnWrap);
      card.appendChild(warnBlock);
    }

    // 10. Voice clip
    card.appendChild(el("div", "evidence-voice", "Voice clip: " + ev.voiceClip));

    // 11. Event timeline (oldest first)
    var timelineBlock = el("div", "evidence-section");
    timelineBlock.appendChild(el("div", "evidence-section-title", "Timeline"));
    if (!ev.events || ev.events.length === 0) {
      timelineBlock.appendChild(el("div", "evidence-muted", "No events yet"));
    } else {
      var tlList = el("div", "evidence-timeline");
      for (var eIdx = 0; eIdx < ev.events.length; eIdx++) {
        var evItem = ev.events[eIdx];
        var tlRow = el("div", "timeline-item");
        var tlTop = el("div", "timeline-top");
        tlTop.appendChild(el("span", "timeline-label", global.VV_Proof.eventLabel(evItem.type)));
        tlTop.appendChild(el("span", "recent-time", formatTxTime(evItem.datetime)));
        tlRow.appendChild(tlTop);
        if (evItem.note) {
          tlRow.appendChild(el("div", "timeline-note", evItem.note));
        }
        tlList.appendChild(tlRow);
      }
      timelineBlock.appendChild(tlList);
    }
    card.appendChild(timelineBlock);

    // 12. Correction card if a correction exists
    if (ev.correction) {
      var corrCard = el("div", "correction-card");
      var corrHead = el("div", "correction-card-head");
      corrHead.appendChild(el("span", "evidence-section-title", "Correction"));
      corrHead.appendChild(createProofBadge(ev.correctionStatus));
      corrCard.appendChild(corrHead);

      var changeRow = el("div", "evidence-kv");
      changeRow.appendChild(el("span", "evidence-k", "Balance change"));
      changeRow.appendChild(el("span", "evidence-v", formatSignedRupees(ev.correction.balanceEffect)));
      corrCard.appendChild(changeRow);

      var rawTranscript = String(ev.correction.transcript || "");
      var reasonText = rawTranscript.indexOf("Correction: ") === 0
        ? rawTranscript.slice("Correction: ".length)
        : rawTranscript;
      var reasonRow = el("div", "evidence-kv");
      reasonRow.appendChild(el("span", "evidence-k", "Reason"));
      reasonRow.appendChild(el("span", "evidence-v", reasonText));
      corrCard.appendChild(reasonRow);

      card.appendChild(corrCard);
    }

    // 13. Balance rule note
    card.appendChild(
      el(
        "div",
        "evidence-rule-note",
        "Dispute se balance nahi badalta. Balance sirf correction se badalta hai."
      )
    );

    container.appendChild(card);

    // Actions by live status
    var liveStatus = global.VV_Store.getProofStatus(orig.id);
    var actionErrEl = el("div", "banner banner-error");
    actionErrEl.hidden = true;

    if (global.VV_Proof.canCorrect(orig, events) && global.VV_Proof.canCloseDispute(liveStatus)) {
      var actionsWrap = el("div", "evidence-actions");
      var btnRow = el("div", "confirm-actions");

      var openCorrBtn = el("button", "btn btn-primary", "Correction add karein");
      openCorrBtn.type = "button";
      openCorrBtn.addEventListener("click", function () {
        correctionFormOpen = !correctionFormOpen;
        renderEvidenceView();
      });

      var upholdBtn = el("button", "btn btn-outline", "Original sahi hai");
      upholdBtn.type = "button";
      upholdBtn.addEventListener("click", function () {
        upholdBtn.disabled = true;
        openCorrBtn.disabled = true;
        setBannerEl(actionErrEl, null, "", "");
        var res = global.VV_Store.addProofEvent(orig.id, "original_upheld", "");
        if (!res || !res.ok) {
          setBannerEl(actionErrEl, null, "error", (res && res.error) || "Action fail ho gaya.");
          upholdBtn.disabled = false;
          openCorrBtn.disabled = false;
          return;
        }
        correctionFormOpen = false;
        refreshAll();
      });

      btnRow.appendChild(openCorrBtn);
      btnRow.appendChild(upholdBtn);
      actionsWrap.appendChild(btnRow);
      actionsWrap.appendChild(actionErrEl);

      if (correctionFormOpen) {
        var formCard = el("div", "correction-form-card");

        var amtField = el("div", "form-field");
        var amtLbl = el("label", "field-label", "Sahi udhaar amount");
        amtLbl.setAttribute("for", "proof-corr-amount");
        var amtInput = el("input", "field-control");
        amtInput.id = "proof-corr-amount";
        amtInput.type = "number";
        amtInput.step = "any";
        amtInput.min = "0";
        amtInput.value = correctionDraftAmount;
        amtField.appendChild(amtLbl);
        amtField.appendChild(amtInput);
        formCard.appendChild(amtField);

        var reasonField = el("div", "form-field");
        var reasonLbl = el("label", "field-label", "Wajah");
        reasonLbl.setAttribute("for", "proof-corr-reason");
        var reasonInput = el("input", "field-control");
        reasonInput.id = "proof-corr-reason";
        reasonInput.type = "text";
        reasonInput.maxLength = 200;
        reasonInput.placeholder = "3 to 200 characters";
        reasonInput.value = correctionDraftReason;
        reasonField.appendChild(reasonLbl);
        reasonField.appendChild(reasonInput);
        formCard.appendChild(reasonField);

        var previewEl = el("div", "correction-preview");
        var formErrEl = el("div", "banner banner-error");
        formErrEl.hidden = true;

        function getParsedAmount() {
          var raw = amtInput.value.trim();
          if (raw === "") return NaN;
          return Number(raw);
        }

        function updatePreviewAndError(showValidationError) {
          correctionDraftAmount = amtInput.value;
          correctionDraftReason = reasonInput.value;
          var amt = getParsedAmount();

          if (
            typeof amt === "number" &&
            isFinite(amt) &&
            amt >= 0 &&
            amt <= global.VV_Proof.MAX_AMOUNT
          ) {
            var rounded = Math.round(amt * 100) / 100;
            var diff = global.VV_Proof.correctionEffect(orig.creditAmount, rounded);
            var nextBal = Math.round((customerLiveBalance + diff) * 100) / 100;
            previewEl.textContent =
              "Balance change: " +
              formatSignedNumber(diff) +
              ". " +
              customerName +
              " ka balance: " +
              global.VV_Proof.formatAmount(customerLiveBalance) +
              " -> " +
              global.VV_Proof.formatAmount(nextBal);
          } else {
            previewEl.textContent = "Balance change: --";
          }

          if (showValidationError) {
            var check = global.VV_Proof.validateCorrection({
              originalTx: orig,
              status: "disputed",
              correctedAmount: amt,
              reason: reasonInput.value
            });
            setBannerEl(formErrEl, null, check.ok ? "" : "error", check.ok ? "" : check.message);
          } else {
            setBannerEl(formErrEl, null, "", "");
          }
        }

        amtInput.addEventListener("input", function () {
          updatePreviewAndError(true);
        });
        reasonInput.addEventListener("input", function () {
          updatePreviewAndError(true);
        });

        updatePreviewAndError(false);

        var submitBtn = el("button", "btn btn-primary", "Correction save karein");
        submitBtn.type = "button";
        submitBtn.addEventListener("click", function () {
          var amt = getParsedAmount();
          var reasonVal = reasonInput.value;
          var check = global.VV_Proof.validateCorrection({
            originalTx: orig,
            status: "disputed",
            correctedAmount: amt,
            reason: reasonVal
          });
          if (!check.ok) {
            setBannerEl(formErrEl, null, "error", check.message);
            return;
          }
          submitBtn.disabled = true;
          setBannerEl(formErrEl, null, "", "");
          var res = global.VV_Store.addCorrection(orig.id, {
            correctedAmount: amt,
            reason: reasonVal
          });
          if (!res || !res.ok) {
            setBannerEl(formErrEl, null, "error", (res && res.error) || "Correction save nahi ho saka.");
            submitBtn.disabled = false;
            return;
          }
          correctionFormOpen = false;
          correctionDraftAmount = "";
          correctionDraftReason = "";
          refreshAll();
        });

        formCard.appendChild(previewEl);
        formCard.appendChild(formErrEl);
        formCard.appendChild(submitBtn);
        actionsWrap.appendChild(formCard);
      }

      container.appendChild(actionsWrap);
    } else if (liveStatus === "resolvedWithCorrection" && correctionTx) {
      var corrActions = el("div", "evidence-actions");
      var acceptBtn = el("button", "btn btn-success", "Customer ne correction maana (Sahi)");
      acceptBtn.type = "button";
      acceptBtn.addEventListener("click", function () {
        acceptBtn.disabled = true;
        setBannerEl(actionErrEl, null, "", "");
        var res = global.VV_Store.addProofEvent(correctionTx.id, "correction_confirmed", "");
        if (!res || !res.ok) {
          setBannerEl(actionErrEl, null, "error", (res && res.error) || "Action fail ho gaya.");
          acceptBtn.disabled = false;
          return;
        }
        refreshAll();
      });
      corrActions.appendChild(acceptBtn);
      corrActions.appendChild(actionErrEl);
      container.appendChild(corrActions);
    }
  }

  function resetUi() {
    lastHomeTxId = null;
    closeVerificationSheet();
    hideEvidence();
    clearLedgerBanner();
    syncHomeVerifyButton(null);
    renderDisputes();
  }

  function bindSheetEvents() {
    if (!hooks) return;
    var els = hooks.els;

    if (els.homeVerifyBtn) {
      els.homeVerifyBtn.addEventListener("click", function () {
        if (!lastHomeTxId) return;
        openVerificationSheet(lastHomeTxId, els.homeVerifyBtn);
      });
    }

    if (els.proofSheetCloseBtn) {
      els.proofSheetCloseBtn.addEventListener("click", closeVerificationSheet);
    }

    if (els.proofDisputeBackBtn) {
      els.proofDisputeBackBtn.addEventListener("click", function () {
        if (!currentSheetTxId) return;
        var tx = findTxById(currentSheetTxId);
        if (tx) showSheetStep1(tx);
      });
    }

    if (els.proofDisputeSubmitBtn) {
      els.proofDisputeSubmitBtn.addEventListener("click", function () {
        if (!currentSheetTxId) return;
        var txId = currentSheetTxId;
        var note = els.proofDisputeNote ? els.proofDisputeNote.value : "";
        els.proofDisputeSubmitBtn.disabled = true;
        setSheetError("");
        var res = global.VV_Store.addProofEvent(txId, "customer_disputed", note);
        if (!res || !res.ok) {
          setSheetError((res && res.error) || "Dispute save nahi ho saka.");
          els.proofDisputeSubmitBtn.disabled = false;
          return;
        }
        closeVerificationSheet();
        showProofActionBanner("Customer ne Galat bola. Evidence dekhein.");
        refreshAll();
      });
    }

    if (els.proofSheetBackdrop) {
      els.proofSheetBackdrop.addEventListener("click", function (e) {
        if (e.target === els.proofSheetBackdrop) {
          closeVerificationSheet();
        }
      });
    }

    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && els.proofSheetBackdrop && !els.proofSheetBackdrop.hidden) {
        e.preventDefault();
        closeVerificationSheet();
      }
    });
  }

  function init(config) {
    hooks = config;
    bindSheetEvents();
    renderDisputes();
    syncHomeVerifyButton(null);
  }

  global.VV_ProofUI = {
    init: init,
    renderRecentRows: renderRecentRows,
    renderDisputes: renderDisputes,
    openVerificationSheet: openVerificationSheet,
    closeVerificationSheet: closeVerificationSheet,
    openEvidence: openEvidence,
    hideEvidence: hideEvidence,
    syncHomeVerifyButton: syncHomeVerifyButton,
    clearLedgerBanner: clearLedgerBanner,
    resetUi: resetUi
  };
})(window);

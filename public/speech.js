/**
 * Vyapar Vaani - Voice Loop & Half-Duplex State Machine
 *
 * Pure vanilla JavaScript (no ES6 modules, no external libraries).
 * Exposes window.VV_Speech.
 */
(function (global) {
  "use strict";

  // Module-level reference prevents Chrome from garbage-collecting active utterances mid-sentence.
  var currentUtterance = null;
  var cachedHindiVoice = null;

  var READBACK_UNIT_MAP = {
    kg: "kilo",
    kilo: "kilo",
    kilogram: "kilo",
    litre: "litre",
    liter: "litre",
    ltr: "litre",
    packet: "packet",
    pkt: "packet",
    piece: "piece",
    pcs: "piece",
    pc: "piece",
    dozen: "dozen",
    darjan: "dozen"
  };

  var DEFAULT_OPTIONS = {
    getContext: null,
    lang: "hi-IN",
    dryRun: false,
    holdSpeech: false,
    forceInsecure: false,
    relistenDelayMs: 600,
    confirmGuardMs: 1500,
    silenceMs: 6000,
    watchdogMs: 8000
  };

  var CALLBACK_NAMES = [
    "onState",
    "onInterim",
    "onFinal",
    "onParsed",
    "onReadback",
    "onQuestion",
    "onSpeak",
    "onConfirm",
    "onReject",
    "onUndo",
    "onFailure",
    "onManualFallback",
    "onError"
  ];

  var options = copyDefaults();
  var callbacks = {};

  var state = "idle";
  var mode = "command";
  var draft = null;
  var pendingQuestionText = null;
  var failureCount = 0;
  var lastConfirmAt = 0;
  var trace = [];

  var pendingRelisten = false;
  var sessionEnded = true;
  var isSpeaking = false;
  var micWarmedUp = false;
  var sessionStartedAt = 0;
  var fastBounceCount = 0;

  var currentSessionId = 0;
  var currentSpeechId = 0;
  var activeSession = null;

  var failureCountedThisSession = false;
  var finalAcceptedThisSession = false;
  var listenStoppedThisSession = false;
  var fatalErrorEmittedThisSession = false;

  var silenceTimer = null;
  var sessionEndGuardTimer = null;
  var watchdogTimer = null;
  var relistenTimer = null;

  function copyDefaults() {
    var obj = {};
    for (var k in DEFAULT_OPTIONS) {
      if (Object.prototype.hasOwnProperty.call(DEFAULT_OPTIONS, k)) {
        obj[k] = DEFAULT_OPTIONS[k];
      }
    }
    obj.sessionEndGuardMs = DEFAULT_OPTIONS.silenceMs + 2000;
    return obj;
  }

  function safeCall(fn) {
    if (typeof fn !== "function") return;
    var args = [];
    for (var i = 1; i < arguments.length; i++) {
      args.push(arguments[i]);
    }
    try {
      fn.apply(null, args);
    } catch (e) {}
  }

  function scoreVoice(voice) {
    if (!voice) return 99;
    var name = String(voice.name || "");
    var lang = String(voice.lang || "").toLowerCase();
    if (name.indexOf("Google हिन्दी") !== -1 || name.indexOf("Google Hindi") !== -1) {
      return 1;
    }
    if (name.indexOf("Swara") !== -1 || name.indexOf("Madhur") !== -1) {
      return 2;
    }
    if (lang.indexOf("hi") === 0) {
      return 3;
    }
    if (lang === "en-in") {
      return 4;
    }
    return 99;
  }

  function updateVoices() {
    try {
      if (typeof global !== "undefined" && global.speechSynthesis && typeof global.speechSynthesis.getVoices === "function") {
        var voices = global.speechSynthesis.getVoices() || [];
        var best = null;
        var bestRank = 99;
        for (var i = 0; i < voices.length; i++) {
          var v = voices[i];
          var rank = scoreVoice(v);
          if (rank < bestRank) {
            bestRank = rank;
            best = v;
            if (rank === 1) break;
          }
        }
        cachedHindiVoice = best;
      }
    } catch (e) {}
  }

  function attachVoiceListener() {
    try {
      if (typeof global !== "undefined" && global.speechSynthesis) {
        global.speechSynthesis.onvoiceschanged = updateVoices;
      }
    } catch (e) {}
  }

  function warmUpMicrophone() {
    if (micWarmedUp || options.dryRun) return;
    try {
      if (
        typeof navigator !== "undefined" &&
        navigator.mediaDevices &&
        typeof navigator.mediaDevices.getUserMedia === "function"
      ) {
        micWarmedUp = true;
        navigator.mediaDevices
          .getUserMedia({
            audio: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true
            }
          })
          .then(function (stream) {
            if (stream && typeof stream.getTracks === "function") {
              stream.getTracks().forEach(function (t) {
                try {
                  t.stop();
                } catch (e) {}
              });
            }
          })
          .catch(function () {});
      }
    } catch (e) {}
  }

  function getRecognitionCtor() {
    if (typeof window === "undefined") return null;
    return window.SpeechRecognition || window.webkitSpeechRecognition || null;
  }

  function isSupported() {
    return Boolean(getRecognitionCtor());
  }

  function clearSilenceTimer() {
    if (silenceTimer !== null) {
      clearTimeout(silenceTimer);
      silenceTimer = null;
    }
  }

  function clearSessionEndGuardTimer() {
    if (sessionEndGuardTimer !== null) {
      clearTimeout(sessionEndGuardTimer);
      sessionEndGuardTimer = null;
    }
  }

  function clearWatchdogTimer() {
    if (watchdogTimer !== null) {
      clearTimeout(watchdogTimer);
      watchdogTimer = null;
    }
  }

  function clearRelistenTimer() {
    if (relistenTimer !== null) {
      clearTimeout(relistenTimer);
      relistenTimer = null;
    }
  }

  function clearAllTimers() {
    clearSilenceTimer();
    clearSessionEndGuardTimer();
    clearWatchdogTimer();
    clearRelistenTimer();
  }

  function setState(newState) {
    if (newState !== state) {
      state = newState;
      safeCall(callbacks.onState, newState);
    }
  }

  function resolveContext() {
    var ctx = null;
    if (typeof options.getContext === "function") {
      try {
        ctx = options.getContext();
      } catch (e) {
        ctx = null;
      }
    }
    if (!ctx || typeof ctx !== "object") {
      return { customers: [], products: [] };
    }
    return {
      customers: Array.isArray(ctx.customers) ? ctx.customers : [],
      products: Array.isArray(ctx.products) ? ctx.products : []
    };
  }

  function pushListenStopOnce() {
    if (!listenStoppedThisSession) {
      listenStoppedThisSession = true;
      trace.push("listen_stop");
    }
  }

  function closeSession(sid) {
    if (sid !== currentSessionId || sessionEnded) return;
    clearSilenceTimer();
    clearSessionEndGuardTimer();
    if (sessionStartedAt > 0 && Date.now() - sessionStartedAt >= 1500) {
      fastBounceCount = 0;
    }
    sessionEnded = true;
    activeSession = null;
    trace.push("session_end");
    if (!isSpeaking && state === "listening") {
      setState("idle");
    }
    tryFlushRelisten();
  }

  function startSessionEndGuard(sid) {
    clearSessionEndGuardTimer();
    if (options.dryRun) return;
    sessionEndGuardTimer = setTimeout(function () {
      sessionEndGuardTimer = null;
      if (sid !== currentSessionId || sessionEnded) return;
      closeSession(sid);
    }, options.sessionEndGuardMs);
  }

  function stopActiveRecognition(sid, startGuard) {
    if (!activeSession || sessionEnded || sid !== currentSessionId) return;
    clearSilenceTimer();
    pushListenStopOnce();
    if (activeSession.recognition) {
      try {
        activeSession.recognition.stop();
      } catch (e) {}
    }
    if (startGuard && !options.dryRun) {
      startSessionEndGuard(sid);
    }
  }

  function tryFlushRelisten() {
    if (pendingRelisten && sessionEnded && !isSpeaking) {
      pendingRelisten = false;
      clearRelistenTimer();
      var delay = options.dryRun ? 0 : options.relistenDelayMs;
      if (!delay || delay <= 0) {
        startListening();
      } else {
        relistenTimer = setTimeout(function () {
          relistenTimer = null;
          if (!isSpeaking && sessionEnded && state === "idle") {
            startListening();
          }
        }, delay);
      }
    }
  }

  function finishSpeech(speechId) {
    if (!isSpeaking || speechId !== currentSpeechId) return;
    clearWatchdogTimer();
    isSpeaking = false;
    currentUtterance = null;
    trace.push("speak_end");
    setState("idle");
    tryFlushRelisten();
  }

  function cancelSpeech() {
    clearWatchdogTimer();
    currentUtterance = null;
    if (!options.dryRun && typeof global !== "undefined" && global.speechSynthesis) {
      try {
        global.speechSynthesis.cancel();
      } catch (e) {}
    }
    if (isSpeaking) {
      currentSpeechId += 1;
      isSpeaking = false;
      trace.push("speak_end");
      setState("idle");
      tryFlushRelisten();
    }
  }

  function speak(text, opts) {
    var msg = String(text == null ? "" : text);
    var shouldRelisten = Boolean(opts && opts.autoRelisten);

    if (isSpeaking) {
      pendingRelisten = false;
      cancelSpeech();
    }

    // Half-duplex: force-release active mic hardware before TTS playback.
    if (activeSession && !sessionEnded) {
      if (activeSession.recognition) {
        var recToRelease = activeSession.recognition;
        activeSession.recognition = null;
        try {
          recToRelease.abort();
        } catch (e) {}
        try {
          recToRelease.stop();
        } catch (e) {}
        clearSilenceTimer();
        clearSessionEndGuardTimer();
        pushListenStopOnce();
        sessionEnded = true;
        activeSession = null;
        trace.push("session_end");
      } else {
        stopActiveRecognition(currentSessionId, false);
      }
    }

    var speechId = ++currentSpeechId;
    isSpeaking = true;
    pendingRelisten = shouldRelisten;
    trace.push("speak_start");
    setState("speaking");
    safeCall(callbacks.onSpeak, msg);

    if (options.dryRun) {
      if (!options.holdSpeech) {
        finishSpeech(speechId);
      } else {
        clearWatchdogTimer();
        watchdogTimer = setTimeout(function () {
          watchdogTimer = null;
          finishSpeech(speechId);
        }, options.watchdogMs);
      }
      return;
    }

    clearWatchdogTimer();
    watchdogTimer = setTimeout(function () {
      watchdogTimer = null;
      finishSpeech(speechId);
    }, options.watchdogMs);

    if (typeof global !== "undefined" && global.speechSynthesis && typeof global.SpeechSynthesisUtterance === "function") {
      try {
        var spokenText = msg.replace(/₹\s*/g, "rupaye ");
        var utterance = new global.SpeechSynthesisUtterance(spokenText);
        utterance.lang = (cachedHindiVoice && cachedHindiVoice.lang) ? cachedHindiVoice.lang : "hi-IN";
        utterance.rate = 0.95;
        utterance.pitch = 1.02;
        if (cachedHindiVoice) {
          utterance.voice = cachedHindiVoice;
        }
        currentUtterance = utterance;
        utterance.onend = function () {
          if (currentUtterance === utterance) {
            currentUtterance = null;
          }
          finishSpeech(speechId);
        };
        utterance.onerror = function () {
          if (currentUtterance === utterance) {
            currentUtterance = null;
          }
          finishSpeech(speechId);
        };
        global.speechSynthesis.speak(utterance);
      } catch (e) {
        currentUtterance = null;
        finishSpeech(speechId);
      }
    } else {
      finishSpeech(speechId);
    }
  }

  function startListening() {
    // Secure check MUST run before creating any recognition instance or virtual session.
    if (options.forceInsecure === true || (!options.dryRun && typeof global !== "undefined" && global.isSecureContext === false)) {
      setState("idle");
      safeCall(callbacks.onError, "Is browser mein voice nahi chalta. Chrome use karein ya type karein.");
      return;
    }

    var RecCtor = options.dryRun ? null : getRecognitionCtor();
    if (!options.dryRun && !RecCtor) {
      setState("idle");
      safeCall(callbacks.onError, "Is browser mein voice nahi chalta. Chrome use karein ya type karein.");
      return;
    }

    clearRelistenTimer();

    if (isSpeaking) {
      pendingRelisten = false;
      cancelSpeech();
    }

    if (activeSession && !sessionEnded) {
      stopActiveRecognition(currentSessionId, false);
      closeSession(currentSessionId);
    }

    var sid = ++currentSessionId;
    sessionStartedAt = Date.now();
    sessionEnded = false;
    pendingRelisten = false;
    failureCountedThisSession = false;
    finalAcceptedThisSession = false;
    listenStoppedThisSession = false;
    fatalErrorEmittedThisSession = false;

    if (options.dryRun) {
      activeSession = { id: sid, dryRun: true, recognition: null };
      trace.push("listen_start");
      setState("listening");
      return;
    }

    warmUpMicrophone();

    var rec;
    try {
      rec = new RecCtor();
    } catch (e) {
      sessionEnded = true;
      activeSession = null;
      setState("idle");
      safeCall(callbacks.onError, "Voice mein dikkat aayi. Type karein.");
      return;
    }

    rec.lang = options.lang || "hi-IN";
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 3;

    activeSession = { id: sid, dryRun: false, recognition: rec };

    rec.onresult = function (event) {
      if (!activeSession || sessionEnded || sid !== currentSessionId) return;
      fastBounceCount = 0;
      if (!event || !event.results || event.results.length === 0) return;
      var resIdx = typeof event.resultIndex === "number" ? event.resultIndex : event.results.length - 1;
      if (resIdx < 0 || resIdx >= event.results.length) {
        resIdx = event.results.length - 1;
      }
      var res = event.results[resIdx];
      if (!res) return;
      var alts = [];
      var limit = Math.min(3, res.length || 0);
      for (var i = 0; i < limit; i++) {
        var alt = res[i];
        if (alt) {
          alts.push({
            transcript: String(alt.transcript || ""),
            confidence: typeof alt.confidence === "number" ? alt.confidence : 0
          });
        }
      }
      processRecognitionResult(alts, Boolean(res.isFinal), sid);
    };

    rec.onerror = function (event) {
      var code = event && event.error ? String(event.error) : "unknown";
      handleRecognitionError(code, sid);
    };

    rec.onend = function () {
      if (!activeSession || sessionEnded || sid !== currentSessionId) return;
      closeSession(sid);
    };

    clearSilenceTimer();
    silenceTimer = setTimeout(function () {
      silenceTimer = null;
      if (!activeSession || sessionEnded || sid !== currentSessionId || finalAcceptedThisSession) return;
      stopActiveRecognition(sid, true);
      triggerSessionFailure();
    }, options.silenceMs);

    trace.push("listen_start");
    setState("listening");

    try {
      rec.start();
    } catch (e) {
      clearSilenceTimer();
      pendingRelisten = false;
      pushListenStopOnce();
      sessionEnded = true;
      activeSession = null;
      trace.push("session_end");
      setState("idle");
      safeCall(callbacks.onError, "Voice mein dikkat aayi. Type karein.");
    }
  }

  function stopListening() {
    clearRelistenTimer();
    pendingRelisten = false;
    if (!activeSession || sessionEnded) {
      if (!isSpeaking) {
        setState("idle");
      }
      return;
    }

    var sid = currentSessionId;
    clearSilenceTimer();
    pushListenStopOnce();

    if (activeSession.recognition) {
      try {
        activeSession.recognition.stop();
      } catch (e) {}
    }

    if (options.dryRun) {
      sessionEnded = true;
      activeSession = null;
      trace.push("session_end");
      setState("idle");
    } else {
      setState("idle");
      startSessionEndGuard(sid);
    }
  }

  function toggleMic() {
    if (state === "processing") {
      return;
    }
    if (state === "listening") {
      pendingRelisten = false;
      stopListening();
      return;
    }
    if (state === "speaking") {
      pendingRelisten = false;
      cancelSpeech();
      startListening();
      return;
    }
    startListening();
  }

  function triggerSessionFailure() {
    if (activeSession && !sessionEnded) {
      if (failureCountedThisSession) return;
      failureCountedThisSession = true;
    }

    failureCount += 1;
    if (failureCount === 1) {
      safeCall(callbacks.onFailure, 1);
      speak("Phir se boliye.", { autoRelisten: true });
    } else {
      safeCall(callbacks.onFailure, 2);
      failureCount = 0;
      pendingRelisten = false;
      speak("Voice samajh nahi aaya. Manual entry khol raha hoon", { autoRelisten: false });
      safeCall(callbacks.onManualFallback);
      if (!isSpeaking) {
        setState("idle");
      }
    }
  }

  function handleRecognitionError(code, sid) {
    if (!activeSession || sessionEnded || sid !== currentSessionId) return;

    if (code === "aborted") {
      return;
    }

    if (code === "no-speech") {
      var elapsed = Date.now() - sessionStartedAt;
      if (!options.dryRun && elapsed < 1500 && fastBounceCount < 2) {
        fastBounceCount += 1;
        clearSilenceTimer();
        clearSessionEndGuardTimer();
        pushListenStopOnce();
        if (activeSession.recognition) {
          var bounceRec = activeSession.recognition;
          activeSession.recognition = null;
          try {
            bounceRec.abort();
          } catch (e) {}
          try {
            bounceRec.stop();
          } catch (e) {}
        }
        sessionEnded = true;
        activeSession = null;
        trace.push("session_end");
        setState("idle");
        clearRelistenTimer();
        relistenTimer = setTimeout(function () {
          relistenTimer = null;
          if (!isSpeaking && sessionEnded && state === "idle") {
            startListening();
          }
        }, options.relistenDelayMs);
        return;
      }
      if (elapsed >= 1500) {
        fastBounceCount = 0;
      }
      stopActiveRecognition(sid, !options.dryRun);
      triggerSessionFailure();
      return;
    }

    clearSilenceTimer();
    clearSessionEndGuardTimer();
    pendingRelisten = false;

    var msg = "Voice mein dikkat aayi. Type karein.";
    if (code === "not-allowed" || code === "service-not-allowed") {
      msg = "Mic ki permission band hai. Allow karein ya type karein.";
    } else if (code === "network") {
      msg = "Internet nahi hai. Voice ke liye internet chahiye, type karein.";
    } else if (code === "audio-capture") {
      msg = "Mic nahi mila.";
    } else if (code === "language-not-supported") {
      msg = "Voice mein dikkat aayi. Type karein.";
    }

    pushListenStopOnce();
    if (activeSession.recognition) {
      try {
        activeSession.recognition.stop();
      } catch (e) {}
    }
    sessionEnded = true;
    activeSession = null;
    trace.push("session_end");
    setState("idle");

    if (!fatalErrorEmittedThisSession) {
      fatalErrorEmittedThisSession = true;
      safeCall(callbacks.onError, msg);
    }
  }

  function isParsedResult(parsed) {
    if (!parsed) return false;
    return !(parsed.intent === "unknown" && parsed.question === null);
  }

  function normalizeAlternatives(alternatives) {
    var list = Array.isArray(alternatives) ? alternatives : [alternatives];
    var out = [];
    var limit = Math.min(3, list.length);
    for (var i = 0; i < limit; i++) {
      var item = list[i];
      if (typeof item === "string") {
        out.push({ transcript: item, confidence: 0 });
      } else if (item && typeof item === "object") {
        out.push({
          transcript: String(item.transcript == null ? "" : item.transcript),
          confidence: typeof item.confidence === "number" ? item.confidence : 0
        });
      }
    }
    return out;
  }

  function processRecognitionResult(alternatives, isFinal, sid) {
    if (!activeSession || sessionEnded || sid !== currentSessionId) return;
    if (finalAcceptedThisSession) return;

    var topAlts = normalizeAlternatives(alternatives);
    if (topAlts.length === 0) return;

    if (!isFinal) {
      safeCall(callbacks.onInterim, topAlts[0].transcript);
      return;
    }

    finalAcceptedThisSession = true;
    clearSilenceTimer();

    var ctx = resolveContext();
    var chosenTranscript = topAlts[0].transcript;
    var bestConfidence = -Infinity;
    var foundParsed = false;

    for (var i = 0; i < topAlts.length; i++) {
      var alt = topAlts[i];
      var parsed = global.VV_Parser.parseCommand(alt.transcript, ctx);
      if (isParsedResult(parsed)) {
        if (!foundParsed || alt.confidence > bestConfidence) {
          foundParsed = true;
          bestConfidence = alt.confidence;
          chosenTranscript = alt.transcript;
        }
      }
    }

    handleTranscript(chosenTranscript, { source: "voice" });
  }

  function clearDraft() {
    draft = null;
    pendingQuestionText = null;
    mode = "command";
  }

  function parseInput(inputText) {
    var ctx = resolveContext();
    return global.VV_Parser.parseCommand(inputText, ctx);
  }

  function processQuestion(parsed, source) {
    failureCount = 0;
    var q = parsed.question || "Poori jaankari nahi mili. Dobara boliye.";
    safeCall(callbacks.onParsed, parsed, source);
    safeCall(callbacks.onQuestion, q, parsed);
    speak(q, { autoRelisten: source === "voice" });
  }

  function processParsed(parsed, source) {
    if (parsed.intent === "confirm_yes") {
      if (Date.now() - lastConfirmAt < options.confirmGuardMs) {
        setState("idle");
        return;
      }
      if (mode === "confirm" && draft) {
        lastConfirmAt = Date.now();
        var confirmedDraft = draft;
        clearDraft();
        failureCount = 0;
        setState("idle");
        safeCall(callbacks.onConfirm, confirmedDraft);
        return;
      }
      setState("idle");
      speak("Abhi koi entry nahi hai.", { autoRelisten: false });
      return;
    }

    if (parsed.intent === "confirm_no") {
      if (mode === "confirm" && draft) {
        pendingQuestionText = null;
        failureCount = 0;
        safeCall(callbacks.onReject, draft);
        speak("Kya galat hai? Theek kar dijiye.", { autoRelisten: source === "voice" });
        return;
      }
      setState("idle");
      speak("Abhi koi entry nahi hai.", { autoRelisten: false });
      return;
    }

    if (parsed.intent === "undo") {
      failureCount = 0;
      setState("idle");
      safeCall(callbacks.onUndo);
      return;
    }

    if (parsed.intent === "unknown" && parsed.question === null) {
      if (source === "typed") {
        setState("idle");
        safeCall(callbacks.onError, "Samajh nahi aaya. Dobara likhein.");
      } else {
        setState("idle");
        triggerSessionFailure();
      }
      return;
    }

    if ((parsed.needs && parsed.needs.length > 0) || parsed.question !== null) {
      processQuestion(parsed, source);
      return;
    }

    if (
      parsed.intent === "query_balance" ||
      parsed.intent === "query_stock" ||
      parsed.intent === "query_collections" ||
      parsed.intent === "query_summary"
    ) {
      setState("idle");
      safeCall(callbacks.onParsed, parsed, source);
      return;
    }

    if (
      parsed.intent === "udhaar" ||
      parsed.intent === "payment" ||
      parsed.intent === "cash_sale"
    ) {
      failureCount = 0;
      draft = parsed;
      mode = "confirm";
      safeCall(callbacks.onParsed, parsed, source);
      var rb = buildReadback(parsed);
      safeCall(callbacks.onReadback, rb);
      speak(rb, { autoRelisten: source === "voice" });
      return;
    }

    setState("idle");
  }

  function handleTranscript(text, meta) {
    var source = meta && meta.source === "voice" ? "voice" : "typed";
    var inputText = String(text == null ? "" : text);

    setState("processing");
    safeCall(callbacks.onFinal, inputText, source);

    var directParsed = parseInput(inputText);

    // 1. Check if direct input is a complete command, confirm, undo, or query
    if (
      directParsed.intent === "confirm_yes" ||
      directParsed.intent === "confirm_no" ||
      directParsed.intent === "undo" ||
      directParsed.intent.indexOf("query_") === 0 ||
      ((directParsed.intent === "udhaar" ||
        directParsed.intent === "payment" ||
        directParsed.intent === "cash_sale") &&
        directParsed.needs.length === 0 &&
        !directParsed.question)
    ) {
      pendingQuestionText = null;
      return processParsed(directParsed, source);
    }

    // 2. If there is a pending question, try to merge
    if (pendingQuestionText) {
      var trimmedInput = inputText.trim();
      if (/^\d+(?:\.\d+)?$/.test(trimmedInput)) {
        var prevParsed = parseInput(pendingQuestionText);
        if (
          prevParsed &&
          prevParsed.question &&
          prevParsed.question.indexOf("Items ka total") !== -1 &&
          prevParsed.question.indexOf("Sahi total kaunsa hai") !== -1
        ) {
          var newTotal = Number(trimmedInput);
          prevParsed.totalAmount = newTotal;
          prevParsed.needs = [];
          prevParsed.question = null;
          if (prevParsed.intent === "udhaar") {
            if (prevParsed.cashAmount > 0 && newTotal >= prevParsed.cashAmount) {
              prevParsed.creditAmount = newTotal - prevParsed.cashAmount;
            } else {
              prevParsed.creditAmount = newTotal;
              prevParsed.cashAmount = 0;
            }
          } else if (prevParsed.intent === "cash_sale") {
            prevParsed.cashAmount = newTotal;
            prevParsed.creditAmount = 0;
          }
          if (Array.isArray(prevParsed.items) && prevParsed.items.length > 0) {
            var currentItemsSum = 0;
            for (var ii = 0; ii < prevParsed.items.length; ii++) {
              currentItemsSum += prevParsed.items[ii].amount || 0;
            }
            var diffAmt = newTotal - currentItemsSum;
            var lastIt = prevParsed.items[prevParsed.items.length - 1];
            lastIt.amount = (lastIt.amount || 0) + diffAmt;
            if (lastIt.qty > 0) {
              lastIt.rate = lastIt.amount / lastIt.qty;
            }
          }
          pendingQuestionText = null;
          return processParsed(prevParsed, source);
        }
      }

      var mergedText = pendingQuestionText + " " + inputText;
      var mergedParsed = parseInput(mergedText);

      if (
        mergedParsed.intent !== "unknown" &&
        mergedParsed.needs.length === 0 &&
        !mergedParsed.question
      ) {
        pendingQuestionText = null;
        return processParsed(mergedParsed, source);
      } else if (mergedParsed.needs.length > 0 || mergedParsed.question !== null) {
        pendingQuestionText = mergedText;
        return processQuestion(mergedParsed, source);
      } else {
        pendingQuestionText = null;
      }
    }

    // 3. If direct parsed has a question, save it to pending.
    if (directParsed.needs.length > 0 || directParsed.question !== null) {
      pendingQuestionText = inputText;
      return processQuestion(directParsed, source);
    }

    // 4. Unparsed or standard failure
    return processParsed(directParsed, source);
  }

  function handleTypedInput(text) {
    clearRelistenTimer();
    pendingRelisten = false;
    if (state === "speaking") {
      cancelSpeech();
    } else if (state === "listening") {
      stopListening();
    }
    handleTranscript(text, { source: "typed" });
  }

  function formatNumber(val) {
    if (typeof val !== "number" || !isFinite(val)) return "0";
    if (Math.abs(val - Math.round(val)) < 1e-9) {
      return String(Math.round(val));
    }
    return String(Math.round(val * 100) / 100);
  }

  function mapUnit(unit) {
    var key = String(unit || "").toLowerCase().trim();
    return READBACK_UNIT_MAP[key] || key;
  }

  function buildReadback(parsed) {
    if (!parsed) return "";

    var customerName =
      (parsed.customer && parsed.customer.matched && parsed.customer.matched.name) ||
      (parsed.customer && parsed.customer.spokenName) ||
      "Customer";

    var itemsList = Array.isArray(parsed.items) ? parsed.items : [];
    var itemsStr = itemsList
      .map(function (item) {
        var qtyStr = formatNumber(item.qty);
        var unitStr = mapUnit(item.unit);
        var nameStr = String(item.name || "").toLowerCase();
        return qtyStr + " " + unitStr + " " + nameStr;
      })
      .join(", ");

    var total = formatNumber(parsed.totalAmount);
    var cash = formatNumber(parsed.cashAmount);
    var credit = formatNumber(parsed.creditAmount);

    if (parsed.cashAmount > 0 && parsed.creditAmount > 0) {
      return (
        customerName +
        ", " +
        total +
        " rupaye ka maal, " +
        cash +
        " rupaye nakad, " +
        credit +
        " rupaye udhaar, sahi hai?"
      );
    }

    if (parsed.intent === "udhaar") {
      return itemsStr
        ? customerName + ", " + itemsStr + ", " + total + " rupaye udhaar, sahi hai?"
        : customerName + ", " + total + " rupaye udhaar, sahi hai?";
    }

    if (parsed.intent === "cash_sale") {
      return itemsStr
        ? itemsStr + ", " + total + " rupaye nakad, sahi hai?"
        : total + " rupaye nakad, sahi hai?";
    }

    if (parsed.intent === "payment") {
      return customerName + " ne " + total + " rupaye diye, sahi hai?";
    }

    return "";
  }

  function reset() {
    clearAllTimers();
    currentSessionId += 1;
    currentSpeechId += 1;
    pendingRelisten = false;
    isSpeaking = false;
    sessionEnded = true;
    failureCountedThisSession = false;
    finalAcceptedThisSession = false;
    listenStoppedThisSession = false;
    fatalErrorEmittedThisSession = false;

    if (activeSession && activeSession.recognition) {
      try {
        activeSession.recognition.abort();
      } catch (e) {
        try {
          activeSession.recognition.stop();
        } catch (e2) {}
      }
    }
    activeSession = null;

    currentUtterance = null;
    if (!options.dryRun && typeof global !== "undefined" && global.speechSynthesis) {
      try {
        global.speechSynthesis.cancel();
      } catch (e) {}
    }

    draft = null;
    pendingQuestionText = null;
    mode = "command";
    failureCount = 0;
    fastBounceCount = 0;
    sessionStartedAt = 0;
    lastConfirmAt = 0;
    trace = [];
    setState("idle");
  }

  function init(userOptions) {
    var nextOpts = copyDefaults();
    var nextCallbacks = {};
    var opts = userOptions && typeof userOptions === "object" ? userOptions : {};

    for (var k in DEFAULT_OPTIONS) {
      if (Object.prototype.hasOwnProperty.call(DEFAULT_OPTIONS, k) && opts[k] !== undefined) {
        nextOpts[k] = opts[k];
      }
    }

    nextOpts.sessionEndGuardMs =
      opts.sessionEndGuardMs !== undefined
        ? opts.sessionEndGuardMs
        : (opts.silenceMs ? opts.silenceMs : DEFAULT_OPTIONS.silenceMs) + 2000;

    for (var i = 0; i < CALLBACK_NAMES.length; i++) {
      var cbName = CALLBACK_NAMES[i];
      if (typeof opts[cbName] === "function") {
        nextCallbacks[cbName] = opts[cbName];
      }
    }

    options = nextOpts;
    callbacks = nextCallbacks;
    micWarmedUp = false;

    updateVoices();
    attachVoiceListener();
    reset();
  }

  function simulateError(code) {
    var sid = currentSessionId;
    if (!activeSession || sessionEnded || sid !== currentSessionId) return;
    handleRecognitionError(String(code || "unknown"), sid);
  }

  function simulateEnd() {
    var sid = currentSessionId;
    if (!activeSession || sessionEnded || sid !== currentSessionId) return;
    closeSession(sid);
  }

  function simulateResult(alternatives, isFinal) {
    var sid = currentSessionId;
    if (!activeSession || sessionEnded || sid !== currentSessionId) return;
    processRecognitionResult(alternatives, Boolean(isFinal), sid);
  }

  function simulateSilence() {
    var sid = currentSessionId;
    if (!activeSession || sessionEnded || sid !== currentSessionId) return;
    if (finalAcceptedThisSession) return;
    stopActiveRecognition(sid, false);
    triggerSessionFailure();
  }

  function simulateSpeechEnd() {
    if (!isSpeaking) return;
    finishSpeech(currentSpeechId);
  }

  // Initial voice cache load
  updateVoices();
  attachVoiceListener();

  global.VV_Speech = {
    init: init,
    isSupported: isSupported,
    startListening: startListening,
    stopListening: stopListening,
    toggleMic: toggleMic,
    speak: speak,
    cancelSpeech: cancelSpeech,
    handleTranscript: handleTranscript,
    handleTypedInput: handleTypedInput,
    buildReadback: buildReadback,
    getState: function () { return state; },
    getMode: function () { return mode; },
    getDraft: function () { return draft; },
    clearDraft: clearDraft,
    getFailureCount: function () { return failureCount; },
    getTrace: function () { return trace.slice(); },
    reset: reset,
    simulateError: simulateError,
    simulateEnd: simulateEnd,
    simulateResult: simulateResult,
    simulateSilence: simulateSilence,
    simulateSpeechEnd: simulateSpeechEnd
  };
})(window);

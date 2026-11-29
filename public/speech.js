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
    "onError",
    "onTiming"
  ];

  var options = copyDefaults();
  var callbacks = {};

  var state = "idle";
  var mode = "command";
  var draft = null;
  var pending = null;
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

  var sessionTiming = null;
  var activeTurnTiming = null;

  function nowMs() {
    if (typeof performance !== "undefined" && typeof performance.now === "function") {
      return performance.now();
    }
    return Date.now();
  }

  function formatTimingLine(t) {
    var base = t.final_received;
    function fmt(val) {
      if (val === null || val === undefined || base === null || base === undefined) return "-";
      return (val - base).toFixed(1) + "ms";
    }
    var totalToSpeakStarted =
      t.speak_started !== null && base !== null ? (t.speak_started - base).toFixed(1) + "ms" : "-";
    return (
      "[timing] mic_start=" + fmt(t.mic_start) +
      ", first_interim=" + fmt(t.first_interim) +
      ", final_received=" + fmt(t.final_received) +
      ", parse_done=" + fmt(t.parse_done) +
      ", speak_called=" + fmt(t.speak_called) +
      ", speak_started=" + fmt(t.speak_started) +
      ", speak_ended=" + fmt(t.speak_ended) +
      ", mic_restarted=" + fmt(t.mic_restarted) +
      " | total(final_received->speak_started)=" + totalToSpeakStarted
    );
  }

  function flushTurnTiming(t) {
    if (!t || t.flushed || t.final_received === null) return;
    t.flushed = true;
    var line = formatTimingLine(t);
    if (typeof console !== "undefined" && typeof console.log === "function") {
      console.log(line);
    }
    safeCall(callbacks.onTiming, line, t);
  }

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
        startListening(true);
      } else {
        relistenTimer = setTimeout(function () {
          relistenTimer = null;
          if (!isSpeaking && sessionEnded && state === "idle") {
            startListening(true);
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
    if (activeTurnTiming && activeTurnTiming.speechId === speechId) {
      activeTurnTiming.speak_ended = nowMs();
    }
    trace.push("speak_end");
    setState("idle");
    tryFlushRelisten();
    if (activeTurnTiming && !activeTurnTiming.flushed && !pendingRelisten && relistenTimer === null) {
      flushTurnTiming(activeTurnTiming);
      activeTurnTiming = null;
    }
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
      var endedSpeechId = currentSpeechId;
      currentSpeechId += 1;
      isSpeaking = false;
      if (activeTurnTiming && activeTurnTiming.speechId === endedSpeechId) {
        activeTurnTiming.speak_ended = nowMs();
      }
      trace.push("speak_end");
      setState("idle");
      tryFlushRelisten();
      if (activeTurnTiming && !activeTurnTiming.flushed && !pendingRelisten && relistenTimer === null) {
        flushTurnTiming(activeTurnTiming);
        activeTurnTiming = null;
      }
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
    if (activeTurnTiming) {
      if (activeTurnTiming.speak_called === null) {
        activeTurnTiming.speak_called = nowMs();
      }
      activeTurnTiming.speechId = speechId;
    }
    isSpeaking = true;
    pendingRelisten = shouldRelisten;
    trace.push("speak_start");
    setState("speaking");
    safeCall(callbacks.onSpeak, msg);

    if (options.dryRun) {
      if (activeTurnTiming && activeTurnTiming.speechId === speechId) {
        activeTurnTiming.speak_started = nowMs();
      }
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
        utterance.onstart = function () {
          if (currentUtterance === utterance && activeTurnTiming && activeTurnTiming.speechId === speechId) {
            activeTurnTiming.speak_started = nowMs();
          }
        };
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

  function startListening(isRelisten) {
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

    if (activeTurnTiming && !activeTurnTiming.flushed) {
      if (isRelisten === true) {
        activeTurnTiming.mic_restarted = nowMs();
      }
      flushTurnTiming(activeTurnTiming);
      activeTurnTiming = null;
    }
    sessionTiming = { mic_start: nowMs(), first_interim: null };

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

    if (pending && pending.type === "total_mismatch") {
      if (pending.askedCount >= 2) {
        openManualFromLoop(pending.parsed);
      } else {
        pending.askedCount += 1;
        processQuestion(pending.parsed, "voice");
      }
      return;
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
      if (sessionTiming && sessionTiming.first_interim === null) {
        sessionTiming.first_interim = nowMs();
      }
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

  var STANDALONE_AMOUNT_FILLERS = {
    hai: true,
    hi: true,
    rupaye: true,
    rupay: true,
    rs: true,
    total: true,
    sahi: true,
    bas: true,
    pakka: true,
    amount: true,
    "पक्का": true,
    "बस": true,
    "है": true
  };

  function isTotalMismatch(parsed) {
    return Boolean(
      parsed &&
        parsed.question &&
        parsed.question.indexOf("Items ka total") !== -1 &&
        parsed.question.indexOf("Sahi total kaunsa hai") !== -1
    );
  }

  function openManualFromLoop(prefillDraft) {
    pending = null;
    pendingRelisten = false;
    failureCount = 0;
    if (prefillDraft) {
      draft = prefillDraft;
    }
    mode = "command";
    speak("Manual entry khol raha hoon", { autoRelisten: false });
    safeCall(callbacks.onManualFallback, prefillDraft || null);
    if (!isSpeaking) {
      setState("idle");
    }
  }

  function extractStandaloneAmount(directParsed) {
    if (!directParsed) return null;
    if (directParsed.intent !== "unknown") return null;
    if (
      directParsed.customer &&
      (directParsed.customer.matched ||
        (Array.isArray(directParsed.customer.candidates) &&
          directParsed.customer.candidates.length > 0))
    ) {
      return null;
    }
    if (Array.isArray(directParsed.items) && directParsed.items.length > 0) {
      return null;
    }

    var norm = String(directParsed.normalizedText || "").trim();
    if (!norm) return null;
    var parts = norm.split(/\s+/);
    var kept = [];
    for (var i = 0; i < parts.length; i++) {
      var tok = parts[i];
      if (!tok || tok === "|" || STANDALONE_AMOUNT_FILLERS[tok]) continue;
      kept.push(tok);
    }
    if (kept.length === 0) return null;

    var remaining = kept.join(" ");
    if (/\d+\s+\d+/.test(remaining)) return null;

    var probe = parseInput(remaining + " rupaye");
    if (
      probe &&
      probe.totalAmount > 0 &&
      probe.confidence === 1 &&
      (!probe.customer ||
        (!probe.customer.matched &&
          (!Array.isArray(probe.customer.candidates) ||
            probe.customer.candidates.length === 0))) &&
      (!Array.isArray(probe.items) || probe.items.length === 0)
    ) {
      return probe.totalAmount;
    }
    return null;
  }

  function clearDraft() {
    draft = null;
    pending = null;
    mode = "command";
  }

  function parseInput(inputText) {
    var ctx = resolveContext();
    var res = global.VV_Parser.parseCommand(inputText, ctx);
    if (activeTurnTiming) {
      activeTurnTiming.parse_done = nowMs();
    }
    return res;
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
        pending = null;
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

  function toPhonetic(word) {
    if (global.VV_Parser && typeof global.VV_Parser.phoneticKey === "function") {
      return global.VV_Parser.phoneticKey(word);
    }
    return String(word || "").toLowerCase();
  }

  function matchCandidateFromAnswer(inputText, candidates) {
    if (!Array.isArray(candidates) || candidates.length === 0) return null;
    var raw = String(inputText || "").trim();
    if (!raw) return null;

    var tokens = raw
      .toLowerCase()
      .replace(/[?!।.,\-"'():;\/\\]/g, " ")
      .trim()
      .split(/\s+/)
      .filter(Boolean);

    // 1. Ordinal selection: pehla/doosra, first/second, 1/2
    var ORD_MAP = {
      "1": 0, "१": 0, first: 0, pehla: 0, pehle: 0, pahla: 0, pahle: 0, ek: 0, "एक": 0, "पहला": 0, "पहले": 0,
      "2": 1, "२": 1, second: 1, doosra: 1, dusra: 1, doosre: 1, dusre: 1, "do": 1, "दो": 1, "दूसरा": 1, "दूसरे": 1,
      "3": 2, "३": 2, third: 2, teesra: 2, tisra: 2, teen: 2, "तीन": 2, "तीसरा": 2
    };
    for (var oi = 0; oi < tokens.length; oi++) {
      if (Object.prototype.hasOwnProperty.call(ORD_MAP, tokens[oi])) {
        var idx = ORD_MAP[tokens[oi]];
        if (idx >= 0 && idx < candidates.length) {
          return candidates[idx];
        }
      }
    }

    // 2. Token + phonetic fuzzy matching against CANDIDATES only
    var SKIP_WORDS = {
      ji: true, bhaiya: true, bhai: true, sahab: true, ko: true, ka: true, ki: true, ke: true,
      ne: true, hai: true, hain: true, "जी": true, "भैया": true, "को": true, "का": true, "है": true
    };
    var ansKeys = [];
    for (var ai = 0; ai < tokens.length; ai++) {
      if (SKIP_WORDS[tokens[ai]]) continue;
      var pk = toPhonetic(tokens[ai]);
      if (pk) ansKeys.push(pk);
    }
    if (ansKeys.length === 0) return null;

    var bestCand = null;
    var bestScore = 0;
    var secondScore = 0;

    for (var ci = 0; ci < candidates.length; ci++) {
      var cand = candidates[ci];
      var forms = [String(cand.name || "")];
      if (Array.isArray(cand.aliases)) {
        for (var al = 0; al < cand.aliases.length; al++) {
          if (cand.aliases[al]) forms.push(String(cand.aliases[al]));
        }
      }

      var candScore = 0;
      for (var fi = 0; fi < forms.length; fi++) {
        var words = forms[fi].trim().toLowerCase().split(/\s+/).filter(Boolean);
        var wKeys = words.map(toPhonetic);
        var formScore = 0;
        for (var k = 0; k < ansKeys.length; k++) {
          var ak = ansKeys[k];
          var exactIdx = wKeys.indexOf(ak);
          if (exactIdx !== -1) {
            formScore += 10 + (exactIdx === wKeys.length - 1 ? 2 : 0);
          } else {
            var bestFuzzy = 0;
            for (var wk = 0; wk < wKeys.length; wk++) {
              if (ak.length >= 2 && wKeys[wk].length >= 2 && levenshtein(ak, wKeys[wk]) <= 1) {
                bestFuzzy = 3;
                break;
              }
            }
            formScore += bestFuzzy;
          }
        }
        if (formScore > candScore) candScore = formScore;
      }

      if (candScore > bestScore) {
        secondScore = bestScore;
        bestScore = candScore;
        bestCand = cand;
      } else if (candScore > secondScore) {
        secondScore = candScore;
      }
    }

    if (bestScore >= 10 && bestScore > secondScore) {
      return bestCand;
    }
    return null;
  }

  function getQuestionType(parsed) {
    if (isTotalMismatch(parsed)) return "total_mismatch";
    var needs = Array.isArray(parsed && parsed.needs) ? parsed.needs : [];
    if (needs.indexOf("customer") !== -1) return "customer";
    if (needs.indexOf("type") !== -1) return "type";
    if (needs.indexOf("rate") !== -1) return "rate";
    if (needs.indexOf("amount") !== -1) return "amount";
    return "clarify";
  }

  function recomputeNextQuestion(parsed) {
    var needs = Array.isArray(parsed.needs) ? parsed.needs : [];
    if (needs.length === 0) {
      parsed.question = null;
      return null;
    }
    if (needs.indexOf("customer") !== -1) {
      var cands = parsed.customer && Array.isArray(parsed.customer.candidates) ? parsed.customer.candidates : [];
      if (cands.length > 1) {
        parsed.question =
          "Kaun sa " +
          ((parsed.customer && parsed.customer.spokenName) || "Customer") +
          "? " +
          cands.map(function (c) { return c.name; }).join(" ya ") +
          "?";
      } else {
        parsed.question = "Customer ka naam kya hai?";
      }
    } else if (needs.indexOf("type") !== -1) {
      parsed.question = "Udhaar ya payment?";
    } else if (needs.indexOf("amount") !== -1) {
      parsed.question = "Sahi amount kitna hai?";
    } else if (needs.indexOf("rate") !== -1) {
      var missingItem = null;
      if (Array.isArray(parsed.items)) {
        for (var i = 0; i < parsed.items.length; i++) {
          if (!parsed.items[i].rate || parsed.items[i].rate <= 0) {
            missingItem = parsed.items[i];
            break;
          }
        }
      }
      parsed.question = (missingItem ? missingItem.name : "Item") + " ka rate kitna hai?";
    }
    return parsed.question;
  }

  function isFullNewSentence(directParsed) {
    if (!directParsed) return false;
    if (directParsed.intent === "undo" || directParsed.intent.indexOf("query_") === 0) return true;
    if (
      (directParsed.intent === "udhaar" ||
        directParsed.intent === "payment" ||
        directParsed.intent === "cash_sale") &&
      directParsed.needs.length === 0 &&
      !directParsed.question
    ) {
      return true;
    }
    if (directParsed.intent !== "unknown") return true;
    if (directParsed.totalAmount > 0) return true;
    if (Array.isArray(directParsed.items) && directParsed.items.length > 0) return true;
    return false;
  }

  function handleTranscript(text, meta) {
    var source = meta && meta.source === "voice" ? "voice" : "typed";
    var inputText = String(text == null ? "" : text);

    if (activeTurnTiming && !activeTurnTiming.flushed) {
      flushTurnTiming(activeTurnTiming);
      activeTurnTiming = null;
    }
    activeTurnTiming = {
      mic_start: sessionTiming ? sessionTiming.mic_start : null,
      first_interim: sessionTiming ? sessionTiming.first_interim : null,
      final_received: nowMs(),
      parse_done: null,
      speak_called: null,
      speak_started: null,
      speak_ended: null,
      mic_restarted: null,
      speechId: null,
      flushed: false
    };
    sessionTiming = null;

    setState("processing");
    safeCall(callbacks.onFinal, inputText, source);

    try {
      var directParsed = parseInput(inputText);

      // 1. Handle structured pending question WITHOUT text gluing
      if (pending) {
        var utterances = Array.isArray(pending.utterances) ? pending.utterances.slice() : [];
        utterances.push(inputText);

        // 1a. total_mismatch
        if (pending.type === "total_mismatch") {
          if (directParsed.intent === "confirm_yes" || directParsed.intent === "confirm_no") {
            if (pending.askedCount >= 2) {
              pending.parsed.transcripts = utterances;
              return openManualFromLoop(pending.parsed);
            }
            pending.askedCount += 1;
            pending.utterances = utterances;
            return processQuestion(pending.parsed, source);
          }

          var hasCust = Boolean(
            directParsed.customer &&
              (directParsed.customer.matched ||
                (Array.isArray(directParsed.customer.candidates) &&
                  directParsed.customer.candidates.length > 0))
          );
          var hasProd = Boolean(Array.isArray(directParsed.items) && directParsed.items.length > 0);
          var isDirectAction =
            directParsed.intent === "undo" ||
            directParsed.intent.indexOf("query_") === 0 ||
            ((directParsed.intent === "udhaar" ||
              directParsed.intent === "payment" ||
              directParsed.intent === "cash_sale") &&
              directParsed.needs.length === 0 &&
              !directParsed.question);

          if (hasCust || hasProd || isDirectAction) {
            pending = null;
          } else {
            var extractedAmt = extractStandaloneAmount(directParsed);
            if (extractedAmt !== null && extractedAmt > 0) {
              var patched = pending.parsed;
              patched.totalAmount = extractedAmt;
              patched.totalOverridden = true;
              if (patched.intent === "udhaar") {
                patched.creditAmount = extractedAmt;
                patched.cashAmount = 0;
              } else if (patched.intent === "cash_sale") {
                patched.cashAmount = extractedAmt;
                patched.creditAmount = 0;
              } else if (patched.intent === "payment") {
                patched.cashAmount = 0;
                patched.creditAmount = 0;
              }
              patched.needs = [];
              patched.question = null;
              patched.transcripts = utterances;
              pending = null;
              return processParsed(patched, source);
            }

            if (pending.askedCount >= 2) {
              pending.parsed.transcripts = utterances;
              return openManualFromLoop(pending.parsed);
            }
            pending.askedCount += 1;
            pending.utterances = utterances;
            return processQuestion(pending.parsed, source);
          }
        } else {
          // 1b. Other question types: customer, type, rate, amount
          // Allow confirm_yes/no/undo/query or a full new sentence to break out and parse fresh
          if (
            directParsed.intent === "confirm_yes" ||
            directParsed.intent === "confirm_no" ||
            isFullNewSentence(directParsed)
          ) {
            // Special case: while waiting for "type" ("Udhaar ya payment?"), a single keyword "udhaar"/"payment"/"nakad" resolves pending!
            var normTypeTokens = String(directParsed.normalizedText || "").trim().split(/\s+/).filter(Boolean);
            var isTypeAnswerOnly =
              pending.type === "type" &&
              normTypeTokens.length <= 2 &&
              directParsed.totalAmount === 0 &&
              (!directParsed.items || directParsed.items.length === 0) &&
              (!directParsed.customer || (!directParsed.customer.matched && directParsed.customer.candidates.length === 0)) &&
              (normTypeTokens.indexOf("udhaar") !== -1 ||
                normTypeTokens.indexOf("payment") !== -1 ||
                normTypeTokens.indexOf("nakad") !== -1);

            if (!isTypeAnswerOnly) {
              pending = null;
            }
          }

          if (pending) {
            var patchedDraft = pending.parsed;
            var fieldResolved = false;

            if (pending.type === "customer") {
              var cands =
                patchedDraft.customer && Array.isArray(patchedDraft.customer.candidates)
                  ? patchedDraft.customer.candidates
                  : [];
              if (cands.length > 1) {
                var picked = matchCandidateFromAnswer(inputText, cands);
                if (picked) {
                  patchedDraft.customer = {
                    matched: picked,
                    candidates: [picked],
                    spokenName: patchedDraft.customer.spokenName || picked.name
                  };
                  patchedDraft.needs = patchedDraft.needs.filter(function (n) { return n !== "customer"; });
                  fieldResolved = true;
                }
              } else if (directParsed.customer) {
                if (directParsed.customer.matched) {
                  patchedDraft.customer = directParsed.customer;
                  patchedDraft.needs = patchedDraft.needs.filter(function (n) { return n !== "customer"; });
                  fieldResolved = true;
                } else if (directParsed.customer.candidates && directParsed.customer.candidates.length > 1) {
                  patchedDraft.customer = directParsed.customer;
                }
              }
            } else if (pending.type === "type") {
              var tWords = String(directParsed.normalizedText || "").trim().split(/\s+/).filter(Boolean);
              if (tWords.indexOf("udhaar") !== -1) {
                patchedDraft.intent = "udhaar";
                patchedDraft.creditAmount = patchedDraft.totalAmount;
                patchedDraft.cashAmount = 0;
                patchedDraft.needs = patchedDraft.needs.filter(function (n) { return n !== "type"; });
                fieldResolved = true;
              } else if (tWords.indexOf("payment") !== -1) {
                patchedDraft.intent = "payment";
                patchedDraft.cashAmount = 0;
                patchedDraft.creditAmount = 0;
                patchedDraft.needs = patchedDraft.needs.filter(function (n) { return n !== "type"; });
                fieldResolved = true;
              } else if (tWords.indexOf("nakad") !== -1) {
                patchedDraft.intent = "cash_sale";
                patchedDraft.cashAmount = patchedDraft.totalAmount;
                patchedDraft.creditAmount = 0;
                patchedDraft.needs = patchedDraft.needs.filter(function (n) { return n !== "type"; });
                fieldResolved = true;
              }
            } else if (pending.type === "rate") {
              var rateAmt = extractStandaloneAmount(directParsed);
              if (rateAmt === null && directParsed.totalAmount > 0 && directParsed.items.length === 0) {
                rateAmt = directParsed.totalAmount;
              }
              if (rateAmt !== null && rateAmt > 0 && Array.isArray(patchedDraft.items)) {
                var newItemsTotal = 0;
                for (var ri = 0; ri < patchedDraft.items.length; ri++) {
                  var rItem = patchedDraft.items[ri];
                  if (!rItem.rate || rItem.rate <= 0) {
                    rItem.rate = rateAmt;
                  }
                  rItem.amount = rItem.qty * rItem.rate;
                  newItemsTotal += rItem.amount;
                }
                patchedDraft.itemsTotal = newItemsTotal;
                if (!patchedDraft.totalAmount || patchedDraft.totalAmount <= 0) {
                  patchedDraft.totalAmount = newItemsTotal;
                }
                if (patchedDraft.intent === "cash_sale") {
                  patchedDraft.cashAmount = patchedDraft.totalAmount;
                  patchedDraft.creditAmount = 0;
                } else if (patchedDraft.intent === "udhaar") {
                  patchedDraft.creditAmount = patchedDraft.totalAmount;
                  patchedDraft.cashAmount = 0;
                }
                patchedDraft.needs = patchedDraft.needs.filter(function (n) { return n !== "rate"; });
                fieldResolved = true;
              }
            } else if (pending.type === "amount") {
              var newAmt = extractStandaloneAmount(directParsed);
              if (newAmt !== null && newAmt > 0) {
                patchedDraft.totalAmount = newAmt;
                if (patchedDraft.intent === "udhaar") {
                  patchedDraft.creditAmount = newAmt;
                  patchedDraft.cashAmount = 0;
                } else if (patchedDraft.intent === "cash_sale") {
                  patchedDraft.cashAmount = newAmt;
                  patchedDraft.creditAmount = 0;
                }
                patchedDraft.needs = patchedDraft.needs.filter(function (n) { return n !== "amount"; });
                fieldResolved = true;
              }
            }

            if (fieldResolved) {
              patchedDraft.transcripts = utterances;
              var remainingQ = recomputeNextQuestion(patchedDraft);
              if (!remainingQ && (!patchedDraft.needs || patchedDraft.needs.length === 0)) {
                pending = null;
                return processParsed(patchedDraft, source);
              }
              var remType = getQuestionType(patchedDraft);
              if (remainingQ === pending.question) {
                if (pending.askedCount >= 2) {
                  return openManualFromLoop(patchedDraft);
                }
                pending = {
                  type: remType,
                  parsed: patchedDraft,
                  utterances: utterances,
                  question: remainingQ,
                  askedCount: pending.askedCount + 1
                };
              } else {
                pending = {
                  type: remType,
                  parsed: patchedDraft,
                  utterances: utterances,
                  question: remainingQ,
                  askedCount: 1
                };
              }
              return processQuestion(patchedDraft, source);
            }

            // Did not resolve pending field
            if (pending.askedCount >= 2) {
              patchedDraft.transcripts = utterances;
              return openManualFromLoop(patchedDraft);
            }
            pending.askedCount += 1;
            pending.utterances = utterances;
            return processQuestion(patchedDraft, source);
          }
        }
      }

      // 2. Check if direct input is a complete command, confirm, undo, or query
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
        pending = null;
        if (
          directParsed.intent === "udhaar" ||
          directParsed.intent === "payment" ||
          directParsed.intent === "cash_sale"
        ) {
          directParsed.transcripts = [inputText];
        }
        return processParsed(directParsed, source);
      }

      // 3. If direct parsed has a question, save structured pending
      if (directParsed.needs.length > 0 || directParsed.question !== null) {
        var qText = directParsed.question || "Poori jaankari nahi mili. Dobara boliye.";
        directParsed.transcripts = [inputText];
        pending = {
          type: getQuestionType(directParsed),
          parsed: directParsed,
          utterances: [inputText],
          question: qText,
          askedCount: 1
        };
        return processQuestion(directParsed, source);
      }

      // 4. Unparsed or standard failure
      pending = null;
      return processParsed(directParsed, source);
    } finally {
      if (activeTurnTiming && !activeTurnTiming.flushed && !isSpeaking && !pendingRelisten && relistenTimer === null) {
        flushTurnTiming(activeTurnTiming);
        activeTurnTiming = null;
      }
    }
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
    pending = null;
    sessionTiming = null;
    activeTurnTiming = null;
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

  function presentDraft(nextDraft) {
    if (!nextDraft || typeof nextDraft !== "object") return;
    failureCount = 0;
    draft = nextDraft;
    mode = "confirm";
    safeCall(callbacks.onParsed, draft, "manual");
    var rb = buildReadback(draft);
    safeCall(callbacks.onReadback, rb);
    speak(rb, { autoRelisten: false });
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
    presentDraft: presentDraft,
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

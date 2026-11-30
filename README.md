<div align="center">
  <img src="public/logo-mark.svg" alt="Vyapar Vaani Logo" width="100" height="100">
  <h1>Vyapar Vaani 🎙️</h1>
  <p><strong>Voice-first credit-proof ledger for Indian shopkeepers.</strong></p>

  <p>
    <a href="https://vyapar-vaani.netlify.app"><strong>🔴 Try the Live Demo Here</strong></a><br>
    <i>Built for Scaler × Flow "Build for Bharat" Hackathon (Livelihoods & Small Business)</i>
  </p>
</div>

---

Vyapar Vaani lets a shopkeeper speak an udhaar entry in Hindi or Hinglish. The app shows the transcript, reads it back, and saves it only after the shopkeeper says **“haan”**. Every entry keeps a timestamp and the original transcript. If the customer disputes it, the original record stays unchanged and a linked correction is added.

> **Not legal proof.** Helps resolve payment disputes faster with a shared, timestamped record.

## 🚨 The Problem
India has over **13 million Kirana stores** relying on paper registers or English-first apps. During busy hours, entries get skipped or misheard. Existing voice apps save the error instantly. At month-end, when the customer says *"Maine toh 200 hi diye the,"* it ruins trust and delays collections.

## 💡 The Solution
Vyapar Vaani prevents wrong entries **before** they are saved.

1. Shopkeeper speaks the entry naturally.
2. App shows the live transcript.
3. App reads it back (Spoken Readback).
4. Only after "haan" does the balance change.
5. Customer can mark it Sahi or Galat (Simulated prompt).
6. If Galat → evidence opens → a linked correction is added (original never deleted).

## ⚔️ What makes it different?
Voice-based khata apps already exist. Vyapar Vaani focuses on the **confirm-before-save loop** and **dispute-proof records**, not just faster voice entry.

| Area | Typical voice khata app | Vyapar Vaani |
| :--- | :--- | :--- |
| **Wrong amount** | Often saved, fixed later | Caught at readback **before** saving |
| **Customer dispute** | Edit or delete the entry | Original stays, **linked correction** added |
| **Evidence** | Balance only | Transcript + items + amount + time |
| **No microphone** | App may not work | Robust Typed box + manual fallback |

## ✨ Features
**Core Flow & Proof**
- Voice entry with live transcript (Web Speech API, `hi-IN`)
- Spoken readback before saving
- Explicit confirm (“haan”)
- Ledger with customer balances
- Timestamped proof record & Simulated customer verification (Sahi / Galat)
- Dispute evidence view + linked correction

**Smart Extras**
- **Voice Auto-Create:** Add new customers/items on the fly with fuzzy-match guards.
- Balance, stock, day summary, and collections queries.
- Undo by linked reversal.
- Split cash + udhaar logic.
- Idle warning on unconfirmed cards.

## 🛠️ Tech Stack & Testing
- **Frontend:** Plain HTML + Vanilla JS + CSS (No React, No NPM, No build tools)
- **Database:** `localStorage` (Serverless, offline-first)
- **Deployment:** Docker (`nginx:alpine`)
- **Testing:** 11 Automated Test Pages with **283+ test cases passing** (covers Parser, Speech Loop, Store Immutability, and Proof Logic).

## ⚖️ Real vs Simulated (Honesty Rule)
- ✅ **Real:** Voice recognition, TTS readback, intent parser, ledger math, stock deduction, event logs.
- ⚠️ **Simulated:** Customer WhatsApp prompt (UI mockup), Cloud Backup (Roadmap).
- 🔒 **Privacy:** Data stays on the device. No external API keys required.

## 🚀 How to Run Locally (Docker)
```bash
git clone https://github.com/Akshay-tech13/vyapar-vaani.git
cd vyapar-vaani
docker compose up
Open http://localhost:3000. (Note: Web Speech API requires localhost or HTTPS).
```

📸 Screenshots:-

<img width="606" height="907" alt="image" src="https://github.com/user-attachments/assets/71671f07-557d-46a5-bd9c-ca3fa0933088" />
<img width="600" height="906" alt="image" src="https://github.com/user-attachments/assets/9168ff55-d287-4ac1-8d75-e28ab02fd4dd" />
<img width="603" height="902" alt="image" src="https://github.com/user-attachments/assets/1c2267b8-d3e4-4c67-91f4-e1f7fee94cd5" />
<img width="600" height="907" alt="image" src="https://github.com/user-attachments/assets/bf121131-a80c-4a50-ab6e-46587894804d" />

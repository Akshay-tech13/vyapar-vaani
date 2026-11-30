# Vyapar Vaani

**Voice-first credit-proof ledger for Indian shopkeepers.**

Vyapar Vaani lets a shopkeeper speak an udhaar entry in Hindi or Hinglish. The app shows the transcript, reads it back, and saves it only after the shopkeeper says **“haan”**. Every entry keeps a timestamp and the original transcript. If the customer disputes it, the original record stays unchanged and a linked correction is added.

> **Not legal proof.** Helps resolve payment disputes faster with a shared, timestamped record.

## The problem

Small shops in India sell on credit every day. They write it in notebooks or basic apps. During busy hours entries get skipped or wrong, and at month-end the shopkeeper and customer disagree on the amount.

## The solution

Vyapar Vaani prevents wrong entries **before** they are saved.

1. Shopkeeper speaks the entry  
2. App shows the live transcript  
3. App reads it back  
4. Only after “haan” does the balance change  
5. Customer can mark it Sahi or Galat (simulated)  
6. If Galat → evidence opens → linked correction is added (original never deleted)

## What makes it different

| Area              | Typical voice khata app      | Vyapar Vaani                          |
|-------------------|------------------------------|---------------------------------------|
| Wrong amount      | Often saved, fixed later     | Caught at readback before saving      |
| Customer dispute  | Edit or delete the entry     | Original stays, linked correction     |
| Evidence          | Balance only                 | Transcript + items + amount + time    |
| No microphone     | App may not work             | Typed box + tappable commands work    |

**Honest note:** Voice-based khata apps already exist. Vyapar Vaani focuses on the confirm-before-save loop and dispute-proof records, not just faster voice entry.

## Features

**Core**
- Voice entry with live transcript (Web Speech API, hi-IN)
- Spoken readback before saving
- Explicit confirm (“haan”)
- Ledger with customer balances
- Timestamped proof record
- Simulated customer verification (Sahi / Galat)
- Dispute evidence + linked correction
- Typed fallback and quick command chips
- Manual entry form
- Docker support, no API keys

**Extra**
- Balance, stock, day summary and collections queries
- Undo by linked reversal
- Split cash + udhaar
- Idle warning on unconfirmed cards

**Roadmap (not in this prototype)**
- Real customer receipt link (WhatsApp / SMS)
- Encrypted cloud backup
- More Indian languages

## Tech stack

- Plain HTML + Vanilla JS + CSS
- No build tools, no backend, no API keys
- localStorage
- Web Speech API (hi-IN)
- Served by nginx:alpine via Docker Compose

## How to run

```bash
git clone https://github.com/Akshay-tech13/vyapar-vaani.git
cd vyapar-vaani
docker compose up

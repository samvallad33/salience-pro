# Polar store listing and setup, draft

DRAFT for Sam to review, 2026-10-25. Nothing here is published. Updated 23:45: one new paragraph in the Free description, on chats and Settings. Free + Salience Pro model, decision
mem-00000000000abb5b. Replaces the Payhip draft (PAYHIP-LISTING.md), which stays for reference.
Launch line from mem-00000000000a740f.

## Sam's setup steps in Polar

1. Create the Polar organization and connect payouts through Stripe.
2. Product one, free: "Vestige Companion". Price free. Add the app zip as a file download benefit.
3. Product two, monthly: "Salience Pro". $20 a month. Benefits: a License Key benefit with no
   activation limit for now, plus the same app zip as a file download.
4. Make a checkout link for Salience Pro.
5. Send back three public values: the organization id, the License Key benefit id, and the
   checkout link. None of them is a secret. The app is then rebuilt with them.
6. Before going live: one purchase in Polar's sandbox, paste the key into the app, check that Pro
   turns on, then cancel it and check that the app returns to Free.

## Free product

### Name

Vestige Companion

### Short description

The companion that remembers what matters to you, and brings an old moment back when something new makes it matter again.

### Description

Vestige means a trace left behind. Retroactive Salience Backfill is what makes the right trace come back when it matters.

Vestige Companion is free to start. Talk with Stara, your companion, and watch your universe grow on your own Mac.

When you mention something new, Vestige looks back through what it already knows. If an older moment suddenly matters, it brings that moment back, tells you why, and shows the receipt that proves it. You can open every receipt and undo any change.

Free includes 50 messages, 25 memories and 5 moments that come back. No card needed.

Your history does not have to start over. Ask ChatGPT, Claude or Gemini what they remember about you and paste the answer in, or drop in your ChatGPT or Claude export. You review every memory before it is kept, and original dates come with them.

Vestige Companion works with the AI you choose. Run a free AI on your Mac with Ollama, or use your own Claude key or another service. It also connects Claude Desktop, Cursor, Claude Code, Codex and more, so every AI you use shares the same memory.

Every conversation stays on your Mac, ready to search, pin, rename or pick up again. In Settings you choose how Stara talks with you, warm, calm, playful or direct, short or detailed, and the topics she should never bring up unless you do.

## Salience Pro

### Name

Salience Pro

### Short description

Grow your universe without the Free limits.

### Description

Salience Pro lifts the Free limits in Vestige Companion. Talk as much as you like, keep every memory you share, and let every moment that matters come back.

Anything that was waiting for Pro comes home the moment you unlock. That includes a moment Vestige was ready to bring back and memories from an import that did not fit in Free.

After checkout, Polar emails your Pro key. Paste it into Vestige Companion and Pro turns on. Vestige checks the key with Polar twice a day, and away from the internet Pro keeps working for a week.

Cancel any time. Your memories are yours either way. If Pro ends, the app returns to Free and every memory stays on your Mac.

### Price

$20 a month.

## About this beta

This is the first release, for Apple Silicon Macs. Because it is not sold through the Mac App Store, macOS asks you to approve it once with Open Anyway. The first-open guide walks you through it in thirty seconds.

## Tags and keywords

memory, AI memory, long-term memory, persistent memory, AI companion, ChatGPT memory import, Claude memory, journaling, Ollama, Mac app

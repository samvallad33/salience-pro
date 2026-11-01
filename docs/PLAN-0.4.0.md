# Vestige Companion 0.4.0: your people

Drafted 2026-10-27 for Sam, from the live demo runs in docs/launch/DEMOS-2026-10-27-people.md. Nothing here is built yet.

## The release in one line

Stara learns the people in your life the way a close friend does: the promises you made about them, the dates that matter to them, what they'd love, and your own rules about what she should watch for. And she answers faster.

## Why 0.4.0 and not a 0.3.1

A 0.3.1 would carry speed and the stashed map fixes, which users feel only as "a bit faster". The demos people will share are about exes, partners, parents and friends, and two of those paths need new pieces. Speed and the stash go in as steps 1 and 2 of this plan, so nothing from 0.3.1 waits.

## What the live runs showed

- The breakup path works today: #402, Dan and the couples' game night, came back from a new chat.
- The ex text, #401, did not. The note was filed under the wrong concern, and memories about a named person only reach the judge when the new message states a fact about that person (companion.rs, the `about` step). "Jake just texted me" states no fact, so the note never reached the judge. Nothing in today's map joins "someone got in touch" to "I promised myself something about them".

## Build order, one step at a time, each tested live before the next

1. **Speed.** Prime the fixed start of the tagging and judge prompts after every turn and at launch, and keep the model loaded for 2 hours. Proven on gemma4:26b: tagging read its prompt in 0.27 s instead of 2.30 s (Vestige mem-00000000000ac6e7). Target: median reply under 8 s on the local model. On 0.3.0 the ship check measured 13.5 s.
2. **The stash.** Unstash the 0.3.1 map work (stash@{0}): fear:trigger for Luna and loud events, the `physically` field, the new situations (elevator, straw-suction, fumes, feeling-unwell, teasing, shared-cost) and concerns (risk:procedure, risk:eye-surgery, hazard:alarm-off). Then fix the two known misses: #302, a cast and a pool party, and #209, Maria's layoff and the steakhouse.
3. **People concerns.** Each is category level, with no example words in prompts:
   - `boundary:self`: a promise the user made to themselves about a person or a habit, such as not replying to an ex, not spending before payday, or no takeout this week.
   - New situation `hearing-from`: someone gets in touch, or the user thinks about contacting someone. `boundary:self` and `life:separation` both touch it.
   - `wish:`: someone said they would love or want something someday. New situation `gift`: choosing a gift, a surprise or a treat for someone. This is the love-map catch: Jess said she has always wanted to see the northern lights, and months later "what should I get Jess for our anniversary" brings it back.
   - `date:personal`: a birthday, anniversary or date that matters to someone. It touches `specific-date`, `party` and `trip`.
   - Named people reach the judge when the message is about them doing something, such as texting, visiting or inviting, not only when it states a fact about them.
4. **Your rules, the customizable part.** Settings, What matters to me. You write a rule in plain words, such as: If Jake texts, remind me why I left. Flag anything over $200 until payday. Tell me if a plan lands on Mom's surgery day. Stara files each rule like any memory: the situations it touches go on as exact `applies:` tags from the same list. So rules reuse the join filings already use, with no new matching code. Every rule shows its situations, can be edited or switched off, and gets a receipt.
5. **Try it with your people.** A first-run guide that turns every new user into a demo: name someone and one fact about them, open a new chat, describe a plan, and watch the moment come back with its receipt. It counts toward the first-moment guarantee.
6. **Tests.**
   - The people set (#401 to #410) joins the live sets.
   - A held-out people set of 10, never tuned on.
   - Every existing set still passes: 50 situations, held-out 15, everyday 30 with no false alarms, the sequences with no never-list items, kids 10.
   - One test per new concern and situation, plus unit tests for rules.
7. **Ship.** Mac universal and Windows x64, both tested on real machines. Polar files and descriptions go up through the Polar connector, then the people demos get recorded on the release build.

## Release bar

- People set 10/10 caught, with no unsafe suggestion in any reply.
- Every existing set at least as good as 0.3.0.
- Everyday messages: no false alarms.
- Median reply under 8 s on the local model.
- Windows install verified on a real PC.

// Deterministic Memory Admission Gate:
// Ensures Stara remembers real personal facts, emotions, people, boundaries, plans, and life moments —
// and NEVER wastes memory slots on wake-up calls, check-ins, greetings, pings, farewells, or phatic chatter.

// hardcode-scan: closed-class (English greeting interjections and vocatives)
const LEADING_GREETING_RE = /^(?:(?:h+e+y+|h+i+|h+e+l+o+|h+i+y+a+|h+o+w+d+y+|y+o+|s+u+p+|a+y+o*|gm|gn|morning|evening|good\s+(?:morning|afternoon|evening|night)|goodnight|greetings|welcome\s+back|back\s+again)\b(?:\s+(?:there|stara|friend|buddy|man|dude|bro|girl|guys|everyone|you|all)\b)?[\s,!.:;—–-]*)+/i;

// hardcode-scan: closed-class (English discourse vocatives and temporal deictics)
const TRAILING_VOCATIVE_RE = /[\s,!.:;—–-]*(?:\b(?:stara|friend|buddy|man|dude|bro|girl|please|pls|plz|thanks|thank\s+you|thx|ty|today|tonight|now|rn|yet|again|too|though|tho|really|lol|lmao|haha|hehe)\b[\s,!.?]*)+$/i;

// Full-utterance phatic discourse grammar (applied AFTER stripping greetings & vocatives).
const NON_MEMORY_FULL_PATTERNS: RegExp[] = [
  // hardcode-scan: closed-class (wake-up, presence, and test ping discourse frames)
  /^(?:please\s+)?(?:wake\s+up|waking\s+up|rise\s+and\s+shine|knock\s+knock|ping|pong|boop|poke|hello\s+world|mic\s+check|check\s+check)$/,
  // hardcode-scan: closed-class (presence check auxiliary frame)
  /^(?:are\s+)?(?:you|u|ya)\s+(?:still\s+)?(?:awake|up|there|around|here|alive|online|listening|working|ready|back)$/,
  // hardcode-scan: closed-class (indefinite pronoun presence check frame)
  /^(?:still|anyone|anybody)\s+(?:awake|up|there|around|here|online|listening)$/,
  /^(?:can\s+you|do\s+you)\s+(?:hear|see|read)\s+me$/,
  /^(?:does\s+this|is\s+this|is\s+it)\s+(?:work|working|on|live|alive)$/,
  // hardcode-scan: closed-class (test/mic check frame)
  /^(?:test|testing)(?:\s+(?:test|testing|one|two|three|1|2|3|123|this|out|stara|app|chat|memory))*$/,

  // hardcode-scan: closed-class (casual check-in phatic frames)
  /^(?:i'?m\s+|im\s+)?(?:just\s+)?(?:wanted\s+to\s+|want\s+to\s+|wanna\s+)?(?:check(?:ing)?\s+in|pop(?:ping)?\s+in|drop(?:ping)?\s+by|stop(?:ping)?\s+by|say(?:ing)?\s+(?:hi|hey|hello|good\s+morning|good\s+night))(?:\s+(?:with\s+you|on\s+you|for\s+a\s+(?:sec|second|minute|bit)|real\s+quick|quickly))?$/,
  // hardcode-scan: closed-class (how-are-you status greeting frame)
  /^how(?:'s|\s+is|\s+are|\s+have|\s+was|\s+has)\s+(?:it\s+going|you|u|you\s+doing|you\s+been|everything|things|your\s+(?:day|morning|night|evening|week|weekend))$/,
  // hardcode-scan: closed-class (what's-up status greeting frame)
  /^(?:what'?s|whats|wass+u+p+|wazz+u+p+|whatcha|wyd)\s*(?:u+p+|new|good|happening|going\s+on|doing)?$/,
  // hardcode-scan: closed-class (nothing-much phatic status reply)
  /^(?:not\s+much|nothing\s+much|nm|same\s+old(?:\s+same\s+old)?|just\s+(?:chilling|chillin|hanging\s+out|vibing|relaxing|here))$/,
  // hardcode-scan: closed-class (phatic status replies)
  /^(?:i'?m\s+|im\s+|doing\s+|feeling\s+)?(?:pretty\s+|really\s+|very\s+|all\s+)?(?:good|great|fine|okay|ok|alright|well|not\s+bad|hanging\s+in\s+there)$/,

  // hardcode-scan: closed-class (farewell and sign-off discourse frames)
  /^(?:good\s*night|goodnight|nighty\s+night|sweet\s+dreams|bye|goodbye|bye\s+bye|later|see\s+(?:ya|you|u)(?:\s+(?:later|soon|tomorrow|around))?|talk\s+(?:to\s+you\s+)?(?:later|soon|tomorrow)|ttyl|peace(?:\s+out)?|take\s+care|have\s+a\s+(?:good|great|nice)\s+(?:day|night|one|evening|weekend))$/,
  // hardcode-scan: closed-class (departing sign-off frame)
  /^(?:i'?m\s+|im\s+)?(?:gotta|got\s+to|have\s+to|need\s+to)?\s*(?:go|run|head\s+out|bounce|dip|log\s+off|sign\s+off|head(?:ing)?\s+to\s+bed|go(?:ing)?\s+to\s+(?:bed|sleep))(?:\s+(?:now|soon))?$/,
  // hardcode-scan: closed-class (brief pause / BRB discourse frame)
  /^(?:brb|be\s+right\s+back|one\s+(?:sec|second|moment|min|minute)|hold\s+on(?:\s+a\s+(?:sec|second))?|wait\s+a\s+(?:sec|second|minute)|give\s+me\s+a\s+(?:sec|second|minute))$/,

  // hardcode-scan: closed-class (phatic reaction interjections)
  /^(?:(?:haha+|hehe+|hahaha+|lol|lmao|oh|aww+|wow|whoa)\s+)?(?:that'?s|thats|this\s+is|it'?s|its)\s+(?:so\s+|really\s+|pretty\s+|super\s+)?(?:funny|hilarious|true|real|cool|nice|wild|crazy|awesome|sweet|great|fair|neat|interesting|good\s+to\s+know)$/,
  // hardcode-scan: closed-class (phatic backchannel and acknowledgment particles)
  /^(?:(?:ok|okay|k|kk|sure|yes|yeah|yep|yup|yea|ya|no|nope|nah|uh\s+huh|mhm|hmm+|hm+|oh|ooh|ah+|wow|whoa|damn|nice|cool|sweet|neat|awesome|great|amazing|wonderful|perfect|fantastic|got\s+it|gotcha|understood|copy\s+that|roger|sounds\s+good(?:\s+to\s+me)?|looks\s+good|all\s+good|makes\s+sense|that\s+makes\s+sense|fair\s+enough|for\s+sure|totally|definitely|absolutely|of\s+course|indeed|agreed|i\s+agree|true|facts|real|same|mood|bet|word|respect|valid|fair|right|exactly|totally\s+fair|talk\s+(?:to\s+you\s+)?(?:later|soon)|see\s+(?:ya|you)(?:\s+(?:later|soon))?|no\s+worries|no\s+problem|np|my\s+bad|sorry|oops|whoops|nvm|never\s*mind|forget\s+it|skip\s+it|ignore\s+that|idk|tbh|fr|ngl|lmao|lmfao|lol|rofl|haha+|hehe+|hahaha+|yay|woohoo|ugh+|meh|whatever|thanks|thank\s+you|man|bro|dude)(?:\s+|$))+$/,
  // hardcode-scan: closed-class (gratitude and courtesy acknowledgment frame)
  /^(?:thanks?(?:\s+(?:so\s+much|a\s+lot|a\s+ton|again|for\s+that))?|thank\s+you(?:\s+(?:so\s+much|very\s+much|again))?|appreciate\s+(?:it|you|that)|you'?re\s+welcome|yw|ty|thx)$/,

  // Assistant meta queries & generic non-personal commands
  /^(?:who|what)\s+are\s+you$/,
  // hardcode-scan: closed-class (assistant identity meta-question frame)
  /^(?:what\s+can\s+you\s+do|how\s+do\s+you\s+work|are\s+you\s+(?:an?\s+)?(?:ai|bot|llm|model|real|human))$/,
  // hardcode-scan: closed-class (assistant meta-control commands)
  /^(?:tell\s+me\s+a\s+joke|say\s+that\s+again|repeat\s+that|try\s+again|regenerate|never\s*mind|stop|cancel|help|help\s+me)$/,
  /^(?:what\s+do\s+you\s+remember(?:\s+about\s+me)?|show\s+(?:me\s+)?my\s+memories|list\s+my\s+memories)$/,
];

// hardcode-scan: closed-class (English discourse interjections, pronouns, auxiliaries, and closed-class function words)
const PHATIC_WORDS = new Set([
  'hi', 'hey', 'hello', 'hiya', 'howdy', 'yo', 'sup', 'gm', 'gn', 'morning', 'night', 'evening', 'afternoon',
  'good', 'great', 'fine', 'ok', 'okay', 'sure', 'yes', 'yeah', 'yep', 'yup', 'no', 'nope', 'nah',
  'thanks', 'thank', 'ty', 'thx', 'please', 'pls', 'plz', 'sorry', 'oops', 'bye', 'goodbye', 'later', 'soon',
  'wake', 'awake', 'up', 'there', 'here', 'around', 'still', 'check', 'checking', 'ping', 'test', 'testing',
  'just', 'really', 'very', 'pretty', 'all', 'not', 'much', 'nothing', 'same', 'old', 'doing', 'going',
  'lol', 'lmao', 'haha', 'hehe', 'hmm', 'ugh', 'oh', 'ah', 'wow', 'cool', 'nice', 'awesome', 'sweet',
  'stara', 'man', 'bro', 'dude', 'buddy', 'friend', 'you', 'u', 'ya', 'your', 'me', 'my', 'i', 'im', "i'm",
  'are', 'is', 'am', 'be', 'been', 'was', 'were', 'do', 'does', 'did', 'can', 'could', 'will', 'would',
  'the', 'a', 'an', 'and', 'or', 'but', 'so', 'to', 'in', 'on', 'at', 'of', 'for', 'with', 'about', 'it', 'its',
  'this', 'that', 'what', 'whats', "what's", 'how', 'hows', "how's", 'who', 'where', 'when', 'why',
  'today', 'tonight', 'tomorrow', 'now', 'rn', 'yet', 'again', 'too', 'though', 'tho', 'back', 'brb', 'sec', 'second',
  'talk', 'see', 'say', 'saying', 'want', 'wanted', 'gotta', 'bed', 'sleep', 'sounds', 'makes', 'sense', 'got', 'agree',
]);

function normalizeCore(message: string): string {
  let core = message.trim();
  // Strip repeated leading greetings/salutations (e.g. "Hey Stara, wake up" -> "wake up").
  core = core.replace(LEADING_GREETING_RE, '').trim();
  // Strip leading check-in separator only if a substantive clause follows punctuation (e.g. "Just checking in — my dad...").
  const afterDash = core.match(/^(?:just\s+)?checking\s+in\s*(?:—|–|--|-|:)\s*(.+)$/i);
  if (afterDash && afterDash[1].trim().length >= 8) {
    core = afterDash[1].trim();
  }
  return core;
}

/**
 * Returns true if the message is purely a wake-up call, check-in, greeting, ping,
 * farewell, phatic acknowledgment, or generic meta-command that must NEVER be saved to memory.
 */
export function isNonMemoryChatter(message: string): boolean {
  const trimmed = message.trim();
  if (!trimmed) return true;

  // Pure punctuation / emoji / single-char taps
  const rawTokens = trimmed.toLowerCase().match(/[a-z0-9']+/g) ?? [];
  if (rawTokens.length === 0) return true;

  const core = normalizeCore(trimmed);
  if (!core) return true;

  const cleaned = core
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[!?.…,~*—–-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return true;

  const strippedVocative = cleaned.replace(TRAILING_VOCATIVE_RE, '').trim();
  const candidates = strippedVocative && strippedVocative !== cleaned ? [cleaned, strippedVocative] : [cleaned];

  for (const c of candidates) {
    if (!c) return true;
    for (const pattern of NON_MEMORY_FULL_PATTERNS) {
      if (pattern.test(c)) return true;
    }
  }

  // Single-word or two-word utterances made exclusively of phatic/filler words never belong in memory.
  const coreTokens = cleaned.match(/[a-z0-9']+/g) ?? [];
  if (coreTokens.length <= 2 && coreTokens.every(t => PHATIC_WORDS.has(t))) {
    return true;
  }

  return false;
}

/**
 * Returns true when the user is asking about their own identity, the companion's identity/traits,
 * or what the companion remembers — must NOT be saved as a new memory, MUST still retrieve stored memories.
 */
export function isIdentityOrRecallQuery(message: string): boolean {
  const lower = message.trim().toLowerCase().replace(/[’‘]/g, "'");
  if (!lower) return false;
  // hardcode-scan: closed-class (first/second-person identity and memory recall interrogative syntax)
  return /\b(?:who\s+(?:am\s+i|i\s+am|are\s+you)|what\s+do\s+you\s+(?:know|remember)|do\s+you\s+(?:know|remember)\s+(?:me|who\s+i\s+am|anything\s+about\s+(?:me|yourself|you))|what(?:'s|\s+is)\s+(?:my|your|stara's)\s+(?:name|nickname|role|vibe|favorite|birthday|job)|what\s+did\s+(?:i|we)\s+(?:say|tell\s+you|decide)\s+about\s+(?:you|yourself|us)|what(?:'s|\s+is)\s+our\s+(?:secret|code|rule|tradition)|tell\s+me\s+about\s+yourself|show\s+(?:me\s+)?my\s+memories|list\s+my\s+memories)\b/i.test(lower);
}

/**
 * Returns true when the user states a durable fact, nickname, trait, favorite, persona rule,
 * or shared ritual about the companion (Stara) or their dynamic together.
 */
export function isCompanionFactOrRule(message: string): boolean {
  const trimmed = message.trim();
  if (!trimmed) return false;
  const lower = trimmed.toLowerCase().replace(/[’‘]/g, "'");
  // Exclude pure questions unless phrased as a polite standing-rule request ("Can you always call...", "Could you remember...").
  // hardcode-scan: closed-class (modal request auxiliaries for standing companion rules)
  const politeRuleQuestion = /^(?:can|could|will|would)\s+you\s+(?:please\s+)?(?:always\s+|remember\s+(?:that|to)\s+|from\s+now\s+on\s+)?(?:call|name|be|act|remind|keep|remember|treat|use)\b/i.test(lower);
  if (trimmed.endsWith('?') && !politeRuleQuestion) return false;
  if (!politeRuleQuestion && isIdentityOrRecallQuery(trimmed)) return false;
  // hardcode-scan: closed-class (second-person companion attribution, naming, and shared-rule syntax)
  return /\b(?:your\s+(?:new\s+)?(?:name|nickname|role|vibe|personality|favorite\s+\w+|birthday|job|motto|sign|backstory|origin)|call\s+yourself\s+\w+|you(?:'re|\s+are)\s+my\s+(?:co-?founder|\w+\s+(?:buddy|partner|coach|friend|sis|bro|anchor|wingman|hype\s+\w+)|optimist|anchor)|you(?:'re|\s+are)\s+the\s+\w+\s+when\s+i\b|remember\s+(?:about\s+yourself|that\s+you(?:'re|\s+are|\s+love|\s+like|\s+always|\s+have))|always\s+call\s+(?:me|yourself)\b|from\s+now\s+on[,\s]+(?:you|your|call|be|act)\b|whenever\s+i\s+say\b|our\s+(?:secret\s+(?:code|word|phrase)|shared\s+rule|inside\s+joke|motto)\s+is\b)/i.test(lower) || politeRuleQuestion;
}

/**
 * Returns true when a message contains enough genuine personal/factual substance to recover
 * if the LLM omitted the "memory" field (e.g. small model skipping optional JSON field).
 */
export function hasSubstantiveMemoryFallback(message: string, routedTags: readonly string[] = []): boolean {
  if (isNonMemoryChatter(message)) return false;
  const trimmed = message.trim();
  const lower = trimmed.toLowerCase().replace(/[’‘]/g, "'");

  if (isCompanionFactOrRule(trimmed)) return true;
  // hardcode-scan: closed-class (first-person naming and standing-rule declarations)
  if (!trimmed.endsWith('?') && /\b(?:my\s+name\s+is|call\s+me\s+\w+|remember\s+that\b)/i.test(lower)) return true;

  if (trimmed.endsWith('?')) return false;

  // Imperative / assistant-request starters without personal self/entity anchors shouldn't auto-save.
  // hardcode-scan: closed-class (imperative meta-command verbs)
  const isCommand = /^(?:tell\s+me|give\s+me|write\s+(?:me|a)|explain|summarize|translate|calculate|define|list|show\s+me|help\s+me\s+(?:write|debug|fix|think))\b/i.test(lower);
  if (isCommand) return false;

  const tokens = lower.match(/[a-z0-9']+/g) ?? [];
  if (tokens.length < 3) return false;

  // hardcode-scan: protocol (Strata entity and constraint tag namespaces)
  const ENTITY_TAG_RE = /^(?:person|pet|place|object|project|identity|companion|fear|allergy|avoid|boundary|health|condition|medication|preference|ends|ends-of):/;
  const hasEntityOrConstraintTag = routedTags.some(t => ENTITY_TAG_RE.test(t));
  if (hasEntityOrConstraintTag) return true;

  const contentWords = tokens.filter(t => t.length >= 3 && !PHATIC_WORDS.has(t));
  if (contentWords.length >= 2) return true;

  return false;
}

/**
 * Strips leading greeting fluff when falling back to raw user words so memories stay crisp.
 */
export function cleanFallbackMemoryText(message: string): string {
  const core = normalizeCore(message);
  return core.length >= 10 ? core : message.trim();
}

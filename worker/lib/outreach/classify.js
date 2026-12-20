// Sorting what arrives in a mailbox: a real reply, an out-of-office, or a bounce — and
// whether a reply asks to be left alone. Used by the outreach-worker edge function.
//
// Plain JavaScript with no imports, so Deno and Next can both load it.

// Replies from these don't say anything about the rest of a company, so they never stop
// colleagues' sequences.
export const FREE_MAIL_DOMAINS = [
  "gmail.com",
  "googlemail.com",
  "outlook.com",
  "hotmail.com",
  "hotmail.co.uk",
  "live.com",
  "live.co.uk",
  "msn.com",
  "yahoo.com",
  "yahoo.co.uk",
  "ymail.com",
  "icloud.com",
  "me.com",
  "mac.com",
  "aol.com",
  "proton.me",
  "protonmail.com",
  "gmx.com",
  "gmx.de",
  "web.de",
  "mail.com",
  "zoho.com",
  "yandex.com",
  "qq.com",
  "163.com",
  "btinternet.com",
  "sky.com",
  "virginmedia.com",
];

const FREE_MAIL = new Set(FREE_MAIL_DOMAINS);

export function isFreeMailDomain(domain) {
  return FREE_MAIL.has(String(domain ?? "").toLowerCase());
}

// Everything below reads text a stranger wrote (a header, a snippet, a reply), in a Worker with seconds of CPU. So every function cuts its input to a
// size no real mail reaches BEFORE any pattern runs, and no pattern is one that backtracks over itself: a run of "@" in the old address pattern took
// minutes (it was cubic), 40,000 dashes took two seconds in the "Original Message" pattern.
export const MAX_ADDRESS_CHARS = 320; // an address header: the longest legal address is 254 characters, plus a display name
export const MAX_SUBJECT_CHARS = 300;
const MAX_SCAN_CHARS = 20_000; // the words of a reply that stripQuoted looks through (a reply's own words are at the top)
const MAX_SNIPPET_CHARS = 1000; // Gmail's snippet is about 200 characters

/** `"Anna K" <anna@brand.co>` → { name: "Anna K", email: "anna@brand.co" }. A token with two "@" is no address. */
export function parseAddress(value) {
  const text = String(value ?? "").slice(0, MAX_ADDRESS_CHARS);
  const angle = /<([^<>\s@]+@[^<>\s@]+)>/.exec(text);
  let email = angle ? angle[1] : "";
  if (!angle) {
    // the first word that is one "@" with something before it and a dot inside what follows (one pass over the text, nothing to backtrack)
    for (const token of text.split(/[\s<>"',;:]+/)) {
      const at = token.indexOf("@");
      if (at < 1 || at !== token.lastIndexOf("@")) continue;
      const dot = token.indexOf(".", at + 2);
      if (dot !== -1 && dot <= token.length - 2) {
        email = token;
        break;
      }
    }
  }
  email = email.toLowerCase();
  const name = angle ? text.slice(0, angle.index).trim().replace(/^"(.*)"$/, "$1").trim() : "";
  return { name, email };
}

const BOUNCE_SENDER = /^(mailer-daemon|mail-daemon|mailerdaemon|postmaster)@/i;
const DELAY_SUBJECT = /\(delay\)|delayed|delivery delay|still trying|will (keep )?retry|not (yet )?been delivered yet/i;
const AUTO_REPLY_SUBJECT =
  /^\s*(auto(matic)?[\s_-]*(reply|response|antwort)|auto:|autoreply|out of (the )?office|ooo\b|away from (the )?office|on (annual )?leave|abwesenheit|r[ée]ponse automatique|respuesta autom[áa]tica|risposta automatica|automatisch antwoord)/i;
// Phrases asking us to stop. Deliberately broad: a false positive only means someone isn't
// emailed again, which is the safe side to err on.
const OPT_OUT =
  /\b(unsubscribe|remove me|take me off|opt[\s-]?out|stop (emailing|contacting|sending|messaging)|do not (email|contact)|don'?t (email|contact)|no more emails|not interested[,.!]? (please )?(remove|stop))/i;

function lowerKeys(headers) {
  const result = {};
  for (const [key, value] of Object.entries(headers ?? {})) result[key.toLowerCase()] = String(value ?? "");
  return result;
}

/**
 * Classifies an incoming message from its headers, subject and snippet:
 * 'bounce' (delivery failed), 'delay' (delivery still being retried — ignore),
 * 'auto_reply' (out-of-office and other machine replies) or 'reply'.
 */
export function classifyInbound({ from, subject: fullSubject = "", headers = {} }) {
  const h = lowerKeys(headers);
  const subject = String(fullSubject ?? "").slice(0, MAX_SUBJECT_CHARS);
  const sender = parseAddress(from ?? h.from).email;
  const contentType = h["content-type"] ?? "";
  const deliveryReport = /multipart\/report/i.test(contentType) && /delivery-status/i.test(contentType);

  if (BOUNCE_SENDER.test(sender) || h["x-failed-recipients"] || deliveryReport) {
    return DELAY_SUBJECT.test(subject) ? "delay" : "bounce";
  }

  const autoSubmitted = (h["auto-submitted"] ?? "").trim().toLowerCase();
  if (
    (autoSubmitted && autoSubmitted !== "no") ||
    h["x-autoreply"] ||
    h["x-autorespond"] ||
    /auto[_-]?reply/i.test(h.precedence ?? "") ||
    AUTO_REPLY_SUBJECT.test(subject)
  ) {
    return "auto_reply";
  }
  return "reply";
}

/**
 * Whether Gmail itself vouched for who sent a message: the Authentication-Results header Gmail added when it received it (pass the FIRST such header,
 * the top one is the receiving server's own; any below it came with the mail) says that DKIM, SPF or DMARC passed, and DMARC did not fail.
 * Anyone can type any From address, so a reply that nobody vouched for is kept and shown, but is not allowed to raise a request or to steer where
 * a sample is posted. `dmarc=fail` outweighs a pass of the others: a sender who owns some other domain passes SPF and DKIM for it while the From
 * address they forged fails DMARC.
 */
export function senderAuthenticated(authenticationResults) {
  const text = String(authenticationResults ?? "").slice(0, 2000);
  let passed = false;
  // one result per ";": "mx.google.com; dkim=pass header.i=@x.com; spf=pass (…) smtp.mailfrom=y@x.com; dmarc=pass (p=NONE) header.from=x.com"
  for (const part of text.split(";")) {
    const found = /^\s*(dkim|spf|dmarc)\s*=\s*([a-z]+)/i.exec(part);
    if (!found) continue;
    const method = found[1].toLowerCase();
    const result = found[2].toLowerCase();
    if (method === "dmarc" && result === "fail") return false;
    if (result === "pass") passed = true;
  }
  return passed;
}

/** Gmail snippets are HTML-escaped. */
export function decodeSnippet(snippet) {
  return String(snippet ?? "")
    .slice(0, MAX_SNIPPET_CHARS)
    .replace(/&#(\d+);/g, (_, code) => (Number(code) > 0 && Number(code) <= 0x10ffff ? String.fromCodePoint(Number(code)) : ""))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&");
}

/** The reply's own words: everything before the quoted email it's answering. */
export function stripQuoted(text) {
  const value = String(text ?? "").slice(0, MAX_SCAN_CHARS);
  // "\n[^\S\n]*>" (spaces, not more line breaks, between the break and the ">") cuts one break later than "\n\s*>" did when blank lines come first, which
  // trim() makes no difference to; "\s*" could cross every blank line of the text from every one of them, and the dashes are bounded for the same reason
  const cut = value.search(/\bOn .{1,160}? wrote:|-{2,40}\s*Original Message\s*-{2,40}|\n[^\S\n]*>|\bFrom: .{1,200}?Sent: /i);
  return (cut === -1 ? value : value.slice(0, cut)).trim();
}

export function isOptOut(text) {
  return OPT_OUT.test(stripQuoted(text));
}

/**
 * For a bounce: the address that failed, from X-Failed-Recipients or the bounce text.
 * @param {{ headers?: Record<string, string>, snippet?: string, exclude?: string[] }} options
 * @returns {string | null}
 */
export function failedRecipient({ headers = {}, snippet = "", exclude = [] }) {
  const h = lowerKeys(headers);
  const fromHeader = parseAddress(h["x-failed-recipients"]).email;
  if (fromHeader) return fromHeader;
  const skip = new Set(exclude.map((email) => String(email).toLowerCase()));
  for (const match of String(snippet).slice(0, MAX_SNIPPET_CHARS).matchAll(/[^\s<>"',;:()@]+@[^\s<>"',;:()@]+\.[a-z]{2,}/gi)) {
    const email = match[0].toLowerCase().replace(/[.]+$/, "");
    if (!skip.has(email) && !BOUNCE_SENDER.test(email)) return email;
  }
  return null;
}

// ---------------------------------------------------------------------------------------
// What a real reply is asking for. Rules, on purpose: a reply is private correspondence, and the rules run in the same pass that reads
// the mailbox. (An AI pass may read the same reply later and replace this reading; worker/lib/outreach/analyse.js builds the whole analysis.)
//
// classifyIntent(text) reads the reply's own words (the stored text, minus any quoted history) and says
//   intent  'interested'      a clear buying signal, or a direct ask for prices, a quote or a sample: the team should hear of it
//           'not_interested'  said no, asked to stop, or already has a supplier: never raises anything
//           'question'        asked something else (who are you? how did you get my details?): never raises anything
//           'unclear'         anything else, including interest put off until later and out-of-office wording
//   wants   what an interested reply asks for: 'quote' (prices, a quote, minimum order, lead time) and/or 'sample' (a physical sample
//           or swatches to be posted). Empty when it only shows interest. Photos, a catalogue or examples of work are interest, not a sample.
//   signal  a short phrase for the team ("asked for prices"), or null
//
// Precision matters more than recall: a false alarm tells the whole team, while a missed one is still in the Replies list. So every
// reason to doubt beats every positive word, in this order: asked to stop, said no or already has a supplier, out of office,
// "who are you?" questions, interest put off ("not this year") and interest hedged ("might be interested one day").
// ---------------------------------------------------------------------------------------

// Wording about a want that is itself the "no": "no need for samples", "we have enough samples already". Taken out of the text first,
// and remembered, so "no need for samples, please send prices" still asks for prices.
const NOUN_SAMPLE = "samples?|swatch(?:es)?|prototypes?";
const NOUN_QUOTE = "quotes?|quotations?|prices?|pricing|price ?lists?|costs?|costings?|rates?|estimates?|moq|minimum orders?|minimums?|lead ?times?";
const NOUN_WORK = "examples?|portfolios?|lookbooks?|catalogu?es?|brochures?|photos?|pictures?|images?|previous work|past work";
const DETERMINERS = "(?:(?:the|any|your|more|some|of|further|extra|other|a|an|our|these|those|such|all)\\s+){0,3}";
const NEGATED_WANT = new RegExp(
  "(?:\\bno need (?:for|of|to (?:see|send|have|get))|\\b(?:don'?t|do not|dont|won'?t|will not) (?:really )?(?:need|want|require|send)|\\bnot (?:really |particularly |that )?(?:interested in|looking for|needing|after|keen on)|\\bwithout|\\b(?:have|had|got|received|seen|already have|already got|already seen|already received) (?:enough|plenty of|lots of|several|many|all the|all of the|all your|your|the|those|these|some of your)|\\bno more|\\bnot any|\\bany more|\\bno\\b)\\s*" +
    DETERMINERS + "(" + NOUN_SAMPLE + "|" + NOUN_QUOTE + "|" + NOUN_WORK + ")\\b(?:\\s+(?:needed|necessary|required|thanks|thank you|either|yet|already))?",
  "g",
);
const NEGATED_AFTER = new RegExp("\\b(" + NOUN_SAMPLE + "|" + NOUN_QUOTE + "|" + NOUN_WORK + ")\\s+(?:are|is)(?:n'?t| not) (?:needed|necessary|required|wanted)\\b", "g");
const WANT_OF_NOUN = (noun) => {
  const word = noun.trim();
  if (new RegExp("^(?:" + NOUN_SAMPLE + ")$").test(word)) return "sample";
  if (new RegExp("^(?:" + NOUN_QUOTE + ")$").test(word)) return "quote";
  return "work";
};

// Said no, or asked to be left alone, or already has what they need.
const REFUSAL = [
  /\bnot (?:really |at all |currently |presently |so |that |particularly |very )?interested\b/,
  /\b(?:no|nope|nah),?\s*thanks?\b|\bno,? thank you\b|\bthanks?,? but no\b|\bthank you,? but no\b|\bno ta\b/,
  /^(?:no need|not needed)[\s.!,]*(?:thanks|thank you|cheers)?[\s.!]*$/,
  /\bunsubscribe|\bopt[- ]?out\b|\bremove (?:me|us|my|our)\b|\btake (?:me|us) off\b|\bdelete (?:me|us|my|our)\b/,
  /\bstop (?:emailing|contacting|sending|messaging|calling|spamming|writing)\b|\b(?:do not|don'?t|dont|never) (?:email|contact|message|call|write to|ring|send)\b|\bno more (?:emails?|messages?|mails?)\b|\bleave (?:me|us) alone\b|\bplease stop\b/,
  /\b(?:this is|you are|you'?re|report(?:ed|ing)?(?: this| you)? as) spam\b|\bspammers?\b|\bstop spamming\b/,
  /\balready (?:have|use|using|work with|working with|got|buy from|buying from|source from|sourcing from|supplied by|covered|sorted)\b|\b(?:we|i) (?:have|use|work with|buy from|source from|get (?:ours|them) from) (?:an? |our |one |another |a regular |an existing )?(?:\w+ )?(?:supplier|suppliers|manufacturer|manufacturers|factory|factories|maker|partner|printer)\b|\bhappy with (?:our|my|the) (?:current |existing |present )?(?:supplier|suppliers|manufacturer|factory|partner|arrangement|setup)\b/,
  /\bin[- ]?house\b|\bmake (?:them|it|everything|our own|all our) (?:ourselves|in[- ]house)\b|\bwe (?:make|produce|manufacture) (?:our own|everything|them ourselves)\b/,
  /\b(?:all set|well covered|fully covered|good for now|sorted for now|not in the market|not looking|not buying|not ordering|not in need|nothing (?:we|i) need|not something we)\b/,
  /\b(?:not|isn'?t|is not|aren'?t|are not) (?:for us|relevant|applicable|a (?:good |great )?fit|suitable|what we (?:need|are looking for|do))\b|\b(?:doesn'?t|does not|don'?t|do not) (?:apply|suit|fit|concern)\b/,
  /\b(?:we|i) (?:no longer|don'?t|do not|aren'?t|are not|won'?t) (?:make|sell|do|produce|manufacture|order|buy|stock|offer)\b/,
  /\b(?:don'?t|do not) (?:need|want|require) (?:any(?:thing| more)?|a new|another|more|your|this|that|it)\b(?! (?:call|meeting|chat))/,
  /\btoo (?:expensive|pricey|costly|high)\b|\bout of (?:our |my )?budget\b|\b(?:can'?t|cannot|can not) afford\b/,
  /\bfor (?:the )?last time\b|\bhow many times\b|\bgdpr\b|\bdata protection\b/,
];
const OUT_OF_OFFICE = /\b(?:out of (?:the )?office|away from (?:the )?(?:office|desk)|on (?:annual |maternity |paternity |sick |parental )?leave|on (?:holiday|vacation|sabbatical)|ooo|currently away|limited access to (?:my )?e-?mail|auto(?:matic)?[- ]?(?:reply|response)|will (?:be )?(?:back|return|returning|away)\b[^.!?]{0,30}(?:on|in|from|after|until|by)|(?:back|return(?:ing)?) (?:in|on|from) (?:the )?(?:office|\d|monday|tuesday|wednesday|thursday|friday|january|february|march|april|may|june|july|august|september|october|november|december))\b/;
// Questions about who we are or how we found them: an answer for a person, not a quote for a customer.
const IDENTITY = /\bwho (?:are|is) (?:you|this)\b|\bwho'?s (?:this|that)\b|\bwho (?:sent|are) (?:this|you)\b|\bhow did you (?:get|find|obtain|come by|know)\b|\bwhere did you (?:get|find)\b|\b(?:what|which) (?:company|business|firm) (?:is this|are you)\b|\bwhat is this (?:about|regarding|for)\b|\bwhat do you want\b|\bis this (?:spam|a scam|legit|genuine|real|a joke)\b|\bare you (?:a |an )?(?:real|bot|robot|human|ai)\b|\bwhy (?:are you|have you|did you) (?:email|emailing|contact|contacting|writing|message)\b/;
// Interest put off, or refused for now. A hard one ends it; a soft one only matters when nothing was actually asked for.
const DEFERRED_HARD = /\bnot (?:at )?(?:this|the) (?:time|moment|stage|point)\b|\bnot (?:right )?now\b|\bnot (?:just )?yet\b|\bnot (?:this|next) (?:year|season|quarter|month|spring|summer|autumn|fall|winter)\b|\b(?:not|no) (?:currently|presently|at present)\b|\bno (?:current |immediate |present )?(?:plans|need|requirement|requirements|orders|budget)\b|\bnothing (?:planned|at the moment|right now)\b|\bnot a priority\b/;
const DEFERRED_SOFT = /\b(?:maybe|perhaps|possibly) (?:later|another time|next|in|some ?time|one day)\b|\b(?:some ?time|one day|someday|down the (?:line|road)|in (?:the )?future|in future|at some point|eventually|further down)\b|\bget back to (?:you|us)\b|\bcome back to (?:you|us)\b|\bcircle back\b|\brevisit\b|\btouch base (?:later|in|next)\b|\bon file\b|\bkeep (?:your|you|this|it|us) (?:details|info|information|number|email|in mind|on)\b|\bbear (?:you|it|this) in mind\b|\bpark (?:this|it)\b|\b(?:next|later this|early next|late next|early|late) (?:year|season|quarter|month)\b|\bafter (?:the )?(?:summer|christmas|xmas|new year|easter|holidays?|season)\b/;
// "might be interested", "if we are ever interested": not a yes.
const HEDGED_INTEREST = /\b(?:might|may|could|maybe|perhaps|possibly|potentially|not sure (?:if|we|whether)|unsure (?:if|whether)|if (?:we|i|they) (?:are|were|become|get|decide|ever|'re)|would you be|would they be)\b[^.!?]{0,30}\binterested\b|\binterested (?:one day|some ?day|in (?:the )?future|later|down the line)\b/;

// Asks, each with what it is a want of and how the team reads it.
const ASKS = [
  // prices and quotes
  [/\b(?:send|share|provide|email|e-mail|forward|give|get|let (?:me|us) have|receive|put together|prepare|make|see|view|look at|have a look at|take a look at|check)\b[^.!?]{0,40}\b(?:quotes?|quotations?|prices?|pricing|price ?lists?|costs?|costings?|rates?|estimates?|ballpark)\b/, "quote", "asked for prices"],
  [/\b(?:could|can|would|will|may) (?:you|we|i)\b[^.!?]{0,60}\b(?:quotes?|quotations?|prices?|pricing|price ?lists?|costs?|rates?|estimates?)\b/, "quote", "asked for prices"],
  [/\b(?:quote|price) (?:me|us|for|up)\b|\bcan you (?:quote|price)\b|\bable to (?:quote|price)\b|\bhow much\b|\bwhat do you charge\b|\bwhat would (?:it|that|this) cost\b/, "quote", "asked for prices"],
  [/\bwhat(?:'s| is| are| would be| will be| were| was)? (?:the |your |a |an |their )?(?:\w+ ){0,2}(?:prices?|pricing|costs?|rates?|moq|minimums?|minimum orders?|min\.? orders?|lead ?times?|turn ?around)\b/, "quote", "asked about prices or minimums"],
  [/\b(?:your |the |any )?(?:prices?|pricing|price ?lists?|quotes?|quotations?|costs?|moq|minimum orders?|minimum quantit(?:y|ies)|lead ?times?)\b[^.!?]{0,40}\bplease\b|^(?:your |the |any )?(?:prices?|pricing|price ?lists?|quotes?|quotations?|moq|lead ?times?)\b[^.!?]{0,40}\?|\bplease\b[^.!?]{0,40}\b(?:prices?|pricing|price ?lists?|quotes?|quotations?|moq|minimum orders?|lead ?times?)\b/, "quote", "asked for prices"],
  [/\bwhat(?:'s| is| are) your (?:moq|minimums?|min\.? order|minimum order(?: quantity)?)\b|\b(?:do you have|is there|what is) (?:a |an |any )?(?:minimum|moq)\b/, "quote", "asked about minimums"],
  // a physical sample to be posted
  [/\b(?:send|post|ship|mail|provide|get|receive|try|order|like|want|need|see|could (?:we|i) have|can (?:we|i) have|may (?:we|i) have)\b[^.!?]{0,40}\b(?:samples?|swatch(?:es)?|prototypes?)\b/, "sample", "asked for a sample"],
  [/\b(?:any|some|a few|few|one|a|1) (?:free |small |sample |test )?(?:samples?|swatch(?:es)?|prototypes?)\b|\bdo you (?:send|provide|offer|give|do) (?:out |free )?samples?\b/, "sample", "asked for a sample"],
  [/\b(?:samples?|swatch(?:es)?|prototypes?)\b[^.!?]{0,40}\bplease\b|\bplease\b[^.!?]{0,40}\b(?:samples?|swatch(?:es)?|prototypes?)\b|^(?:any )?(?:samples?|swatch(?:es)?)\?$/, "sample", "asked for a sample"],
];

// Plain interest and willingness to talk.
const SIGNS = [
  [/\binterested\b/, "said they are interested", true],
  [/^(?:yes|yeah|yep|yup|yes please|sure|sure thing|absolutely|definitely|please do|go ahead|go for it|that would be (?:great|good|useful|helpful|brilliant|lovely|fab(?:ulous)?)|please)[\s,.!]*(?:thanks?|thank you|cheers|ta)?[\s,.!]*$/, "said yes", false],
  [/\byes,? please\b|\b(?:yes|yeah|yep),? (?:we|i)(?:'d| would) (?:like|love)\b|\b(?:yes|yeah|yep),? (?:we|i) (?:am|are|'m|'re) (?:interested|keen|looking)\b|\b(?:yes|yeah|yep),? (?:send|go ahead|do)\b|\b(?:yes|yeah|yep),? (?:that|it|this) (?:would|sounds|is)\b/, "said yes", false],
  [/\bsounds (?:good|great|interesting|perfect|brilliant|lovely|promising|like a plan|fab(?:ulous)?)\b/, "said it sounds good", false],
  [/\b(?:i|we)(?:'d| would) (?:like|love|be (?:happy|glad|keen|interested)) to (?:hear|know|see|learn|discuss|talk|chat|speak|find out|get|have|order|try|start|work|go|arrange|take|meet|know)\b|\b(?:i|we) (?:am|are|'m|'re) (?:keen|eager|excited|happy|glad) to (?:hear|know|see|learn|discuss|talk|chat|speak|explore|work|proceed|go ahead|have a)\b/, "said they would like to hear more", false],
  [/\b(?:we(?:'re| are)|i(?:'m| am)) keen\b|\bkeen (?:to|on)\b/, "said they are keen", false],
  [/\btell (?:me|us) more\b|\bmore (?:info|information|details) (?:please|would be)\b|\b(?:send|share|provide|give|email|e-mail|forward)\b[^.!?]{0,25}\b(?:more |further |the |your |some )?(?:info|information|details|specs?|specifications?)\b|\bcan you (?:tell|explain|give) (?:me|us)\b/, "asked for more details", false],
  [/\b(?:send|share|provide|email|e-mail|forward|show|see|view|look at|have a look at|take a look at|check out)\b[^.!?]{0,40}\b(?:examples?|portfolios?|lookbooks?|catalogu?es?|brochures?|(?:photos?|pictures?|images?)(?: of (?:your|previous|past|some|the|similar|what you)\b)?|previous work|past work|your work|work you'?ve done)\b|\bsee what you (?:make|do|can do|have made|offer|produce)\b|\bshow (?:me|us)\b(?! (?:the|a) (?:way|door))|\bwhat (?:have you|you'?ve) (?:made|done|produced)\b|\b(?:do you|have you|is there|are there) (?:have |got )?(?:a |an |any )?(?:catalogu?es?|lookbooks?|portfolios?|brochures?|photos?|pictures?|examples?)\b/, "asked to see our work", false],
  [/\blet'?s (?:talk|chat|speak|call|schedule|connect|set up|arrange|discuss|have a)\b|\b(?:book|schedule|arrange|set up|have|get) (?:a |an )?(?:quick )?(?:call|meeting|chat|zoom|teams|video call|catch[- ]?up)\b|\b(?:call|ring|phone) (?:me|us)\b|\bgive (?:me|us) a (?:call|ring|bell|shout)\b|\b(?:free|available|around) (?:for a|to) (?:call|chat|talk|meet|speak)\b|\bhappy to (?:chat|talk|speak|discuss|have a call|jump on|meet)\b/, "wants to talk", false],
  [/\b(?:we(?:'re| are)|i(?:'m| am)) (?:looking for|searching for|in the market for|after|seeking|in need of)\b[^.!?]{0,40}\b(?:manufacturer|supplier|maker|factory|producer|production|hoodies?|t-?shirts?|garments?|clothing|merch|workwear|uniforms?)\b|\b(?:need|needing|require|want) (?:a |an |some |new |another )?[^.!?]{0,20}\b(?:manufacturer|supplier|maker|factory)\b|\bwe (?:need|want|require|would like|'d like) [^.!?]{0,40}\b(?:hoodies?|t-?shirts?|garments?|merch|uniforms?|workwear|embroider\w*|printed|branded)\b/, "is looking for a manufacturer", false],
  [/\b(?:can|could|do|would|will) you (?:also )?(?:make|do|supply|quote|produce|manufacture|offer|provide|print|embroider|stitch|source|deliver|ship)\b/, "asked what we can make", false],
  [/\b(?:we|i)(?:'d| would| will| want to| wish to)? (?:like|love|want|wish) to (?:order|buy|purchase|place an order|get started|start)\b|\bplace (?:an )?order\b|\b(?:ready|keen) to (?:order|go|proceed|start)\b/, "wants to order", false],
];

const STRIP_FILLER = /\b(?:for example|for instance|e\.g\.?|i\.e\.?)\b|https?:\/\/\S+|www\.\S+|\S+@\S+\.\S+/g;

function plainText(text) {
  return stripQuoted(text)
    .replace(/[\u2018\u2019\u201b`\u00b4]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .toLowerCase()
    .replace(STRIP_FILLER, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function outcome(intent, wants = [], signal = null) {
  return { intent, wants, signal };
}

/**
 * @param {string} text  the reply's text
 * @param {{ optOut?: boolean }} [options]  optOut: isOptOut() already said this reply asks to stop
 * @returns {{ intent: 'interested' | 'not_interested' | 'question' | 'unclear', wants: Array<'quote' | 'sample'>, signal: string | null }}
 */
export function classifyIntent(text, { optOut = false } = {}) {
  let t = plainText(text);
  if (!t) return outcome("unclear");

  // "no need for samples": the no is about one thing, not about the whole reply
  const declined = new Set();
  const decline = (match, noun) => {
    declined.add(WANT_OF_NOUN(noun));
    return " ";
  };
  t = t.replace(NEGATED_WANT, decline).replace(NEGATED_AFTER, decline).replace(/\s+/g, " ").trim();

  if (optOut || REFUSAL.some((re) => re.test(t))) return outcome("not_interested", [], "said no or asked us to stop");
  if (OUT_OF_OFFICE.test(t)) return outcome("unclear", [], "out of office");
  if (IDENTITY.test(t)) return outcome("question", [], "asked who we are");

  const wants = new Set();
  const signals = [];
  for (const [re, want, label] of ASKS) {
    if (re.test(t)) {
      wants.add(want);
      if (!signals.includes(label)) signals.push(label);
    }
  }
  const hedged = HEDGED_INTEREST.test(t);
  const signs = [];
  for (const [re, label, isInterestWord] of SIGNS) {
    if (re.test(t) && !(isInterestWord && hedged)) signs.push(label);
  }

  const interested = wants.size > 0 || signs.length > 0;
  if (!interested) {
    if (declined.size > 0) {
      const what = [...declined].filter((d) => d !== "work").map((d) => (d === "quote" ? "prices" : "samples")).join(" and ");
      return outcome("not_interested", [], what ? "said no to " + what : "said no");
    }
    return outcome(t.includes("?") ? "question" : "unclear");
  }
  if (DEFERRED_HARD.test(t)) return outcome("unclear", [], "interest put off");
  if (DEFERRED_SOFT.test(t) && wants.size === 0) return outcome("unclear", [], "interest put off");

  const list = ["quote", "sample"].filter((want) => wants.has(want));
  const asked = list.map((want) => (want === "quote" ? "prices" : "a sample")).join(" and ");
  const signal = wants.size > 0 ? `asked for ${asked}` : signs[0];
  return outcome("interested", list, signal);
}

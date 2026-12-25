import { endsHere, isGate, refuses } from "./branch-ends";
import { describeNode } from "./read-arrows";
import { cleanLabel } from "./text-utils";
import { MAX_NODES, type Graph, type GraphEdge, type GraphNode } from "./types";

/**
 * Prose with conditions: "If it is verified, set a password. If it fails, send
 * the mail again." or "인증이 되면 …. 인증에 실패하면 ….". Conditions that belong
 * together leave one decision, also with ordinary sentences between them; the
 * rest of the text continues from the branches that did not fail. Pure text rules, so every other sentence stays one step.
 */

interface Condition {
  readonly language: "en" | "ko";
  /** What the condition is about: 인증 in "인증이 되면". Empty when it is not said. */
  readonly topic: string;
  /** 되면 in "인증이 되면"; the whole condition in English. */
  readonly predicate: string;
  /** The condition without its topic, for the arrow: 모두 통과하면 in "테스트가 모두 통과하면". */
  readonly outcome: string;
  /** The whole condition, as written. */
  readonly whole: string;
  readonly negative: boolean;
  /** "Otherwise", "그렇지 않으면": belongs to whatever was asked before. */
  readonly otherwise: boolean;
  /** "Unless": the branch is taken when the answer is no. */
  readonly unless?: boolean;
  /** "세 번 모두 실패하면", "또 실패하면": the same thing went wrong once more. */
  readonly again?: boolean;
}

interface Clause {
  readonly condition?: Condition;
  readonly text: string;
}

/* ---------- Korean ---------- */

/** Words that are bad news by themselves. */
const KO_BAD = new RegExp(
  [
    "실패|오류|에러|거절|거부|기각|반려|반송|탈락|낙제|낙방|떨어지|떨어진|틀리|틀린|틀렸|잘못|어긋|다르|다른|만료|초과|취소|철회|보류|포기|중단|부족|모자라|누락|빠지|빠졌|늦|지각|결석|품절|매진|고장|파손|분실|위반|무효|끊기|끊어|막히|미달",
    "불(가|합격|승인|일치|충분|만족|완전|량|참|허|발|통과)|부(적합|적격|정확|재|결)|미(통과|승인|완료|비|납|제출|확인|인증|응답|가입|등록|충족|입금|결제)|비(승인|정상|활성|회원|인증)",
  ].join("|"),
);
const KO_BAD_TOPIC = /(오류|에러|실패|문제|이상|결함|하자|장애)$/;
/** Words that turn the meaning around: 없으면, 실패하지 않으면, 문제가 해결되면. */
const KO_NOT = /없|않|못하|못한|아니|아닌|^안 |^못 /;
const KO_SOLVED = /해결|해소|복구|사라/;
/** Outcomes that exclude each other whichever of them is the bad news. */
const KO_OPPOSITES: readonly (readonly [RegExp, RegExp])[] = [
  [/^있/, /^없/],
  [/^크/, /^작/],
  [/^많/, /^적/],
  [/^높/, /^낮/],
  [/^길/, /^짧/],
  [/^좋/, /^(나쁘|싫)/],
  [/^빠르/, /^느리/],
  [/^찬성/, /^반대/],
  [/이상|초과|^(지나|지났|넘)/, /미만|이하|이내/],
];
/** A good outcome and the bad ones that answer the same question. 승인 and 만료 do not. */
const KO_PAIRS: readonly (readonly [RegExp, RegExp])[] = [
  [/성공|완료|정상|끝나|^(잘 )?(되|된)/, /실패|중단|취소|비정상|미완료/],
  [/승인|수락|허가|허락|허용|동의|채택|오케이|결재|서명/, /거절|거부|기각|반려|보류|불허|불승인|철회|실패/],
  [/통과|합격|붙|선정|당첨|적합/, /탈락|낙제|낙방|떨어|불합격|미달|부적합|보류|반려|실패/],
  [/맞|일치|같|정확|올바르|유효|확인/, /틀리|틀린|틀렸|다르|다른|불일치|어긋|잘못|무효|만료|실패|부정확/],
  [/^있|남|충분|넉넉/, /부족|모자라|품절|매진|떨어|불충분/],
];
/** Quantities: "90점 이상이면", "60점 미만이면", "7일이 지났으면". */
const KO_MEASURE = /이상|초과|미만|이하|이내|^(지나|지났|넘)/;
/** Says how, not what: left out of the topic. */
const KO_ADVERB = /(^|\s)(모두|전부|하나라도|한 번이라도|이미|아직|너무|바로|제대로|정상적으로|끝까지)(?=\s|$)/g;
const KO_AGAIN =
  /(^|\s)(또|또다시|다시|계속|그래도|여전히|끝내|결국|(\d+|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열|몇)\s?(번|회|차례)(\s(모두|다|연속|연속으로|이상|넘게|더))*)(?=\s|$)/g;
/** Nouns that end like a condition ("화면") or like a connective ("재고"). */
const KO_NOT_CONDITION = /(화면|장면|측면|도면|평면)$|^(반면|정면|표면|방면|양면|내면|외면|지면|서면|대면|비대면|전면|후면|단면|라면|들면|그러면|왜냐하면|이를테면)$/;
const KO_NOT_CONNECTIVE = /(재고|창고|광고|경고|신고|보고|참고|사고|권고|최고|공고)$/;
const KO_OPENING = /^(?:(?:그리고|하지만|그런데|그러나|반면에?|만약에?|만일|혹시|단)[,\s]+)+/;
/** "관리자이면", "관리자라면", "관리자일 경우": says what something is, not what happens. */
const KO_STATE = /(이면|라면|인 경우|일 경우)$/;

const hasHangul = (text: string) => /[가-힣]/.test(text);
const bare = (word: string) => word.replace(/[,，]$/, "");

function isKoreanCondition(word: string): boolean {
  const w = bare(word);
  return /[가-힣](면|경우|경우에|경우에는|경우엔)$|^(경우|경우에|경우에는|경우엔)$/.test(w) && !KO_NOT_CONDITION.test(w);
}

const batchim = (ch: string) => (ch.charCodeAt(0) - 0xac00) % 28 !== 0;

/** 인증이 -> 인증, 결과를 -> 결과. The particle must fit the syllable before it, so 평가 stays whole. */
function dropParticle(word: string): string {
  const match = /^(.*[가-힣])(이|은|을|가|는|를|에|도)$/.exec(word);
  if (!match) return word;
  const closed = batchim(match[1].at(-1) as string);
  if ("이은을".includes(match[2]) && !closed) return word;
  if ("가는를".includes(match[2]) && closed) return word;
  return match[1];
}

function koreanCondition(words: readonly string[]): Condition {
  const clean = words.map(bare);
  const whole = clean.join(" ").replace(/경우(에는|에|엔)$/, "경우");
  const otherwise = /^(그렇지 (않으면|못하면|않은 경우)|아니면|아닌 경우)$/.test(whole);
  let at = clean.length - 1;
  if (/^경우/.test(clean[at])) at -= 1;
  if (at > 0 && /^(않|못하|못한|아니)/.test(clean[at])) at -= 1;
  if (at > 0 && /^(안|못|잘)$/.test(clean[at - 1])) at -= 1;
  if (at > 0 && /^없/.test(clean[at]) && clean[at - 1] === "필요") at -= 1;
  // 비어 있지 않으면, 켜져 있으면: one verb in two words.
  if (at > 0 && /^있/.test(clean[at]) && /[어아여워져]$/.test(clean[at - 1])) at -= 1;
  at = Math.max(0, at);
  const said = otherwise ? "" : clean.slice(0, at).join(" ");
  const once = said.replace(KO_AGAIN, "");
  const named = once.replace(KO_ADVERB, "").trim().split(/\s+/).filter(Boolean);
  // 가입한 in "가입한 이메일이면", 신규 in "신규 고객이면" describes the noun; nothing is asked about it.
  const topicWords = KO_STATE.test(whole) && /[가-힣](한|된)$|^(새|신규|기존)$/.test(named.at(-1) ?? "") ? [] : named;
  const topic = topicWords.map((w, i) => (i === topicWords.length - 1 ? dropParticle(w) : w)).join(" ");
  const outcome = whole.split(" ").filter((w) => !topicWords.includes(w)).join(" ");
  const predicate = whole.split(" ").slice(at).join(" ");
  // 오류가 발생하면 is bad news because of its topic; 실패 알림이 켜져 있으면 is not.
  const bad = KO_BAD.test(predicate) || KO_BAD_TOPIC.test(topic);
  const negative = otherwise || (bad !== KO_NOT.test(predicate)) !== (KO_BAD_TOPIC.test(topic) && KO_SOLVED.test(predicate));
  return { language: "ko", topic, predicate, outcome, whole, negative, otherwise, again: once !== said };
}

/** 로그인 in both "로그인하면" and "로그인하지 않으면"; 회원 in "회원이면" and "회원이 아니면". */
function koreanStem(predicate: string): string {
  const verb = predicate
    .replace(/^(안|못|잘) /, "")
    .replace(/지 (않|못|아니).*$|[이가]? (아니|아닌|없).*$/, "")
    .replace(/(인|일|한|할|된|될|는) 경우$|으?면$/, "");
  const last = verb.slice(-1);
  // 지났 -> 지나
  const present = /[가-힣]/.test(last) && (last.charCodeAt(0) - 0xac00) % 28 === 20 ? verb.slice(0, -1) + String.fromCharCode(last.charCodeAt(0) - 20) : verb;
  return present.replace(/져$/, "지").replace(/(하|해|되|돼|이|라|어|아)+$/, "").trim();
}

const sameStem = (a: string, b: string) => a !== "" && (a === b || (/^[불비미부]/.test(b) && b.slice(1) === a) || (/^[불비미부]/.test(a) && a.slice(1) === b));

/** The shorter topic is all in the longer one, and is not just a word that describes it: 인증 = 이메일 인증, 회원 ≠ 회원 정보. */
function sameTopic(a: string, b: string): boolean {
  const [long, short] = [a.split(" "), b.split(" ")].sort((x, y) => y.length - x.length);
  const plain = (words: string[]) => words.map((w) => dropParticle(w.replace(/(에서|에게|께서)$/, "")));
  const [longPlain, shortPlain] = [plain(long), plain(short)];
  const head = shortPlain.at(-1) as string;
  if (long.length === 1) return longPlain[0] === head || (head.length > 1 && longPlain[0].endsWith(head)) || (longPlain[0].length > 1 && head.endsWith(longPlain[0]));
  return shortPlain.every((w) => longPlain.includes(w)) && long.some((w, i) => longPlain[i] === head && (i === long.length - 1 || longPlain[i] !== w));
}

/** Two Korean conditions answer one question only when the words say so. A wrong pair is worse than a named single one. */
function koreanPair(a: Condition, b: Condition): boolean {
  const [stem, nextStem] = [koreanStem(a.predicate), koreanStem(b.predicate)];
  const differ = a.negative !== b.negative;
  const [good, bad] = a.negative ? [b, a] : [a, b];
  // 로그인하면 / 로그인에 실패하면, 인증이 되면 / 인증하지 못하면
  if (differ && ((!a.topic && b.topic && stem === b.topic) || (a.topic && !b.topic && nextStem === a.topic))) return true;
  const measured = KO_MEASURE.test(a.predicate) && KO_MEASURE.test(b.predicate);
  const amount = (topic: string) => (measured ? topic.replace(/\d[\d,.]*/g, "#") : topic);
  const same = a.topic !== "" && b.topic !== "" && sameTopic(amount(a.topic), amount(b.topic));
  if (b.topic && !same) return !a.topic && differ && /성공|정상/.test(a.predicate) && KO_BAD_TOPIC.test(b.topic);
  if (sameStem(stem, nextStem) && differ) return true;
  if (opposed(KO_OPPOSITES, a.predicate, b.predicate)) return true;
  if (KO_STATE.test(a.whole) && KO_STATE.test(b.whole) && (!differ || same || !a.topic)) return true;
  if (!differ) return false;
  if (KO_PAIRS.some(([yes, no]) => yes.test(good.predicate) && no.test(bad.predicate))) return true;
  return same && (KO_PAIRS.some(([yes]) => yes.test(good.predicate)) || KO_NOT.test(good.predicate));
}

/** 홈으로 이동하고 -> 홈으로 이동, when something follows it. */
const dropConnective = (text: string) => text.replace(/,$/, "").replace(/(\S)하(고|며|지만)$/, "$1").trim();

function koreanClauses(sentence: string): Clause[] | null {
  const words = sentence.replace(KO_OPENING, "").split(/\s+/);
  const clauses: Clause[] = [];
  let begin = 0;
  let open: Condition | undefined;
  words.forEach((word, i) => {
    if (i < begin || i === words.length - 1 || !isKoreanCondition(word)) return;
    let start = i;
    while (start > begin) {
      const before = words[start - 1];
      if (/,$/.test(before) || (/(고|며|지만)$/.test(before) && !KO_NOT_CONNECTIVE.test(before))) break;
      start -= 1;
    }
    const before = dropConnective(words.slice(begin, start).join(" "));
    if (before) clauses.push({ condition: open, text: before });
    open = koreanCondition(words.slice(start, i + 1));
    begin = i + 1;
  });
  if (!open) return null;
  clauses.push({ condition: open, text: words.slice(begin).join(" ") });
  return clauses;
}

/** "비밀번호를 설정하고 프로필을 입력한 뒤 완료된다" -> three actions. Only where the grammar is unmistakable. */
function koreanActions(text: string): string[] {
  const words = text.split(/\s+/);
  const actions: string[] = [];
  let current: string[] = [];
  const cut = (last: string) => {
    actions.push([...current, last].join(" "));
    current = [];
  };
  for (let i = 0; i < words.length; i += 1) {
    const word = words[i];
    const next = words[i + 1];
    const joined = /^(\S+)하고,?$/.exec(word);
    const followed = /^(\S+)한$/.exec(word);
    if (joined && next && current.length > 0 && /([을를]|으로|에게|에)$/.test(current.at(-1) as string) && !/^(있|싶|나서|난)/.test(next)) cut(joined[1]);
    else if (followed && current.length > 0 && words[i + 2] && /^(뒤|후|다음)에?,?$/.test(next)) {
      cut(followed[1]);
      i += 1;
    } else current.push(word);
  }
  return [...actions, current.join(" ")].filter(Boolean);
}

/* ---------- English ---------- */

/** Words that are bad news by themselves, and words that turn the meaning around ("no errors", "not rejected"). */
const EN_BAD =
  /\b(fail\w*|invalid|wrong|incorrect|errors?|problems?|issues?|declin\w*|reject\w*|disapprov\w*|den(y|ied|ies)|refus\w*|unable|expire\w*|missing|empty|cancel\w*|block\w*|insufficient|incomplete|inactive|ineligible|overdue|late|sold out|out of|turned down|times? out|timed out|un(successful|available|verified|approved|paid|confirmed|authori[sz]ed|registered|known|qualified|sold|safe|happy))\b/i;
const EN_NOT = /\b(not|no|never|cannot|without)\b|n't\b/i;
/** Words that say it went well. Bad news turned around ("no errors") does too. */
const EN_GOOD =
  /\b(valid|correct|right|ok|okay|yes|good|success\w*|succeed\w*|pass(es|ed)?|approv\w*|accept\w*|agree\w*|allow\w*|verif\w*|confirm\w*|authori[sz]ed|registered|known|qualified|eligible|available|complete\w*|exists?|found|paid|active|ready|works?|match(es|ed)?|sufficient|enough|in stock|on time|safe|happy)\b/i;
const EN_OPPOSITES: readonly (readonly [RegExp, RegExp])[] = [
  [/\b(high|higher)\b/i, /\b(low|lower)\b/i],
  [/\b(large|larger|big|bigger)\b/i, /\b(small|smaller)\b/i],
  [/\b(more|over|above|at least)\b/i, /\b(less|fewer|under|below)\b/i],
  [/\bnew\b/i, /\b(existing|returning)\b/i],
  [/\b(same|equal)\b/i, /\bdifferent\b/i],
  [/\bopen\b/i, /\b(closed|shut)\b/i],
  [/\bon$/i, /\boff$/i],
  [/\b(available|free)\b/i, /\bbusy\b/i],
];
/** "They are a member", "the user is an admin": says what someone is, not what happens. */
const EN_STATE = /^(.+?)(?:\s+(?:is|are|was|were)|'s|'re)\s+(?:an?|from|in|on|at)\s/i;
/** "Approved", "rejected by the manager", "out of stock": the subject was named before. */
const EN_NO_SUBJECT = /^(\S+|(not|already|fully|out|sold|turned|too|\w+ed)\s.*)$/i;
const EN_IF = /^(?:(?:and|but|then|so)[,\s]+)?(if|unless)\s+(.+?)(?:,\s*(?:then\s+)?|\s+then\s+)(.+)$/i;
const EN_ELSE = /^(?:(?:and|but)[,\s]+)?(?:otherwise|or else|else|if not)[,\s]+(.+)$/i;
const EN_ELSE_INSIDE = /^(.+?)[,;]?\s+(?:and\s+|or\s+)?(?:otherwise|else|if not)[,\s]+(.+)$/i;
const EN_IF_LAST = /^(.+?)\s+(if|unless)\s+([^,]+)$/i;
/** "Check if the user exists" asks; it does not branch. */
const EN_WHETHER = /\b(ask|asks|check|checks|see|sees|know|knows|verify|verifies|decide|decides|determine|determines|wonder|wonders|tell|tells|even|as|only|what)$/i;

function englishCondition(keyword: string, whole: string): Condition {
  const unless = keyword.toLowerCase() === "unless";
  const negative = (EN_BAD.test(whole) !== EN_NOT.test(whole)) !== unless;
  return { language: "en", topic: whole, predicate: whole, outcome: whole, whole, negative, otherwise: false, unless };
}

const EN_OTHERWISE: Condition = { language: "en", topic: "", predicate: "", outcome: "", whole: "Otherwise", negative: true, otherwise: true };

function englishClauses(sentence: string): Clause[] | null {
  const otherwise = EN_ELSE.exec(sentence);
  if (otherwise) return [{ condition: EN_OTHERWISE, text: otherwise[1] }];
  const lead = EN_IF.exec(sentence);
  const last = lead ? null : EN_IF_LAST.exec(sentence);
  const [keyword, whole, text] = lead ? [lead[1], lead[2], lead[3]] : last && !EN_WHETHER.test(last[1]) ? [last[2], last[3], last[1]] : [];
  if (!keyword || !whole || !text) return null;
  const split = EN_ELSE_INSIDE.exec(text);
  const condition = englishCondition(keyword, whole);
  return split
    ? [{ condition, text: split[1] }, { condition: EN_OTHERWISE, text: split[2] }]
    : [{ condition, text }];
}

const EN_PRONOUN = /^(it|that|this|they|he|she|not)\b/i;
const EN_AUX = /^(is|are|was|were|has|have|had|does|do|did|can|could|will|would|cannot|\w+n['’]t|not)$/i;

const englishWords = (text: string) => text.toLowerCase().replace(/^(the|an?|their|his|her|its|your|our|my)\s+/, "").split(/\s+/);

/** "the card is accepted" -> ["card"] and ["is", "accepted"]. No subject when the verb is not known. */
function englishParts(text: string): { subject: string[]; rest: string[] } {
  const words = englishWords(text);
  const verb = words.findIndex((w, i) => i > 0 && (EN_AUX.test(w) || EN_GOOD.test(w) || EN_BAD.test(w)));
  return verb < 0 ? { subject: [], rest: words } : { subject: words.slice(0, verb), rest: words.slice(verb) };
}

/** The same subject word for word (card, credit card), a pronoun, none at all, or a word that starts the same way (verified, verification). */
function sameSubject(a: string, b: string): boolean {
  if (EN_PRONOUN.test(b) || EN_NO_SUBJECT.test(b)) return true;
  const [one, other] = [englishParts(a).subject, englishParts(b).subject];
  if (one.length > 0 && other.length > 0 && !EN_PRONOUN.test(a) && !EN_NO_SUBJECT.test(a)) {
    const [long, short] = one.length >= other.length ? [one, other] : [other, one];
    return long.at(-1) === short.at(-1) && short.every((w) => long.includes(w));
  }
  // "the user logs in" starts with the subject of "the user does not log in".
  const starts = (text: string, subject: readonly string[]) => subject.length > 0 && subject.every((w, i) => englishWords(text)[i] === w);
  if (one.length === 0 ? starts(a, other) : other.length === 0 && starts(b, one)) return true;
  const stems = (text: string) => (text.toLowerCase().match(/[a-z]{5,}/g) ?? []).map((word) => word.slice(0, 5));
  const known = new Set(stems(a));
  return stems(b).some((stem) => known.has(stem));
}

/** One says yes and the other no to the same thing: valid / invalid, logs in / does not log in. */
function englishPair(a: Condition, b: Condition): boolean {
  if (!sameSubject(a.whole, b.whole)) return false;
  if (opposed(EN_OPPOSITES, a.whole, b.whole)) return true;
  if (a.negative === b.negative) return false;
  const content = (c: Condition) => englishParts(c.whole).rest.filter((w) => !EN_AUX.test(w) && !/^(no|any|never|an?|the)$/.test(w)).map((w) => (w === "goes" ? "go" : w.replace(/(?<=\w{2}[^s])s$/, "")));
  const [one, other] = [content(a), content(b)];
  if (other.length === 0 || other.every((w) => one.includes(w)) || one.every((w) => other.includes(w))) return true;
  if (/^there\b/i.test(a.whole) && /^there\b/i.test(b.whole)) return false;
  return EN_GOOD.test((a.negative ? b : a).whole) || EN_BAD.test((a.negative ? b : a).whole);
}

/* ---------- Both ---------- */

const opposed = (pairs: typeof EN_OPPOSITES, a: string, b: string) =>
  pairs.some(([one, other]) => (one.test(a) && other.test(b)) || (other.test(a) && one.test(b)));

function belongs(first: Condition, group: readonly Clause[], next: Condition | undefined): boolean {
  if (!next || next.language !== first.language) return false;
  const last = group.at(-1)?.condition as Condition;
  if (last.otherwise) return false;
  if (next.otherwise) return true;
  if (first.language === "en") {
    const [state, nextState] = [EN_STATE.exec(first.whole)?.[1], EN_STATE.exec(next.whole)?.[1]];
    if (state && nextState && last.negative === next.negative && (state.toLowerCase() === nextState.toLowerCase() || /^(they|he|she|it)$/i.test(nextState))) return true;
    if (group.length > 1) return next.negative && EN_NO_SUBJECT.test(next.whole);
    return englishPair(first, next);
  }
  // "실패하면 …. 세 번 모두 실패하면 …." is asked after the failure, not next to it.
  if (next.again && group.some((clause) => clause.condition?.negative)) return false;
  // 승인되면 …, 반려되면 …, 보류되면 …: one more way for the same question to end.
  return koreanPair(first, next) || (group.length > 1 && koreanPair(last, next));
}

/** A failure of what was just done: it may not reach back over other actions. */
const KO_FAILS = /실패|오류|에러|문제/;
const EN_FAILS = /\b(fail\w*|errors?|problems?|issues?|wrong)\b/i;
const KO_SUCCEEDS = /성공|정상/;
const EN_SUCCEEDS = /\b(succe\w*|works?|pass(es|ed)?|goes)\b/i;
/** "가입이 완료된다" cannot fail any more, so a failure after it is about something before. */
const DONE = /완료|끝난|끝낸|마친|마무리|\b(complete|completed|done|finished|over)\b/i;

/**
 * The opposite case may come after ordinary sentences: "인증이 되면 …. 가입이 완료된다.
 * 인증에 실패하면 …." Further away the words have to say more than next to each other:
 * across another condition, both must name what they are about.
 */
function belongsFromAfar(first: Condition, next: Condition, before: string, crossed: boolean): boolean {
  if (next.language !== first.language || !belongs(first, [{ condition: first, text: "" }], next)) return false;
  const korean = first.language === "ko";
  if (korean ? next.topic !== "" : !EN_PRONOUN.test(next.whole) && !EN_NO_SUBJECT.test(next.whole)) return true;
  if (crossed) return false;
  const stem = koreanStem(next.predicate);
  if (korean && stem !== "" && (stem === first.topic || sameStem(stem, koreanStem(first.predicate)))) return true;
  // "담당자가 있으면 …. 쿠폰을 찾는다. 없으면 …": 없으면 is about the coupon.
  if (korean && first.topic && /^(있|없)/.test(next.predicate)) return false;
  if (!(korean ? KO_FAILS : EN_FAILS).test(next.whole)) return true;
  return (korean ? KO_SUCCEEDS : EN_SUCCEEDS).test(first.whole) || DONE.test(before);
}

/** Where the next case of the same question is, or -1. */
function nextCase(clauses: readonly Clause[], group: readonly Clause[], at: number, end: number): number {
  const first = group[0].condition as Condition;
  if (at + 1 < end && belongs(first, group, clauses[at + 1].condition)) return at + 1;
  if (group.length > 1) return -1;
  let crossed = false;
  for (let j = at + 1; j < end; j += 1) {
    const next = clauses[j].condition;
    if (!next) continue;
    if (next.otherwise) {
      // "Otherwise" answers the condition closest to it.
      if (!crossed && next.language === first.language) return j;
      continue;
    }
    if (next.whole === first.whole) return -1;
    if (belongsFromAfar(first, next, clauses[j - 1].text, crossed)) return j;
    crossed = true;
  }
  return -1;
}

const sentenceCase = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

function decisionTopic(conditions: readonly Condition[]): string {
  const topics = conditions.filter((c) => c.topic);
  const said = (topics.find((c) => !c.negative) ?? topics[0])?.topic;
  if (said) return said;
  // 회원이면 / 비회원이면 asks "회원?". 받으면 / 받지 않으면 has no noun to ask about.
  const [one, other] = conditions.map((c) => (/[하되이]면$|아니면$/.test(c.predicate) || KO_NOT.test(c.predicate) ? koreanStem(c.predicate) : ""));
  return other && sameStem(one, other) && !/\s/.test(one) && one.length > 1 && other.length > 1 ? (one.length < other.length ? one : other) : "";
}

/** "팀장이 승인하면" asks "팀장이 승인?", because "팀장?" alone would not say what is asked. */
function koreanQuestion(topic: string, conditions: readonly Condition[]): string {
  const whole = conditions.find((c) => c.topic === topic)?.whole ?? "";
  const acts = /^(.+[이가] [가-힣]{2,})하면$/.exec(whole);
  return acts && !/(성공|실패|통과|완료|부족|충분|가능|발생)$/.test(acts[1]) ? acts[1] : topic;
}

export interface ConditionReading {
  /** The sentences as a flow with decisions, or null when nothing in them branches. */
  readonly graph: Graph | null;
  /** Conditions that were not tied to the one before them, as written, so the visitor can check those. */
  readonly loose: readonly string[];
  /** Conditions whose branch ends although the text goes on. */
  readonly ended: readonly string[];
  /** Some question had all its branches run on into the next sentence. */
  readonly rejoined: boolean;
}

export function readConditions(sentences: readonly string[]): ConditionReading {
  const clauses = sentences.flatMap((text): Clause[] => (hasHangul(text) ? koreanClauses(text) : englishClauses(text)) ?? [{ text }]);
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  let exits: { from: string; label?: string }[] = [];
  let branched = false;
  /** Where the last failure ended, while the next sentence may still be about it. */
  let failed = null as { about: string; ends: typeof exits } | null;
  const loose: string[] = [];

  const add = (node: Omit<GraphNode, "id">, from: typeof exits): string => {
    const id = `n${nodes.length + 1}`;
    nodes.push({ id, ...node });
    from.forEach((exit) => edges.push({ from: exit.from, to: id, label: exit.label, heads: "end" }));
    return id;
  };
  const addSteps = (text: string, from: typeof exits): typeof exits =>
    (hasHangul(text) ? koreanActions(text) : [text]).reduce<typeof exits>(
      (at, action) => [{ from: add(describeNode(hasHangul(action) ? action : sentenceCase(action)), at) }],
      from,
    );

  /** Branches that stopped, with the number of nodes drawn when their question was finished. */
  const stopped: { whole: string; exits: typeof exits; drawn: number }[] = [];
  const joined: number[] = [];

  const build = (from: number, end: number): void => {
    for (let i = from; i < end; i += 1) {
      const { condition: first, text } = clauses[i];
      if (!first || first.otherwise) {
        if (first && branched) loose.push(first.whole);
        failed = null;
        exits = addSteps(first ? (first.language === "ko" ? `${first.whole} ${text}` : `${first.whole}, ${text}`) : text, exits);
        continue;
      }
      const at = [i];
      for (let next = nextCase(clauses, [clauses[i]], i, end); next >= 0; next = nextCase(clauses, at.map((k) => clauses[k]), next, end)) at.push(next);
      const group = at.map((k) => clauses[k]);
      const alone = group.length === 1;
      // "버튼을 누르면 창이 열린다" tells what happens next; only bad news on its own leaves the main line.
      if (alone && first.language === "ko" && !first.negative && !(refuses(text) && endsHere(first, [], text))) {
        loose.push(first.whole);
        failed = null;
        exits = addSteps(`${first.whole} ${text}`, exits);
        continue;
      }
      // "If it is verified, set a password. Sign-up is complete.": what happens otherwise is not said, so no arrow claims it.
      const unsaid = alone && isGate(first);
      if (unsaid || (alone && first.language === "en" && clauses.slice(0, i).some((clause) => clause.condition))) loose.push(first.whole);
      branched = true;
      const conditions = group.map((clause) => clause.condition as Condition);
      const korean = first.language === "ko";
      const asked = korean ? decisionTopic(conditions) || "결과" : (conditions.find((c) => !c.negative) ?? first).whole;
      const retried: typeof failed = alone && first.again && first.negative && failed && (!first.topic || sameTopic(failed.about, first.topic)) ? failed : null;
      const main = exits;
      const decision = add(describeNode(`${sentenceCase(cleanLabel(korean ? koreanQuestion(asked, conditions) : asked)).replace(/[?？]$/, "")}?`), retried ? retried.ends : exits);
      const otherwise = korean ? "아니면" : first.unless && first.whole === asked ? "yes" : "no";
      const label = (c: Condition): string => {
        if (!korean) {
          if (c.whole === asked) return c.unless ? "no" : "yes";
          return c.otherwise || (c.negative && group.length === 2) ? otherwise : c.whole;
        }
        return !c.topic || c.topic === asked ? c.outcome : c.whole;
      };
      const branches = group.map((clause, k) => {
        failed = null;
        exits = addSteps(clause.text, [{ from: decision, label: label(conditions[k]) }]);
        // Sentences up to the next case still tell what happens in this one.
        const until = at[k + 1] ?? at[k] + 1;
        build(at[k] + 1, until);
        const last = clauses[until - 1];
        const action = last === clause || last.condition ? clause.text : `${clause.text} ${last.text}`;
        return { condition: conditions[k], exits, ends: endsHere(conditions[k], conditions.filter((_, other) => other !== k), action) };
      });
      // When every branch ends, the text after them can only be about all of them.
      const all = !alone && branches.every((branch) => branch.ends);
      const onward = branches.filter((branch) => all || !branch.ends);
      exits = onward.flatMap((branch) => branch.exits);
      if (alone && !unsaid) exits.push({ from: decision, label: otherwise });
      if (retried) exits = [...main.filter((exit) => !retried.ends.includes(exit)), ...exits];
      branches.filter((branch) => !onward.includes(branch)).forEach((branch) => stopped.push({ whole: branch.condition.whole, exits: branch.exits, drawn: nodes.length }));
      if (onward.length === branches.length && !unsaid) joined.push(nodes.length);
      const lost = branches.filter((branch) => branch.condition.negative).flatMap((branch) => branch.exits);
      failed = lost.length > 0 ? { about: korean ? decisionTopic(conditions) : "", ends: lost } : null;
      i = at.at(-1) as number;
    }
  };
  build(0, clauses.length);

  const left = new Set(edges.map((edge) => edge.from));
  const ended = stopped.filter((branch) => nodes.length > branch.drawn && !branch.exits.some((exit) => left.has(exit.from))).map((branch) => branch.whole);
  return {
    graph: branched && nodes.length <= MAX_NODES ? { title: null, nodes, edges } : null,
    loose,
    ended: [...new Set(ended)],
    rejoined: joined.some((drawn) => nodes.length > drawn),
  };
}

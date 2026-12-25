/**
 * Does the text go on from this branch, or does the branch end where it is?
 * "없으면", "않으면" and "otherwise" only say no; they are not failures. A branch
 * ends when its condition or its action says that something went wrong. The
 * reading names every branch it ended, so a wrong guess is always visible.
 */

export interface BranchCondition {
  readonly language: "en" | "ko";
  readonly topic: string;
  readonly predicate: string;
  readonly whole: string;
  readonly otherwise: boolean;
  readonly unless?: boolean;
}

type Verdict = "well" | "badly" | "unsaid";

const KO_FAILURE =
  /실패|오류|에러|거절|거부|기각|반려|탈락|낙제|낙방|불합격|불승인|불통과|불일치|불허|틀리|틀린|틀렸|잘못|만료|위반|무효|취소|미승인|미인증|미통과|부적합|부적격|비정상/;
const KO_FAILURE_TOPIC = /(오류|에러|실패)$/;
const KO_SUCCESS = /성공|승인|통과|합격|인증|동의|허가|허락|허용|유효|일치|올바르|정확|적합|맞/;
const KO_SUCCESS_TOPIC = /(승인|통과|합격|인증|동의|허가)$/;
const KO_NOT = /없|않|못하|못한|아니|아닌|^안 |^못 /;

const EN_FAILURE =
  /\b(fail\w*|invalid|wrong|incorrect|errors?|declin\w*|reject\w*|disapprov\w*|den(y|ied|ies)|refus\w*|expired?|cancel\w*|ineligible|turned down|timed out|un(successful|verified|approved|authori[sz]ed|qualified|confirmed))\b/i;
const EN_SUCCESS = /\b(valid|correct|success\w*|succeed\w*|pass(es|ed)?|approv\w*|accept\w*|agree\w*|allow\w*|verif\w*|confirm\w*|authori[sz]ed|qualified|eligible|match(es|ed)?)\b/i;
const EN_NOT = /\b(not|no|never|cannot|without)\b|n['’]t\b/i;

/** Actions that stop, undo or start over. */
const KO_STOPS =
  /오류|에러|경고|반려|거절|거부|취소|중단|종료|차단|막는|막아|잠그|잠근|잠금|다시|재시도|재발송|재입력|재요청|재검토|돌려보|돌아가|되돌|탈락|불합격|품절|보류|보완|연기|환불|폐기|포기|그만/;
const EN_STOPS = /\b(errors?|warnings?|reject\w*|refuse\w*|decline|deny|cancel|stop|abort|exit|block|lock|again|retry|start over|go back|return to|refund\w*)\b/i;
/** The same, when the condition itself was a no. */
const KO_GIVES_UP = /사유|이유|닫는|끝낸|끝난/;
const EN_GIVES_UP = /\b(reasons?|close|end|feedback)\b/i;
/** "이미 가입한 이메일이면 로그인 화면으로 보낸다": already done, so sent elsewhere. */
const KO_ALREADY = /이미|중복|기존/;
const KO_ELSEWHERE = /로그인|안내|알린|알려/;
const EN_ALREADY = /\b(already|taken|exists|duplicate)\b/i;
const EN_ELSEWHERE = /\b(log ?in|sign[- ]?in|tell|notify)\b/i;
/** "정가로 계산한다": the ordinary way on, whatever the condition said. */
const KO_CARRIES_ON = /정가|대신|그대로|건너뛰|기본/;
const EN_CARRIES_ON = /\b((full|regular|normal) price|instead|anyway|skip|as is|default)\b/i;

/** "이메일이 중복되면 오류를 보여 준다": a plain condition that turns someone away. */
export const refuses = (action: string) => /오류|에러|거절|거부|반려|차단|중단|불합격|탈락/.test(action);

/** "If it is verified": the text may not go on to "sign-up is complete" when it is not. */
export const isGate = (condition: BranchCondition) => verdict(condition) === "well";

function verdict(condition: BranchCondition): Verdict {
  const { language, topic, predicate } = condition;
  if (condition.otherwise) return "unsaid";
  const korean = language === "ko";
  if (korean && /필요/.test(predicate)) return "unsaid";
  const failure = korean ? KO_FAILURE.test(predicate) || KO_FAILURE_TOPIC.test(topic) : EN_FAILURE.test(predicate);
  const success = korean ? KO_SUCCESS.test(predicate) || KO_SUCCESS_TOPIC.test(topic) : EN_SUCCESS.test(predicate);
  if (!failure && !success) return "unsaid";
  const turned = (korean ? KO_NOT : EN_NOT).test(predicate) || (failure && /해결|해소|복구|사라/.test(predicate));
  return (failure !== turned) !== Boolean(condition.unless) ? "badly" : "well";
}

const no = (condition: BranchCondition) => condition.otherwise || (condition.language === "ko" ? KO_NOT : EN_NOT).test(condition.predicate);

/** `others` are the other conditions of the same question: "otherwise" means the opposite of those. */
export function endsHere(condition: BranchCondition, others: readonly BranchCondition[], action: string): boolean {
  const korean = condition.language === "ko";
  const own = verdict(condition);
  const said = condition.otherwise && others.length > 0 ? { well: "badly", badly: "well", unsaid: "unsaid" }[verdict(others[0])] : own;
  if (said === "well") return false;
  if ((korean ? KO_STOPS : EN_STOPS).test(action)) return true;
  if ((said === "badly" || no(condition)) && (korean ? KO_GIVES_UP : EN_GIVES_UP).test(action)) return true;
  if (!no(condition) && (korean ? KO_ALREADY : EN_ALREADY).test(condition.whole) && (korean ? KO_ELSEWHERE : EN_ELSEWHERE).test(action)) return true;
  return said === "badly" && !(korean ? KO_CARRIES_ON : EN_CARRIES_ON).test(action);
}

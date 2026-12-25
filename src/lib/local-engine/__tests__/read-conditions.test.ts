import { afterEach, describe, expect, it } from "vitest";
import { setLocale } from "../../i18n";
import { readText } from "../read-input";
import type { Reading } from "../types";

function flow(text: string): string[] {
  const reading: Reading = readText(text);
  if (reading.kind !== "graph" && reading.kind !== "steps") throw new Error(reading.kind);
  const name = new Map(reading.graph.nodes.map((n) => [n.id, n.label]));
  return reading.graph.edges.map((e) => `${name.get(e.from)} -${e.label ?? ""}-> ${name.get(e.to)}`);
}

afterEach(() => setLocale("en"));

describe("prose with conditions", () => {
  it("branches where a Korean sentence says what happens on success and on failure", () => {
    const text =
      "사용자가 이메일을 입력하고 인증 메일을 받는다. 인증이 되면 비밀번호를 설정하고 프로필을 입력한 뒤 가입이 완료된다. 인증에 실패하면 메일을 다시 보낸다.";
    expect(flow(text)).toEqual([
      "사용자가 이메일을 입력 --> 인증 메일을 받는다",
      "인증 메일을 받는다 --> 인증?",
      "인증? -되면-> 비밀번호를 설정",
      "비밀번호를 설정 --> 프로필을 입력",
      "프로필을 입력 --> 가입이 완료된다",
      "인증? -실패하면-> 메일을 다시 보낸다",
    ]);
    const reading = readText(text);
    expect(reading.kind === "graph" && reading.graph.nodes.find((n) => n.label === "인증?")?.shape).toBe("diamond");
    expect(reading.notes.join(" ")).toContain("as a branch");
  });

  it("reads both outcomes from one sentence and goes on from the good one", () => {
    expect(flow("비밀번호를 입력한다. 맞으면 홈으로 이동하고, 틀리면 다시 입력한다. 알림을 보여 준다.")).toEqual([
      "비밀번호를 입력한다 --> 결과?",
      "결과? -맞으면-> 홈으로 이동",
      "결과? -틀리면-> 다시 입력한다",
      "홈으로 이동 --> 알림을 보여 준다",
    ]);
  });

  it("reads 경우, 그렇지 않으면 and different subjects", () => {
    expect(flow("주문을 확인한다. 재고가 있는 경우 배송한다. 그렇지 않으면 환불한다.")).toEqual([
      "주문을 확인한다 --> 재고?",
      "재고? -있는 경우-> 배송한다",
      "재고? -그렇지 않으면-> 환불한다",
    ]);
    expect(flow("신청한다. 이메일 인증이 되면 가입한다. 인증에 실패하면 다시 보낸다.")).toEqual([
      "신청한다 --> 이메일 인증?",
      "이메일 인증? -되면-> 가입한다",
      "이메일 인증? -인증에 실패하면-> 다시 보낸다",
    ]);
  });

  it.each([
    ["이메일을 입력한다. 인증이 되면 비밀번호를 설정한다. 비밀번호가 틀리면 다시 입력한다. 가입이 완료된다.", "인증이 되면", "비밀번호?", "틀리면"],
    ["로그인하면 장바구니를 보여 준다. 재고가 없으면 품절로 표시한다. 주문을 확정한다.", "로그인하면", "재고?", "없으면"],
    ["장바구니에 담는다. 결제하기를 누르면 주소를 입력한다. 카드가 만료되면 다른 카드를 요청한다. 주문이 완료된다.", "결제하기를 누르면", "카드?", "만료되면"],
    ["회원이 글을 쓴다. 등록을 누르면 글이 저장된다. 제목이 없으면 경고를 보여 준다. 끝낸다.", "등록을 누르면", "제목?", "없으면"],
    ["앱을 연다. 버튼을 누르면 카메라가 켜진다. 오류가 발생하면 안내 문구를 보여 준다. 사진을 저장한다.", "버튼을 누르면", "오류?", "발생하면"],
    ["결제가 완료되면 영수증을 보낸다. 카드가 거절되면 다른 카드를 받는다. 끝낸다.", "결제가 완료되면", "카드?", "거절되면"],
    ["주문한다. 승인되면 배송한다. 결제가 실패하면 알린다. 끝낸다.", "승인되면", "결제?", "실패하면"],
    ["주문한다. 재고가 있으면 결제한다. 실패하면 취소한다. 끝낸다.", "재고가 있으면", "결과?", "실패하면"],
    ["파일을 올리면 분석한다. 파일이 잘못되면 알린다. 끝낸다.", "파일을 올리면", "파일?", "잘못되면"],
    ["회원 정보가 맞으면 연다. 회원이 아니면 가입한다. 끝낸다.", "회원 정보가 맞으면", "결과?", "회원이 아니면"],
  ])("keeps conditions about different things apart and says so: %s", (text, single, question, bad) => {
    setLocale("ko");
    const reading = readText(text);
    if (reading.kind !== "graph") throw new Error(reading.kind);
    const { nodes, edges } = reading.graph;
    const asked = nodes.filter((n) => n.shape === "diamond");
    expect(asked.map((n) => n.label)).toEqual([question]);
    expect(edges.filter((e) => e.from === asked[0].id).map((e) => e.label)).toEqual([bad, "아니면"]);
    // The other condition stays whole in its box, in the order it was written.
    expect(nodes.some((n) => n.label.startsWith(single))).toBe(true);
    expect(reading.notes.join(" ")).toContain(`‘${single}’은 갈림길로 그리지 못해`);
  });

  it("asks about a repeated failure after the failure", () => {
    expect(flow("결제를 시도한다. 결제가 성공하면 주문을 확정한다. 결제가 실패하면 다시 시도한다. 세 번 모두 실패하면 주문을 취소한다.")).toEqual([
      "결제를 시도한다 --> 결제?",
      "결제? -성공하면-> 주문을 확정한다",
      "결제? -실패하면-> 다시 시도한다",
      "다시 시도한다 --> 결과?",
      "결과? -세 번 모두 실패하면-> 주문을 취소한다",
    ]);
  });

  it("leaves the main line for a failure on its own", () => {
    expect(flow("카드로 결제한다. 실패하면 다시 시도한다. 영수증을 보낸다.")).toEqual([
      "카드로 결제한다 --> 결과?",
      "결과? -실패하면-> 다시 시도한다",
      "결과? -아니면-> 영수증을 보낸다",
    ]);
  });

  it("branches between kinds of people, but keeps one event after another in order", () => {
    expect(flow("관리자이면 설정을 연다. 회원이면 홈을 연다.")).toHaveLength(2);
    const reading = readText("버튼을 누르면 창이 열린다. 저장을 누르면 창이 닫힌다.");
    expect(reading.kind).toBe("steps");
  });

  it("does not take nouns that end alike for conditions", () => {
    expect(readText("로그인 화면 디자인을 한다. 재고 확인을 한다.").kind).toBe("steps");
  });

  it("reads English conditions as yes and no", () => {
    expect(flow("The user enters an email. If it is verified, set a password. If verification fails, send the mail again.")).toEqual([
      "The user enters an email --> It is verified?",
      "It is verified? -yes-> Set a password",
      "It is verified? -no-> Send the mail again",
    ]);
    expect(flow("Pay. If the card is accepted, print the receipt, otherwise ask for another card. Say goodbye.")).toEqual([
      "Pay --> The card is accepted?",
      "The card is accepted? -yes-> Print the receipt",
      "The card is accepted? -no-> Ask for another card",
      "Print the receipt --> Say goodbye",
    ]);
    expect(flow("Take payment. Retry if payment fails. Send the receipt.")).toEqual([
      "Take payment --> Payment fails?",
      "Payment fails? -yes-> Retry",
      "Payment fails? -no-> Send the receipt",
    ]);
  });

  it.each([
    ["신청서를 낸다. 심사를 통과하면 승인 메일을 보낸다. 탈락하면 사유를 알린다.", "심사?", ["통과하면", "탈락하면"]],
    ["면접을 본다. 합격하면 계약서를 보낸다. 불합격하면 안내 메일을 보낸다.", "합격?", ["합격하면", "불합격하면"]],
    ["휴가를 신청한다. 팀장이 승인하면 일정에 등록한다. 반려하면 사유를 보낸다.", "팀장이 승인?", ["승인하면", "반려하면"]],
    ["로그인한다. 문제가 없으면 홈으로 간다. 문제가 있으면 고객센터에 문의한다.", "문제?", ["없으면", "있으면"]],
    ["시험을 본다. 점수가 높으면 상을 준다. 점수가 낮으면 다시 가르친다.", "점수?", ["높으면", "낮으면"]],
    ["결재를 올린다. 승인되면 진행한다. 반려되면 고친다. 보류되면 기다린다.", "결과?", ["승인되면", "반려되면", "보류되면"]],
    ["Submit the form. If approved, send a mail. If rejected, tell the reason.", "Approved?", ["yes", "no"]],
    ["A visitor signs in. If they are a member, show the home page. If they are a guest, show the sign-up page.", "They are a member?", ["yes", "they are a guest"]],
    ["로그인한다. 회원이면 할인한다. 비회원이면 가입을 권한다.", "회원?", ["회원이면", "비회원이면"]],
    ["신고를 받는다. 긴급하면 전화한다. 긴급하지 않으면 적어 둔다.", "긴급?", ["긴급하면", "긴급하지 않으면"]],
    ["전화한다. 받으면 예약한다. 받지 않으면 문자를 보낸다.", "결과?", ["받으면", "받지 않으면"]],
    ["환불을 요청한다. 7일 이내이면 환불한다. 7일이 지났으면 거절한다.", "7일?", ["이내이면", "지났으면"]],
    ["배송비를 정한다. 금액이 5만 원 이상이면 받지 않는다. 3만 원 미만이면 더 받는다.", "금액이 5만 원?", ["이상이면", "3만 원 미만이면"]],
    ["Upload the file. If the file is valid, save it. If the file is invalid, show an error.", "The file is valid?", ["yes", "no"]],
    ["Type it. If the code is valid, open the door. If the code is invalid, show an error.", "The code is valid?", ["yes", "no"]],
    ["Pay. If the card is accepted, print it. If the card is declined, ask for cash.", "The card is accepted?", ["yes", "no"]],
    ["Pay. If the PIN is correct, show the balance. If the PIN is wrong, try again.", "The PIN is correct?", ["yes", "no"]],
    ["Open it. If the user is new, show the tour. If the user is returning, show the dashboard.", "The user is new?", ["yes", "the user is returning"]],
    ["Open it. If the user logs in, show home. If the user does not log in, show help.", "The user logs in?", ["yes", "no"]],
    ["Run it. If there are no errors, ship it. If there are errors, fix them.", "There are no errors?", ["yes", "no"]],
  ])("asks once and leaves by every outcome: %s", (text, question, outcomes) => {
    const reading = readText(text);
    if (reading.kind !== "graph") throw new Error(reading.kind);
    const { nodes, edges } = reading.graph;
    const asked = nodes.filter((n) => n.shape === "diamond");
    expect(asked.map((n) => n.label)).toEqual([question]);
    expect(edges.filter((e) => e.from === asked[0].id).map((e) => e.label)).toEqual(outcomes);
    // The outcomes never run into each other.
    if (nodes.length === outcomes.length + 2) expect(edges).toHaveLength(outcomes.length + 1);
    expect(reading.notes.join(" ")).toContain("Drew each");
  });

  it.each([
    ["이메일을 입력한다. 이메일이 중복되면 오류를 보여 준다. 중복되지 않으면 인증 메일을 보낸다. 가입이 완료된다.", ["인증 메일을 보낸다"], "이메일이 중복되면"],
    ["파일을 올린다. 파일이 너무 크면 오류를 보여 준다. 그렇지 않으면 저장한다. 완료 문자를 보낸다.", ["저장한다"], "파일이 너무 크면"],
    ["신청한다. 승인되면 등록한다. 승인되지 않으면 사유를 알린다. 일정을 공유한다.", ["등록한다"], "승인되지 않으면"],
    ["이메일을 입력한다. 이미 가입한 이메일이면 로그인 화면으로 보낸다. 그렇지 않으면 인증 메일을 보낸다. 비밀번호를 정한다.", ["인증 메일을 보낸다"], "이미 가입한 이메일이면"],
    ["Enter an email. If the email is already taken, show an error. Otherwise, send a code. Show the home page.", ["Send a code"], "the email is already taken"],
    ["이메일을 입력한다. 이메일이 중복되면 오류를 보여 준다. 가입을 마친다.", ["이메일?"], "이메일이 중복되면"],
    ["Upload it. If the file is too large, show an error. Save it.", ["The file is too large?"], "the file is too large"],
    ["주문한다. 쿠폰이 있으면 할인한다. 쿠폰이 없으면 정가로 계산한다. 결제한다.", ["할인한다", "정가로 계산한다"], null],
    ["주문한다. 회원이면 할인한다. 비회원이면 정가로 계산한다. 결제한다.", ["할인한다", "정가로 계산한다"], null],
    ["주문한다. 쿠폰이 유효하면 할인한다. 그렇지 않으면 정가로 계산한다. 결제한다.", ["할인한다", "정가로 계산한다"], null],
    ["Order. If the customer has a coupon, apply it. If the customer does not have a coupon, charge the full price. Take payment.", ["Apply it", "Charge the full price"], null],
    ["Save it. Unless the disk is full, close the file. Say goodbye.", ["Close the file", "The disk is full?"], null],
  ])("ends only the branches that went wrong, and says which: %s", (text, before, ended) => {
    setLocale(/[가-힣]/.test(text) ? "ko" : "en");
    const reading = readText(text);
    if (reading.kind !== "graph") throw new Error(reading.kind);
    const { nodes, edges } = reading.graph;
    const last = nodes.at(-1)?.id;
    expect(edges.filter((e) => e.to === last).map((e) => nodes.find((n) => n.id === e.from)?.label)).toEqual(before);
    const notes = reading.notes.join(" ");
    if (ended) expect(notes).toMatch(new RegExp(`[‘“]${ended}[’”] (길은 거기서 끝내고|ends there)`));
    else expect(notes).toMatch(/갈라진 길은 모두 다음 문장으로|All branches go on/);
  });

  it.each([
    ["인증 메일을 받는다. 인증이 되면 비밀번호를 설정한다. 가입이 완료된다. 인증에 실패하면 메일을 다시 보낸다.", "인증?", "실패하면"],
    ["인증 메일을 받는다. 인증이 되면 비밀번호를 설정한다. 가입이 완료된다. 그렇지 않으면 메일을 다시 보낸다.", "인증?", "그렇지 않으면"],
    ["인증 메일을 받는다. 인증이 되면 비밀번호를 설정한다. 가입이 완료된다. 실패하면 메일을 다시 보낸다.", "인증?", "실패하면"],
    ["Get the mail. If it is verified, set a password. Then sign-up is complete. If verification fails, send the mail again.", "It is verified?", "no"],
    ["Get the mail. If it is verified, set a password. Then sign-up is complete. Otherwise, send the mail again.", "It is verified?", "no"],
  ])("ties the opposite case to its question across ordinary sentences: %s", (text, question, label) => {
    const [first, asked, set, done, again] = [0, 1, 2, 3, 4].map((i) => {
      const reading = readText(text);
      return reading.kind === "graph" ? reading.graph.nodes[i].label : "";
    });
    expect(asked).toBe(question);
    expect(flow(text)).toEqual([
      `${first} --> ${asked}`,
      `${asked} -${question === "인증?" ? "되면" : "yes"}-> ${set}`,
      `${set} --> ${done}`,
      `${asked} -${label}-> ${again}`,
    ]);
  });

  it("ties it across a condition about something else only when both name the same thing", () => {
    expect(flow("인증이 되면 비밀번호를 만든다. 비밀번호가 규칙에 맞으면 가입한다. 인증에 실패하면 메일을 다시 보낸다.")).toContain("인증? -실패하면-> 메일을 다시 보낸다");
    // The failure is about the card, not about the approval.
    expect(flow("승인되면 결제를 시작한다. 카드를 긁는다. 실패하면 알린다.")).toContain("카드를 긁는다 --> 결과?");
    expect(flow("담당자가 있으면 연결한다. 쿠폰을 찾는다. 없으면 정가로 계산한다.")).toContain("쿠폰을 찾는다 --> 결과?");
  });

  it("asks about the whole of “가입한 이메일이면”", () => {
    expect(flow("이미 가입한 이메일이면 로그인 화면으로 보낸다. 새 이메일이면 인증 메일을 보낸다. 비밀번호를 정한다.")).toEqual([
      "이메일? -이미 가입한 이메일이면-> 로그인 화면으로 보낸다",
      "이메일? -새 이메일이면-> 인증 메일을 보낸다",
      "인증 메일을 보낸다 --> 비밀번호를 정한다",
    ]);
  });

  it("does not let a check that was not passed reach the end", () => {
    const text = "Enter an email. If it is verified, set a password. Sign-up is complete.";
    expect(flow(text)).toEqual(["Enter an email --> It is verified?", "It is verified? -yes-> Set a password", "Set a password --> Sign-up is complete"]);
    expect(readText(text).notes.join(" ")).toContain("“it is verified”. To branch, start the other case with “Otherwise”");
  });

  it("branches twice in one text", () => {
    const text = "신청서를 낸다. 서류가 부족하면 보완을 요청하고, 충분하면 심사한다. 심사를 통과하면 승인 메일을 보낸다. 탈락하면 사유를 알린다.";
    expect(flow(text)).toEqual([
      "신청서를 낸다 --> 서류?",
      "서류? -부족하면-> 보완을 요청",
      "서류? -충분하면-> 심사한다",
      "심사한다 --> 심사?",
      "심사? -통과하면-> 승인 메일을 보낸다",
      "심사? -탈락하면-> 사유를 알린다",
    ]);
  });

  it("names the conditions it could not turn into branches", () => {
    const some = readText("주문한다. 재고가 있으면 보낸다. 재고가 없으면 환불한다. 문자를 누르면 창이 열린다.").notes.join(" ");
    expect(some).toContain("only some");
    expect(some).toContain("“문자를 누르면”");
    setLocale("ko");
    const none = readText("제안서를 낸다. 사장이 오케이하면 계약한다. 퇴짜를 놓으면 다시 쓴다.").notes.join(" ");
    expect(none).toContain("‘사장이 오케이하면’, ‘퇴짜를 놓으면’");
    setLocale("en");
    expect(readText("Open it. If the lamp glows, wait. If the bell rings, leave.").notes.join(" ")).toContain("“the bell rings”");
  });

  it.each([
    ["Open it. If the user clicks save, store it. If the user is not signed in, show the sign-in page.", "the user is not signed in"],
    ["Pay. If the payment is successful, ship it. If the payment address is invalid, ask for it.", "the payment address is invalid"],
    ["Pay. If approved, ship it. If the card is declined, ask for another.", "the card is declined"],
  ])("does not make an English condition the “no” of another question: %s", (text, single) => {
    expect(flow(text).some((edge) => edge.toLowerCase().startsWith(`${single}? -yes->`))).toBe(true);
    expect(readText(text).notes.join(" ")).toContain(`“${single}”`);
  });

  it("does not branch on a question about whether", () => {
    expect(readText("Check if the user exists. Open the home page.").kind).toBe("steps");
  });

  it("explains itself in the visitor's language", () => {
    setLocale("ko");
    expect(readText("첫째 일을 한다. 둘째 일을 한다.").notes.join(" ")).toContain("적힌 순서대로");
    expect(readText("A -> B").source).toBe("화살표 표기");
  });
});

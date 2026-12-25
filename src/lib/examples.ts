import type { Locale } from "./i18n";

/** Ready-made inputs, one per notation the on-device engine reads. Claude reads all of them too. */
export interface Example {
  readonly format: string;
  readonly title: string;
  readonly text: string;
}

const ENGLISH: readonly Example[] = [
  {
    format: "Sentences",
    title: "Sign-up",
    text: `The user enters an email address. If the address is verified, set a password. If verification fails, send the mail again. Show the home page.`,
  },
  {
    format: "Arrows",
    title: "Sign-in flow",
    text: `# Sign-in flow
Start -> Enter email and password -> Password correct?
Password correct? -> Two-factor code: yes
Password correct? -> Reset password: no
Reset password -> Enter email and password
Two-factor code -> Signed in -> End`,
  },
  {
    format: "Steps",
    title: "Checkout",
    text: `# Steps of an online checkout
1. Cart
2. Shipping address
3. Payment
4. Fraud check
5. Order confirmation
6. Receipt email`,
  },
  {
    format: "Mermaid",
    title: "Release pipeline",
    text: `flowchart LR
  commit[Commit] --> build[Build]
  build --> checks{Checks pass?}
  checks -- yes --> staging[Staging deploy]
  checks -- no --> commit
  staging --> approve{Approved?}
  approve -- yes --> prod([Production])
  approve -- no --> commit
  prod --> rollback[Rollback]`,
  },
];

const KOREAN: readonly Example[] = [
  {
    format: "문장",
    title: "가입 절차",
    text: `사용자가 이메일을 입력하고 인증 메일을 받는다. 인증이 되면 비밀번호를 설정한 뒤 가입이 완료된다. 인증에 실패하면 메일을 다시 보낸다.`,
  },
  {
    format: "화살표",
    title: "로그인 흐름",
    text: `# 로그인 흐름
시작 -> 이메일과 비밀번호 입력 -> 비밀번호가 맞나요?
비밀번호가 맞나요? -> 2단계 인증: 예
비밀번호가 맞나요? -> 비밀번호 재설정: 아니요
비밀번호 재설정 -> 이메일과 비밀번호 입력
2단계 인증 -> 로그인 완료 -> 끝`,
  },
  {
    format: "번호 목록",
    title: "온라인 결제",
    text: `# 온라인 결제 순서
1. 장바구니
2. 배송지 입력
3. 결제
4. 이상 거래 확인
5. 주문 확정
6. 영수증 메일`,
  },
  {
    format: "Mermaid",
    title: "배포 과정",
    text: `flowchart LR
  commit[커밋] --> build[빌드]
  build --> checks{검사 통과?}
  checks -- 예 --> staging[스테이징 배포]
  checks -- 아니요 --> commit
  staging --> approve{승인?}
  approve -- 예 --> prod([운영 배포])
  approve -- 아니요 --> commit
  prod --> rollback[되돌리기]`,
  },
];

export const examplesIn = (locale: Locale): readonly Example[] => (locale === "ko" ? KOREAN : ENGLISH);

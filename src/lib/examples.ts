/** Ready-made inputs, one per notation the on-device engine reads. Claude reads all of them too. */
export interface Example {
  readonly format: string;
  readonly title: string;
  readonly text: string;
}

export const EXAMPLES: readonly Example[] = [
  {
    format: "Arrows",
    title: "Microservices",
    text: `# Microservices behind a gateway
Web app, Mobile app -> API gateway
API gateway -> Orders, Payments, Catalog
Orders, Payments, Catalog -> Shared database
Payments -> Card provider: charge`,
  },
  {
    format: "Decisions",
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

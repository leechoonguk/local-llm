/**
 * Verdict route — 검사의 소스를 쓰기 없이 거듭 읽으면, 판정은 검사를 돌려서 받으라고 한 번 말한다.
 *
 * 규칙 문서가 판정을 열어 둘 때 모델은 검사 소스를 읽어 판정을 예측하려 든다. 돌리면 몇 초에 답이 온다.
 * 세부는 `verdict-route.ts`.
 */

import { registerVerdictRoute } from "./verdict-route.ts";

export default function verdictRoute(pi: unknown): void {
  registerVerdictRoute(pi as never);
}

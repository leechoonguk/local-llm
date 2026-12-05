/**
 * Reasoning stall — 긴 추론만 하고 아무것도 바꾸지 않는 턴이 이어지면, 추론을 멈추고 판가름할 행동 하나를 하라고 말한다.
 *
 * 긴 추론은 결론에 닿기 전에 상한에서 잘리고, 잘린 턴은 읽기 하나만 내고 끝나 다음 턴이 같은 물음을 처음부터 다시 푼다.
 * 세부는 `reasoning-stall.ts`.
 */

import { registerReasoningStall } from "./reasoning-stall.ts";

export default function reasoningStall(pi: unknown): void {
  registerReasoningStall(pi as never);
}

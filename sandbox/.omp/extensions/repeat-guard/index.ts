/**
 * Repeat guard — 똑같이 실패한 툴 호출을 그대로 다시 보내면 막고, 무엇을 바꿔야 하는지 돌려준다.
 *
 * 로컬 모델은 툴 오류를 받고도 같은 입력을 되풀이한다 — 오류 문구가 무엇이 빠졌는지 말해도 직전 호출을 복사한다.
 * 실패한 호출과 입력이 같으면 결과도 같으므로, 그 호출은 실행하지 않고 직전 오류와 함께 "호출 자체를 바꿔라" 를
 * 돌려준다. 세부는 `repeat-guard.ts`.
 */

import { registerRepeatGuard } from "./repeat-guard.ts";

export default function repeatGuard(pi: unknown): void {
  registerRepeatGuard(pi as never);
}

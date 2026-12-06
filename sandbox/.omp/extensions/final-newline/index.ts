/**
 * Final newline — 새로 쓰는 파일이 줄바꿈으로 끝나지 않으면 실행 전에 하나를 붙인다.
 *
 * 마지막 줄바꿈 누락은 고칠 것이 하나뿐인 위반이라, 린트와 검사가 빨갛게 되고 모델이 덧붙이는 턴을 따로 내게 두지 않는다.
 * 세부는 `final-newline.ts`.
 */

import { registerFinalNewline } from "./final-newline.ts";

export default function finalNewline(pi: unknown): void {
  registerFinalNewline(pi as never);
}

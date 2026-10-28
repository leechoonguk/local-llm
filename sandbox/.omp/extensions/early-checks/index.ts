/**
 * Early checks — 바뀐 파일을 덮는 검사를 작업 중에 간격을 두고 뒤에서 돌리고, 새 위반만 다음 툴 결과에 붙인다.
 *
 * 위반이 모델에게 닿는 시점을 "첫 check-changed"(작업 후반)에서 "편집 뒤 몇 분 안"으로 당긴다. 모델은 기다리지 않는다.
 * 세부는 `early-checks.ts`.
 */

import { registerEarlyChecks } from "./early-checks.ts";

export default function earlyChecks(pi: unknown): void {
  registerEarlyChecks(pi as never);
}

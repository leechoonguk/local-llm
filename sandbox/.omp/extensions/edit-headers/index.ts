/**
 * Edit headers — `edit` 의 범위 헤더를 OMP 문법이 받는 모양으로 고친다.
 *
 * OMP 의 hashline 파서는 범위 구분자로 `.=`·`-`·`.`·`..`·공백을 너그럽게 받지만 쉼표는 받지 않는다. 모델은 sed/ed 습관대로
 * `PUT 66,78:`·`CUT 66,78` 을 쓰고, 파서는 이를 "hunk header 없음" 으로 거부한다. 같은 호출을 되풀이하다 우회(`sed -i`,
 * 맨 python)가 막히면 고칠 길이 없다. 확장은 뜻이 하나뿐인 모양(쉼표 범위, `PUT N+1:`, 줄마다 붙은 끝 `\`)만 정식
 * 모양으로 바꾸고 나머지는 OMP 에 맡긴다.
 * 세부는 `edit-headers.ts`.
 */

import { registerEditHeaders } from "./edit-headers.ts";

export default function editHeaders(pi: unknown): void {
  registerEditHeaders(pi as never);
}

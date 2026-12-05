/**
 * Checkpoint — 컨텍스트 리셋을 작업의 이음매로 옮긴다.
 *
 * todo 항목을 끝낸 자리에서 모델가 인계 메모를 쓰고(`progress_note` 툴), 다음 압축은 요약 모델 대신 그 메모와 과제
 * 원문, 실제로 바뀐 파일 목록을 요약으로 쓴다. 확장은 컨텍스트를 직접 자르지 않는다 — 시점은 omp 의 압축 임계가
 * 정하고, 메모가 없으면 압축을 미루다가 상한을 넘으면 omp 기본 경로에 넘긴다. `CHECKPOINT_NOTE=off` 면 메모를 청하지도
 * 기다리지도 않고 하네스가 아는 것만으로 요약을 낸다. 세부는 `checkpoint.ts`.
 */

import { registerCheckpoint } from "./checkpoint.ts";

export default function checkpoint(pi: unknown): void {
  registerCheckpoint(pi as never);
}

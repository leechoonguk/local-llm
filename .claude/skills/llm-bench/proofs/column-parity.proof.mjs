// 열 제약 대조 프루프(check-backend-domain 의 checkColumnLengthParity). 근거(decks/harness-history): 요청 스키마가 열의 제약을
// 옮기지 않아 422 대신 DB 500 이 나는 결함이 원장 과제에서 판마다 남았다 — 폭(상수 import·상속 필드)과 숫자 CHECK 범위.
// 계약: 요청(Create/Update)이 선언하거나 상속한 필드가 열의 String 폭·CHECK 범위보다 느슨하면 FAIL, 같거나 엄격하면 조용하다.
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");
const { SANDBOX_DIR } = await import(pathToFileURL(REPO + "/.claude/hooks/lib/sandbox.ts").href);
const { checkColumnLengthParity } = await import(pathToFileURL(`${REPO}/${SANDBOX_DIR}/.omp/hooks/lib/backend-domain-structure.ts`).href);

let failures = 0;
const check = (name, cond) => { console.log(`${cond ? "PASS" : "FAIL"}  ${name}`); if (!cond) failures++; };

const MODEL = `from sqlalchemy import CheckConstraint, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

CODE_LENGTH = 14


class Contract(Base):
    __tablename__ = "contract"
    __table_args__ = (
        CheckConstraint("fee >= 0", name="ck_contract_fee"),
        CheckConstraint("limit_count IS NULL OR limit_count > 0", name="ck_contract_limit"),
    )

    code: Mapped[str] = mapped_column(String(CODE_LENGTH))
    fee: Mapped[int] = mapped_column(Integer)
    limit_count: Mapped[int | None] = mapped_column(Integer)
`;

function tree(schema) {
  const app = mkdtempSync(join(tmpdir(), "parity-"));
  mkdirSync(join(app, "models", "x"), { recursive: true });
  mkdirSync(join(app, "schemas", "x"), { recursive: true });
  writeFileSync(join(app, "models", "x", "contract.py"), MODEL);
  writeFileSync(join(app, "schemas", "x", "contract.py"), schema);
  return checkColumnLengthParity(app);
}

const GOOD = `from pydantic import BaseModel, Field


class ContractBase(BaseModel):
    code: str = Field(max_length=14)
    fee: int = Field(ge=0)
    limit_count: int | None = Field(default=None, gt=0)


class ContractCreateRequest(ContractBase):
    pass


class ContractUpdateRequest(BaseModel):
    fee: int | None = Field(default=None, ge=0)
`;
check("C1: bounds mirrored (inherited, optional, IS NULL OR) are silent", tree(GOOD).length === 0);

const issues = tree(GOOD.replace("fee: int = Field(ge=0)", "fee: int"));
check("C2: a CHECK bound missing on an inherited request field is a FAIL naming ge=0",
  issues.length === 1 && /fee has no ge=0/.test(issues[0]) && /`fee >= 0`/.test(issues[0]));
check("C3: a looser bound is a FAIL (ge=-5 against fee >= 0)",
  tree(GOOD.replace("fee: int = Field(ge=0)", "fee: int = Field(ge=-5)")).some((i) => /fee has no ge=0/.test(i)));
check("C4: an equivalent stricter form passes (gt=0 against limit_count > 0, ge=1 against fee >= 0)",
  tree(GOOD.replace("fee: int = Field(ge=0)", "fee: int = Field(ge=1)")).length === 0);
check("C5: the width check still fires on an unbounded string",
  tree(GOOD.replace("code: str = Field(max_length=14)", "code: str")).some((i) => /code accepts any length/.test(i)));
check("C6: a read response is not an input — no bound needed there",
  tree(GOOD + `

class ContractReadResponse(BaseModel):
    fee: int
`).length === 0);

console.log(failures === 0 ? "column-parity: OK" : `column-parity: ${failures} FAIL`);
process.exit(failures === 0 ? 0 : 1);

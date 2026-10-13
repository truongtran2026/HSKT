#!/usr/bin/env bash
# Bộ kiểm tra tự động sau sửa của HSKT — dùng chung cho hskt-qa, hskt-implementer
# và người dùng chạy tay. Tại sao là 1 script cố định thay vì để mỗi agent tự gõ
# lệnh: để lần nào cũng kiểm ĐỦ và CÙNG các bước, kết quả so sánh được giữa các
# vòng sửa.
#
# Cách dùng (từ bất kỳ đâu):
#   bash .claude/skills/hskt-verify/scripts/verify.sh          # đầy đủ
#   bash .claude/skills/hskt-verify/scripts/verify.sh --nhanh  # bỏ bước build
#
# Thoát với mã 1 nếu có bước KHÔNG ĐẠT. Bước chưa thiết lập → BỎ QUA (không lỗi).

set -u

ROOT="$(cd "$(dirname "$0")/../../../.." && pwd)"
cd "$ROOT" || exit 2

NHANH=0
[ "${1:-}" = "--nhanh" ] && NHANH=1

LOG_DIR="$ROOT/_workspace/verify"
mkdir -p "$LOG_DIR"

declare -a NAMES=()
declare -a STATUS=()
FAIL=0

record() { NAMES+=("$1"); STATUS+=("$2"); }

run_step() {
  local name="$1"; shift
  local log="$LOG_DIR/$name.log"
  echo ">> $name: $*"
  if "$@" >"$log" 2>&1; then
    record "$name" "ĐẠT"
  else
    record "$name" "KHÔNG ĐẠT (xem _workspace/verify/$name.log)"
    FAIL=1
    tail -n 25 "$log"
  fi
}

has_script() {
  # Kiểm tra package.json có khai báo script tên $1 không (dùng node để khỏi phụ thuộc jq).
  node -e "const p=require('./package.json');process.exit(p.scripts&&p.scripts['$1']?0:1)"
}

# 1. Kiểu TypeScript
run_step tsc npx tsc --noEmit

# 2. Test (node:test qua tsx) — chỉ khi dự án đã có script "test"
if has_script test; then
  run_step test npm test --silent
else
  record test "BỎ QUA (chưa có script test)"
fi

# 3. Lint — chỉ khi đã có cấu hình ESLint. Không có cấu hình thì `next lint`
#    sẽ hỏi tương tác và treo, nên phải kiểm tra trước.
if ls .eslintrc* eslint.config.* >/dev/null 2>&1; then
  run_step lint npx next lint
else
  record lint "BỎ QUA (chưa có cấu hình ESLint)"
fi

# 4. Build production
if [ "$NHANH" -eq 1 ]; then
  record build "BỎ QUA (--nhanh)"
else
  run_step build npm run build
  # Lưu bảng kích thước trang để so sánh giữa các lần (tối ưu bundle).
  if [ -f "$LOG_DIR/build.log" ]; then
    sed -n '/^Route (app)/,/^ƒ Middleware/p' "$LOG_DIR/build.log" >"$LOG_DIR/build-sizes.txt"
  fi
fi

# 5. Không được tự đổi schema: so với HEAD, không có file migration nào
#    thêm/sửa/xóa (kể cả file mới chưa track).
MIG_CHANGES="$(git status --porcelain -- supabase/migrations 2>/dev/null)"
if [ -n "$MIG_CHANGES" ]; then
  record migration "KHÔNG ĐẠT (có thay đổi migration — cần người dùng duyệt)"
  echo "$MIG_CHANGES"
  FAIL=1
else
  record migration "ĐẠT (không đổi schema)"
fi

# 6. Service role key chỉ được dùng trong app/api/** (route handler đã requireAdmin)
# Chỉ bắt câu lệnh import thật, không bắt comment nhắc tên file (vd comment
# trong lib/requireAdminApi.ts có nhắc tới supabaseAdminServer).
LEAK="$(grep -rlE "from [\"'][^\"']*supabaseAdminServer[\"']" app components lib 2>/dev/null | grep -v '^app/api/')"
if [ -n "$LEAK" ]; then
  record service-role "KHÔNG ĐẠT (import ngoài app/api: $LEAK)"
  FAIL=1
else
  record service-role "ĐẠT"
fi

echo
echo "| Bước | Kết quả |"
echo "| --- | --- |"
for i in "${!NAMES[@]}"; do
  echo "| ${NAMES[$i]} | ${STATUS[$i]} |"
done

exit $FAIL

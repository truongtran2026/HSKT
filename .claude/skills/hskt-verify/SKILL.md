---
name: hskt-verify
description: "Quy trình kiểm tra sau sửa cho HSKT: chạy scripts/verify.sh (tsc, test, lint, build, chặn thay đổi migration), đọc diff đối chiếu hai đầu nối, kiểm các bất biến dữ liệu ODF (1 dòng = 1 port, tên luồng đủ trên từng dòng, liên kết optional), ghi biên bản ĐẠT/KHÔNG ĐẠT. Dùng khi hskt-qa kiểm một nhóm sửa, hoặc khi người dùng hỏi 'kiểm tra lại xem sửa có vỡ gì không', 'chạy build/test HSKT'. Không dùng để rà soát tìm bất cập mới (đó là hskt-audit)."
---

# Kiểm tra sau sửa (QA) cho HSKT

Mục đích: chứng minh nhóm sửa không làm vỡ gì, bằng lệnh chạy được và đối
chiếu code thật — không bằng cảm giác "trông đúng".

## 1. Chạy bộ kiểm tra tự động

Từ thư mục gốc dự án:

```bash
bash .claude/skills/hskt-verify/scripts/verify.sh          # đầy đủ: tsc, test, lint, build, migration
bash .claude/skills/hskt-verify/scripts/verify.sh --nhanh  # bỏ build (dùng khi sửa lặp nhanh)
```

Script in bảng kết quả và ghi log từng bước vào `_workspace/verify/`. Bước nào
chưa được thiết lập (vd dự án chưa có lint) hiện `BỎ QUA` — ghi đúng như vậy
vào biên bản, không coi là đạt hay không đạt.

Kết quả `build` lỗi do môi trường (file bị OneDrive khóa `EPERM`, `EBUSY`;
thiếu `.env.local`) → `KHÔNG KIỂM ĐƯỢC`, chép nguyên văn lỗi.

## 2. Đọc diff và đối chiếu hai đầu nối

```bash
git diff --stat
git diff -- <file>
```

Với mỗi thay đổi thuộc loại dưới đây, mở CẢ HAI phía:

| Thay đổi | Đối chiếu |
| --- | --- |
| Hàm export trong `lib/` đổi chữ ký/kiểu trả về | `grep -rn "tenHam" app components lib scripts` — mọi nơi gọi truyền đúng tham số, đọc đúng trường. |
| Route `app/api/**` đổi mã trạng thái/JSON | Nơi `fetch` route đó (vd `components/settings/UserManagementPanel.tsx`) đọc đúng trường, xử lý đúng mã lỗi. |
| `proxy.ts` (trước Next 16 là `middleware.ts`) | Route `/login` vẫn vào được khi chưa đăng nhập; route khác bị chặn; `/api/*` chưa đăng nhập trả JSON 401. |
| Import động (`await import`) | Chỉ nằm trong hàm xử lý sự kiện/async, không làm Server Component nạp thư viện trình duyệt. |
| Component props | Mọi nơi render component truyền đủ prop bắt buộc. |

Kiểm tra route không cần đăng nhập (được phép, không ghi dữ liệu):

```bash
npm run build && (npx next start -p 3123 > _workspace/verify/start.log 2>&1 &)
# đợi cổng mở rồi:
curl -s -o /dev/null -w "%{http_code} %{redirect_url}\n" http://localhost:3123/
curl -s -w "\n%{http_code}\n" http://localhost:3123/api/admin/users
# xong thì tắt tiến trình next start
```

## 3. Bất biến dữ liệu (đọc diff, đánh dấu từng mục)

- [ ] Không thêm/sửa file trong `supabase/migrations/` (script tự kiểm).
- [ ] Không có chỗ nào ghi gộp 2 port vào 1 bản ghi.
- [ ] Logic rowspan (nếu bị chạm) chỉ gộp khi 2 port LIÊN TIẾP cùng `circuit_id`. Port lẻ/không liền kề vẫn hiện tên luồng.
- [ ] Không biến `transit_links` / `response_plan_port_id` / `counterpart_port_id` thành bắt buộc.
- [ ] Truy vấn mới/sửa trên bảng lớn có phân trang và đọc `error`.
- [ ] Không có `NEXT_PUBLIC_` mới chứa bí mật. `supabaseAdminServer` chỉ dùng trong `app/api/**` sau `requireAdmin()`.
- [ ] Comment mới bằng tiếng Việt, giải thích tại sao.

## 4. Biên bản

Ghi `_workspace/04_qa_{nhom}.md`:

```markdown
# QA nhóm {G?} — {ĐẠT | KHÔNG ĐẠT | ĐẠT CÓ ĐIỀU KIỆN}
## Kiểm tra tự động
| Bước | Kết quả | Ghi chú |
## Đối chiếu đầu nối
- {thay đổi} → {đã mở file nào, kết luận}
## Bất biến dữ liệu
- [x]/[ ] ...
## Mục KHÔNG ĐẠT (cho implementer)
1. `file:dòng` — {mô tả, cách tái hiện, kỳ vọng và thực tế}
## KHÔNG KIỂM ĐƯỢC
- {mục} — {lý do}, cần người dùng tự thử trên trình duyệt: {các bước}
```

"Cần người dùng tự thử" là bắt buộc với thay đổi hành vi UI sau đăng nhập,
vì môi trường QA không có tài khoản đăng nhập để thử thật.

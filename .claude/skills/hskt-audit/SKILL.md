---
name: hskt-audit
description: "Quy trình rà soát chỉ-đọc cho dự án HSKT (Next.js + Supabase, hồ sơ ODF trạm ADN1): 5 khía cạnh (bảo mật, dữ liệu, hiệu năng, bảo trì, công cụ-tài liệu), thang mức độ, định dạng phát hiện thống nhất. Dùng khi hskt-auditor được giao rà một khía cạnh, hoặc khi người dùng hỏi 'dự án còn bất cập gì', 'rà soát lại code', 'kiểm tra bảo mật/hiệu năng HSKT'. Không dùng để sửa code (đó là hskt-coding-rules) hay kiểm tra sau sửa (đó là hskt-verify)."
---

# Rà soát HSKT theo khía cạnh

Mục tiêu: tìm điểm bất cập CÓ BẰNG CHỨNG, đủ cụ thể để người khác sửa được
mà không phải rà lại. Một phát hiện mơ hồ ("nên tối ưu hiệu năng") vô dụng
với bước sau; một phát hiện sai còn tệ hơn vì sẽ làm hỏng code đang chạy đúng.

## 1. Chọn khía cạnh và đọc checklist

| Mã | Khía cạnh | Checklist |
| --- | --- | --- |
| `BM` | Bảo mật & phân quyền (RLS, API, khóa bí mật, phụ thuộc có lỗ hổng) | `references/bao-mat.md` |
| `DL` | Đúng đắn dữ liệu (giới hạn 1000 dòng, ghi nhiều bước, bất biến Tx/Rx, lỗi bị nuốt) | `references/du-lieu.md` |
| `HN` | Hiệu năng (bundle, truy vấn thừa/tuần tự, render lại) | `references/hieu-nang.md` |
| `BT` | Khả năng bảo trì (file khổng lồ, code lặp, code chết, comment lỗi thời) | `references/bao-tri.md` |
| `CC` | Công cụ & tài liệu (lint, test, .gitignore, env mẫu, tài liệu quá lớn) | `references/cong-cu-tai-lieu.md` |

Chỉ đọc checklist của khía cạnh được giao. Checklist là điểm xuất phát,
không phải giới hạn: thấy bất cập thật thuộc khía cạnh của mình mà checklist
chưa nêu thì vẫn báo.

## 2. Bối cảnh bắt buộc nắm trước khi rà

- `CLAUDE.md` của dự án: các nguyên tắc dữ liệu 1–6 và quyết định đã chốt. Điều đã chốt KHÔNG phải bất cập.
- Cấu trúc: `app/` (route, Server Component tải dữ liệu), `components/` (Client Component, phần lớn logic UI), `lib/` (truy vấn Supabase + hàm thuần), `scripts/` (CLI một lần, ghi CSDL thật — KHÔNG chạy), `supabase/migrations/` (schema + RLS).
- 3 vai trò `viewer` / `operator` / `admin` lấy từ `app_metadata.role`. RLS ở CSDL là chốt chặn thật. `RoleGate` chỉ ẩn nút.
- `architecture.md` rất lớn: tra bằng `grep -n "từ khóa" architecture.md docs/*.md` rồi đọc đoạn quanh dòng tìm được.

## 3. Thang mức độ

| Mức | Khi nào |
| --- | --- |
| `nghiêm trọng` | Có thể lộ, mất hoặc hỏng dữ liệu thật của trạm, hoặc vượt phân quyền, trong kịch bản thực tế. |
| `cao` | Hiển thị/lưu sai dữ liệu trong kịch bản thực tế có thể xảy ra, hoặc chặn quy trình làm việc thường ngày. |
| `trung bình` | Ảnh hưởng rõ đến hiệu năng/khả năng bảo trì, hoặc rủi ro lỗi khi dữ liệu tăng/khi sửa code sau này. |
| `thấp` | Dọn dẹp, comment lỗi thời, nhất quán. |

Độ tin cậy (`cao` / `trung bình` / `thấp`) tách riêng với mức độ. Chưa đọc
được nơi gọi, chưa chắc dữ liệu thật có vượt ngưỡng... thì hạ độ tin cậy và
nói còn thiếu gì.

## 4. Định dạng file kết quả

Ghi vào `_workspace/01_auditor_{khia-canh}.md` (vd `01_auditor_bao-mat.md`):

```markdown
# Rà soát: {Tên khía cạnh} — {YYYY-MM-DD}
Giả định: {nếu có}
Tổng: N phát hiện (nghiêm trọng a, cao b, trung bình c, thấp d)

### BM-01 — {Tiêu đề ngắn, nêu đúng vấn đề}
- Mức độ: cao · Độ tin cậy: cao · Ước lượng sửa: nhỏ | vừa | lớn
- Vị trí: `lib/foo.ts:42`, `components/Bar.tsx:120-135`
- Bằng chứng: {trích đoạn code ngắn hoặc mô tả chính xác điều đã đọc/chạy}
- Kịch bản lỗi: {đầu vào/trạng thái cụ thể → hậu quả cụ thể}
- Hướng sửa: {đủ để implementer làm; nêu file nào sửa}
- Cần người dùng duyệt: không | có — {lý do: đổi schema/RLS, chạy script ghi dữ liệu, đổi hành vi UI người dùng đã quen, thêm nguồn phụ thuộc mới...}

## Giới hạn rà soát
{Những gì không kiểm được và vì sao}
```

Đánh số liên tục trong khía cạnh (`BM-01`, `BM-02`...). Sắp xếp từ nặng đến nhẹ.

## 5. Cách làm hiệu quả

1. Bắt đầu bằng tìm kiếm có mục tiêu (`grep -rn`), không đọc tuần tự từng file — repo có hơn 100 file, 2 component gần 3000 dòng.
2. Với mỗi nghi vấn, mở cả nơi định nghĩa lẫn nơi dùng trước khi kết luận.
3. Được chạy: `npx tsc --noEmit`, `npm audit --omit=dev --json`, `git log -p -- <file>`, đọc `.next/` sau build. Không chạy: `scripts/*`, `npm install`, bất cứ thứ gì ghi CSDL.
4. Gộp các trường hợp cùng một nguyên nhân thành 1 phát hiện, liệt kê đủ vị trí. Ví dụ 12 vòng lặp phân trang giống nhau là 1 phát hiện, không phải 12.
5. Kết thúc bằng tóm tắt ≤ 15 dòng trả về orchestrator.

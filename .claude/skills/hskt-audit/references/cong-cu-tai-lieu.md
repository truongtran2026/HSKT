# Checklist khía cạnh CC — Công cụ & tài liệu

Bối cảnh: dự án làm trên 2 máy (nhà + cơ quan) qua OneDrive + GitHub, phần
lớn code do Claude Code viết theo chỉ dẫn trong `CLAUDE.md` và `architecture.md`.

## Kiểm tra tự động
- `npm run lint` có chạy được không (có ESLint + cấu hình chưa). Không có lint thì lỗi kiểu vi phạm luật hook React lọt qua.
- Có test tự động nào không. Hàm thuần nào bị sửa nhiều lần trong lịch sử git (`git log --format=%s -- lib/parsers/transit-text.ts | wc -l`) mà chưa có test.
- Có CI (GitHub Actions) chạy `tsc`/build trước khi Vercel deploy không.

## Cấu hình repo
- `.gitignore`: luật nào vô tình chặn file cần đưa lên git (vd `.env*` chặn luôn `.env.local.example`). Kiểm: `git check-ignore -v <file>`.
- `.env.local.example` có đúng hiện trạng không (comment còn nói "MVP chưa bật Auth"?).
- `package.json`: có `engines.node` không; máy local đang chạy Node bản nào so với Vercel.
- Tên file `CLAUDE.md` / `claude.md` lệch hoa thường giữa git và ổ đĩa (Windows không phân biệt, Linux/Vercel có).

## Tài liệu
- `architecture.md` dài bao nhiêu dòng/KB. `CLAUDE.md` yêu cầu "luôn đọc file đó trước khi code" — có khả thi trong một phiên Claude Code không. Phần nào là hiện trạng kiến trúc, phần nào là nhật ký sửa lỗi.
- Mục 3 (schema) có khớp migration hiện tại không (mục 8 tự ghi "chưa cập nhật kịp ở mục 3").
- Không có README cho người mới (cách chạy, biến môi trường, lệnh thường dùng).

## Lưu ý phân loại
- Thêm lint/test/CI, sửa `.gitignore`, cập nhật env mẫu → `không` cần duyệt (không đổi hành vi app).
- Tổ chức lại tài liệu: được làm nếu GIỮ NGUYÊN toàn bộ nội dung và số mục. Ghi rõ điều kiện này trong "Hướng sửa".

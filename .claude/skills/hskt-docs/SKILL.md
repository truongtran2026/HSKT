---
name: hskt-docs
description: "Quy định ghi tài liệu cho HSKT: cái gì vào architecture.md (hiện trạng kiến trúc, schema, quy định chung), cái gì vào docs/lich-su-thay-doi.md (nhật ký từng lần sửa/tính năng, giữ nguyên số mục), cái gì vào CLAUDE.md (nguyên tắc cấp cao + mục harness); mẫu mục lịch sử; script chứng minh không mất nội dung khi di chuyển. Dùng sau mỗi việc/tính năng làm xong (quy định người dùng 2026-07-28), khi tổ chức lại tài liệu, hoặc khi người dùng nói 'ghi lại vào tài liệu', 'cập nhật architecture.md'."
---

# Ghi tài liệu HSKT

Tài liệu của dự án phục vụ 2 người đọc: kỹ sư viễn thông duy trì hệ thống,
và phiên Claude Code mới cần hiểu nhanh trước khi code. Cả hai cần đọc được
HIỆN TRẠNG trong vài phút, và tra được LỊCH SỬ khi cần ngữ cảnh một quyết định.

## 1. Cái gì ở đâu

| File | Chứa | Không chứa |
| --- | --- | --- |
| `architecture.md` | Mục tiêu, stack, schema hiện hành, luồng nghiệp vụ, cấu trúc thư mục, bảng tra QUY ĐỊNH CHUNG, chỉ mục sang lịch sử | Diễn biến sửa lỗi từng ngày |
| `docs/lich-su-thay-doi.md` | Mỗi lần sửa/tính năng: yêu cầu, nguyên nhân, đã sửa gì, kiểm chứng ra sao. Đánh số mục tăng dần, giữ nguyên số cũ | Quy định đang hiệu lực mà không có dòng tóm tắt trong `architecture.md` |
| `CLAUDE.md` | Nguyên tắc/quy trình làm việc cấp cao, mục harness (điều kiện gọi + bảng lịch sử thay đổi) | Chi tiết kỹ thuật, danh sách agent/skill |

Số mục là ĐỊNH DANH VĨNH VIỄN. Code đang có hơn 100 trích dẫn dạng
"architecture.md mục N". Không đánh số lại. Mục mới lấy số lớn nhất hiện có + 1
(`grep -oE "^## [0-9]+" docs/lich-su-thay-doi.md | tail -1`).

Khi trích dẫn trong code mới, viết "docs/lich-su-thay-doi.md mục N". Trích dẫn
cũ "architecture.md mục N" vẫn hợp lệ: `architecture.md` có ghi chú chỉ đường
sang file lịch sử với cùng số mục.

## 2. Mẫu mục lịch sử

```markdown
## {N}. {Tiêu đề nêu đúng vấn đề} ({YYYY-MM-DD})

- **Yêu cầu / vấn đề**: {người dùng báo gì, hoặc rà soát phát hiện gì — trích nguyên văn nếu là lời người dùng}
- **Nguyên nhân**: {nguyên nhân gốc, không chỉ triệu chứng}
- **Đã sửa**: {file → thay đổi; mỗi file 1 dòng}
- **Kiểm chứng**: {lệnh đã chạy + kết quả; cái gì chưa kiểm được và cần người dùng thử}
- **Còn lại / đề xuất**: {nếu có}
```

Nếu thay đổi tạo ra hoặc sửa một QUY ĐỊNH CHUNG, thêm/sửa 1 dòng trong bảng
"Quy định chung" của `architecture.md` trỏ tới mục mới.

## 3. Tổ chức lại tài liệu (di chuyển nội dung)

Nguyên tắc: DI CHUYỂN, KHÔNG XÓA, KHÔNG VIẾT LẠI nội dung lịch sử. Viết lại
lịch sử bằng tóm tắt sẽ mất chi tiết thực địa (tên port, tên thiết bị, ca lỗi)
mà người dùng đã ghi lại có chủ đích.

1. Ghi lại commit gốc trước khi di chuyển: `git rev-parse HEAD`.
2. Di chuyển khối văn bản nguyên văn bằng script (sed/awk theo số dòng), không gõ lại bằng tay.
3. Phần tóm tắt mới (vd bảng quy định chung, schema hiện hành) là văn bản MỚI thêm vào, được phép.
4. Chạy kiểm chứng — mọi dòng không trống của bản cũ phải còn trong tập tài liệu mới:

```bash
node .claude/skills/hskt-docs/scripts/check-moved.mjs <commit-gốc> architecture.md
```

Script in số dòng bị mất (phải là 0) và liệt kê dòng mất nếu có.

## 4. Sau mỗi nhóm sửa
1. Đọc `_workspace/03_implementer_{nhom}.md` và `_workspace/04_qa_{nhom}.md`. Ghi theo QA (cái đã kiểm chứng).
2. Thêm 1 mục lịch sử theo mẫu.
3. Nếu đổi kiến trúc/quy ước, cập nhật đoạn tương ứng trong `architecture.md`.
4. Ghi biên bản `_workspace/05_doc-keeper_{nhom}.md`: mục số mấy, file nào đã sửa.

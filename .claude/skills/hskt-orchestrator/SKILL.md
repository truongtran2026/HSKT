---
name: hskt-orchestrator
description: "Điều phối đội agent HSKT (hskt-auditor, hskt-implementer, hskt-qa, hskt-doc-keeper) để rà soát, tối ưu, sửa lỗi và ghi tài liệu cho web app hồ sơ ODF trạm ADN1 (Next.js + Supabase). Dùng khi người dùng yêu cầu: 'tối ưu dự án', 'rà soát và sửa bất cập', 'build lại / làm mới dự án', 'kiểm tra toàn bộ code', 'dọn dẹp code HSKT', 'chạy harness'. Dùng cả cho yêu cầu tiếp nối: 'chạy lại', 'làm tiếp nhóm sửa còn lại', 'chỉ rà lại phần bảo mật', 'áp dụng các đề xuất đã duyệt', 'sửa lại theo phản hồi', 'cập nhật kết quả lần trước'. Không dùng cho một thay đổi nhỏ đơn lẻ người dùng đã chỉ rõ (sửa trực tiếp theo hskt-coding-rules) hay câu hỏi đơn thuần."
---

# Điều phối HSKT — rà soát → phân loại → sửa → QA → tài liệu

## Thực thi: hỗn hợp

| Giai đoạn | Chế độ | Vì sao |
| --- | --- | --- |
| 0. Kiểm tra bối cảnh | Agent chính tự làm | Cần quyết định thư mục, nhánh git, chạy mới hay chạy tiếp. |
| 1. Rà soát | Ủy quyền subagent, song song | 5 khía cạnh độc lập, chỉ cần nhận kết quả một lần. |
| 2. Phân loại | Agent chính tự làm | Cần cái nhìn toàn cục để gộp trùng, chia nhóm không chồng file, và quyết định cái gì phải hỏi người dùng. |
| 3–4. Sửa + QA | Ủy quyền subagent theo cặp tạo–kiểm | Mỗi nhóm: implementer sửa, QA kiểm, tối đa 2 vòng sửa lại. |
| 5. Commit | Agent chính tự làm | Mỗi commit = 1 nhóm đã QA đạt, dễ hoàn tác riêng. |
| 6. Tài liệu | Ủy quyền subagent | Việc theo mẫu, sau khi biết chắc cái gì đã đạt. |
| 7. Báo cáo | Agent chính tự làm | |

## Đội agent

| Agent | File định nghĩa | Model | Skill dùng |
| --- | --- | --- | --- |
| hskt-auditor | `.claude/agents/hskt-auditor.md` | opus | hskt-audit |
| hskt-implementer | `.claude/agents/hskt-implementer.md` | opus | hskt-coding-rules |
| hskt-qa | `.claude/agents/hskt-qa.md` | sonnet | hskt-verify |
| hskt-doc-keeper | `.claude/agents/hskt-doc-keeper.md` | sonnet | hskt-docs |

**Gọi agent:** `Agent(subagent_type: "hskt-auditor", ...)`. Nếu phiên hiện tại
không nạp được loại agent tùy chỉnh (vd VS Code mở nhầm thư mục khác, nên
`.claude/agents/` của dự án không được nạp), dùng `subagent_type:
"general-purpose"`, truyền `model` theo bảng trên, và mở đầu prompt bằng: "Bạn
đóng vai agent định nghĩa tại `<gốc dự án>/.claude/agents/<tên>.md` — đọc file
đó và skill nó chỉ định trước khi làm."

## Dữ liệu trung gian

Tất cả nằm trong `_workspace/` ở gốc dự án (đã được `.gitignore`):

| File | Ai ghi | Nội dung |
| --- | --- | --- |
| `00_boi-canh.md` | chính | Thư mục, commit gốc, nhánh, số liệu nền (tsc, build sizes) |
| `01_auditor_{khia-canh}.md` | auditor | Phát hiện theo định dạng hskt-audit |
| `02_triage.md` | chính | Bảng phân loại A/B/C + các nhóm sửa |
| `03_implementer_{nhom}.md` | implementer | Biên bản sửa |
| `04_qa_{nhom}.md` | qa | Biên bản QA |
| `05_doc-keeper_{nhom}.md` | doc-keeper | Mục tài liệu đã ghi |
| `06_bao-cao.md` | chính | Báo cáo cuối cho người dùng |
| `verify/` | verify.sh | Log từng bước kiểm tra |

## Giai đoạn 0 — Kiểm tra bối cảnh

1. **Thư mục đúng:** thư mục làm việc chính là thư mục OneDrive ghi trong `CLAUDE.md` (mục "Môi trường làm việc"). Nếu phiên đang mở ở thư mục cũ (vd `H:\CLAUDE_CODE\HSKT`), so `git log -1` hai nơi. Làm việc ở nơi có lịch sử mới nhất khớp `origin`, dùng đường dẫn tuyệt đối, và báo người dùng.
2. `git status` sạch chưa, rồi `git pull` theo quy trình trong `CLAUDE.md`. Working tree bẩn → không pull, báo người dùng.
3. Tạo nhánh làm việc `harness/toi-uu-{YYYY-MM-DD}` (không làm thẳng trên `main`, vì `main` có thể đang được Vercel deploy production).
4. Xác định kiểu chạy:
   - Không có `_workspace/` → chạy mới từ giai đoạn 1.
   - Có `_workspace/` và người dùng yêu cầu làm tiếp/sửa một phần → đọc `02_triage.md`, chỉ chạy các nhóm/giai đoạn được yêu cầu.
   - Có `_workspace/` nhưng là yêu cầu rà soát mới → đổi tên thành `_workspace_{YYYY-MM-DD}/` rồi chạy mới.
   - Người dùng duyệt đề xuất loại B → chuyển các mục đó thành nhóm sửa mới, chạy từ giai đoạn 3.
5. Ghi số liệu nền vào `00_boi-canh.md`: commit gốc, kết quả `bash .claude/skills/hskt-verify/scripts/verify.sh` (có build để lấy kích thước trang).

## Giai đoạn 1 — Rà soát song song

Gọi 5 auditor trong CÙNG MỘT tin nhắn (chạy nền song song), mỗi agent một khía cạnh:

| Khía cạnh | Mã | File kết quả |
| --- | --- | --- |
| Bảo mật & phân quyền | BM | `_workspace/01_auditor_bao-mat.md` |
| Đúng đắn dữ liệu | DL | `_workspace/01_auditor_du-lieu.md` |
| Hiệu năng | HN | `_workspace/01_auditor_hieu-nang.md` |
| Khả năng bảo trì | BT | `_workspace/01_auditor_bao-tri.md` |
| Công cụ & tài liệu | CC | `_workspace/01_auditor_cong-cu-tai-lieu.md` |

Prompt mỗi auditor gồm: gốc dự án (đường dẫn tuyệt đối), khía cạnh + mã, file
kết quả, số liệu nền từ `00_boi-canh.md` để khỏi chạy lại build. Người dùng chỉ
yêu cầu một khía cạnh → chỉ gọi auditor đó.

Đợi đủ thông báo hoàn tất. Không tự rà lại phần đã giao.

## Giai đoạn 2 — Phân loại (triage)

1. Đọc 5 file kết quả. Gộp phát hiện trùng nguyên nhân giữa các khía cạnh.
2. **Tự kiểm chứng** mọi phát hiện mức `nghiêm trọng`/`cao` và mọi phát hiện độ tin cậy `thấp` định đưa vào sửa: mở đúng file:dòng xem có thật không. Phát hiện sai → loại, ghi lý do.
3. Phân loại:
   - **A — Sửa ngay:** không đổi schema/RLS, không chạy script ghi dữ liệu, không đổi hành vi UI mà người dùng đã quen, kiểm chứng được bằng tsc/test/build.
   - **B — Đề xuất chờ duyệt:** đổi schema/RLS/hàm Postgres, chạy script sửa dữ liệu, đổi nguồn phụ thuộc, tách component lớn, đổi hành vi người dùng thấy được. Ghi kèm SQL/kế hoạch cụ thể.
   - **C — Ghi nhận:** đúng nhưng chưa đáng làm lúc này, hoặc là quyết định đã chốt.
4. Chia mục A thành **nhóm sửa** `G1, G2, ...`. Mỗi nhóm có danh sách file được phép sửa. Hai nhóm chạy song song chỉ khi tập file không giao nhau và không cùng sửa `package.json`/`package-lock.json`. Nhóm thêm hạ tầng (lint, test) xếp trước, vì nhóm sau dùng được ngay.
5. Ghi `_workspace/02_triage.md`: bảng mọi phát hiện → A/B/C + lý do, rồi danh sách nhóm sửa (mã, mục tiêu, phát hiện, file được phép, thứ tự/song song).

## Giai đoạn 3–4 — Sửa và QA từng nhóm

Với mỗi nhóm (song song nếu được phép theo bước 2.4):

1. Gọi `hskt-implementer` với: gốc dự án, mã nhóm, đường dẫn `02_triage.md`.
2. Khi xong, gọi `hskt-qa` với mã nhóm. QA chạy ngay sau từng nhóm, không đợi xong hết.
3. QA `KHÔNG ĐẠT` → gọi lại implementer kèm `04_qa_{nhom}.md`, rồi QA lại. Tối đa 2 vòng sửa lại.
4. Vẫn không đạt sau 2 vòng → hoàn tác thay đổi của nhóm (`git checkout -- <file của nhóm>`, `git clean` file mới của nhóm), chuyển các mục sang B kèm ghi chú, tiếp tục nhóm khác.
5. Nhóm chạy song song cùng chạm working tree. Chạy QA của một nhóm khi nhóm song song kia đã xong, để `tsc`/build phản ánh trạng thái ổn định.

## Giai đoạn 5 — Commit

Sau khi QA nhóm đạt: tự xem lại `git diff` của nhóm (chú ý các mục QA ghi
`KHÔNG KIỂM ĐƯỢC`), rồi commit RIÊNG từng nhóm trên nhánh làm việc. Tiêu đề
commit theo thói quen repo (tiếng Việt không dấu, tiền tố `fix:`/`feat:`/`chore:`/`docs:`/`perf:`).
Commit thêm `.claude/` (harness) nếu có thay đổi. Push nhánh làm việc lên
`origin` theo quy trình `CLAUDE.md` (push sau khi xong). Không merge vào `main`
— để người dùng xem và tự merge.

## Giai đoạn 6 — Tài liệu

Gọi `hskt-doc-keeper` một lần cho tất cả nhóm đã đạt, kèm danh sách mã nhóm.
Nếu triage có nhóm tổ chức lại tài liệu, giao nhóm đó cho doc-keeper thay vì
implementer, và bắt buộc chạy `check-moved.mjs` (skill hskt-docs). Commit tài
liệu riêng.

## Giai đoạn 7 — Báo cáo

Ghi `_workspace/06_bao-cao.md` và trả lời người dùng (tiếng Việt, ngắn):
1. Đã sửa gì (theo nhóm, mỗi nhóm 1–2 câu), kết quả kiểm tra trước/sau (bảng).
2. Cần người dùng tự thử trên trình duyệt (từ các mục `KHÔNG KIỂM ĐƯỢC`).
3. Đề xuất chờ duyệt (loại B), mỗi mục 1–2 câu + mức độ.
4. Nhánh git và cách merge.

## Xử lý lỗi

- Agent lỗi/không trả kết quả: gọi lại 1 lần. Vẫn lỗi → tiếp tục không có kết quả đó và ghi rõ trong báo cáo cuối.
- Lỗi lặp lại không do code (hết hạn mức sử dụng, hết hạn đăng nhập, bị từ chối quyền): không gọi lại. Mở file kết quả dở dang xem thực tế đã làm tới đâu, ghi phần thiếu vào `_workspace/`, báo người dùng (kèm giờ hạn mức mở lại nếu có).
- Khi agent chính tự lấp chỗ trống của agent dừng giữa chừng: chỉ ghi sự thật đã tự kiểm chứng. Không đoán thay phán đoán của agent.
- Quá nửa số auditor lỗi: dừng ở giai đoạn 1, báo người dùng.
- OneDrive khóa file (`EPERM`/`EBUSY`) khi build: thử lại 1 lần sau vài giây. Vẫn lỗi → `KHÔNG KIỂM ĐƯỢC`, nhắc người dùng tạm dừng đồng bộ OneDrive.
- Phát hiện nghi mâu thuẫn với quyết định trong `CLAUDE.md`: giữ quyết định, đưa phát hiện vào C, nêu trong báo cáo.

## Kịch bản thử

**Bình thường:** "Rà soát và tối ưu lại dự án". Giai đoạn 0 tạo nhánh, ghi số
liệu nền. 5 auditor ra khoảng 30–60 phát hiện. Triage ra 4–6 nhóm A và một danh
sách B. Mỗi nhóm qua QA trong ≤ 2 vòng, có commit riêng. Doc-keeper ghi mục lịch
sử mới. Báo cáo có bảng trước/sau và danh sách B.

**Lỗi:** QA nhóm G3 không đạt 2 vòng vì build lỗi kiểu ở file ngoài phạm vi.
Orchestrator hoàn tác G3, chuyển mục sang B với ghi chú "cần mở rộng phạm vi file",
các nhóm khác vẫn commit bình thường. Báo cáo nêu rõ G3 bị hoàn tác và vì sao.

**Chạy tiếp:** "Áp dụng đề xuất B-03 và B-05 đã duyệt". Giai đoạn 0 thấy
`_workspace/02_triage.md`, tạo nhóm mới `G7` từ B-03, B-05, chạy giai đoạn 3–7 cho
riêng G7.

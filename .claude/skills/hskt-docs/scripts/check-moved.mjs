#!/usr/bin/env node
// Kiểm chứng "di chuyển, không xóa" khi tổ chức lại tài liệu HSKT.
//
// Tại sao cần: tài liệu của dự án là ghi chép thực địa của trạm ADN1 (tên
// port, thiết bị, ca lỗi cụ thể). Khi tách architecture.md thành nhiều file,
// chỉ cần lỡ tay xóa 1 đoạn là mất mà không ai để ý. Script này so sánh bản
// cũ (lấy từ git) với TẬP tài liệu mới (architecture.md + docs/**/*.md) theo
// từng dòng không trống — mọi dòng cũ phải còn đủ số lần xuất hiện.
//
// Cách dùng:
//   node .claude/skills/hskt-docs/scripts/check-moved.mjs <git-ref> [file-cũ...]
//   vd: node .claude/skills/hskt-docs/scripts/check-moved.mjs HEAD architecture.md
//
// Thoát mã 0 nếu không mất dòng nào, 1 nếu có.

import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join } from "node:path";

const [ref, ...oldFiles] = process.argv.slice(2);
if (!ref || oldFiles.length === 0) {
  console.error("Cách dùng: check-moved.mjs <git-ref> <file-cũ> [file-cũ...]");
  process.exit(2);
}

// So khớp theo dòng đã cắt khoảng trắng 2 đầu: di chuyển có thể đổi thụt lề
// (vd đưa mục con thành mục cấp 2) mà nội dung không đổi.
const norm = (line) => line.trim();

function countLines(text, counter) {
  for (const raw of text.split(/\r?\n/)) {
    const line = norm(raw);
    if (line) counter.set(line, (counter.get(line) ?? 0) + 1);
  }
}

const oldCount = new Map();
for (const f of oldFiles) {
  const text = execFileSync("git", ["show", `${ref}:${f}`], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  countLines(text, oldCount);
}

function walk(dir, out) {
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (name.endsWith(".md")) out.push(p);
  }
}
const newFiles = ["architecture.md"];
walk("docs", newFiles);

const newCount = new Map();
for (const f of newFiles) {
  if (existsSync(f)) countLines(readFileSync(f, "utf8"), newCount);
}

const missing = [];
for (const [line, n] of oldCount) {
  const have = newCount.get(line) ?? 0;
  if (have < n) missing.push({ line, thieu: n - have });
}

const totalOld = [...oldCount.values()].reduce((a, b) => a + b, 0);
console.log(`Bản cũ (${ref}): ${totalOld} dòng không trống từ ${oldFiles.join(", ")}`);
console.log(`Tập mới: ${newFiles.join(", ")}`);
console.log(`Số dòng bị mất: ${missing.reduce((a, m) => a + m.thieu, 0)}`);
for (const m of missing.slice(0, 50)) {
  console.log(`  - (thiếu ${m.thieu}) ${m.line.slice(0, 160)}`);
}
if (missing.length > 50) console.log(`  ... và ${missing.length - 50} dòng khác`);
process.exit(missing.length === 0 ? 0 : 1);

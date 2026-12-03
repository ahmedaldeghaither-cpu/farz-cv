import React, { useCallback, useEffect, useState } from "react";
import {
  ALL_NATIONALITIES,
  CANDIDATE_STATUSES,
  DEFAULT_WEIGHTS,
  NATIONALITIES,
  nationalityLabel,
  statusLabel,
  WEIGHT_LABELS,
  type Weights,
} from "../shared/constants";
import { apiFetch, getStaffToken, logoutIdentity } from "./api";
import type { SessionData } from "./App";

function formatSaudiWhatsAppPhone(rawPhone: string): string {
  const digits = (rawPhone || "").replace(/\D/g, "");
  if (digits.startsWith("00966")) return digits.slice(2);
  if (digits.startsWith("966")) return digits;
  if (digits.startsWith("05") && digits.length === 10) return "966" + digits.slice(1);
  if (digits.startsWith("5") && digits.length === 9) return "966" + digits;
  return digits;
}

function escapeCsvCell(val: unknown): string {
  const str = String(val ?? "").replace(/\r?\n/g, " | ");
  return `"${str.replace(/"/g, '""')}"`;
}

function escapeHtml(val: unknown): string {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// استخراج بيانات موعد المقابلة واسم المُقابِل المخزنة في سجل ملاحظات المرشح
interface ParsedInterview {
  date: string;
  time: string;
  location: string;
  floor: string;
  interviewer: string;
}

function parseInterviewSchedule(notes: string | null | undefined): ParsedInterview | null {
  if (!notes) return null;
  const lines = notes.split(/\r?\n/).reverse();
  for (const line of lines) {
    if (line.includes("دعوة مقابلة") || line.includes("موعد مقابلة")) {
      const dateMatch = line.match(/التاريخ\s*([^\s|]+)/);
      const timeMatch = line.match(/الساعة\s*([^|]+)/);
      const locMatch = line.match(/المقر:\s*([^|]+)/);
      const floorMatch = line.match(/الدور:\s*([^|]+)/);
      const interviewerMatch = line.match(/المُقابِل:\s*([^|]+)/);
      if (dateMatch || timeMatch) {
        return {
          date: (dateMatch?.[1] || "غير محدد").trim(),
          time: (timeMatch?.[1] || "غير محدد").trim(),
          location: (locMatch?.[1] || "مقر الشركة").trim(),
          floor: (floorMatch?.[1] || "").trim(),
          interviewer: (interviewerMatch?.[1] || "فريق التوظيف").trim(),
        };
      }
    }
  }
  return null;
}

function downloadJobExcelReport(job: any, candidates: any[], companyName: string) {
  const sorted = [...candidates].sort((a, b) => (b.matchScore ?? -1) - (a.matchScore ?? -1));

  const headers = [
    "الترتيب",
    "الاسم الكامل",
    "رقم الجوال",
    "البريد الإلكتروني",
    "الجنسية",
    "حالة الطلب",
    "نسبة التطابق (%)",
    "سنوات الخبرة",
    "المؤهل العلمي",
    "المسمى الوظيفي الحالي",
    "المهارات المتوفرة",
    "المهارات المفقودة",
    "أبرز نقاط القوة",
    "أبرز نقاط الضعف / الملاحظات",
    "ملاحظات فريق التوظيف",
  ];

  const rows = sorted.map((c, index) => [
    index + 1,
    c.fullName,
    c.phone,
    c.email,
    nationalityLabel(c.nationality),
    statusLabel(c.status),
    c.analysisStatus === "done" ? `${c.matchScore ?? 0}%` : "قيد التحليل",
    c.yearsExperience != null ? `${c.yearsExperience} سنوات` : "غير محدد",
    c.educationSummary || "—",
    c.currentTitle || "—",
    (c.matchedSkills || []).join("، "),
    (c.missingSkills || []).join("، "),
    (c.strengths || []).join(" | "),
    (c.redFlags || []).join(" | "),
    c.notes || "",
  ]);

  const csvContent =
    "\uFEFF" +
    [headers, ...rows]
      .map((row) => row.map(escapeCsvCell).join(";"))
      .join("\r\n");

  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  const safeJobTitle = (job.title || "وظيفة").replace(/[\\/:*?"<>|]/g, "-");
  const dateStr = new Date().toISOString().slice(0, 10);
  link.href = url;
  link.download = `تقرير-متقدمين-${safeJobTitle}-${companyName || "فرز"}-${dateStr}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

// تصدير جدول مواعيد المقابلات إلى Excel
function downloadInterviewsExcel(items: any[], companyName: string) {
  const headers = [
    "م",
    "اسم المرشح",
    "الوظيفة",
    "قوة مطابقة CV (%)",
    "البريد الإلكتروني",
    "رقم الجوال",
    "تاريخ المقابلة",
    "الوقت / الساعة",
    "مقر المقابلة",
    "المُقابِل (مرسل الدعوة)",
  ];

  const rows = items.map((item, idx) => [
    idx + 1,
    item.candidate.fullName,
    item.job.title,
    item.candidate.analysisStatus === "done" ? `${item.candidate.matchScore ?? 0}%` : "—",
    item.candidate.email,
    item.candidate.phone,
    item.schedule?.date || "مجدولة (بدون تاريخ)",
    item.schedule?.time || "—",
    item.schedule ? `${item.schedule.location}${item.schedule.floor ? ` - ${item.schedule.floor}` : ""}` : "—",
    item.schedule?.interviewer || "فريق التوظيف",
  ]);

  const csvContent =
    "\uFEFF" +
    [headers, ...rows]
      .map((row) => row.map(escapeCsvCell).join(";"))
      .join("\r\n");

  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  const dateStr = new Date().toISOString().slice(0, 10);
  link.href = url;
  link.download = `جدول-مواعيد-المقابلات-${companyName || "فرز"}-${dateStr}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

// تصدير جدول مواعيد المقابلات كملف PDF احترافي للطباعة أو الحفظ
function openInterviewsSchedulePdf(items: any[], companyName: string) {
  const reportWindow = window.open("", "_blank", "width=1050,height=850");
  if (!reportWindow) return;

  const dateStr = new Date().toLocaleDateString("ar-SA", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });

  const rowsHtml = items
    .map(({ job, candidate, schedule }, idx) => {
      const score = candidate.matchScore ?? 0;
      const scoreColor = score >= 75 ? "#15803d" : score >= 50 ? "#b45309" : "#b91c1c";
      const timeDetails = schedule
        ? `<strong>${escapeHtml(schedule.date)}</strong> · الساعة ${escapeHtml(schedule.time)}<br/><span style="color:#64748b;font-size:12px;">${escapeHtml(schedule.location)}${schedule.floor ? ` (${escapeHtml(schedule.floor)})` : ""}</span>`
        : `<span style="color:#b45309;">مدعو للمقابلة</span>`;

      return `
        <tr>
          <td style="text-align:center;font-weight:bold;">${idx + 1}</td>
          <td>
            <strong>${escapeHtml(candidate.fullName)}</strong>
            <div style="color:#64748b;font-size:12px;" dir="ltr">${escapeHtml(candidate.phone)}</div>
          </td>
          <td>${escapeHtml(job.title)}</td>
          <td style="text-align:center;font-weight:800;color:${scoreColor};">
            ${candidate.analysisStatus === "done" ? `${score}%` : "—"}
          </td>
          <td dir="ltr" style="text-align:right;">${escapeHtml(candidate.email)}</td>
          <td>${timeDetails}</td>
          <td><strong>${escapeHtml(schedule?.interviewer || "فريق التوظيف")}</strong></td>
        </tr>`;
    })
    .join("");

  const html = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <title>جدول مواعيد المقابلات الشخصية - ${escapeHtml(companyName || "فرز")}</title>
  <style>
    body {
      font-family: 'Segoe UI', Tahoma, Arial, sans-serif;
      color: #1e293b;
      background: #fff;
      margin: 0;
      padding: 28px 36px;
      line-height: 1.55;
    }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      border-bottom: 2px solid #0f172a;
      padding-bottom: 14px;
      margin-bottom: 20px;
    }
    .header h1 { margin: 0; font-size: 21px; color: #0f172a; }
    .meta { text-align: left; font-size: 13px; color: #475569; }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 13px;
    }
    th, td {
      border: 1px solid #cbd5e1;
      padding: 10px 10px;
      text-align: right;
      vertical-align: middle;
    }
    th {
      background: #f1f5f9;
      color: #0f172a;
      font-weight: 700;
    }
    tr:nth-child(even) td { background: #f8fafc; }
    .footer {
      margin-top: 26px;
      padding-top: 10px;
      border-top: 1px solid #e2e8f0;
      font-size: 12px;
      color: #64748b;
      display: flex;
      justify-content: space-between;
    }
    @media print {
      .no-print { display: none; }
      body { padding: 12px 18px; }
    }
  </style>
</head>
<body>
  <div class="no-print" style="margin-bottom:16px;text-align:left;">
    <button onclick="window.print()" style="background:#2563eb;color:#fff;border:none;padding:10px 18px;border-radius:8px;cursor:pointer;font-weight:bold;">
      🖨️ طباعة / حفظ كملف PDF
    </button>
  </div>

  <div class="header">
    <div>
      <h1>جدول مواعيد المقابلات الشخصية</h1>
      <div style="color:#64748b;font-size:13px;">${escapeHtml(companyName || "منصة فرز")} · إجمالي المقابلات المجدولة: <strong>${items.length}</strong></div>
    </div>
    <div class="meta">
      <div>تاريخ الإصدار: ${escapeHtml(dateStr)}</div>
    </div>
  </div>

  <table>
    <thead>
      <tr>
        <th style="width:36px;text-align:center;">#</th>
        <th>اسم المرشح</th>
        <th>الوظيفة</th>
        <th style="text-align:center;">تطابق CV</th>
        <th>البريد الإلكتروني</th>
        <th>موعد المقابلة والمقر</th>
        <th>المُقابِل (المسؤول)</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml}
    </tbody>
  </table>

  <div class="footer">
    <span>نظام فرز السير الذاتية وإدارة المقابلات</span>
    <span>سري — للاستخدام الداخلي لفريق التوظيف</span>
  </div>
</body>
</html>`;

  reportWindow.document.open();
  reportWindow.document.write(html);
  reportWindow.document.close();
}

function openCandidatePdfReport(job: any, candidate: any, companyName: string) {
  const reportWindow = window.open("", "_blank", "width=900,height=850");
  if (!reportWindow) return;

  const dateStr = new Date().toLocaleDateString("ar-SA", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });

  const strengthsHtml = (candidate.strengths || []).length
    ? `<ul>${candidate.strengths.map((s: string) => `<li>${escapeHtml(s)}</li>`).join("")}</ul>`
    : `<p class="muted">لا توجد نقاط قوة مسجلة.</p>`;

  const redFlagsHtml = (candidate.redFlags || []).length
    ? `<ul>${candidate.redFlags.map((r: string) => `<li>${escapeHtml(r)}</li>`).join("")}</ul>`
    : `<p class="muted">لا توجد ملاحظات سلبية جوهرية.</p>`;

  const matchedSkillsHtml = (candidate.matchedSkills || []).length
    ? candidate.matchedSkills.map((s: string) => `<span class="tag tag-green">${escapeHtml(s)}</span>`).join(" ")
    : `<span class="muted">—</span>`;

  const missingSkillsHtml = (candidate.missingSkills || []).length
    ? candidate.missingSkills.map((s: string) => `<span class="tag tag-red">${escapeHtml(s)}</span>`).join(" ")
    : `<span class="muted">لا يوجد</span>`;

  const questionsHtml = (candidate.interviewQuestions || []).length
    ? `<div class="section">
        <h3>أسئلة المقابلة المقترحة</h3>
        ${candidate.interviewQuestions
          .map(
            (q: any, idx: number) => `
          <div class="q-box">
            <div><strong>${idx + 1}.${escapeHtml(q.question)}</strong></div>
            <div class="muted" style="font-size:12px;margin-top:4px;">الهدف: ${escapeHtml(q.purpose)}</div>
          </div>`
          )
          .join("")}
      </div>`
    : "";

  const html = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <title>تقرير تقييم مرشح - ${escapeHtml(candidate.fullName)}</title>
  <style>
    body {
      font-family: 'Segoe UI', Tahoma, Arial, sans-serif;
      color: #1e293b;
      background: #fff;
      margin: 0;
      padding: 32px 40px;
      line-height: 1.65;
    }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      border-bottom: 2px solid #0f172a;
      padding-bottom: 16px;
      margin-bottom: 24px;
    }
    .header h1 { margin: 0; font-size: 22px; color: #0f172a; }
    .header .meta { text-align: left; font-size: 13px; color: #475569; }
    .score-banner {
      display: flex;
      justify-content: space-between;
      align-items: center;
      background: #f8fafc;
      border: 1px solid #cbd5e1;
      border-radius: 10px;
      padding: 16px 20px;
      margin-bottom: 20px;
    }
    .score-num {
      font-size: 28px;
      font-weight: 800;
      color: ${(candidate.matchScore ?? 0) >= 75 ? "#15803d" : (candidate.matchScore ?? 0) >= 50 ? "#b45309" : "#b91c1c"};
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 12px;
      margin-bottom: 20px;
    }
    .info-card {
      border: 1px solid #e2e8f0;
      border-radius: 8px;
      padding: 10px 14px;
      font-size: 14px;
    }
    .info-card span { color: #64748b; display: block; font-size: 12px; }
    .section { margin-bottom: 20px; }
    .section h3 {
      margin: 0 0 8px;
      font-size: 16px;
      color: #0f172a;
      border-right: 4px solid #2563eb;
      padding-right: 10px;
    }
    ul { margin: 6px 0; padding-right: 22px; }
    li { margin-bottom: 5px; font-size: 14px; }
    .tag {
      display: inline-block;
      padding: 3px 10px;
      border-radius: 999px;
      font-size: 12px;
      margin: 2px 0 2px 6px;
      font-weight: 600;
    }
    .tag-green { background: #dcfce7; color: #166534; }
    .tag-red { background: #fee2e2; color: #991b1b; }
    .q-box {
      border: 1px solid #e2e8f0;
      border-radius: 8px;
      padding: 10px 14px;
      margin-bottom: 8px;
      background: #fafafa;
    }
    .muted { color: #64748b; }
    .footer {
      margin-top: 32px;
      padding-top: 12px;
      border-top: 1px solid #e2e8f0;
      font-size: 12px;
      color: #64748b;
      display: flex;
      justify-content: space-between;
    }
    @media print {
      .no-print { display: none; }
      body { padding: 16px 24px; }
    }
  </style>
</head>
<body>
  <div class="no-print" style="margin-bottom:16px;text-align:left;">
    <button onclick="window.print()" style="background:#2563eb;color:#fff;border:none;padding:10px 18px;border-radius:8px;cursor:pointer;font-weight:bold;">
      🖨️ طباعة / حفظ كملف PDF
    </button>
  </div>

  <div class="header">
    <div>
      <h1>بطاقة تقييم مرشح للتوظيف</h1>
      <div class="muted">${escapeHtml(companyName || "منصة فرز")} · الوظيفة: <strong>${escapeHtml(job.title)}</strong></div>
    </div>
    <div class="meta">
      <div>تاريخ التقرير: ${escapeHtml(dateStr)}</div>
      <div>حالة الطلب: <strong>${escapeHtml(statusLabel(candidate.status))}</strong></div>
    </div>
  </div>

  <div class="score-banner">
    <div>
      <div style="font-size:18px;font-weight:700;">${escapeHtml(candidate.fullName)}</div>
      <div class="muted" style="font-size:13px;">${escapeHtml(candidate.currentTitle || job.title)}</div>
    </div>
    <div style="text-align:left;">
      <div class="muted" style="font-size:12px;">نسبة التطابق الكلية</div>
      <div class="score-num">${candidate.matchScore ?? 0}%</div>
    </div>
  </div>

  <div class="grid">
    <div class="info-card"><span>رقم الجوال</span><strong dir="ltr">${escapeHtml(candidate.phone)}</strong></div>
    <div class="info-card"><span>البريد الإلكتروني</span><strong>${escapeHtml(candidate.email)}</strong></div>
    <div class="info-card"><span>الجنسية</span><strong>${escapeHtml(nationalityLabel(candidate.nationality))}</strong></div>
    <div class="info-card"><span>الخبرة والمؤهل</span><strong>${candidate.yearsExperience != null ? `${candidate.yearsExperience} سنوات خبرة` : "غير محدد"} · ${escapeHtml(candidate.educationSummary || "—")}</strong></div>
  </div>

  <div class="section">
    <h3>ملخص التقييم الآلي</h3>
    <p style="margin:0;font-size:14px;background:#f8fafc;padding:12px;border-radius:8px;">${escapeHtml(candidate.summary || "—")}</p>
  </div>

  <div class="section">
    <h3>أبرز نقاط القوة</h3>
    ${strengthsHtml}
  </div>

  <div class="section">
    <h3 style="border-color:#dc2626;">أبرز نقاط الضعف والتنبيهات</h3>
    ${redFlagsHtml}
  </div>

  <div class="section">
    <h3>تحليل المهارات</h3>
    <div style="margin-bottom:8px;"><strong>المهارات المتوفرة:</strong> ${matchedSkillsHtml}</div>
    <div><strong>المهارات المفقودة:</strong> ${missingSkillsHtml}</div>
  </div>

  ${questionsHtml}

  ${
    candidate.notes
      ? `<div class="section"><h3>ملاحظ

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

// منع تكرار كلمة (شركة شركة ...) إذا كان اسم الشركة يبدأ بكلمة شركة أو مؤسسة
function formatCompanyDisplayTitle(companyName: string | null | undefined): string {
  const clean = (companyName || "").trim();
  if (!clean) return "الشركة";
  if (/^(شركة|شركه|مؤسسة|مؤسسه|مجموعة|مجموعه)\b/.test(clean)) {
    return clean;
  }
  return `شركة ${clean}`;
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

function isCandidateAccepted(c: any): boolean {
  if (c?.status === "hired" || c?.status === "accepted") return true;
  if (!c?.notes) return false;
  const lines = String(c.notes).split(/\r?\n/).reverse();
  for (const line of lines) {
    if (line.includes("[قرار: مقبول]") || line.includes("تم إشعار المرشح بالقبول")) return true;
    if (line.includes("[قرار: مرفوض]") || line.includes("تم إشعار المرشح بعدم القبول")) return false;
  }
  return false;
}

function isCandidateRejected(c: any): boolean {
  if (isCandidateAccepted(c)) return false;
  return c?.status === "rejected";
}

function getEffectiveStatusLabel(c: any): string {
  if (isCandidateAccepted(c)) return "مقبول";
  return statusLabel(c?.status);
}

function getCandidateNotificationStatus(notes: string | null | undefined): string {
  if (!notes) return "لم يُشعر بعد";
  const lines = notes.split(/\r?\n/).reverse();
  for (const line of lines) {
    if (line.includes("تم إشعار المرشح بالقبول")) return "تم الإشعار بالقبول (واتساب)";
    if (line.includes("تم إشعار المرشح بعدم القبول")) return "تم الإشعار بعدم القبول (واتساب)";
    if (line.includes("دعوة مقابلة") || line.includes("موعد مقابلة")) return "تمت الدعوة للمقابلة (واتساب)";
  }
  return "لم يُشعر بعد";
}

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
    "حالة إشعار المرشح (واتساب)",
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
    getEffectiveStatusLabel(c),
    getCandidateNotificationStatus(c.notes),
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

function downloadDecisionsExcel(items: Array<{ job: any; candidate: any }>, companyName: string) {
  const headers = [
    "م",
    "الاسم الكامل",
    "الوظيفة",
    "القرار",
    "حالة الإشعار (واتساب)",
    "نسبة التطابق (%)",
    "رقم الجوال",
    "البريد الإلكتروني",
    "الجنسية",
    "سجل القرار والملاحظات",
  ];

  const rows = items.map(({ job, candidate }, idx) => [
    idx + 1,
    candidate.fullName,
    job.title,
    isCandidateAccepted(candidate) ? "مقبول" : "مرفوض",
    getCandidateNotificationStatus(candidate.notes),
    candidate.analysisStatus === "done" ? `${candidate.matchScore ?? 0}%` : "—",
    candidate.phone,
    candidate.email,
    nationalityLabel(candidate.nationality),
    candidate.notes || "",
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
  link.download = `سجل-المقبولين-والمرفوضين-${companyName || "فرز"}-${dateStr}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function openDecisionsBoardPdf(
  items: Array<{ job: any; candidate: any }>,
  companyName: string,
  filterTitle: string,
) {
  const reportWindow = window.open("", "_blank", "width=1050,height=850");
  if (!reportWindow) return;

  const dateStr = new Date().toLocaleDateString("ar-SA", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });

  const acceptedCount = items.filter(({ candidate }) => isCandidateAccepted(candidate)).length;
  const rejectedCount = items.filter(({ candidate }) => isCandidateRejected(candidate)).length;

  const rowsHtml = items
    .map(({ job, candidate }, idx) => {
      const accepted = isCandidateAccepted(candidate);
      const score = candidate.matchScore ?? 0;
      const scoreColor = score >= 75 ? "#15803d" : score >= 50 ? "#b45309" : "#b91c1c";
      const notifStatus = getCandidateNotificationStatus(candidate.notes);

      return `
        <tr>
          <td style="text-align:center;font-weight:bold;">${idx + 1}</td>
          <td>
            <strong>${escapeHtml(candidate.fullName)}</strong>
            <div style="color:#64748b;font-size:12px;" dir="ltr">${escapeHtml(candidate.phone)}</div>
          </td>
          <td>${escapeHtml(job.title)}</td>
          <td>${escapeHtml(nationalityLabel(candidate.nationality))}</td>
          <td style="text-align:center;font-weight:800;color:${scoreColor};">
            ${candidate.analysisStatus === "done" ? `${score}%` : "—"}
          </td>
          <td style="text-align:center;">
            <span style="display:inline-block;padding:3px 10px;border-radius:999px;font-size:12px;font-weight:700;background:${accepted ? "#dcfce7" : "#fee2e2"};color:${accepted ? "#166534" : "#991b1b"};">
              ${accepted ? "مقبول" : "مرفوض"}
            </span>
          </td>
          <td>${escapeHtml(notifStatus)}</td>
        </tr>`;
    })
    .join("");

  const html = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <title>تقرير المقبولين والمرفوضين - ${escapeHtml(companyName || "فرز")}</title>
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
      margin-bottom: 18px;
    }
    .header h1 { margin: 0; font-size: 21px; color: #0f172a; }
    .meta { text-align: left; font-size: 13px; color: #475569; }
    .summary-bar {
      display: flex;
      gap: 16px;
      margin-bottom: 18px;
      background: #f8fafc;
      border: 1px solid #cbd5e1;
      border-radius: 10px;
      padding: 12px 16px;
      font-size: 14px;
    }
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
    <button onclick="window.print()" style="background:#0f766e;color:#fff;border:none;padding:10px 18px;border-radius:8px;cursor:pointer;font-weight:bold;">
      🖨️ طباعة / حفظ كملف PDF
    </button>
  </div>

  <div class="header">
    <div>
      <h1>سجل قرارات التوظيف (المقبولون والمرفوضون)</h1>
      <div style="color:#64748b;font-size:13px;">${escapeHtml(companyName || "منصة فرز")} · النطاق: <strong>${escapeHtml(filterTitle)}</strong></div>
    </div>
    <div class="meta">
      <div>تاريخ الإصدار: ${escapeHtml(dateStr)}</div>
    </div>
  </div>

  <div class="summary-bar">
    <div>إجمالي السجل: <strong>${items.length}</strong></div>
    <div>·</div>
    <div style="color:#15803d;">المقبولون: <strong>${acceptedCount}</strong></div>
    <div>·</div>
    <div style="color:#dc2626;">المرفوضون: <strong>${rejectedCount}</strong></div>
  </div>

  <table>
    <thead>
      <tr>
        <th style="width:36px;text-align:center;">#</th>
        <th>اسم المرشح</th>
        <th>الوظيفة</th>
        <th>الجنسية</th>
        <th style="text-align:center;">تطابق CV</th>
        <th style="text-align:center;">القرار النهائي</th>
        <th>حالة الإشعار (واتساب)</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml}
    </tbody>
  </table>

  <div class="footer">
    <span>نظام فرز السير الذاتية وإدارة التوظيف (FARZ)</span>
    <span>سري — خاص بمدير الموارد البشرية</span>
  </div>
</body>
</html>`;

  reportWindow.document.open();
  reportWindow.document.write(html);
  reportWindow.document.close();
}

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

  const notificationStatus = getCandidateNotificationStatus(candidate.notes);
  const effectiveStatus = getEffectiveStatusLabel(candidate);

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
            <div><strong>${idx + 1}. ${escapeHtml(q.question)}</strong></div>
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
      <div>حالة الطلب: <strong>${escapeHtml(effectiveStatus)}</strong></div>
      <div>حالة الإشعار: <strong>${escapeHtml(notificationStatus)}</strong></div>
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
      ? `<div class="section"><h3>ملاحظات وسجل إشعارات فريق التوظيف</h3><p style="margin:0;font-size:14px;white-space:pre-line;">${escapeHtml(candidate.notes)}</p></div>`
      : ""
  }

  <div class="footer">
    <span>تم إنشاء هذا التقرير آلياً عبر نظام فرز السير الذاتية</span>
    <span>سري — للاستخدام الداخلي لفريق التوظيف</span>
  </div>
</body>
</html>`;

  reportWindow.document.open();
  reportWindow.document.write(html);
  reportWindow.document.close();
}

function triggerDecisionWhatsApp(
  candidate: any,
  jobTitle: string,
  companyName: string,
  decision: "accepted" | "rejected",
) {
  const waPhone = formatSaudiWhatsAppPhone(candidate.phone);
  const orgTitle = formatCompanyDisplayTitle(companyName);

  const messageLines =
    decision === "accepted"
      ? [
          `السلام عليكم ورحمة الله وبركاته الأستاذ/ة *${candidate.fullName}*،`,
          `تحية طيبة من فريق التوظيف في *${orgTitle}*.`,
          ``,
          `🎉 يسرنا ويسعدنا تهنئتكم بـ *قبولكم* للانضمام إلى فريق عملنا في وظيفة *(${jobTitle})*.`,
          `سيتواصل معكم قسم الموارد البشرية قريباً لاستكمال إجراءات التعيين والمباشرة.`,
          ``,
          `نبارك لكم هذا التميز، ونتمنى لكم مسيرة مهنية حافلة بالنجاح معنا.`,
        ]
      : [
          `السلام عليكم ورحمة الله وبركاته الأستاذ/ة *${candidate.fullName}*،`,
          `تحية طيبة من فريق التوظيف في *${orgTitle}*.`,
          ``,
          `نشكركم جزيل الشكر على اهتمامكم بالانضمام إلينا وتقديمكم على وظيفة *(${jobTitle})*، ونقدّر وقتكم وجهدكم وخبراتكم القيمة.`,
          `نود إشعاركم بكل تقدير بأنه بعد دراسة جميع الطلبات والمفاضلة بين المرشحين، لم يتم اختياركم للمرحلة الحالية من التوظيف.`,
          ``,
          `يسعدنا الاحتفاظ بسيرتكم الذاتية في قاعدة بياناتنا للفرص الوظيفية المستقبلية المناسبة لمؤهلاتكم، متمنين لكم دوام التوفيق والنجاح.`,
        ];

  const text = encodeURIComponent(messageLines.join("\n"));
  const waUrl = `https://wa.me/${waPhone}?text=${text}`;
  window.open(waUrl, "_blank", "noopener,noreferrer");
}

function DecisionConfirmModal({
  candidate,
  jobTitle,
  decision,
  busy,
  onCancel,
  onConfirm,
}: {
  candidate: any;
  jobTitle: string;
  decision: "accepted" | "rejected";
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const isAccepted = decision === "accepted";
  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(15, 23, 42, 0.55)",
        display: "grid",
        placeItems: "center",
        zIndex: 9999,
        padding: 16,
      }}
      onClick={onCancel}
    >
      <div
        className="card"
        style={{ maxWidth: 460, width: "100%", padding: 24, boxShadow: "0 20px 40px rgba(0,0,0,0.2)" }}
        onClick={(e) => e.stopPropagation()}
      >
        <h3 style={{ marginTop: 0, color: isAccepted ? "#15803d" : "#dc2626" }}>
          {isAccepted ? "🎉 تأكيد إرسال إشعار القبول" : "📩 تأكيد إرسال رسالة الاعتذار بعدم القبول"}
        </h3>
        <p style={{ fontSize: 15, lineHeight: 1.7 }}>
          أنت متأكد من الإرسال؟ سيتم إرسال{" "}
          <strong>{isAccepted ? "رسالة القبول" : "رسالة الاعتذار اللطيفة بعدم القبول"}</strong> عبر واتساب إلى المرشح{" "}
          <strong>({candidate.fullName})</strong> بخصوص وظيفة <strong>({jobTitle})</strong>.
        </p>
        <div
          style={{
            background: "var(--bg)",
            padding: "10px 14px",
            borderRadius: 8,
            fontSize: 13,
            marginBottom: 18,
          }}
        >
          • سيتم نقل المرشح تلقائياً إلى قائمة <strong>{isAccepted ? "المقبولين" : "المرفوضين"}</strong> وتوثيق الإشعار في التقارير.
        </div>
        <div className="flex-gap" style={{ justifyContent: "flex-end" }}>
          <button type="button" className="btn btn-outline" disabled={busy} onClick={onCancel}>
            إلغاء وتراجع
          </button>
          <button
            type="button"
            className="btn"
            disabled={busy}
            style={{
              background: isAccepted ? "#15803d" : "#dc2626",
              color: "#fff",
              border: "none",
            }}
            onClick={onConfirm}
          >
            {busy ? "جاري التنفيذ..." : "✓ نعم، متأكد — إرسال الآن"}
          </button>
        </div>
      </div>
    </div>
  );
}

// الشعار الرسمي لمنصة فرز (الطبقات المتدرجة الثلاث مع علامة الصح + كلمة فرز)
function FarzBrandLogo({ height = 38 }: { height?: number }) {
  return (
    <svg
      height={height}
      viewBox="0 0 230 88"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      style={{ display: "block", flexShrink: 0 }}
      aria-label="شعار فرز"
    >
      {/* الطبقة السفلية الفاتحة */}
      <path
        d="M14 55 L46 70 L78 55 L69 50.5 L46 61.5 L23 50.5 Z"
        fill="#8FC5BD"
      />
      {/* الطبقة الوسطى */}
      <path
        d="M14 43 L46 58 L78 43 L69 38.5 L46 49.5 L23 38.5 Z"
        fill="#2E867B"
      />
      {/* الطبقة العلوية الداكنة */}
      <path
        d="M46 13 L78 29 L46 45 L14 29 Z"
        fill="#0A685E"
      />
      {/* علامة الصح البيضاء داخل الطبقة العلوية */}
      <path
        d="M35 28.5 L43 35.5 L58 22.5"
        stroke="#FFFFFF"
        strokeWidth="4.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* الفاصل العمودي */}
      <line
        x1="96"
        y1="20"
        x2="96"
        y2="68"
        stroke="#CBD5E1"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
      {/* كلمة فرز */}
      <text
        x="162"
        y="57"
        textAnchor="middle"
        fill="#0A685E"
        fontFamily="'Segoe UI', Tahoma, Arial, sans-serif"
        fontWeight="900"
        fontSize="44"
      >
        فرز
      </text>
    </svg>
  );
}

export default function DashboardLayout({
  session,
  onRefreshSession,
}: {
  session: SessionData;
  onRefreshSession: () => Promise<void>;
}) {
  const [tab, setTab] = useState<"jobs" | "interviews" | "decisions" | "create" | "company">("jobs");
  const [jobs, setJobs] = useState<any[]>([]);
  const [selectedJob, setSelectedJob] = useState<any>(null);
  const [candidates, setCandidates] = useState<any[]>([]);
  const [selectedCandidate, setSelectedCandidate] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [copiedId, setCopiedId] = useState("");

  const isOwner = session.member?.role === "owner";
  const currentActorName =
    session.member?.name ||
    session.user?.name ||
    (isOwner ? "مدير الموارد البشرية" : "أخصائي توظيف");

  useEffect(() => {
    if (isOwner || !getStaffToken()) return;
    const interval = setInterval(() => {
      onRefreshSession().catch(() => {});
    }, 10000);
    return () => clearInterval(interval);
  }, [isOwner, onRefreshSession]);

  const loadJobs = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiFetch<{ jobs: any[] }>("/jobs");
      setJobs(data.jobs);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadJobs();
  }, [loadJobs]);

  const openJob = useCallback(async (job: any, preselectCandidate?: any) => {
    setTab("jobs");
    setSelectedJob(job);
    setSelectedCandidate(preselectCandidate || null);
    const data = await apiFetch<{ candidates: any[] }>(`/jobs/${job.id}/candidates`);
    setCandidates(data.candidates);
    if (preselectCandidate) {
      const fresh = data.candidates.find((c) => c.id === preselectCandidate.id);
      if (fresh) setSelectedCandidate(fresh);
    }
  }, []);

  useEffect(() => {
    if (!selectedJob) return;
    const hasPending = candidates.some((c) => c.analysisStatus === "pending" || c.analysisStatus === "processing");
    if (!hasPending) return;
    const timer = setInterval(async () => {
      const data = await apiFetch<{ candidates: any[] }>(`/jobs/${selectedJob.id}/candidates`);
      setCandidates(data.candidates);
      if (selectedCandidate) {
        const updated = data.candidates.find((c) => c.id === selectedCandidate.id);
        if (updated) setSelectedCandidate(updated);
      }
    }, 4000);
    return () => clearInterval(timer);
  }, [selectedJob, candidates, selectedCandidate]);

  function copyApplyLink(jobId: string) {
    const url = `${window.location.origin}/apply/${jobId}`;
    navigator.clipboard.writeText(url);
    setCopiedId(jobId);
    setTimeout(() => setCopiedId(""), 2500);
  }

  return (
    <div>
      <style>{`
        @keyframes farzSlideRightToLeft {
          0% {
            opacity: 0;
            transform: translateX(100%);
          }
          65% {
            opacity: 1;
            transform: translateX(-10px);
          }
          100% {
            opacity: 1;
            transform: translateX(0);
          }
        }
        @keyframes farzTextSweep {
          0% {
            opacity: 0;
            transform: translateX(50px);
          }
          100% {
            opacity: 1;
            transform: translateX(0);
          }
        }
        .farz-welcome-banner {
          animation: farzSlideRightToLeft 1.05s cubic-bezier(0.22, 1, 0.36, 1) forwards;
        }
        .farz-welcome-text {
          animation: farzTextSweep 1.25s cubic-bezier(0.22, 1, 0.36, 1) 0.15s both;
        }
      `}</style>

      <header className="navbar">
        <div className="brand" style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <FarzBrandLogo height={40} />
          <div style={{ borderRight: "1px solid var(--border)", paddingRight: 12 }}>
            <div style={{ fontWeight: 700, color: "#0f172a" }}>{session.company?.name}</div>
            <div className="text-muted" style={{ fontSize: 12 }}>
              {isOwner ? `مدير الموارد البشرية (${currentActorName})` : `أخصائي توظيف: ${currentActorName}`}
            </div>
          </div>
        </div>
        <div className="flex-gap" style={{ flexWrap: "wrap" }}>
          <button
            className={`btn btn-sm ${tab === "jobs" ? "btn-primary" : "btn-outline"}`}
            onClick={() => { setTab("jobs"); setSelectedJob(null); loadJobs(); }}
          >
            الوظائف ({jobs.length})
          </button>
          <button
            className={`btn btn-sm ${tab === "interviews" ? "btn-primary" : "btn-outline"}`}
            onClick={() => { setTab("interviews"); setSelectedJob(null); }}
          >
            📅 جدول المقابلات
          </button>
          {isOwner && (
            <button
              className={`btn btn-sm ${tab === "decisions" ? "btn-primary" : "btn-outline"}`}
              onClick={() => { setTab("decisions"); setSelectedJob(null); }}
            >
              ✅ المقبولون والمرفوضون
            </button>
          )}
          <button
            className={`btn btn-sm ${tab === "create" ? "btn-primary" : "btn-outline"}`}
            onClick={() => { setTab("create"); setSelectedJob(null); }}
          >
            + وظيفة جديدة
          </button>
          {isOwner && (
            <button
              className={`btn btn-sm ${tab === "company" ? "btn-primary" : "btn-outline"}`}
              onClick={() => { setTab("company"); setSelectedJob(null); }}
            >
              إعدادات الشركة والصلاحيات
            </button>
          )}
          <button className="btn btn-outline btn-sm" onClick={logoutIdentity}>خروج</button>
        </div>
      </header>

      <main className="container" style={{ overflowX: "hidden" }}>
        {/* الرسالة الترحيبية بشعار فرز الرسمي — تأتي تدريجياً من أقصى اليمين إلى الشمال */}
        <div
          className="farz-welcome-banner"
          style={{
            background: "linear-gradient(135deg, #f0fdfa 0%, #ffffff 55%, #ccfbf1 100%)",
            border: "1px solid #99f6e4",
            borderRight: "6px solid #0A685E",
            borderRadius: 14,
            padding: "14px 22px",
            marginBottom: 18,
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: 14,
            boxShadow: "0 8px 22px rgba(10, 104, 94, 0.08)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
            <div
              style={{
                background: "#ffffff",
                padding: "6px 12px",
                borderRadius: 12,
                border: "1px solid #e2e8f0",
                boxShadow: "0 2px 8px rgba(0,0,0,0.04)",
              }}
            >
              <FarzBrandLogo height={44} />
            </div>
            <div className="farz-welcome-text">
              <div style={{ fontSize: 19, fontWeight: 800, color: "#0A685E" }}>
                أهلاً بكم في فرز · <span dir="ltr">Welcome to Farz</span>
              </div>
              <div style={{ fontSize: 13, color: "#334155", marginTop: 3 }}>
                منصة فرز السير الذاتية وإدارة التوظيف بالذكاء الاصطناعي ·{" "}
                <span dir="ltr" style={{ color: "#475569" }}>
                  AI-Powered CV Screening & Recruitment System
                </span>
              </div>
            </div>
          </div>
          <div
            style={{
              background: "#0A685E",
              color: "#ffffff",
              padding: "7px 16px",
              borderRadius: 999,
              fontSize: 13,
              fontWeight: 700,
            }}
          >
            {session.company?.name}
          </div>
        </div>

        {tab === "interviews" && (
          <InterviewsScheduleView
            jobs={jobs}
            companyName={session.company?.name || ""}
            currentActorName={currentActorName}
            onOpenCandidate={(job, candidate) => openJob(job, candidate)}
          />
        )}

        {tab === "decisions" && isOwner && (
          <DecisionsBoardView
            jobs={jobs}
            companyName={session.company?.name || ""}
            currentActorName={currentActorName}
            onOpenCandidate={(job, candidate) => openJob(job, candidate)}
          />
        )}

        {tab === "create" && (
          <CreateJobForm
            onCreated={() => {
              setTab("jobs");
              loadJobs();
            }}
          />
        )}

        {tab === "company" && isOwner && (
          <CompanySettings onRefresh={onRefreshSession} />
        )}

        {tab === "jobs" && !selectedJob && (
          <div>
            <div className="flex-between" style={{ marginBottom: 16 }}>
              <h2 style={{ margin: 0 }}>الوظائف المطروحة</h2>
              <button className="btn btn-primary" onClick={() => setTab("create")}>+ طرح وظيفة جديدة</button>
            </div>

            {loading ? (
              <p className="text-muted">جاري تحميل الوظائف...</p>
            ) : jobs.length === 0 ? (
              <div className="card" style={{ textAlign: "center", padding: 40 }}>
                <h3 style={{ marginTop: 0 }}>لا توجد وظائف بعد</h3>
                <p className="text-muted">أنشئ أول وظيفة وشارك رابط التقديم مع المرشحين لفرزهم تلقائياً بالذكاء الاصطناعي.</p>
                <button className="btn btn-primary" onClick={() => setTab("create")}>إنشاء أول وظيفة</button>
              </div>
            ) : (
              <div className="grid-2">
                {jobs.map((job) => (
                  <div key={job.id} className="card">
                    <div className="flex-between" style={{ marginBottom: 8 }}>
                      <span className={`badge ${job.isOpen ? "badge-success" : "badge-neutral"}`}>
                        {job.isOpen ? "مفتوحة للتقديم" : "مغلقة"}
                      </span>
                      <span className="text-muted" style={{ fontSize: 13 }}>
                        المتقدمون: <strong>{job.stats?.total ?? 0}</strong>
                        {job.stats?.topScore != null && ` · أعلى تطابق: ${job.stats.topScore}%`}
                      </span>
                    </div>
                    <h3 style={{ margin: "0 0 8px" }}>{job.title}</h3>
                    <div className="flex-gap" style={{ marginBottom: 16 }}>
                      {(job.skills || []).slice(0, 5).map((s: string) => (
                        <span key={s} className="badge badge-primary">{s}</span>
                      ))}
                    </div>
                    <div className="flex-between" style={{ borderTop: "1px solid var(--border)", paddingTop: 12 }}>
                      <button className="btn btn-primary btn-sm" onClick={() => openJob(job)}>
                        عرض المتقدمين ({job.stats?.total ?? 0})
                      </button>
                      <button className="btn btn-outline btn-sm" onClick={() => copyApplyLink(job.id)}>
                        {copiedId === job.id ? "✓ تم نسخ الرابط" : "نسخ رابط التقديم"}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === "jobs" && selectedJob && (
          <JobCandidatesView
            job={selectedJob}
            companyName={session.company?.name || ""}
            currentActorName={currentActorName}
            isOwner={isOwner}
            candidates={candidates}
            selectedCandidate={selectedCandidate}
            onSelectCandidate={setSelectedCandidate}
            onBack={() => { setSelectedJob(null); loadJobs(); }}
            onRefreshCandidates={() => openJob(selectedJob)}
            onCopyLink={() => copyApplyLink(selectedJob.id)}
            copied={copiedId === selectedJob.id}
            onToggleOpen={async () => {
              const updated = await apiFetch<{ job: any }>(`/jobs/${selectedJob.id}`, {
                method: "PATCH",
                body: JSON.stringify({ isOpen: !selectedJob.isOpen }),
              });
              setSelectedJob(updated.job);
            }}
            onDeleteJob={async () => {
              if (!window.confirm(`هل أنت متأكد من حذف وظيفة (${selectedJob.title}) وجميع السير الذاتية المرتبطة بها؟`)) return;
              await apiFetch(`/jobs/${selectedJob.id}`, { method: "DELETE" });
              setSelectedJob(null);
              loadJobs();
            }}
          />
        )}
      </main>
    </div>
  );
}

function DecisionsBoardView({
  jobs,
  companyName,
  currentActorName,
  onOpenCandidate,
}: {
  jobs: any[];
  companyName: string;
  currentActorName: string;
  onOpenCandidate: (job: any, candidate: any) => void;
}) {
  const [items, setItems] = useState<Array<{ job: any; candidate: any }>>([]);
  const [loading, setLoading] = useState(true);
  const [jobFilter, setJobFilter] = useState<string>("ALL");
  const [subFilter, setSubFilter] = useState<"ALL" | "ACCEPTED" | "REJECTED">("ALL");

  const [pendingAction, setPendingAction] = useState<{
    job: any;
    candidate: any;
    decision: "accepted" | "rejected";
  } | null>(null);
  const [sending, setSending] = useState(false);

  const loadDecisions = useCallback(async () => {
    setLoading(true);
    try {
      const results = await Promise.all(
        jobs.map(async (job) => {
          const res = await apiFetch<{ candidates: any[] }>(`/jobs/${job.id}/candidates`);
          return res.candidates.map((candidate) => ({ job, candidate }));
        }),
      );
      const decided = results
        .flat()
        .filter(({ candidate }) => isCandidateAccepted(candidate) || isCandidateRejected(candidate));
      setItems(decided);
    } finally {
      setLoading(false);
    }
  }, [jobs]);

  useEffect(() => {
    loadDecisions();
  }, [loadDecisions]);

  const byJob = jobFilter === "ALL" ? items : items.filter((i) => i.job.id === jobFilter);
  const acceptedList = byJob.filter(({ candidate }) => isCandidateAccepted(candidate));
  const rejectedList = byJob.filter(({ candidate }) => isCandidateRejected(candidate));

  const visibleList =
    subFilter === "ACCEPTED"
      ? acceptedList
      : subFilter === "REJECTED"
      ? rejectedList
      : byJob;

  const pickedJobTitle =
    jobFilter === "ALL" ? "جميع الوظائف" : jobs.find((j) => j.id === jobFilter)?.title || "وظيفة محددة";
  const subFilterTitle =
    subFilter === "ACCEPTED" ? "المقبولون فقط" : subFilter === "REJECTED" ? "المرفوضون فقط" : "المقبولون والمرفوضون";

  async function executeConfirmedNotify() {
    if (!pendingAction) return;
    const { job, candidate, decision } = pendingAction;
    setSending(true);
    try {
      triggerDecisionWhatsApp(candidate, job.title, companyName, decision);
      const todayStr = new Date().toISOString().slice(0, 10);
      const logEntry =
        decision === "accepted"
          ? `🎉 تم إشعار المرشح بالقبول (واتساب) | التاريخ: ${todayStr} | المسؤول: ${currentActorName}`
          : `📩 تم إشعار المرشح بعدم القبول (واتساب) | التاريخ: ${todayStr} | المسؤول: ${currentActorName}`;
      const updatedNotes = candidate.notes ? `${candidate.notes}\n${logEntry}` : logEntry;

      await apiFetch(`/candidates/${candidate.id}`, {
        method: "PATCH",
        body: JSON.stringify({ notes: updatedNotes }),
      });
      setPendingAction(null);
      await loadDecisions();
    } finally {
      setSending(false);
    }
  }

  return (
    <div>
      {pendingAction && (
        <DecisionConfirmModal
          candidate={pendingAction.candidate}
          jobTitle={pendingAction.job.title}
          decision={pendingAction.decision}
          busy={sending}
          onCancel={() => setPendingAction(null)}
          onConfirm={executeConfirmedNotify}
        />
      )}

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="flex-between" style={{ flexWrap: "wrap", gap: 12 }}>
          <div>
            <h2 style={{ margin: "0 0 4px" }}>✅ سجل المقبولين والمرفوضين (صلاحية مدير الموارد البشرية)</h2>
            <div className="text-muted" style={{ fontSize: 13 }}>
              المقبولون: <strong style={{ color: "#15803d" }}>{acceptedList.length}</strong> · المرفوضون:{" "}
              <strong style={{ color: "#dc2626" }}>{rejectedList.length}</strong>
            </div>
          </div>
          <div className="flex-gap" style={{ flexWrap: "wrap" }}>
            <button
              className={`btn btn-sm ${subFilter === "ALL" ? "btn-primary" : "btn-outline"}`}
              onClick={() => setSubFilter("ALL")}
            >
              الكل ({byJob.length})
            </button>
            <button
              className={`btn btn-sm ${subFilter === "ACCEPTED" ? "btn-primary" : "btn-outline"}`}
              style={subFilter === "ACCEPTED" ? { background: "#15803d", borderColor: "#15803d" } : {}}
              onClick={() => setSubFilter("ACCEPTED")}
            >
              🎉 المقبولون ({acceptedList.length})
            </button>
            <button
              className={`btn btn-sm ${subFilter === "REJECTED" ? "btn-primary" : "btn-outline"}`}
              style={subFilter === "REJECTED" ? { background: "#dc2626", borderColor: "#dc2626" } : {}}
              onClick={() => setSubFilter("REJECTED")}
            >
              ❌ المرفوضون ({rejectedList.length})
            </button>
            <select
              className="select"
              style={{ width: "auto", minWidth: 170 }}
              value={jobFilter}
              onChange={(e) => setJobFilter(e.target.value)}
            >
              <option value="ALL">جميع الوظائف</option>
              {jobs.map((j) => (
                <option key={j.id} value={j.id}>{j.title}</option>
              ))}
            </select>
            {visibleList.length > 0 && (
              <>
                <button
                  className="btn btn-primary btn-sm"
                  style={{ background: "#0f172a" }}
                  onClick={() => openDecisionsBoardPdf(visibleList, companyName, `${subFilterTitle} — ${pickedJobTitle}`)}
                >
                  🖨️ تصدير السجل (PDF)
                </button>
                <button
                  className="btn btn-outline btn-sm"
                  onClick={() => downloadDecisionsExcel(visibleList, companyName)}
                >
                  📊 تصدير السجل (Excel)
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      <div className="card" style={{ overflowX: "auto" }}>
        {loading ? (
          <p className="text-muted">جاري تحميل قائمة المقبولين والمرفوضين...</p>
        ) : visibleList.length === 0 ? (
          <div style={{ textAlign: "center", padding: 36 }}>
            <h3 style={{ marginTop: 0 }}>لا يوجد مرشحون في هذه القائمة بعد</h3>
            <p className="text-muted">
              عند اختيار <strong>«مقبول»</strong> أو <strong>«مرفوض»</strong> داخل بطاقة أي مرشح، سيظهر هنا تلقائياً.
            </p>
          </div>
        ) : (
          <table style={{ width: "100%", borderCollapse: "collapse", textAlign: "right", fontSize: 14 }}>
            <thead>
              <tr style={{ borderBottom: "2px solid var(--border)", background: "var(--bg)" }}>
                <th style={{ padding: "12px 10px" }}>#</th>
                <th style={{ padding: "12px 10px" }}>اسم المرشح</th>
                <th style={{ padding: "12px 10px" }}>الوظيفة</th>
                <th style={{ padding: "12px 10px" }}>التطابق</th>
                <th style={{ padding: "12px 10px" }}>القرار</th>
                <th style={{ padding: "12px 10px" }}>حالة الإشعار</th>
                <th style={{ padding: "12px 10px" }}>الإجراء والتقارير</th>
              </tr>
            </thead>
            <tbody>
              {visibleList.map(({ job, candidate }, idx) => {
                const accepted = isCandidateAccepted(candidate);
                const notifStatus = getCandidateNotificationStatus(candidate.notes);
                const alreadyNotified =
                  (accepted && notifStatus.includes("بالقبول")) ||
                  (!accepted && notifStatus.includes("بعدم القبول"));

                return (
                  <tr key={candidate.id} style={{ borderBottom: "1px solid var(--border)" }}>
                    <td style={{ padding: "12px 10px", fontWeight: 600 }}>{idx + 1}</td>
                    <td style={{ padding: "12px 10px" }}>
                      <strong>{candidate.fullName}</strong>
                      <div className="text-muted" style={{ fontSize: 12 }} dir="ltr">{candidate.phone}</div>
                    </td>
                    <td style={{ padding: "12px 10px" }}>{job.title}</td>
                    <td style={{ padding: "12px 10px" }}>
                      {candidate.analysisStatus === "done" ? `${candidate.matchScore ?? 0}%` : "—"}
                    </td>
                    <td style={{ padding: "12px 10px" }}>
                      {accepted ? (
                        <span className="badge badge-success">🎉 مقبول</span>
                      ) : (
                        <span className="badge badge-danger">❌ مرفوض</span>
                      )}
                    </td>
                    <td style={{ padding: "12px 10px" }}>
                      <span className={`badge ${alreadyNotified ? "badge-primary" : "badge-neutral"}`}>
                        {notifStatus}
                      </span>
                    </td>
                    <td style={{ padding: "12px 10px" }}>
                      <div className="flex-gap" style={{ flexWrap: "wrap" }}>
                        {accepted ? (
                          <button
                            className="btn btn-sm"
                            style={{ background: "#15803d", color: "#fff", border: "none" }}
                            onClick={() => setPendingAction({ job, candidate, decision: "accepted" })}
                          >
                            {alreadyNotified ? "🔄 إعادة إشعار القبول (واتساب)" : "🎉 إشعار بالقبول (واتساب)"}
                          </button>
                        ) : (
                          <button
                            className="btn btn-sm"
                            style={{ background: "#dc2626", color: "#fff", border: "none" }}
                            onClick={() => setPendingAction({ job, candidate, decision: "rejected" })}
                          >
                            {alreadyNotified ? "🔄 إعادة رسالة الاعتذار (واتساب)" : "📩 رسالة اعتذار لطيفة (واتساب)"}
                          </button>
                        )}
                        {candidate.analysisStatus === "done" && (
                          <button
                            className="btn btn-primary btn-sm"
                            onClick={() => openCandidatePdfReport(job, candidate, companyName)}
                          >
                            📄 تقرير PDF
                          </button>
                        )}
                        <button
                          className="btn btn-outline btn-sm"
                          onClick={() => onOpenCandidate(job, candidate)}
                        >
                          ملف المرشح
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

function InterviewsScheduleView({
  jobs,
  companyName,
  currentActorName,
  onOpenCandidate,
}: {
  jobs: any[];
  companyName: string;
  currentActorName: string;
  onOpenCandidate: (job: any, candidate: any) => void;
}) {
  const [items, setItems] = useState<Array<{ job: any; candidate: any; schedule: ParsedInterview | null }>>([]);
  const [loading, setLoading] = useState(true);
  const [jobFilter, setJobFilter] = useState<string>("ALL");

  const [allCandidates, setAllCandidates] = useState<Array<{ job: any; candidate: any }>>([]);
  const [showAddModal, setShowAddModal] = useState(false);
  const [pickedCandidateId, setPickedCandidateId] = useState("");
  const [newDate, setNewDate] = useState("");
  const [newTime, setNewTime] = useState("");
  const [newLocation, setNewLocation] = useState("");
  const [saving, setSaving] = useState(false);

  const loadAllInterviews = useCallback(async () => {
    setLoading(true);
    try {
      const results = await Promise.all(
        jobs.map(async (job) => {
          const res = await apiFetch<{ candidates: any[] }>(`/jobs/${job.id}/candidates`);
          return res.candidates.map((candidate) => ({ job, candidate }));
        }),
      );
      const flat = results.flat();
      setAllCandidates(flat);

      const scheduled = flat
        .filter(({ candidate }) => candidate.status === "interview" || parseInterviewSchedule(candidate.notes) !== null)
        .map(({ job, candidate }) => ({
          job,
          candidate,
          schedule: parseInterviewSchedule(candidate.notes),
        }))
        .sort((a, b) => {
          const da = a.schedule?.date || "9999-99-99";
          const db = b.schedule?.date || "9999-99-99";
          return da.localeCompare(db);
        });

      setItems(scheduled);
    } finally {
      setLoading(false);
    }
  }, [jobs]);

  useEffect(() => {
    loadAllInterviews();
  }, [loadAllInterviews]);

  const filteredItems = jobFilter === "ALL" ? items : items.filter((i) => i.job.id === jobFilter);

  async function handleSaveQuickSchedule(e: React.FormEvent) {
    e.preventDefault();
    const target = allCandidates.find((x) => x.candidate.id === pickedCandidateId);
    if (!target) return;
    setSaving(true);
    try {
      const logEntry = `📅 موعد مقابلة: التاريخ ${newDate} | الساعة ${newTime} | المقر: ${newLocation || "مقر الشركة"} | المُقابِل: ${currentActorName}`;
      const updatedNotes = target.candidate.notes ? `${target.candidate.notes}\n${logEntry}` : logEntry;
      await apiFetch(`/candidates/${target.candidate.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: "interview", notes: updatedNotes }),
      });
      setShowAddModal(false);
      setPickedCandidateId("");
      setNewDate("");
      setNewTime("");
      setNewLocation("");
      await loadAllInterviews();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div>
      <div className="card" style={{ marginBottom: 16 }}>
        <div className="flex-between" style={{ flexWrap: "wrap", gap: 12 }}>
          <div>
            <h2 style={{ margin: "0 0 4px" }}>📅 جدول مواعيد المقابلات الشخصية</h2>
            <div className="text-muted" style={{ fontSize: 13 }}>
              يعرض اسم المرشح، قوة مطابقة CV، البريد الإلكتروني، موعد المقابلة، والشخص المسؤول عن المقابلة
            </div>
          </div>
          <div className="flex-gap" style={{ flexWrap: "wrap" }}>
            <select
              className="select"
              style={{ width: "auto", minWidth: 180 }}
              value={jobFilter}
              onChange={(e) => setJobFilter(e.target.value)}
            >
              <option value="ALL">جميع الوظائف ({items.length})</option>
              {jobs.map((j) => (
                <option key={j.id} value={j.id}>{j.title}</option>
              ))}
            </select>
            {allCandidates.length > 0 && (
              <button className="btn btn-primary btn-sm" onClick={() => setShowAddModal((v) => !v)}>
                + جدولة مقابلة لمرشح
              </button>
            )}
            {filteredItems.length > 0 && (
              <>
                <button
                  className="btn btn-primary btn-sm"
                  style={{ background: "#0f172a" }}
                  onClick={() => openInterviewsSchedulePdf(filteredItems, companyName)}
                >
                  🖨️ تصدير الجدول (PDF)
                </button>
                <button
                  className="btn btn-outline btn-sm"
                  onClick={() => downloadInterviewsExcel(filteredItems, companyName)}
                >
                  📊 تصدير الجدول (Excel)
                </button>
              </>
            )}
          </div>
        </div>

        {showAddModal && (
          <form
            onSubmit={handleSaveQuickSchedule}
            style={{
              marginTop: 16,
              padding: 16,
              borderRadius: 10,
              background: "var(--bg)",
              border: "1px solid var(--border)",
            }}
          >
            <div className="flex-between" style={{ marginBottom: 10 }}>
              <strong>إضافة موعد مقابلة إلى الجدول (المُقابِل: {currentActorName})</strong>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => setShowAddModal(false)}>
                إغلاق
              </button>
            </div>
            <div className="grid-2">
              <div className="field">
                <label className="label">اختر المرشح *</label>
                <select
                  className="select"
                  required
                  value={pickedCandidateId}
                  onChange={(e) => setPickedCandidateId(e.target.value)}
                >
                  <option value="">-- اختر مرشحاً --</option>
                  {allCandidates.map(({ job, candidate }) => (
                    <option key={candidate.id} value={candidate.id}>
                      {candidate.fullName} — ({job.title}) — تطابق {candidate.matchScore ?? 0}%
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label className="label">تاريخ المقابلة *</label>
                <input
                  className="input"
                  type="date"
                  required
                  value={newDate}
                  onChange={(e) => setNewDate(e.target.value)}
                />
              </div>
            </div>
            <div className="grid-2">
              <div className="field">
                <label className="label">الساعة / الوقت *</label>
                <input
                  className="input"
                  required
                  placeholder="مثال: 11:00 صباحاً"
                  value={newTime}
                  onChange={(e) => setNewTime(e.target.value)}
                />
              </div>
              <div className="field">
                <label className="label">مقر المقابلة / الرابط *</label>
                <input
                  className="input"
                  required
                  placeholder="مثال: مقر الشركة - الدور الثاني / اجتماع أونلاين"
                  value={newLocation}
                  onChange={(e) => setNewLocation(e.target.value)}
                />
              </div>
            </div>
            <button className="btn btn-primary btn-sm" disabled={saving}>
              {saving ? "جاري الحفظ..." : "✓ حفظ في جدول المقابلات"}
            </button>
          </form>
        )}
      </div>

      <div className="card" style={{ overflowX: "auto" }}>
        {loading ? (
          <p className="text-muted">جاري تحميل جدول المقابلات...</p>
        ) : filteredItems.length === 0 ? (
          <div style={{ textAlign: "center", padding: 36 }}>
            <h3 style={{ marginTop: 0 }}>لا توجد مقابلات مجدولة حالياً</h3>
            <p className="text-muted">
              يمكنك جدولة مقابلة من الزر أعلاه أو من خلال زر <strong>«📅 دعوة للمقابلة (واتساب)»</strong> داخل بطاقة أي مرشح لتظهر تلقائياً هنا.
            </p>
          </div>
        ) : (
          <table style={{ width: "100%", borderCollapse: "collapse", textAlign: "right", fontSize: 14 }}>
            <thead>
              <tr style={{ borderBottom: "2px solid var(--border)", background: "var(--bg)" }}>
                <th style={{ padding: "12px 10px" }}>#</th>
                <th style={{ padding: "12px 10px" }}>اسم المرشح</th>
                <th style={{ padding: "12px 10px" }}>الوظيفة</th>
                <th style={{ padding: "12px 10px" }}>قوة مطابقة CV</th>
                <th style={{ padding: "12px 10px" }}>البريد الإلكتروني</th>
                <th style={{ padding: "12px 10px" }}>موعد المقابلة</th>
                <th style={{ padding: "12px 10px" }}>المُقابِل (مرسل الدعوة)</th>
                <th style={{ padding: "12px 10px" }}>التقارير والملف</th>
              </tr>
            </thead>
            <tbody>
              {filteredItems.map(({ job, candidate, schedule }, idx) => {
                const score = candidate.matchScore ?? 0;
                return (
                  <tr key={candidate.id} style={{ borderBottom: "1px solid var(--border)" }}>
                    <td style={{ padding: "12px 10px", fontWeight: 600 }}>{idx + 1}</td>
                    <td style={{ padding: "12px 10px" }}>
                      <strong>{candidate.fullName}</strong>
                      <div className="text-muted" style={{ fontSize: 12 }} dir="ltr">{candidate.phone}</div>
                    </td>
                    <td style={{ padding: "12px 10px" }}>{job.title}</td>
                    <td style={{ padding: "12px 10px" }}>
                      {candidate.analysisStatus === "done" ? (
                        <span className={`badge ${score >= 75 ? "badge-success" : score >= 50 ? "badge-warning" : "badge-danger"}`}>
                          {score}%
                        </span>
                      ) : (
                        <span className="badge badge-neutral">قيد التحليل</span>
                      )}
                    </td>
                    <td style={{ padding: "12px 10px" }} dir="ltr">{candidate.email}</td>
                    <td style={{ padding: "12px 10px" }}>
                      {schedule ? (
                        <div>
                          <div style={{ fontWeight: 700, color: "var(--primary)" }}>
                            📅 {schedule.date} — ⏰ {schedule.time}
                          </div>
                          <div className="text-muted" style={{ fontSize: 12 }}>
                            📍 {schedule.location}{schedule.floor ? ` (${schedule.floor})` : ""}
                          </div>
                        </div>
                      ) : (
                        <span className="badge badge-warning">مدعو للمقابلة (لم يُحدد الوقت)</span>
                      )}
                    </td>
                    <td style={{ padding: "12px 10px" }}>
                      <span className="badge badge-primary">{schedule?.interviewer || "فريق التوظيف"}</span>
                    </td>
                    <td style={{ padding: "12px 10px" }}>
                      <div className="flex-gap" style={{ flexWrap: "wrap" }}>
                        {candidate.analysisStatus === "done" && (
                          <button
                            className="btn btn-primary btn-sm"
                            onClick={() => openCandidatePdfReport(job, candidate, companyName)}
                          >
                            📄 تقرير PDF
                          </button>
                        )}
                        <button
                          className="btn btn-outline btn-sm"
                          onClick={() => onOpenCandidate(job, candidate)}
                        >
                          ملف المرشح
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

function CreateJobForm({ onCreated }: { onCreated: () => void }) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [skillsText, setSkillsText] = useState("");
  const [minExperience, setMinExperience] = useState(2);
  const [education, setEducation] = useState("بكالوريوس");
  const [nationality, setNationality] = useState<string>(ALL_NATIONALITIES);
  const [nationalityMode, setNationalityMode] = useState<"preferred" | "strict">("preferred");
  const [weights, setWeights] = useState<Weights>({ ...DEFAULT_WEIGHTS });
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const totalWeight = weights.skills + weights.experience + weights.education + weights.nationality;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const skills = skillsText.split(/[،,\n]/).map((s) => s.trim()).filter(Boolean);
    if (skills.length === 0) {
      setError("أضف مهارة واحدة على الأقل مفصولة بفاصلة");
      return;
    }
    if (totalWeight !== 100) {
      setError(`مجموع الأوزان النسبية يجب أن يساوي 100% (المجموع الحالي: ${totalWeight}%)`);
      return;
    }

    setSaving(true);
    try {
      await apiFetch("/jobs", {
        method: "POST",
        body: JSON.stringify({
          title,
          description,
          skills,
          minExperience,
          education,
          nationalities: [nationality],
          nationalityMode,
          weights,
        }),
      });
      onCreated();
    } catch (err: any) {
      setError(err.message || "تعذر حفظ الوظيفة");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="card" style={{ maxWidth: 740, margin: "0 auto" }} onSubmit={handleSubmit}>
      <h2 style={{ marginTop: 0 }}>طرح وظيفة جديدة</h2>
      {error && <div className="alert alert-error">{error}</div>}

      <div className="field">
        <label className="label">المسمى الوظيفي *</label>
        <input className="input" required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="مثال: محاسب مالي أول / مطور برمجيات" />
      </div>

      <div className="field">
        <label className="label">الوصف الوظيفي والمسؤوليات * (20 حرفاً على الأقل)</label>
        <textarea className="textarea" rows={4} required minLength={20} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="اكتب مهام الوظيفة والمتطلبات الأساسية..." />
      </div>

      <div className="field">
        <label className="label">المهارات المطلوبة (افصل بينها بفاصلة) *</label>
        <input className="input" required value={skillsText} onChange={(e) => setSkillsText(e.target.value)} placeholder="مثال: Excel, التحليل المالي, إعداد الميزانيات, ERP" />
      </div>

      <div className="grid-2">
        <div className="field">
          <label className="label">الحد الأدنى لسنوات الخبرة</label>
          <input className="input" type="number" min={0} max={40} value={minExperience} onChange={(e) => setMinExperience(Number(e.target.value))} />
        </div>
        <div className="field">
          <label className="label">المؤهل العلمي المطلوب</label>
          <input className="input" value={education} onChange={(e) => setEducation(e.target.value)} placeholder="مثال: بكالوريوس محاسبة أو مالية" />
        </div>
      </div>

      <div className="grid-2">
        <div className="field">
          <label className="label">الجنسية المطلوبة</label>
          <select className="select" value={nationality} onChange={(e) => setNationality(e.target.value)}>
            <option value={ALL_NATIONALITIES}>جميع الجنسيات</option>
            {NATIONALITIES.map((n) => (
              <option key={n.code} value={n.code}>{n.label}</option>
            ))}
          </select>
        </div>
        <div className="field">
          <label className="label">طريقة التعامل مع شرط الجنسية</label>
          <select className="select" value={nationalityMode} onChange={(e) => setNationalityMode(e.target.value as any)}>
            <option value="preferred">تفضيل في النقاط فقط</option>
            <option value="strict">شرط إقصائي (استبعاد تلقائي لغير المطابق)</option>
          </select>
        </div>
      </div>

      <div className="field" style={{ background: "var(--bg)", padding: 14, borderRadius: 10 }}>
        <div className="flex-between" style={{ marginBottom: 10 }}>
          <span className="label" style={{ margin: 0 }}>توزيع أوزان التقييم (المجموع: {totalWeight}%)</span>
          {totalWeight !== 100 && <span className="badge badge-danger">يجب أن يكون المجموع 100%</span>}
        </div>
        <div className="grid-2">
          {(Object.keys(WEIGHT_LABELS) as (keyof Weights)[]).map((k) => (
            <div key={k} className="flex-between">
              <span style={{ fontSize: 14 }}>{WEIGHT_LABELS[k]} (%)</span>
              <input
                className="input"
                type="number"
                min={0}
                max={100}
                style={{ width: 90 }}
                value={weights[k]}
                onChange={(e) => setWeights({ ...weights, [k]: Number(e.target.value) })}
              />
            </div>
          ))}
        </div>
      </div>

      <button className="btn btn-primary" disabled={saving}>
        {saving ? "جاري الحفظ..." : "نشر الوظيفة"}
      </button>
    </form>
  );
}

function JobCandidatesView({
  job,
  companyName,
  currentActorName,
  isOwner,
  candidates,
  selectedCandidate,
  onSelectCandidate,
  onBack,
  onRefreshCandidates,
  onCopyLink,
  copied,
  onToggleOpen,
  onDeleteJob,
}: any) {
  const [notes, setNotes] = useState("");
  const [savingNotes, setSavingNotes] = useState(false);

  const [showInviteBox, setShowInviteBox] = useState(false);
  const [interviewDate, setInterviewDate] = useState("");
  const [interviewTime, setInterviewTime] = useState("");
  const [companyLocation, setCompanyLocation] = useState("");
  const [officeFloor, setOfficeFloor] = useState("");

  const [pendingDecision, setPendingDecision] = useState<"accepted" | "rejected" | null>(null);
  const [sendingDecision, setSendingDecision] = useState(false);

  useEffect(() => {
    setNotes(selectedCandidate?.notes || "");
    setShowInviteBox(false);
    setPendingDecision(null);
  }, [selectedCandidate]);

  async function executeConfirmedDecision() {
    if (!isOwner || !selectedCandidate || !pendingDecision) return;
    setSendingDecision(true);
    try {
      triggerDecisionWhatsApp(selectedCandidate, job.title, companyName, pendingDecision);

      const todayStr = new Date().toISOString().slice(0, 10);
      const logEntry =
        pendingDecision === "accepted"
          ? `[قرار: مقبول] 🎉 تم إشعار المرشح بالقبول (واتساب) | التاريخ: ${todayStr} | المسؤول: ${currentActorName}`
          : `[قرار: مرفوض] 📩 تم إشعار المرشح بعدم القبول (واتساب) | التاريخ: ${todayStr} | المسؤول: ${currentActorName}`;

      const updatedNotes = notes ? `${notes}\n${logEntry}` : logEntry;
      const nextStatus = pendingDecision === "accepted" ? "shortlisted" : "rejected";

      const res = await apiFetch<{ candidate: any }>(`/candidates/${selectedCandidate.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: nextStatus, notes: updatedNotes }),
      });
      setNotes(updatedNotes);
      setPendingDecision(null);
      onSelectCandidate(res.candidate);
      onRefreshCandidates();
    } finally {
      setSendingDecision(false);
    }
  }

  async function updateStatus(candidateId: string, status: string) {
    if (status === "rejected") {
      if (!isOwner) return;
      setPendingDecision("rejected");
      return;
    }

    let updatedNotes = notes;
    if (isCandidateAccepted(selectedCandidate)) {
      if (!isOwner) return;
      const todayStr = new Date().toISOString().slice(0, 10);
      const resetLog = `[تغيير حالة: ${statusLabel(status)}] | التاريخ: ${todayStr} | المسؤول: ${currentActorName}`;
      updatedNotes = updatedNotes ? `${updatedNotes}\n${resetLog}` : resetLog;
    }

    const res = await apiFetch<{ candidate: any }>(`/candidates/${candidateId}`, {
      method: "PATCH",
      body: JSON.stringify({ status, notes: updatedNotes }),
    });
    setNotes(updatedNotes);
    onSelectCandidate(res.candidate);
    onRefreshCandidates();
  }

  async function saveNotes() {
    if (!selectedCandidate) return;
    setSavingNotes(true);
    try {
      const res = await apiFetch<{ candidate: any }>(`/candidates/${selectedCandidate.id}`, {
        method: "PATCH",
        body: JSON.stringify({ notes }),
      });
      onSelectCandidate(res.candidate);
      onRefreshCandidates();
    } finally {
      setSavingNotes(false);
    }
  }

  async function handleDeleteCandidate(candidateId: string, fullName: string) {
    if (!window.confirm(`هل أنت متأكد من حذف المرشح (${fullName}) نهائياً؟`)) return;
    await apiFetch(`/candidates/${candidateId}`, { method: "DELETE" });
    onSelectCandidate(null);
    onRefreshCandidates();
  }

  async function handleSendWhatsAppInvite(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedCandidate) return;

    const waPhone = formatSaudiWhatsAppPhone(selectedCandidate.phone);
    const orgTitle = formatCompanyDisplayTitle(companyName);

    const messageLines = [
      `السلام عليكم ورحمة الله وبركاته الأستاذ/ة *${selectedCandidate.fullName}*،`,
      `تحية طيبة من فريق التوظيف في *${orgTitle}*.`,
      ``,
      `يسعدنا دعوتكم لحضور المقابلة الشخصية لوظيفة *(${job.title})* وفق التفاصيل التالية:`,
      `• *التاريخ:* ${interviewDate}`,
      `• *الوقت:* الساعة ${interviewTime}`,
      `• *مقر الشركة:* ${companyLocation}`,
      officeFloor.trim() ? `• *الدور / القاعة:* ${officeFloor.trim()}` : "",
      `• *المُقابِل:* ${currentActorName}`,
      ``,
      `نرجو تأكيد الحضور بالرد على هذه الرسالة، مع تمنياتنا لكم بالتوفيق.`,
    ].filter(Boolean);

    const text = encodeURIComponent(messageLines.join("\n"));
    const waUrl = `https://wa.me/${waPhone}?text=${text}`;

    window.open(waUrl, "_blank", "noopener,noreferrer");

    const logEntry = `📅 تم إرسال دعوة مقابلة (واتساب): التاريخ ${interviewDate} | الساعة ${interviewTime} | المقر: ${companyLocation}${officeFloor.trim() ? ` | الدور: ${officeFloor.trim()}` : ""} | المُقابِل: ${currentActorName}`;
    const updatedNotes = notes ? `${notes}\n${logEntry}` : logEntry;

    try {
      const res = await apiFetch<{ candidate: any }>(`/candidates/${selectedCandidate.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: "interview", notes: updatedNotes }),
      });
      setNotes(updatedNotes);
      onSelectCandidate(res.candidate);
      onRefreshCandidates();
      setShowInviteBox(false);
    } catch {
      // ignore
    }
  }

  const currentNotifLabel = selectedCandidate ? getCandidateNotificationStatus(selectedCandidate.notes) : "";
  const selectedIsAccepted = selectedCandidate ? isCandidateAccepted(selectedCandidate) : false;

  return (
    <div>
      {isOwner && selectedCandidate && pendingDecision && (
        <DecisionConfirmModal
          candidate={selectedCandidate}
          jobTitle={job.title}
          decision={pendingDecision}
          busy={sendingDecision}
          onCancel={() => setPendingDecision(null)}
          onConfirm={executeConfirmedDecision}
        />
      )}

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="flex-between" style={{ flexWrap: "wrap", gap: 10 }}>
          <div>
            <button className="btn btn-outline btn-sm" onClick={onBack} style={{ marginBottom: 8 }}>
              → العودة للوظائف
            </button>
            <h2 style={{ margin: 0 }}>{job.title}</h2>
          </div>
          <div className="flex-gap" style={{ flexWrap: "wrap" }}>
            {candidates.length > 0 && (
              <button
                className="btn btn-primary btn-sm"
                onClick={() => downloadJobExcelReport(job, candidates, companyName)}
              >
                📊 تصدير تقرير المتقدمين (Excel)
              </button>
            )}
            <button className="btn btn-outline btn-sm" onClick={onCopyLink}>
              {copied ? "✓ تم نسخ رابط التقديم" : "نسخ رابط التقديم للمرشحين"}
            </button>
            <button className="btn btn-outline btn-sm" onClick={onToggleOpen}>
              {job.isOpen ? "إغلاق التقديم" : "إعادة فتح التقديم"}
            </button>
            {isOwner && (
              <button
                className="btn btn-outline btn-sm"
                style={{ color: "var(--danger)", borderColor: "var(--danger)" }}
                onClick={onDeleteJob}
              >
                🗑️ حذف الوظيفة
              </button>
            )}
          </div>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: selectedCandidate ? "1fr 1.4fr" : "1fr", gap: 16 }}>
        <div className="card">
          <div className="flex-between" style={{ marginBottom: 12 }}>
            <h3 style={{ margin: 0 }}>المتقدمون ({candidates.length})</h3>
            <button className="btn btn-outline btn-sm" onClick={onRefreshCandidates}>تحديث</button>
          </div>

          {candidates.length === 0 ? (
            <p className="text-muted">لا يوجد متقدمون بعد. انسخ رابط التقديم وشاركه لاستقبال السير الذاتية.</p>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {candidates.map((c: any) => {
                const notifStatus = getCandidateNotificationStatus(c.notes);
                const accepted = isCandidateAccepted(c);
                return (
                  <div
                    key={c.id}
                    onClick={() => onSelectCandidate(c)}
                    style={{
                      padding: 14,
                      borderRadius: 10,
                      border: `1px solid ${selectedCandidate?.id === c.id ? "var(--primary)" : "var(--border)"}`,
                      background: selectedCandidate?.id === c.id ? "var(--primary-light)" : "#fff",
                      cursor: "pointer",
                    }}
                  >
                    <div className="flex-between">
                      <strong>{c.fullName}</strong>
                      {c.analysisStatus === "done" ? (
                        <span className={`badge ${(c.matchScore ?? 0) >= 75 ? "badge-success" : (c.matchScore ?? 0) >= 50 ? "badge-warning" : "badge-danger"}`}>
                          التطابق: {c.matchScore}%
                        </span>
                      ) : c.analysisStatus === "failed" ? (
                        <span className="badge badge-danger">فشل التحليل</span>
                      ) : (
                        <span className="badge badge-warning">جاري الفرز بالذكاء الاصطناعي...</span>
                      )}
                    </div>
                    <div className="flex-between" style={{ marginTop: 6, flexWrap: "wrap", gap: 4 }}>
                      <span className="text-muted" style={{ fontSize: 13 }}>
                        {nationalityLabel(c.nationality)} · {c.yearsExperience != null ? `${c.yearsExperience} سنوات خبرة` : c.currentTitle || "—"}
                      </span>
                      <div className="flex-gap">
                        <span
                          className={`badge ${
                            accepted ? "badge-success" : c.status === "rejected" ? "badge-danger" : "badge-neutral"
                          }`}
                        >
                          {accepted ? "مقبول" : statusLabel(c.status)}
                        </span>
                        {notifStatus !== "لم يُشعر بعد" && (
                          <span
                            className={`badge ${
                              notifStatus.includes("بالقبول")
                                ? "badge-success"
                                : notifStatus.includes("بعدم القبول")
                                ? "badge-danger"
                                : "badge-primary"
                            }`}
                          >
                            {notifStatus}
                          </span>
                        )}
                      </div>
                    </div>
                    {!c.meetsKnockout && (
                      <div style={{ marginTop: 6 }}>
                        <span className="badge badge-danger">غير مطابق للشرط الإقصائي</span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {selectedCandidate && (
          <div className="card">
            <div className="flex-between" style={{ marginBottom: 12, flexWrap: "wrap", gap: 8 }}>
              <div>
                <h2 style={{ margin: 0 }}>{selectedCandidate.fullName}</h2>
                <div className="text-muted" style={{ fontSize: 13 }}>
                  {selectedCandidate.email} · {selectedCandidate.phone} · {nationalityLabel(selectedCandidate.nationality)}
                </div>
                {currentNotifLabel && currentNotifLabel !== "لم يُشعر بعد" && (
                  <div style={{ marginTop: 6 }}>
                    <span
                      className={`badge ${
                        currentNotifLabel.includes("بالقبول")
                          ? "badge-success"
                          : currentNotifLabel.includes("بعدم القبول")
                          ? "badge-danger"
                          : "badge-primary"
                      }`}
                    >
                      ✓ {currentNotifLabel}
                    </span>
                  </div>
                )}
              </div>
              <div className="flex-gap" style={{ flexWrap: "wrap" }}>
                {selectedCandidate.analysisStatus === "done" && (
                  <button
                    className="btn btn-primary btn-sm"
                    onClick={() => openCandidatePdfReport(job, selectedCandidate, companyName)}
                  >
                    📄 تنزيل تقرير المرشح (PDF)
                  </button>
                )}
                <a className="btn btn-outline btn-sm" href={`/api/candidates/${selectedCandidate.id}/cv`} target="_blank" rel="noreferrer">
                  السيرة الذاتية (PDF)
                </a>
                {isOwner && (
                  <button
                    className="btn btn-outline btn-sm"
                    style={{ color: "var(--danger)", borderColor: "var(--danger)" }}
                    onClick={() => handleDeleteCandidate(selectedCandidate.id, selectedCandidate.fullName)}
                  >
                    🗑️ حذف المتقدم
                  </button>
                )}
              </div>
            </div>

            <div className="flex-gap" style={{ marginBottom: 16, flexWrap: "wrap" }}>
              {CANDIDATE_STATUSES.filter((st) => st.value !== "rejected").map((st) => (
                <button
                  key={st.value}
                  className={`btn btn-sm ${
                    !selectedIsAccepted && selectedCandidate.status === st.value ? "btn-primary" : "btn-outline"
                  }`}
                  onClick={() => updateStatus(selectedCandidate.id, st.value)}
                >
                  {st.label}
                </button>
              ))}
              {isOwner && (
                <>
                  <button
                    className="btn btn-sm"
                    style={{
                      background: selectedIsAccepted ? "#15803d" : "#ecfdf5",
                      color: selectedIsAccepted ? "#fff" : "#15803d",
                      border: "1px solid #15803d",
                    }}
                    onClick={() => setPendingDecision("accepted")}
                  >
                    🎉 مقبول (إشعار واتساب)
                  </button>
                  <button
                    className="btn btn-sm"
                    style={{
                      background: selectedCandidate.status === "rejected" && !selectedIsAccepted ? "#dc2626" : "#fef2f2",
                      color: selectedCandidate.status === "rejected" && !selectedIsAccepted ? "#fff" : "#dc2626",
                      border: "1px solid #dc2626",
                    }}
                    onClick={() => setPendingDecision("rejected")}
                  >
                    ❌ مرفوض (اعتذار لطيف واتساب)
                  </button>
                </>
              )}
              <button
                className="btn btn-sm"
                style={{ background: "#16a34a", color: "#fff", border: "none" }}
                onClick={() => setShowInviteBox((prev) => !prev)}
              >
                📅 دعوة للمقابلة (واتساب)
              </button>
              <button
                className="btn btn-outline btn-sm"
                onClick={async () => {
                  await apiFetch(`/candidates/${selectedCandidate.id}/reanalyze`, { method: "POST" });
                  onRefreshCandidates();
                }}
              >
                إعادة التحليل
              </button>
            </div>

            {showInviteBox && (
              <form
                onSubmit={handleSendWhatsAppInvite}
                style={{
                  background: "#f0fdf4",
                  border: "1px solid #86efac",
                  padding: 16,
                  borderRadius: 10,
                  marginBottom: 16,
                }}
              >
                <div className="flex-between" style={{ marginBottom: 10 }}>
                  <strong style={{ color: "#15803d" }}>
                    إرسال رسالة دعوة مقابلة إلى جوال المرشح ({selectedCandidate.phone}) · المُقابِل: {currentActorName}
                  </strong>
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    onClick={() => setShowInviteBox(false)}
                  >
                    إغلاق
                  </button>
                </div>

                <div className="grid-2">
                  <div className="field">
                    <label className="label">تاريخ المقابلة *</label>
                    <input
                      className="input"
                      type="date"
                      required
                      value={interviewDate}
                      onChange={(e) => setInterviewDate(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label className="label">الساعة / الوقت *</label>
                    <input
                      className="input"
                      required
                      placeholder="مثال: 10:30 صباحاً"
                      value={interviewTime}
                      onChange={(e) => setInterviewTime(e.target.value)}
                    />
                  </div>
                </div>

                <div className="grid-2">
                  <div className="field">
                    <label className="label">مقر الشركة / العنوان *</label>
                    <input
                      className="input"
                      required
                      placeholder="مثال: الرياض - حي العليا - طريق الملك فهد"
                      value={companyLocation}
                      onChange={(e) => setCompanyLocation(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label className="label">الدور / الطابق *</label>
                    <input
                      className="input"
                      required
                      placeholder="مثال: الدور الثالث - إدارة الموارد البشرية"
                      value={officeFloor}
                      onChange={(e) => setOfficeFloor(e.target.value)}
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  className="btn btn-sm"
                  style={{ background: "#16a34a", color: "#fff", border: "none", marginTop: 4 }}
                >
                  ✓ فتح واتساب وإرسال الدعوة الآن
                </button>
              </form>
            )}

            {selectedCandidate.analysisStatus === "done" && (
              <div>
                <div style={{ background: "var(--bg)", padding: 14, borderRadius: 10, marginBottom: 16 }}>
                  <div className="flex-between" style={{ marginBottom: 8 }}>
                    <strong>نسبة التطابق الإجمالية: {selectedCandidate.matchScore}%</strong>
                    <span>{selectedCandidate.educationSummary}</span>
                  </div>
                  <p style={{ margin: 0, fontSize: 14 }}>{selectedCandidate.summary}</p>
                </div>

                {selectedCandidate.strengths?.length > 0 && (
                  <div style={{ marginBottom: 14 }}>
                    <strong>نقاط القوة:</strong>
                    <ul style={{ margin: "6px 0", paddingRight: 20 }}>
                      {selectedCandidate.strengths.map((s: string, i: number) => <li key={i}>{s}</li>)}
                    </ul>
                  </div>
                )}

                {selectedCandidate.redFlags?.length > 0 && (
                  <div style={{ marginBottom: 14 }}>
                    <strong style={{ color: "var(--danger)" }}>ملاحظات وتنبيهات:</strong>
                    <ul style={{ margin: "6px 0", paddingRight: 20, color: "var(--danger)" }}>
                      {selectedCandidate.redFlags.map((r: string, i: number) => <li key={i}>{r}</li>)}
                    </ul>
                  </div>
                )}

                {selectedCandidate.matchedSkills?.length > 0 && (
                  <div style={{ marginBottom: 12 }}>
                    <div className="text-muted" style={{ marginBottom: 4 }}>مهارات متوفرة:</div>
                    <div className="flex-gap">
                      {selectedCandidate.matchedSkills.map((s: string) => <span key={s} className="badge badge-success">{s}</span>)}
                    </div>
                  </div>
                )}

                {selectedCandidate.missingSkills?.length > 0 && (
                  <div style={{ marginBottom: 16 }}>
                    <div className="text-muted" style={{ marginBottom: 4 }}>مهارات مفقودة:</div>
                    <div className="flex-gap">
                      {selectedCandidate.missingSkills.map((s: string) => <span key={s} className="badge badge-danger">{s}</span>)}
                    </div>
                  </div>
                )}

                {selectedCandidate.interviewQuestions?.length > 0 && (
                  <div style={{ marginBottom: 16 }}>
                    <strong>أسئلة مقابلة مقترحة من الذكاء الاصطناعي:</strong>
                    <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 8 }}>
                      {selectedCandidate.interviewQuestions.map((q: any, i: number) => (
                        <div key={i} style={{ padding: 10, border: "1px solid var(--border)", borderRadius: 8 }}>
                          <div style={{ fontWeight: 600 }}>{q.question}</div>
                          <div className="text-muted" style={{ fontSize: 12 }}>الهدف: {q.purpose}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="field" style={{ borderTop: "1px solid var(--border)", paddingTop: 14 }}>
              <label className="label">ملاحظات وسجل إشعارات فريق التوظيف</label>
              <textarea className="textarea" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="أضف ملاحظاتك حول المرشح..." />
              <button className="btn btn-primary btn-sm" style={{ marginTop: 8 }} onClick={saveNotes} disabled={savingNotes}>
                {savingNotes ? "جاري الحفظ..." : "حفظ الملاحظات"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function CompanySettings({ onRefresh }: { onRefresh: () => Promise<void> }) {
  const [data, setData] = useState<any>(null);
  const [name, setName] = useState("");
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const loadCompany = useCallback(async () => {
    try {
      const res = await apiFetch("/company");
      setData(res);
      setName(res.company?.name || "");
    } catch (err: any) {
      setError(err.message || "تعذر تحميل بيانات الشركة");
    }
  }, []);

  useEffect(() => {
    loadCompany();
  }, [loadCompany]);

  if (!data) return <p className="text-muted">جاري التحميل...</p>;

  const isOwner = data.role === "owner";
  const inviteCode = data.company?.inviteCode || "";
  const directStaffLink = `${window.location.origin}/login?code=${inviteCode}`;

  async function handleRegenerateInvite() {
    if (!window.confirm("سيتم تغيير رمز الدعوة وحذف جميع أخصائيي التوظيف المرتبطين بالرمز السابق تلقائياً. هل تريد المتابعة؟")) return;
    setBusy(true);
    setError("");
    setMsg("");
    try {
      const res = await apiFetch<{ company: any }>("/company", {
        method: "PATCH",
        body: JSON.stringify({ regenerateInvite: true }),
      });
      setData((prev: any) => ({ ...prev, company: res.company }));
      await loadCompany();
      await onRefresh();
      setMsg("✓ تم تغيير رمز الدعوة وإيقاف دخول جميع أخصائيي التوظيف السابقين تلقائياً");
    } catch (err: any) {
      setError(err.message || "تعذر تغيير رمز الدعوة");
    } finally {
      setBusy(false);
    }
  }

  async function handleRemoveMember(targetUserId: string, memberName: string) {
    if (!window.confirm(`هل أنت متأكد من حذف (${memberName}) وإيقاف صلاحية دخوله تلقائياً؟`)) return;
    setBusy(true);
    setError("");
    setMsg("");
    try {
      await apiFetch(`/company/members/${encodeURIComponent(targetUserId)}`, {
        method: "DELETE",
      });
      await loadCompany();
      setMsg(`✓ تم حذف (${memberName}) وطرده من النظام فوراً`);
    } catch (err: any) {
      setError(err.message || "تعذر حذف الموظف");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card" style={{ maxWidth: 680, margin: "0 auto" }}>
      <h2 style={{ marginTop: 0 }}>إعدادات الشركة وصلاحيات فريق التوظيف</h2>
      {msg && <div className="alert alert-success">{msg}</div>}
      {error && <div className="alert alert-error">{error}</div>}

      <div className="field">
        <label className="label">اسم الشركة</label>
        <div className="flex-gap">
          <input className="input" style={{ flex: 1 }} value={name} onChange={(e) => setName(e.target.value)} disabled={!isOwner} />
          {isOwner && (
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy}
              onClick={async () => {
                await apiFetch("/company", { method: "PATCH", body: JSON.stringify({ name }) });
                await loadCompany();
                await onRefresh();
                setMsg("✓ تم تحديث اسم الشركة");
              }}
            >
              حفظ
            </button>
          )}
        </div>
      </div>

      {isOwner && (
        <div className="field" style={{ background: "var(--bg)", padding: 14, borderRadius: 10 }}>
          <label className="label">رمز دعوة أخصائيي التوظيف (خاص بالمدير فقط)</label>
          <div className="flex-gap" style={{ flexWrap: "wrap" }}>
            <input className="input" style={{ flex: 1, minWidth: 160, fontWeight: "bold", letterSpacing: 1 }} readOnly value={inviteCode} dir="ltr" />
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => {
                navigator.clipboard.writeText(inviteCode);
                setMsg("✓ تم نسخ رمز الدعوة");
              }}
            >
              نسخ الرمز
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => {
                navigator.clipboard.writeText(directStaffLink);
                setMsg("✓ تم نسخ رابط الدخول المباشر لأخصائي التوظيف");
              }}
            >
              نسخ رابط الدخول للموظف
            </button>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              style={{ color: "var(--danger)", borderColor: "var(--danger)" }}
              disabled={busy}
              onClick={handleRegenerateInvite}
            >
              {busy ? "جاري التغيير..." : "🔄 تغيير رمز الدعوة"}
            </button>
          </div>
          <div className="text-muted" style={{ fontSize: 12, marginTop: 8 }}>
            • عند الضغط على <strong>«تغيير رمز الدعوة»</strong> يتغير الرمز فوراً ويُحذف جميع أخصائيي التوظيف المسجلين بالرمز القديم تلقائياً فلا يستطيعون الدخول مجدداً.
          </div>
        </div>
      )}

      <h3 style={{ marginTop: 24 }}>أعضاء فريق التوظيف ({data.members?.length || 0})</h3>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {(data.members || []).map((m: any) => (
          <div key={m.userId || m.email} className="flex-between" style={{ padding: 12, border: "1px solid var(--border)", borderRadius: 8 }}>
            <div>
              <strong>{m.name || m.email}</strong>
              <div className="text-muted" style={{ fontSize: 12 }}>{m.email}</div>
            </div>
            <div className="flex-gap">
              <span className="badge badge-primary">{m.role === "owner" ? "مدير الموارد البشرية (المالك)" : "أخصائي توظيف"}</span>
              {isOwner && m.role !== "owner" && (
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  style={{ color: "var(--danger)", borderColor: "var(--danger)" }}
                  disabled={busy}
                  onClick={() => handleRemoveMember(m.userId, m.name || m.email)}
                >
                  حذف الموظف
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

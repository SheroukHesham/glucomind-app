// @ts-nocheck
// reports/agpReport.js

const PDFDocument = require("pdfkit");
const crypto = require("crypto");
const { DateTime } = require("luxon");
const {
  TIMEZONE,
  AGP_MIN_DAYS,
  AGP_MAX_DAYS,
  AGP_MIN_ACTIVE_PERCENT,
} = require("../config");
const { getReadingsRange } = require("../db");
const {
  PROFILES,
  GOALS,
  round,
  computeMetrics,
  evaluateStandardMetrics,
  buildAgpCurve,
  buildDailySeries,
} = require("./metrics");
const {
  renderTimeInRanges,
  renderAgpChart,
  renderDailyProfiles,
} = require("./chart");
const { AppError } = require("../errors");
// Node 18 has no global Web Crypto; PDFKit's encryption needs it.
if (!globalThis.crypto) {
  globalThis.crypto = require("node:crypto").webcrypto;
}

const NAVY = "#1F3F6B";
const BLUE = "#2F6EBA";
const GRAY_BG = "#F2F2F2";
const GRAY_TXT = "#595959";
const LINE = "#BFBFBF";
const DARK = "#262626";
const RED = "#C62828";
const GREEN = "#2E7D32";

const M = 28; // page margin (pt)

function buildPdf({
  metrics,
  profile,
  start,
  endExclusive,
  curve,
  daily,
  patientName,
  standardRows,
}) {
  return new Promise((resolve, reject) => {
    try {
      // Built-in Helvetica only covers Latin-1. For other scripts (e.g. Arabic patient names)
      // point these env vars at a TTF that has the glyphs (Noto Sans, Noto Naskh Arabic, ...).
      const customFonts = !!(
        process.env.AGP_FONT_REGULAR && process.env.AGP_FONT_BOLD
      );

      const doc = new PDFDocument({
        size: "A4",
        margin: M,
        pdfVersion: "1.7", // AES-128 when encryption is on
        // Restricts editing in compliant viewers. No user password, so it opens everywhere.
        ownerPassword:
          process.env.AGP_PDF_OWNER_PASSWORD ||
          crypto.randomBytes(16).toString("hex"),
        permissions: {
          printing: "highResolution",
          modifying: false,
          annotating: false,
          fillingForms: false,
          documentAssembly: false,
          copying: true,
          contentAccessibility: true,
        },
        info: {
          Title: "Ambulatory glucose profile (AGP) report",
          Author: "GlucoMind",
          Creator: "GlucoMind",
        },
      });

      let REG = "Helvetica";
      let BOLD = "Helvetica-Bold";
      if (customFonts) {
        doc.registerFont("AGP", process.env.AGP_FONT_REGULAR);
        doc.registerFont("AGP-Bold", process.env.AGP_FONT_BOLD);
        REG = "AGP";
        BOLD = "AGP-Bold";
      }

      const chunks = [];
      doc.on("data", (c) => chunks.push(c));
      doc.on("end", () => resolve(Buffer.concat(chunks)));
      doc.on("error", reject);

      const W = doc.page.width - 2 * M;
      const BOTTOM = doc.page.height - M - 30; // never draw text below this (avoids auto page breaks)

      /* ---------------- helpers ---------------- */
      const clean = (s) => {
        s = String(s ?? "");
        if (customFonts) return s;
        return s
          .replace(/≥/g, ">=")
          .replace(/≤/g, "<=")
          .replace(/[^\x00-\xFF]/g, "-");
      };

      const txt = (s, x, y, o = {}) => {
        doc
          .font(o.bold ? BOLD : REG)
          .fontSize(o.size || 10)
          .fillColor(o.color || DARK)
          .text(clean(s), x, y, {
            width: o.width,
            align: o.align,
            height: o.height,
            ellipsis: o.ellipsis,
          });
      };

      const heightOf = (s, width, size, bold) =>
        doc
          .font(bold ? BOLD : REG)
          .fontSize(size)
          .heightOfString(clean(s), { width });

      const hLine = (x, y, w) =>
        doc
          .moveTo(x, y)
          .lineTo(x + w, y)
          .lineWidth(0.5)
          .strokeColor(LINE)
          .stroke();

      const sectionHeader = (x, y, w, text) => {
        doc.rect(x, y, w, 22).fill(GRAY_BG);
        txt(text, x + 8, y + 6, { size: 11, color: "#404040", width: w - 16 });
      };

      const infoLine = (x, y, w, text) => {
        doc.circle(x + 9, y + 7, 5).fill(BLUE);
        txt("i", x + 6, y + 3.5, {
          bold: true,
          size: 7,
          color: "#FFFFFF",
          width: 6,
          align: "center",
        });
        txt(text, x + 20, y + 2, { size: 9, color: "#404040", width: w - 22 });
      };

      /** Draws an image scaled to fit maxW x maxH, centred horizontally. Returns drawn height. */
      const placeImage = (img, x, y, maxW, maxH) => {
        let w = maxW;
        let h = (img.height * w) / img.width;
        if (h > maxH) {
          h = maxH;
          w = (img.width * h) / img.height;
        }
        doc.image(img.buffer, x + (maxW - w) / 2, y, { width: w, height: h });
        return h;
      };

      /** Section with header + info line + full-width image; starts a new page if it doesn't fit. */
      const imageSection = (y, title, info, img) => {
        const headH = 22 + 20;
        const naturalH = (img.height * W) / img.width;
        if (y + headH + naturalH > BOTTOM) {
          doc.addPage();
          y = M;
        }
        sectionHeader(M, y, W, title);
        infoLine(M, y + 26, W, info);
        const top = y + headH + 4;
        const h = placeImage(img, M, top, W, BOTTOM - top);
        return top + h + 12;
      };

      /** Generic paginated table with repeating header. rows: [{ cells: [], met? }] */
      const drawTable = (columns, rows, startY, opts = {}) => {
        const rowH = opts.rowH || 20;
        const size = opts.size || 9;
        const statusCol = opts.statusCol ?? -1;
        let y = startY;

        const header = () => {
          doc.rect(M, y, W, 22).fill(NAVY);
          let x = M;
          columns.forEach((c) => {
            txt(c.header, x + 6, y + 6, {
              bold: true,
              size: 9,
              color: "#FFFFFF",
              width: c.width - 12,
              align: c.align || "left",
              height: 12,
              ellipsis: true,
            });
            x += c.width;
          });
          y += 22;
        };

        header();
        rows.forEach((r) => {
          if (y + rowH > BOTTOM) {
            doc.addPage();
            y = M;
            header();
          }
          let x = M;
          r.cells.forEach((cell, i) => {
            const c = columns[i];
            const ty = y + (rowH - size) / 2 - 1;
            if (i === statusCol && (r.met === true || r.met === false)) {
              const ok = r.met === true;
              doc
                .roundedRect(x + 4, y + 3, c.width - 8, rowH - 6, 3)
                .fill(ok ? "#E8F5E9" : "#FDECEA");
              txt(cell, x + 4, ty, {
                bold: true,
                size,
                color: ok ? GREEN : RED,
                width: c.width - 8,
                align: "center",
                height: rowH,
                ellipsis: true,
              });
            } else {
              txt(cell, x + 6, ty, {
                size,
                width: c.width - 12,
                align: c.align || "left",
                height: rowH - 2,
                ellipsis: true,
              });
            }
            x += c.width;
          });
          hLine(M, y + rowH, W);
          y += rowH;
        });
        return y;
      };

      const lastDay = endExclusive.minus({ days: 1 });
      const fmt = "ccc dd LLL yyyy";

      /* ---------------- Page 1: title ---------------- */
      txt("Ambulatory glucose profile (AGP) report", M, M, {
        bold: true,
        size: 20,
        color: NAVY,
        width: W,
      });

      txt(
        `${start.toFormat(fmt)} - ${lastDay.toFormat(fmt)} (${metrics.periodDays} days)`,
        M,
        M + 30,
        { size: 11, color: BLUE, width: W * 0.6 },
      );
      if (patientName) {
        txt(`Patient: ${patientName}`, M + W * 0.6, M + 30, {
          size: 11,
          color: GRAY_TXT,
          width: W * 0.4,
          align: "right",
          height: 14,
          ellipsis: true,
        });
      }

      let y = M + 52;

      // warnings
      const warnings = [];
      if (metrics.activePercent < AGP_MIN_ACTIVE_PERCENT) {
        warnings.push(
          `Only ${round(metrics.activePercent)}% of sensor data was captured (minimum ${AGP_MIN_ACTIVE_PERCENT}% recommended for reliable analysis).`,
        );
      }
      if (warnings.length) {
        const text = warnings.join(" ");
        txt(text, M, y, { bold: true, size: 9, color: RED, width: W });
        y += heightOf(text, W, 9, true) + 8;
      } else {
        y += 4;
      }

      /* ---------------- Time in ranges (left) + metrics (right) ---------------- */
      const colW = (W - 14) / 2;
      const rx = M + colW + 14;

      sectionHeader(M, y, colW, "Time in ranges");
      sectionHeader(rx, y, colW, "Glucose metrics");

      // left
      infoLine(M, y + 26, colW, "1% of time in ranges = about 15 min");
      const tirTop = y + 48;
      const tirH = placeImage(
        renderTimeInRanges(metrics, profile),
        M,
        tirTop,
        colW,
        300,
      );

      // right
      let ry = y + 22;
      const labelW = colW * 0.6 - 10;
      const valueX = rx + colW * 0.6;
      const valueW = colW * 0.4 - 8;

      const metricRow = (label, subs, value) => {
        hLine(rx, ry, colW);
        let cy = ry + 6;
        txt(label, rx + 8, cy, { bold: true, size: 10, width: labelW });
        cy += heightOf(label, labelW, 10, true) + 2;
        subs.forEach((s) => {
          txt(s, rx + 8, cy, { size: 8.5, color: GRAY_TXT, width: labelW });
          cy += heightOf(s, labelW, 8.5, false) + 1;
        });
        txt(value, valueX, ry + 6, {
          size: 11,
          width: valueW,
          align: "right",
        });
        ry = Math.max(cy + 6, ry + 26);
      };

      metricRow("Time CGM active", [], `${round(metrics.activePercent)}%`);
      metricRow(
        "Average glucose",
        [`Goal: <${GOALS.meanGlucose} mg/dL`],
        `${Math.round(metrics.mean)} mg/dL`,
      );
      metricRow(
        "Glucose management indicator (GMI)",
        [`Goal: <${GOALS.gmi}%`],
        `${round(metrics.gmi)}%`,
      );
      metricRow(
        "Glucose variability",
        ["Defined as percent coefficient of variation", `Goal: <${GOALS.cv}%`],
        `${round(metrics.cv)}%`,
      );

      // range goals block
      hLine(rx, ry, colW);
      txt("Glucose ranges goals", rx + 8, ry + 6, {
        bold: true,
        size: 10,
        width: colW - 16,
      });
      ry += 24;
      [
        [
          `Target range ${profile.low}-${profile.high} mg/dL`,
          `>${profile.tirGoal}%`,
        ],
        [`Above ${profile.high} mg/dL`, `<${profile.tarGoal}%`],
        [`Below ${profile.low} mg/dL`, `<${profile.tbrGoal}%`],
      ].forEach(([label, goal]) => {
        txt(label, rx + 8, ry, { size: 9, color: GRAY_TXT, width: labelW });
        txt(goal, valueX, ry, {
          size: 10,
          width: valueW,
          align: "right",
        });
        ry += 16;
      });
      ry += 4;

      y = Math.max(tirTop + tirH, ry) + 14;

      /* ---------------- AGP chart ---------------- */
      y = imageSection(
        y,
        "Ambulatory glucose profile (AGP)",
        "AGP is a summary of glucose values from the report period, with median (50%) and other percentiles shown.",
        renderAgpChart(curve, profile),
      );

      /* ---------------- Daily profiles ---------------- */
      y = imageSection(
        y,
        "Daily glucose profiles",
        "Each daily profile represents a midnight-to-midnight period.",
        renderDailyProfiles(daily, profile),
      );

      /* ---------------- Footnote ---------------- */
      const note =
        `Target profile: ${profile.label}. Generated ${DateTime.now().setZone(TIMEZONE).toFormat("dd LLL yyyy HH:mm")} (${TIMEZONE}). ` +
        `GMI (%) = 3.31 + 0.02392 × mean glucose (mg/dL). CV (%) = SD / mean × 100.`;
      if (y + heightOf(note, W, 8, false) > BOTTOM) {
        doc.addPage();
        y = M;
      }
      txt(note, M, y, { size: 8, color: "#7F7F7F", width: W });

      /* ---------------- Metrics table (former "Metrics" sheet) ---------------- */
      doc.addPage();
      txt("Standardised CGM metrics for glucose control", M, M, {
        bold: true,
        size: 14,
        color: NAVY,
        width: W,
      });
      txt(
        `Profile: ${profile.label}  |  ${start.toFormat("dd LLL yyyy")} - ${lastDay.toFormat("dd LLL yyyy")}`,
        M,
        M + 22,
        { size: 10, color: GRAY_TXT, width: W },
      );
      drawTable(
        [
          { header: "No.", width: 28, align: "center" },
          { header: "Metric", width: 205 },
          { header: "Value", width: 90 },
          { header: "Target", width: 80 },
          { header: "Time per day", width: 85 },
          { header: "Status", width: 51 },
        ],
        standardRows.map((r) => ({
          cells: [
            r.no,
            r.metric,
            r.valueText,
            r.targetText,
            r.perDayText,
            r.status,
          ],
          met: r.met,
        })),
        M + 46,
        { rowH: 22, size: 9, statusCol: 5 },
      );

      /* ---------------- AGP data table (former "AGP Data" sheet) ---------------- */
      doc.addPage();
      txt("AGP data", M, M, { bold: true, size: 14, color: NAVY, width: W });
      const cw = W / 6;
      drawTable(
        [
          { header: "Time of day", width: cw, align: "center" },
          { header: "5th pct (mg/dL)", width: cw, align: "center" },
          { header: "25th pct (mg/dL)", width: cw, align: "center" },
          { header: "Median (mg/dL)", width: cw, align: "center" },
          { header: "75th pct (mg/dL)", width: cw, align: "center" },
          { header: "95th pct (mg/dL)", width: cw, align: "center" },
        ],
        curve.slice(0, -1).map((p) => {
          const hh = String(Math.floor(p.minute / 60)).padStart(2, "0");
          const mm = String(p.minute % 60).padStart(2, "0");
          return {
            cells: [
              `${hh}:${mm}`,
              Math.round(p.p5),
              Math.round(p.p25),
              Math.round(p.p50),
              Math.round(p.p75),
              Math.round(p.p95),
            ],
          };
        }),
        M + 26,
        { rowH: 15, size: 8.5 },
      );

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}

/**
 * Pure function: readings -> { buffer, filename, metrics }.
 */
async function buildReportFromReadings(readings, options = {}) {
  const profileKey = options.profile || "general";
  const profile = PROFILES[profileKey];
  if (!profile) {
    throw new AppError(
      `Unknown profile "${profileKey}". Use: ${Object.keys(PROFILES).join(", ")}`,
      "INVALID_PROFILE",
    );
  }

  const requestedDays = Math.floor(Number(options.days) || AGP_MIN_DAYS);
  const days = Math.min(AGP_MAX_DAYS, Math.max(AGP_MIN_DAYS, requestedDays));

  // period = `days` full midnight-to-midnight days, ending yesterday by default
  const endExclusive = options.endDate
    ? DateTime.fromJSDate(new Date(options.endDate), { zone: TIMEZONE })
        .startOf("day")
        .plus({ days: 1 })
    : DateTime.now().setZone(TIMEZONE).startOf("day");
  const start = endExclusive.minus({ days });

  const inPeriod = readings.filter(
    (r) =>
      r.timestamp >= start.toJSDate() && r.timestamp < endExclusive.toJSDate(),
  );

  const daily = buildDailySeries(inPeriod, start, days);
  const daysWithData = daily.filter((d) => d.points.length > 0).length;
  if (daysWithData < AGP_MIN_DAYS) {
    throw new AppError(
      `At least ${AGP_MIN_DAYS} days of CGM data are required to generate an AGP report (found ${daysWithData}).`,
      "INSUFFICIENT_DATA",
      { daysWithData, required: AGP_MIN_DAYS },
    );
  }

  const metrics = computeMetrics(inPeriod, start, endExclusive, profile);
  const curve = buildAgpCurve(inPeriod);
  const standardRows = evaluateStandardMetrics(metrics, profile, daysWithData);

  const buffer = await buildPdf({
    metrics,
    profile,
    start,
    endExclusive,
    curve,
    daily,
    patientName: options.patientName,
    standardRows,
  });

  const filename = `AGP_Report_${start.toISODate()}_${endExclusive.minus({ days: 1 }).toISODate()}.pdf`;
  return { buffer, filename, metrics, standardRows };
}

/**
 * Fetches readings (history + today) for a user and builds the report.
 * options: { days = 14 (14-90), endDate, profile = "general" | "highRisk" | "pregnancy", patientName }
 */
async function generateAgpReport(userId, options = {}) {
  const days = Math.min(
    AGP_MAX_DAYS,
    Math.max(AGP_MIN_DAYS, Math.floor(Number(options.days) || AGP_MIN_DAYS)),
  );
  const endExclusive = options.endDate
    ? DateTime.fromJSDate(new Date(options.endDate), { zone: TIMEZONE })
        .startOf("day")
        .plus({ days: 1 })
    : DateTime.now().setZone(TIMEZONE).startOf("day");
  const start = endExclusive.minus({ days });

  const readings = await getReadingsRange(
    userId,
    start.toJSDate(),
    endExclusive.toJSDate(),
  );
  return buildReportFromReadings(readings, options);
}

module.exports = { generateAgpReport, buildReportFromReadings };

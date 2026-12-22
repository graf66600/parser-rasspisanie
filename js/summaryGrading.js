// ==========================================================================
// SPO SUMMARY GRADING: THRESHOLDS, WEIGHTED ATTESTATION & ABSENCE RULES
// ==========================================================================
import { studentAttendance } from './attendanceUtils.js';
import { lessonType } from './lessonProgress.js';

export const GRADE_THRESHOLDS = { excel: 4.6, good: 3.6, sat: 2.6 };
export const EXAM_WEIGHT = 0.5;
const EPS = 1e-9;

const ATTESTATION_TOPIC_RE = /(?:итогов[а-яё]*\s+аттестац|дифференцирован[а-яё]*\s+зач[её]т|диф\.?\s*зач[её]т|экзамен|зач[её]т\s+за\s+\d+\s*семестр)/i;
const ATTESTATION_PREP_RE = /(?:подготовк[а-яё]*|консультаци[а-яё]*)\s+(?:к|перед)\s+(?:итогов|диф|экзамен|зач[её]т)/i;

export function isAttestationEntry(entry, program = null) {
  if (!entry) return false;
  if (lessonType(entry, program) === 'exam') return true;
  const topic = String(entry.topic || '');
  if (ATTESTATION_PREP_RE.test(topic)) return false;
  return ATTESTATION_TOPIC_RE.test(topic);
}

export function roundFinalGrade(rawScore) {
  if (rawScore === null || rawScore === undefined || !Number.isFinite(rawScore)) return null;
  if (rawScore + EPS >= GRADE_THRESHOLDS.excel) return 5;
  if (rawScore + EPS >= GRADE_THRESHOLDS.good) return 4;
  if (rawScore + EPS >= GRADE_THRESHOLDS.sat) return 3;
  return 2;
}

export function getFinalGradeClass(finalGrade) {
  if (finalGrade === 'н/а') return 'avg-na';
  if (finalGrade === 5) return 'avg-excel';
  if (finalGrade === 4) return 'avg-good';
  if (finalGrade === 3) return 'avg-sat';
  if (finalGrade === 2) return 'avg-bad';
  return 'avg-none';
}

function mean(values) {
  if (!values.length) return null;
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

export function calculateStudentStats(student, entries, program = null) {
  let absentCount = 0;
  let excusedCount = 0;
  let presentCount = 0;
  let conductedCount = 0;
  const grades = [];
  const currentGrades = [];
  const examGrades = [];

  (entries || []).forEach((entry) => {
    if (!entry || entry.scheduleOnly) return;
    const att = studentAttendance(entry, student);
    if (!att) return;

    if (att._alternatives?.status) {
      // Conflicting duplicate status is excluded from conductedCount to avoid skewing % / н/а.
    } else {
      conductedCount++;
      if (att.status === 'absent') absentCount++;
      else if (att.status === 'excused') excusedCount++;
      else presentCount++;
    }

    if (!att._alternatives?.grade && att.grade !== '' && att.grade !== null && att.grade !== undefined) {
      const rawGrade = String(att.grade).trim();
      const num = Number(rawGrade);
      if (rawGrade !== '' && Number.isFinite(num) && num >= 2 && num <= 5) {
        grades.push(num);
        if (isAttestationEntry(entry, program)) examGrades.push(num);
        else currentGrades.push(num);
      }
    }
  });

  const totalAbsences = absentCount + excusedCount;
  const absencePercent = conductedCount > 0 ? Math.round((totalAbsences / conductedCount) * 100) : 0;
  // 1 pair = 2 academic hours, so missedHours / conductedHours > 0.5 <=> totalAbsences * 2 > conductedCount.
  const isNotAttested = conductedCount > 0 && totalAbsences * 2 > conductedCount;

  const currentAvgRaw = mean(currentGrades);
  const examAvgRaw = mean(examGrades);

  let weightedAvgRaw = null;
  if (currentAvgRaw !== null && examAvgRaw !== null) {
    weightedAvgRaw = currentAvgRaw * (1 - EXAM_WEIGHT) + examAvgRaw * EXAM_WEIGHT;
  } else if (currentAvgRaw !== null) {
    weightedAvgRaw = currentAvgRaw;
  } else if (examAvgRaw !== null) {
    weightedAvgRaw = examAvgRaw;
  }

  const currentAvg = currentAvgRaw !== null ? currentAvgRaw.toFixed(2) : null;
  const examAvg = examAvgRaw !== null ? examAvgRaw.toFixed(2) : null;
  const avgGrade = weightedAvgRaw !== null ? weightedAvgRaw.toFixed(2) : null;
  const finalGrade = isNotAttested ? 'н/а' : roundFinalGrade(weightedAvgRaw);

  return {
    absentCount,
    excusedCount,
    presentCount,
    totalAbsences,
    conductedCount,
    absencePercent,
    isNotAttested,
    grades,
    currentGrades,
    examGrades,
    currentAvg,
    examAvg,
    avgGrade,
    weightedAvgRaw,
    finalGrade,
  };
}

export function calculateGroupSummaryStats(studentStatsList) {
  const list = studentStatsList || [];
  const attestedGrades = [];
  let notAttestedCount = 0;
  let totalAbsences = 0;

  for (const s of list) {
    totalAbsences += s.totalAbsences || 0;
    if (s.isNotAttested) {
      notAttestedCount++;
    } else if (typeof s.finalGrade === 'number') {
      attestedGrades.push(s.finalGrade);
    }
  }

  const evaluatedCount = attestedGrades.length + notAttestedCount;
  const groupAvg = attestedGrades.length > 0
    ? (attestedGrades.reduce((sum, g) => sum + g, 0) / attestedGrades.length).toFixed(2)
    : '—';
  const passRate = evaluatedCount > 0
    ? Math.round((attestedGrades.filter((g) => g >= 3).length / evaluatedCount) * 100)
    : null;
  const qualityRate = evaluatedCount > 0
    ? Math.round((attestedGrades.filter((g) => g >= 4).length / evaluatedCount) * 100)
    : null;

  return {
    groupAvg,
    passRate,
    qualityRate,
    notAttestedCount,
    attestedCount: attestedGrades.length,
    totalAbsences,
  };
}

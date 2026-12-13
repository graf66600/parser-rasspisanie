// Older overrides only carried the weekday. Accept them within their original week.
export function overrideKey(lesson, date, teacher, week, overrides = {}) {
  const legacyKey = [lesson.group || '', lesson.lessonNumber, lesson.dayOfWeek, lesson.subgroup || ''].join('_');
  const key = [encodeURIComponent(teacher || ''), date, legacyKey].join('|');
  if (overrides[key]) return key;
  const changed = overrides[legacyKey]?.updatedAt?.slice(0, 10);
  if (changed && changed >= week.weekStart && changed <= week.weekEnd) return legacyKey;
  return key;
}

export function lessonSlot(lesson, bells) {
  if (lesson.fixedTime) return lesson;
  return bells?.find(slot => Number(slot.lessonNumber) === Number(lesson.lessonNumber)) || lesson;
}

export function isExcludedLesson(override, teacher) {
  if (override?.type === 'cancelled') return true;
  const name = value => String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');
  return override?.type === 'replaced' && name(override.teacher) !== name(teacher);
}

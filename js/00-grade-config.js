/* Danh mục khối và mã lớp được nạp từ cấu hình hệ thống. */
let EDUCMIND_GRADE_CATALOG = Array.from({ length: 10 }, (_, index) => index + 3);
let EDUCMIND_CLASS_CATALOG = EDUCMIND_GRADE_CATALOG.flatMap((grade) =>
  Array.from({ length: 5 }, (_, index) => `${grade}A${index + 1}`),
);

function educmindGradeValues() {
  return [...EDUCMIND_GRADE_CATALOG];
}

function educmindGradeOptions(selected) {
  const selectedGrade = selected == null ? null : Number(selected);
  return educmindGradeValues()
    .map((grade) => `<option value="${grade}"${grade === selectedGrade ? ' selected' : ''}>Khối ${grade}</option>`)
    .join('');
}

function educmindGradeIsValid(grade) {
  return Number.isInteger(grade) && EDUCMIND_GRADE_CATALOG.includes(grade);
}

function educmindClassNamesForGrade(grade) {
  if (!educmindGradeIsValid(grade)) return [];
  return EDUCMIND_CLASS_CATALOG.filter((name) => educmindClassGradeNumber(name) === grade);
}

function educmindClassGradeNumber(className) {
  const match = String(className || '').match(/^([1-9][0-9]*)A([1-9][0-9]*)$/);
  const grade = match ? Number(match[1]) : NaN;
  return Number.isInteger(grade) && grade <= 32767 ? grade : null;
}

function educmindClassGrade(className) {
  const name = String(className || '');
  const grade = educmindClassGradeNumber(name);
  return grade != null && EDUCMIND_CLASS_CATALOG.includes(name) ? grade : null;
}

function educmindClassIsValid(className) {
  return educmindClassGrade(className) !== null;
}

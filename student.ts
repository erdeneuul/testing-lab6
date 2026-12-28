// ФИО и группа берутся из переменных окружения (в GitHub Actions – из секретов).
export const STUDENT = {
  username: process.env.STUDENT_NAME ?? '',
  group: process.env.STUDENT_GROUP ?? '',
};

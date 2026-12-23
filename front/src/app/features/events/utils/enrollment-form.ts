import type { EnrollmentAnswer, EnrollmentQuestion, EventItem } from '../models/event.model';

type RegistrationWindow = Pick<EventItem, 'registrationOpensAt' | 'registrationClosesAt'>;

export function registrationMessage(event: RegistrationWindow | null, now = Date.now()): string {
  if (event?.registrationOpensAt && now < Date.parse(event.registrationOpensAt)) {
    return 'La inscripción aún no está abierta.';
  }
  if (event?.registrationClosesAt && now > Date.parse(event.registrationClosesAt)) {
    return 'La inscripción ya está cerrada.';
  }
  return '';
}

function questionId(question: EnrollmentQuestion) {
  return String(question._id ?? question.id ?? '');
}

export const enrollmentFormSchema = {
  initial(questions: EnrollmentQuestion[] = []) {
    const values: Record<string, string> = {};
    for (const question of questions) {
      const id = questionId(question);
      if (id) values[id] = '';
    }
    return values;
  },

  parse(questions: EnrollmentQuestion[] = [], values: Record<string, string | undefined>):
    { answers: EnrollmentAnswer[] } | { error: string } {
    const answers = Object.entries(values).flatMap(([questionId, value]) => {
      const answer = value?.trim();
      return answer ? [{ questionId, answer }] : [];
    });
    if (questions.some(q => q.required && !answers.some(a => a.questionId === questionId(q)))) {
      return { error: 'Responde a las preguntas obligatorias antes de inscribirte.' };
    }
    return { answers };
  },
};

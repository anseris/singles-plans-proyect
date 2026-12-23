// Reglas compartidas por los informes operativos y las cohortes.
export const bookingStatuses = ['active', 'pre_reserved'] as const;
export const activeEnrollment = { status: 'active' as const };
export const attendanceFields = { present: 'checkedIn', absent: 'absent' } as const;

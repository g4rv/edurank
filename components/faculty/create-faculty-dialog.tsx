'use client';

import { CreateDialog } from '@/components/ui/create-dialog';
import { FacultyForm } from './faculty-form';
import { createFaculty } from '@/app/(dashboard)/faculties/actions';

interface CreateFacultyDialogProps {
  staff: { id: string; lastName: string; firstName: string; patronymic: string }[];
}

/**
 * «Додати факультет» — the create form, in a dialog over the list.
 *
 * Same move as `CreateStaffDialog` for `/staff/new` (owner, 2026-09-21):
 * `/faculties/new` is deleted rather than kept as a second way in. Unlike
 * staff, `FacultyForm` itself stays shared — it still has one other caller,
 * `/faculties/[id]/edit`, so there is nothing to duplicate here.
 */
export function CreateFacultyDialog({ staff }: CreateFacultyDialogProps) {
  return (
    <CreateDialog
      trigger="Додати факультет"
      title="Новий факультет"
      description="Заповніть дані нового факультету"
    >
      {(dialog) => (
        <FacultyForm staff={staff} action={createFaculty} submitLabel="Створити" flat {...dialog} />
      )}
    </CreateDialog>
  );
}

'use client';

import { CreateDialog } from '@/components/ui/create-dialog';
import { DepartmentForm } from './department-form';
import { createDepartment } from '@/app/(dashboard)/departments/actions';

interface CreateDepartmentDialogProps {
  faculties: { id: string; name: string }[];
  staff: { id: string; lastName: string; firstName: string; patronymic: string }[];
  /** Every кафедра name the довідник already links to a спеціальність. */
  knownNames: readonly string[];
}

/** Every кафедра name the довідник already links to a спеціальність. */
export function CreateDepartmentDialog({
  faculties,
  staff,
  knownNames,
}: CreateDepartmentDialogProps) {
  return (
    <CreateDialog
      trigger="Додати кафедру"
      title="Нова кафедра"
      description="Заповніть дані нової кафедри"
    >
      {(dialog) => (
        <DepartmentForm
          faculties={faculties}
          staff={staff}
          knownNames={knownNames}
          action={createDepartment}
          submitLabel="Створити"
          flat
          {...dialog}
        />
      )}
    </CreateDialog>
  );
}
